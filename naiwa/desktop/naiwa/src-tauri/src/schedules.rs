use crate::{ai_sidecar::AiService, error::Error, history::History, projects, ui_preferences};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::Notify;

const FILE_NAME: &str = "schedules-v1.json";
const FILE_LIMIT_BYTES: usize = 512 * 1024;
const MAX_TASKS: usize = 50;
const MAX_HISTORY: usize = 50;
const MAX_NAME_CHARS: usize = 80;
const MAX_PROMPT_BYTES: usize = 1500;
const MAX_CONSECUTIVE_FAILURES: u8 = 3;
const AI_RUN_TIMEOUT: Duration = Duration::from_secs(90);

pub struct ScheduleStore {
    lock: Mutex<()>,
    running: Mutex<HashSet<String>>,
    wake: Arc<Notify>,
}

impl Default for ScheduleStore {
    fn default() -> Self {
        Self {
            lock: Mutex::new(()),
            running: Mutex::new(HashSet::new()),
            wake: Arc::new(Notify::new()),
        }
    }
}

impl ScheduleStore {
    #[cfg(windows)]
    pub fn notify_shutdown(&self) {
        self.wake.notify_waiters();
    }
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Cadence {
    Daily { hour: u8, minute: u8 },
    Weekdays { hour: u8, minute: u8 },
    Weekly { weekday: u8, hour: u8, minute: u8 },
    Monthly { day: u8, hour: u8, minute: u8 },
    Interval { minutes: u32 },
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum ExecutionKind {
    LocalReminder,
    AiRun {
        allow_paid_api: bool,
        #[serde(default)]
        project_id: Option<String>,
        #[serde(default)]
        model: Option<String>,
    },
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ScheduleTask {
    pub id: String,
    pub name: String,
    pub cadence: Cadence,
    pub execution: ExecutionKind,
    pub prompt: String,
    pub enabled: bool,
    pub consecutive_failures: u8,
    pub paused_reason: Option<String>,
    pub last_run_at: Option<u64>,
    pub last_status: Option<String>,
    pub last_slot: Option<String>,
    pub created_at: u64,
    pub updated_at: u64,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct RunRecord {
    pub id: String,
    pub task_id: String,
    pub task_name: String,
    pub kind: String,
    pub started_at: u64,
    pub duration_ms: u64,
    pub status: String,
    pub summary: String,
    pub session_id: Option<u32>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ScheduleSnapshot {
    pub schema_version: u8,
    pub tasks: Vec<ScheduleTask>,
    pub history: Vec<RunRecord>,
}

impl Default for ScheduleSnapshot {
    fn default() -> Self {
        Self {
            schema_version: 1,
            tasks: Vec::new(),
            history: Vec::new(),
        }
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ScheduleInput {
    pub name: String,
    pub cadence: Cadence,
    pub execution: ExecutionKind,
    pub prompt: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum ScheduleAction {
    Read,
    Create { input: ScheduleInput },
    Update { id: String, input: ScheduleInput },
    SetEnabled { id: String, enabled: bool },
    Delete { id: String },
    RunNow { id: String },
    ClearHistory,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ScheduleReply {
    Snapshot {
        snapshot: ScheduleSnapshot,
    },
    RunResult {
        snapshot: ScheduleSnapshot,
        record: RunRecord,
    },
}

#[derive(Clone, Copy, Debug)]
struct LocalClock {
    year: u16,
    month: u8,
    day: u8,
    weekday: u8, // 1 = Mon .. 7 = Sun
    hour: u8,
    minute: u8,
    epoch_ms: u64,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |duration| duration.as_millis() as u64)
}

#[cfg(windows)]
#[link(name = "kernel32")]
extern "system" {
    fn GetLocalTime(lp_system_time: *mut windows_sys::Win32::Foundation::SYSTEMTIME);
}

fn current_local_clock() -> LocalClock {
    let epoch_ms = now_ms();
    #[cfg(windows)]
    {
        let mut st = windows_sys::Win32::Foundation::SYSTEMTIME {
            wYear: 0,
            wMonth: 0,
            wDayOfWeek: 0,
            wDay: 0,
            wHour: 0,
            wMinute: 0,
            wSecond: 0,
            wMilliseconds: 0,
        };
        // SAFETY: `st` is a valid stack pointer to SYSTEMTIME.
        unsafe { GetLocalTime(&mut st) };
        let weekday = if st.wDayOfWeek == 0 {
            7
        } else {
            st.wDayOfWeek as u8
        };
        LocalClock {
            year: st.wYear,
            month: st.wMonth as u8,
            day: st.wDay as u8,
            weekday,
            hour: st.wHour as u8,
            minute: st.wMinute as u8,
            epoch_ms,
        }
    }
    #[cfg(not(windows))]
    {
        let secs = epoch_ms / 1000;
        let days = secs / 86_400;
        let rem = secs % 86_400;
        let hour = (rem / 3600) as u8;
        let minute = ((rem % 3600) / 60) as u8;
        // Unix epoch 1970-01-01 was Thursday (4)
        let weekday = (((days + 3) % 7) + 1) as u8;
        LocalClock {
            year: 1970 + (days / 365) as u16,
            month: 1,
            day: ((days % 28) + 1) as u8,
            weekday,
            hour,
            minute,
            epoch_ms,
        }
    }
}

fn validate_cadence(cadence: &Cadence) -> Result<(), Error> {
    match *cadence {
        Cadence::Daily { hour, minute } | Cadence::Weekdays { hour, minute } => {
            if hour > 23 || minute > 59 {
                return Err(Error::BadInput);
            }
        }
        Cadence::Weekly {
            weekday,
            hour,
            minute,
        } => {
            if !(1..=7).contains(&weekday) || hour > 23 || minute > 59 {
                return Err(Error::BadInput);
            }
        }
        Cadence::Monthly { day, hour, minute } => {
            if !(1..=28).contains(&day) || hour > 23 || minute > 59 {
                return Err(Error::BadInput);
            }
        }
        Cadence::Interval { minutes } => {
            if !(5..=1440).contains(&minutes) {
                return Err(Error::BadInput);
            }
        }
    }
    Ok(())
}

fn validate_input(input: &ScheduleInput) -> Result<(String, String), Error> {
    let name: String = input
        .name
        .split_whitespace()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    let name_len = name.chars().count();
    if name_len == 0 || name_len > MAX_NAME_CHARS || name.chars().any(char::is_control) {
        return Err(Error::BadInput);
    }
    let prompt = input.prompt.trim().to_owned();
    if prompt.is_empty()
        || prompt.len() > MAX_PROMPT_BYTES
        || prompt
            .chars()
            .any(|ch| ch.is_control() && !matches!(ch, '\n' | '\r' | '\t'))
    {
        return Err(Error::BadInput);
    }
    validate_cadence(&input.cadence)?;
    if let ExecutionKind::AiRun {
        allow_paid_api,
        ref model,
        ..
    } = input.execution
    {
        if input.enabled && !allow_paid_api {
            return Err(Error::BadInput);
        }
        if model.as_ref().is_some_and(|m| m.len() > 128) {
            return Err(Error::BadInput);
        }
    }
    Ok((name, prompt))
}

fn is_task_due(task: &ScheduleTask, clock: LocalClock) -> Option<String> {
    if !task.enabled {
        return None;
    }
    let slot = format!(
        "{:04}-{:02}-{:02} {:02}:{:02}",
        clock.year, clock.month, clock.day, clock.hour, clock.minute
    );
    match task.cadence {
        Cadence::Daily { hour, minute } => {
            if clock.hour == hour
                && clock.minute == minute
                && task.last_slot.as_deref() != Some(&slot)
            {
                Some(slot)
            } else {
                None
            }
        }
        Cadence::Weekdays { hour, minute } => {
            if (1..=5).contains(&clock.weekday)
                && clock.hour == hour
                && clock.minute == minute
                && task.last_slot.as_deref() != Some(&slot)
            {
                Some(slot)
            } else {
                None
            }
        }
        Cadence::Weekly {
            weekday,
            hour,
            minute,
        } => {
            if clock.weekday == weekday
                && clock.hour == hour
                && clock.minute == minute
                && task.last_slot.as_deref() != Some(&slot)
            {
                Some(slot)
            } else {
                None
            }
        }
        Cadence::Monthly { day, hour, minute } => {
            if clock.day == day
                && clock.hour == hour
                && clock.minute == minute
                && task.last_slot.as_deref() != Some(&slot)
            {
                Some(slot)
            } else {
                None
            }
        }
        Cadence::Interval { minutes } => {
            let interval_ms = u64::from(minutes) * 60_000;
            let last = task.last_run_at.unwrap_or(task.created_at);
            if clock.epoch_ms.saturating_sub(last) >= interval_ms {
                Some(format!("interval-{}", clock.epoch_ms / 60_000))
            } else {
                None
            }
        }
    }
}

fn store_path(app: &AppHandle) -> Result<PathBuf, Error> {
    Ok(ui_preferences::directory(app)?.join(FILE_NAME))
}

fn read_snapshot(path: &Path) -> Result<ScheduleSnapshot, Error> {
    if !path.exists() {
        return Ok(ScheduleSnapshot::default());
    }
    let file = std::fs::File::open(path)?;
    let mut bytes = Vec::new();
    file.take((FILE_LIMIT_BYTES + 1) as u64)
        .read_to_end(&mut bytes)?;
    if bytes.len() > FILE_LIMIT_BYTES {
        return Err(Error::UiConfiguration);
    }
    let snap: ScheduleSnapshot =
        serde_json::from_slice(&bytes).map_err(|_| Error::UiConfiguration)?;
    if snap.schema_version != 1 || snap.tasks.len() > MAX_TASKS || snap.history.len() > MAX_HISTORY
    {
        return Err(Error::UiConfiguration);
    }
    Ok(snap)
}

fn write_snapshot(path: &Path, snapshot: &ScheduleSnapshot) -> Result<(), Error> {
    let payload = serde_json::to_vec_pretty(snapshot).map_err(|_| Error::Io)?;
    if payload.len() > FILE_LIMIT_BYTES {
        return Err(Error::BadInput);
    }
    let dir = path.parent().ok_or(Error::Io)?;
    std::fs::create_dir_all(dir)?;
    let mut temp = tempfile::NamedTempFile::new_in(dir)?;
    temp.write_all(&payload)?;
    temp.as_file().sync_all()?;
    temp.persist(path).map_err(|_| Error::Io)?;
    Ok(())
}

fn next_task_id(tasks: &[ScheduleTask]) -> String {
    let base = now_ms();
    let mut seq = 0u64;
    loop {
        let candidate = format!("sched-{base}-{seq}");
        if !tasks.iter().any(|item| item.id == candidate) {
            return candidate;
        }
        seq += 1;
    }
}

fn record_outcome(
    path: &Path,
    task_id: &str,
    slot: Option<String>,
    record: RunRecord,
) -> Result<ScheduleSnapshot, Error> {
    let mut snap = read_snapshot(path)?;
    if let Some(task) = snap.tasks.iter_mut().find(|item| item.id == task_id) {
        task.last_run_at = Some(record.started_at);
        task.last_status = Some(record.status.clone());
        if slot.is_some() {
            task.last_slot = slot;
        }
        if record.status == "succeeded" {
            task.consecutive_failures = 0;
            task.paused_reason = None;
        } else {
            task.consecutive_failures = task.consecutive_failures.saturating_add(1);
            if task.consecutive_failures >= MAX_CONSECUTIVE_FAILURES {
                task.enabled = false;
                task.paused_reason = Some("连续失败 3 次，已自动暂停定时任务。".to_owned());
            }
        }
        task.updated_at = now_ms();
    }
    snap.history.insert(0, record);
    snap.history.truncate(MAX_HISTORY);
    write_snapshot(path, &snap)?;
    Ok(snap)
}

fn truncate_summary(raw: &str, max_chars: usize) -> String {
    let single = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut out: String = single.chars().take(max_chars).collect();
    if single.chars().count() > max_chars {
        out.push('…');
    }
    out
}

async fn execute_task(
    app: &AppHandle,
    store: &ScheduleStore,
    task: ScheduleTask,
    slot: Option<String>,
) -> Result<(ScheduleSnapshot, RunRecord), Error> {
    // Acquire per-task concurrency guard.
    {
        let mut running = store.running.lock().map_err(|_| Error::Io)?;
        if !running.insert(task.id.clone()) {
            return Err(Error::Busy);
        }
    }
    let started_at = now_ms();
    let timer = Instant::now();
    let result = match &task.execution {
        ExecutionKind::LocalReminder => {
            let summary = truncate_summary(&task.prompt, 320);
            #[cfg(windows)]
            {
                let bubble = format!("【定时提醒】{}\n{}", task.name, summary);
                let _ = app.state::<crate::pet::Pet>().try_notify(&bubble).await;
            }
            Ok((summary, None))
        }
        ExecutionKind::AiRun {
            allow_paid_api,
            project_id,
            ..
        } => {
            if !*allow_paid_api {
                Err(("未勾选允许按计划调用 AI 服务授权".to_owned(), "failed"))
            } else {
                let project_instruction = project_id
                    .as_deref()
                    .and_then(|pid| projects::instruction_for(app, pid));
                let memory = crate::memory::recall_for_query(app, &task.prompt);
                let ai = app.state::<AiService>();
                match tokio::time::timeout(
                    AI_RUN_TIMEOUT,
                    ai.collect_once(task.prompt.clone(), memory, project_instruction),
                )
                .await
                {
                    Ok(Ok(answer)) => {
                        let title = format!("定时 · {}", task.name);
                        let session_id = app
                            .state::<History>()
                            .record_scheduled_turn(app, &title, &task.prompt, &answer)
                            .ok();
                        Ok((truncate_summary(&answer, 320), session_id))
                    }
                    Ok(Err(err)) => Err((format!("执行失败（{err:?}）"), "failed")),
                    Err(_) => Err(("单次定时执行超时（90s）".to_owned(), "timeout")),
                }
            }
        }
    };

    if let Ok(mut running) = store.running.lock() {
        running.remove(&task.id);
    }

    let duration_ms = timer.elapsed().as_millis() as u64;
    let kind_label = match task.execution {
        ExecutionKind::LocalReminder => "local_reminder",
        ExecutionKind::AiRun { .. } => "ai_run",
    };
    let (status, summary, session_id) = match result {
        Ok((text, sid)) => ("succeeded".to_owned(), text, sid),
        Err((msg, st)) => (st.to_owned(), msg, None),
    };
    let record = RunRecord {
        id: format!("run-{started_at}-{}", task.id),
        task_id: task.id.clone(),
        task_name: task.name.clone(),
        kind: kind_label.to_owned(),
        started_at,
        duration_ms,
        status,
        summary,
        session_id,
    };
    let path = store_path(app)?;
    let snapshot = {
        let _guard = store.lock.lock().map_err(|_| Error::Io)?;
        record_outcome(&path, &task.id, slot, record.clone())?
    };
    let _ = app.emit("naiwa-schedule-event", &record);
    Ok((snapshot, record))
}

pub fn start_scheduler(app: AppHandle) {
    let wake = app.state::<ScheduleStore>().wake.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::select! {
                _ = wake.notified() => {}
                _ = tokio::time::sleep(Duration::from_secs(15)) => {}
            }
            #[cfg(windows)]
            if app.state::<crate::Shutdown>().started() {
                break;
            }
            let Ok(path) = store_path(&app) else {
                continue;
            };
            let clock = current_local_clock();
            let due: Vec<(ScheduleTask, String)> = {
                let store = app.state::<ScheduleStore>();
                let Ok(_guard) = store.lock.lock() else {
                    continue;
                };
                match read_snapshot(&path) {
                    Ok(snap) => snap
                        .tasks
                        .into_iter()
                        .filter_map(|task| is_task_due(&task, clock).map(|slot| (task, slot)))
                        .collect(),
                    Err(_) => Vec::new(),
                }
            };
            for (task, slot) in due {
                #[cfg(windows)]
                if app.state::<crate::Shutdown>().started() {
                    break;
                }
                let store = app.state::<ScheduleStore>();
                let _ = execute_task(&app, &store, task, Some(slot)).await;
            }
        }
    });
}

fn apply_sync(path: &Path, action: ScheduleAction) -> Result<ScheduleSnapshot, Error> {
    match action {
        ScheduleAction::Read => read_snapshot(path),
        ScheduleAction::Create { input } => {
            let (name, prompt) = validate_input(&input)?;
            let mut snap = read_snapshot(path)?;
            if snap.tasks.len() >= MAX_TASKS {
                return Err(Error::BadInput);
            }
            let now = now_ms();
            let task = ScheduleTask {
                id: next_task_id(&snap.tasks),
                name,
                cadence: input.cadence,
                execution: input.execution,
                prompt,
                enabled: input.enabled,
                consecutive_failures: 0,
                paused_reason: None,
                last_run_at: None,
                last_status: None,
                last_slot: None,
                created_at: now,
                updated_at: now,
            };
            snap.tasks.insert(0, task);
            write_snapshot(path, &snap)?;
            Ok(snap)
        }
        ScheduleAction::Update { id, input } => {
            let (name, prompt) = validate_input(&input)?;
            let mut snap = read_snapshot(path)?;
            let Some(task) = snap.tasks.iter_mut().find(|item| item.id == id) else {
                return Err(Error::BadInput);
            };
            task.name = name;
            task.cadence = input.cadence;
            task.execution = input.execution;
            task.prompt = prompt;
            task.enabled = input.enabled;
            if task.enabled {
                task.consecutive_failures = 0;
                task.paused_reason = None;
            }
            task.updated_at = now_ms();
            write_snapshot(path, &snap)?;
            Ok(snap)
        }
        ScheduleAction::SetEnabled { id, enabled } => {
            let mut snap = read_snapshot(path)?;
            let Some(task) = snap.tasks.iter_mut().find(|item| item.id == id) else {
                return Err(Error::BadInput);
            };
            if enabled {
                if let ExecutionKind::AiRun {
                    allow_paid_api: false,
                    ..
                } = task.execution
                {
                    return Err(Error::BadInput);
                }
                task.consecutive_failures = 0;
                task.paused_reason = None;
            }
            task.enabled = enabled;
            task.updated_at = now_ms();
            write_snapshot(path, &snap)?;
            Ok(snap)
        }
        ScheduleAction::Delete { id } => {
            let mut snap = read_snapshot(path)?;
            let before = snap.tasks.len();
            snap.tasks.retain(|item| item.id != id);
            if snap.tasks.len() == before {
                return Err(Error::BadInput);
            }
            write_snapshot(path, &snap)?;
            Ok(snap)
        }
        ScheduleAction::ClearHistory => {
            let mut snap = read_snapshot(path)?;
            snap.history.clear();
            write_snapshot(path, &snap)?;
            Ok(snap)
        }
        ScheduleAction::RunNow { .. } => Err(Error::BadInput),
    }
}

#[tauri::command]
pub async fn schedules_manage(
    window: tauri::WebviewWindow,
    app: AppHandle,
    store: State<'_, ScheduleStore>,
    action: ScheduleAction,
) -> Result<ScheduleReply, Error> {
    if window.label() != "main" {
        return Err(Error::Identity);
    }
    #[cfg(windows)]
    if app.state::<crate::Shutdown>().started() {
        return Err(Error::Cancelled);
    }
    let path = store_path(&app)?;
    if let ScheduleAction::RunNow { id } = action {
        let task = {
            let _guard = store.lock.lock().map_err(|_| Error::Io)?;
            read_snapshot(&path)?
                .tasks
                .into_iter()
                .find(|item| item.id == id)
                .ok_or(Error::BadInput)?
        };
        let (snapshot, record) = execute_task(&app, &store, task, None).await?;
        return Ok(ScheduleReply::RunResult { snapshot, record });
    }
    let _guard = store.lock.lock().map_err(|_| Error::Io)?;
    let snapshot = apply_sync(&path, action)?;
    Ok(ScheduleReply::Snapshot { snapshot })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_paid_api_consent_and_circuit_breaker_and_history_cap() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join(FILE_NAME);

        // AI schedule without explicit consent must be rejected when enabled.
        let unconsented = ScheduleInput {
            name: "Auto digest".into(),
            cadence: Cadence::Daily { hour: 9, minute: 0 },
            execution: ExecutionKind::AiRun {
                allow_paid_api: false,
                project_id: None,
                model: None,
            },
            prompt: "Summarize".into(),
            enabled: true,
        };
        assert_eq!(
            apply_sync(&file, ScheduleAction::Create { input: unconsented }).err(),
            Some(Error::BadInput)
        );

        // Local reminder defaults safely with 0 API cost.
        let snap = apply_sync(
            &file,
            ScheduleAction::Create {
                input: ScheduleInput {
                    name: "Morning check".into(),
                    cadence: Cadence::Weekdays {
                        hour: 9,
                        minute: 30,
                    },
                    execution: ExecutionKind::LocalReminder,
                    prompt: "Review top 3 goals".into(),
                    enabled: true,
                },
            },
        )
        .unwrap();
        assert_eq!(snap.tasks.len(), 1);
        let id = snap.tasks[0].id.clone();

        // Due matching checks weekday + exact slot deduplication.
        let mon = LocalClock {
            year: 2026,
            month: 12,
            day: 21,
            weekday: 1,
            hour: 9,
            minute: 30,
            epoch_ms: 1_000_000,
        };
        let sun = LocalClock { weekday: 7, ..mon };
        assert!(is_task_due(&snap.tasks[0], mon).is_some());
        assert!(is_task_due(&snap.tasks[0], sun).is_none());

        // 3 consecutive failures auto-pause the task.
        let mut latest = snap;
        for idx in 0..3 {
            latest = record_outcome(
                &file,
                &id,
                Some(format!("slot-{idx}")),
                RunRecord {
                    id: format!("r-{idx}"),
                    task_id: id.clone(),
                    task_name: "Morning check".into(),
                    kind: "local_reminder".into(),
                    started_at: 100 + idx,
                    duration_ms: 10,
                    status: "failed".into(),
                    summary: "err".into(),
                    session_id: None,
                },
            )
            .unwrap();
        }
        assert!(!latest.tasks[0].enabled);
        assert!(latest.tasks[0].paused_reason.is_some());

        // History caps cleanly at 50 entries.
        for idx in 0..60 {
            latest = record_outcome(
                &file,
                &id,
                None,
                RunRecord {
                    id: format!("ok-{idx}"),
                    task_id: id.clone(),
                    task_name: "Morning check".into(),
                    kind: "local_reminder".into(),
                    started_at: 200 + idx,
                    duration_ms: 5,
                    status: "succeeded".into(),
                    summary: "done".into(),
                    session_id: None,
                },
            )
            .unwrap();
        }
        assert_eq!(latest.history.len(), MAX_HISTORY);
        assert_eq!(latest.tasks[0].consecutive_failures, 0);
    }
}
