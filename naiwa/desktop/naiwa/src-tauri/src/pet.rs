use crate::{error::Error, ipc, sidecar::bundled, Shutdown};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};
use sha2::{Digest, Sha256};
use std::{
    os::windows::io::{AsRawHandle, OwnedHandle},
    path::Path,
    process::Stdio,
    time::Duration,
};
use tauri::{Emitter, State};
use tokio::{
    io::AsyncWriteExt,
    net::windows::named_pipe::{ClientOptions, NamedPipeClient},
    process::{Child, Command},
    sync::Mutex,
};
use windows_sys::Win32::{
    Foundation::{CloseHandle, LocalFree, HANDLE},
    Security::{
        Authorization::ConvertSidToStringSidW, GetTokenInformation, TokenUser, TOKEN_QUERY,
        TOKEN_USER,
    },
    System::{
        Pipes::GetNamedPipeServerProcessId,
        Threading::{
            GetCurrentProcess, OpenProcess, OpenProcessToken, PROCESS_QUERY_LIMITED_INFORMATION,
        },
    },
};

const FRAME_LIMIT: usize = 1024 * 1024;
const CALL_TIMEOUT: Duration = Duration::from_secs(2);

#[derive(Default)]
pub struct Pet(Mutex<Option<Session>>);

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    Start,
    Status,
    Toggle,
    #[cfg(test)]
    Bubble,
    Idle,
    Thinking,
    Responding,
    Listening,
    Error,
    Answer {
        text: String,
    },
    Dismiss,
    Theme,
    Stop,
}

#[derive(Serialize)]
pub struct Status {
    trusted: bool,
    visible: Option<bool>,
    state: Option<String>,
    visibility_event: bool,
}

impl Status {
    fn disconnected() -> Self {
        Self {
            trusted: false,
            visible: None,
            state: None,
            visibility_event: false,
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Frame {
    v: u8,
    id: Option<u32>,
    kind: String,
    name: Option<String>,
    ok: Option<bool>,
    code: Option<String>,
    #[serde(deserialize_with = "crate::pet_payload::deserialize")]
    payload: Map<String, Value>,
}

struct Session {
    child: Child,
    _job: OwnedHandle,
    connection: Option<NamedPipeClient>,
    name: String,
    sid: String,
    token: String,
    sequence: u32,
    pending: Vec<&'static str>,
}

#[tauri::command]
pub(crate) async fn pet_demo(
    pet: State<'_, Pet>,
    shutdown: State<'_, Shutdown>,
    action: Action,
    dark: bool,
) -> Result<Status, Error> {
    if matches!(action, Action::Stop) {
        pet.stop().await;
        return Ok(Status::disconnected());
    }
    let mut guard = pet.0.lock().await;
    if shutdown.started() {
        return Err(Error::Cancelled);
    }
    if let Some(session) = guard.as_mut() {
        if session.child.try_wait()?.is_some() {
            *guard = None;
        }
    }
    if guard.is_none() {
        match action {
            Action::Status => return Ok(Status::disconnected()),
            Action::Start => {
                let path = bundled(&["sidecars", "pet", "奶蛙桌宠.exe"])?;
                *guard = Some(Session::launch(&path).await?);
            }
            _ => return Err(Error::Exited),
        }
    }
    let session = guard.as_mut().ok_or(Error::Exited)?;
    if session.connection.is_none() {
        session.connect().await?;
    }
    let result = session.perform(action, dark).await;
    if result.is_err() {
        session.connection = None;
    }
    result
}

impl Pet {
    pub async fn for_capture<T>(
        &self,
        capture: impl AsyncFnOnce() -> Result<T, Error>,
    ) -> Result<T, Error> {
        let mut guard = self.0.lock().await;
        if let Some(session) = guard.as_mut() {
            if session.child.try_wait()?.is_some() {
                *guard = None;
            }
        }
        if crate::screen_win32::unowned_pet(guard.as_ref().and_then(|session| session.child.id())) {
            return Err(Error::CapturePet);
        }
        let Some(session) = guard.as_mut() else {
            return capture().await;
        };
        if session.connection.is_none() {
            return Err(Error::CapturePet);
        }
        match session.call("capture.hide", json!({})).await {
            Ok(_) => {}
            Err(Error::CaptureBusy) => return Err(Error::CaptureBusy),
            Err(_) => {
                // Dropping the connection triggers the pet's own capture recovery.
                session.connection = None;
                return Err(Error::CapturePet);
            }
        }
        let image = capture().await;
        if session.call("capture.restore", json!({})).await.is_err() {
            session.connection = None;
            return Err(Error::CapturePet);
        }
        image
    }

    pub async fn quick_status(&self) -> Status {
        let mut guard = self.0.lock().await;
        if let Some(session) = guard.as_mut() {
            if session.child.try_wait().ok().flatten().is_some() {
                *guard = None;
                return Status::disconnected();
            }
            if session.connection.is_some() {
                if let Ok(status) = session.perform(Action::Status, false).await {
                    return status;
                }
                session.connection = None;
            }
        }
        Status::disconnected()
    }

    pub async fn try_notify(&self, text: &str) -> Result<(), Error> {
        let mut guard = self.0.lock().await;
        let Some(session) = guard.as_mut() else {
            return Ok(());
        };
        if session.child.try_wait()?.is_some() {
            *guard = None;
            return Ok(());
        }
        if session.connection.is_none() {
            return Ok(());
        }
        let preview: String = text.chars().take(600).collect();
        let _ = session
            .perform(Action::Answer { text: preview }, false)
            .await;
        Ok(())
    }

    pub async fn toggle(&self) -> Result<(), Error> {
        let mut guard = self.0.lock().await;
        let session = guard.as_mut().ok_or(Error::Exited)?;
        if session.child.try_wait()?.is_some() {
            *guard = None;
            return Err(Error::Exited);
        }
        if session.connection.is_none() {
            session.connect().await?;
        }
        if let Err(error) = session.call("pet.toggle_visibility", json!({})).await {
            session.connection = None;
            return Err(error);
        }
        Ok(())
    }

    pub async fn stop(&self) {
        let mut guard = self.0.lock().await;
        if let Some(mut session) = guard.take() {
            session.shutdown().await;
        }
    }

    pub async fn keep_alive(&self, app: &tauri::AppHandle, heartbeat: bool) {
        let Ok(mut guard) = self.0.try_lock() else {
            return;
        };
        let Some(session) = guard.as_mut() else {
            return;
        };
        if heartbeat && session.connection.is_none() {
            if matches!(session.child.try_wait(), Ok(Some(_))) {
                *guard = None;
                let _ = app.emit("naiwa-pet-state-changed", ());
                return;
            }
            // Reconnect only to our child, repeating PID, SID and token checks.
            if !matches!(
                tokio::time::timeout(CALL_TIMEOUT, session.connect()).await,
                Ok(Ok(()))
            ) {
                session.connection = None;
                return;
            }
            let _ = app.emit("naiwa-pet-state-changed", ());
        }
        // Read only when the pipe has data or the original heartbeat is due.
        if let Some(pipe) = session.connection.as_ref() {
            let ready = heartbeat
                || tokio::time::timeout(Duration::from_millis(1), pipe.readable())
                    .await
                    .is_ok();
            if ready && session.call("ping", json!({})).await.is_err() {
                session.connection = None;
                session.pending.clear();
                return;
            }
        }
        let actions = std::mem::take(&mut session.pending);
        drop(guard);
        for action in actions {
            if action == "exit" {
                crate::exit_application(app);
                return;
            }
            if !matches!(action, "stop" | "close") {
                crate::window::show(app, true);
            }
            let _ = app.emit_to("main", "naiwa-pet-action", action);
        }
    }
}

impl Session {
    async fn launch(path: &Path) -> Result<Self, Error> {
        // The desktop pet uses LOCALAPPDATA for settings and logs. Give the M1 fixture its own profile.
        let profile = std::env::var_os("LOCALAPPDATA").ok_or(Error::MissingComponent)?;
        let profile = Path::new(&profile).join("NaiwaGloryM1").join("pet-fixture");
        std::fs::create_dir_all(&profile)?;
        let sid = process_sid(unsafe { GetCurrentProcess() })?;
        let digest = Sha256::digest(sid.to_ascii_uppercase());
        let name = format!(r"\\.\pipe\NaiwaGlory.PetBridge.v1.{}", hex(&digest[..4]));
        let mut token = [0; 32];
        getrandom::fill(&mut token).map_err(|_| Error::Identity)?;
        let token = hex(&token);
        let mut command = Command::new(path);
        command
            .args([
                "--bridge",
                "--bridge-token-stdin",
                "--parent-pid",
                &std::process::id().to_string(),
            ])
            .env("LOCALAPPDATA", profile)
            .current_dir(path.parent().ok_or(Error::MissingComponent)?)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        let (mut child, job) = crate::child_job::spawn(&mut command).await?;
        let mut stdin = child.stdin.take().ok_or(Error::Io)?;
        let written = tokio::time::timeout(CALL_TIMEOUT, async {
            stdin.write_all(token.as_bytes()).await?;
            stdin.write_all(b"\n").await
        })
        .await
        .map_err(|_| Error::Timeout)?;
        written?;
        drop(stdin);
        let mut session = Self {
            child,
            _job: job,
            connection: None,
            name,
            sid,
            token,
            sequence: 0,
            pending: Vec::new(),
        };
        if let Err(error) = session.connect().await {
            let _ = session.child.kill().await;
            let _ = session.child.wait().await;
            return Err(error);
        }
        Ok(session)
    }

    async fn connect(&mut self) -> Result<(), Error> {
        let deadline = tokio::time::Instant::now() + Duration::from_secs(20);
        let pipe = loop {
            if self.child.try_wait()?.is_some() {
                return Err(Error::Exited);
            }
            match ClientOptions::new().open(&self.name) {
                Ok(pipe) => break pipe,
                Err(error) if matches!(error.raw_os_error(), Some(2 | 231)) => {
                    if tokio::time::Instant::now() >= deadline {
                        return Err(Error::Timeout);
                    }
                    tokio::time::sleep(Duration::from_millis(100)).await;
                }
                Err(error) => return Err(error.into()),
            }
        };
        let mut pid = 0;
        // Only the PID of our still-owned subprocess may receive this connection's token.
        if unsafe { GetNamedPipeServerProcessId(pipe.as_raw_handle(), &mut pid) } == 0
            || Some(pid) != self.child.id()
        {
            return Err(Error::Identity);
        }
        let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
        if handle.is_null() {
            return Err(Error::Identity);
        }
        let sid = process_sid(handle);
        unsafe { CloseHandle(handle) };
        if !sid?.eq_ignore_ascii_case(&self.sid) {
            return Err(Error::Identity);
        }
        self.connection = Some(pipe);
        let result = async {
            let (greeting, _) = self
                .call("hello", json!({"protocol": 1, "token": self.token}))
                .await?;
            if greeting.get("protocol").and_then(Value::as_u64) != Some(1)
                || greeting.get("trusted").and_then(Value::as_bool) != Some(true)
                || greeting.get("pet").and_then(Value::as_str) != Some("naiwa-desktop-pet")
                || greeting.get("bridge").and_then(Value::as_str) != Some("1")
            {
                return Err(Error::Identity);
            }
            self.call(
                "event.subscribe",
                json!({"events": ["pet.visibility","pet.menu","bubble.event"]}),
            )
            .await?;
            Ok(())
        }
        .await;
        if result.is_err() {
            self.connection = None;
        }
        result
    }

    async fn call(
        &mut self,
        name: &str,
        payload: Value,
    ) -> Result<(Map<String, Value>, bool), Error> {
        self.sequence = self.sequence.checked_add(1).ok_or(Error::Protocol)?;
        let id = self.sequence;
        let pipe = self.connection.as_mut().ok_or(Error::Exited)?;
        tokio::time::timeout(CALL_TIMEOUT, async {
            ipc::write(
                pipe,
                &json!({"v": 1, "id": id, "kind": "cmd", "name": name, "payload": payload}),
                FRAME_LIMIT,
            )
            .await?;
            let mut visibility = false;
            for _ in 0..32 {
                let reply: Frame = ipc::read(pipe, FRAME_LIMIT).await?;
                if reply.v != 1 {
                    return Err(Error::Protocol);
                }
                match (
                    reply.kind.as_str(),
                    reply.id,
                    reply.name.as_deref(),
                    reply.ok,
                    reply.code.as_deref(),
                ) {
                    ("evt", None, Some("pet.visibility"), None, None)
                        if reply
                            .payload
                            .get("visible")
                            .and_then(Value::as_bool)
                            .is_some() =>
                    {
                        visibility = true
                    }
                    ("evt", None, Some(event @ ("pet.menu" | "bubble.event")), None, None) => {
                        let key = if event == "pet.menu" {
                            "item"
                        } else {
                            "action"
                        };
                        let value = reply
                            .payload
                            .get(key)
                            .and_then(Value::as_str)
                            .ok_or(Error::Protocol)?;
                        let action = match (event, value) {
                            ("pet.menu", "chat") => "chat",
                            ("pet.menu", "settings") => "settings",
                            ("pet.menu", "about") => "about",
                            ("pet.menu", "screenshot") => "region",
                            ("pet.menu", "screen_recognition") => "screen",
                            ("pet.menu", "exit") => "exit",
                            ("pet.menu", "copy_answer") | ("bubble.event", "copy") => "copy",
                            ("pet.menu", "show_answer" | "tray") | ("bubble.event", "show") => {
                                "show"
                            }
                            ("bubble.event", "stop") => "stop",
                            ("bubble.event", "close") => "close",
                            _ => return Err(Error::Protocol),
                        };
                        if self.pending.len() < 32 {
                            self.pending.push(action)
                        }
                    }
                    ("evt", None, Some("pet.error"), None, None) => (),
                    ("ack", Some(expected), Some(actual), Some(true), None)
                        if expected == id && actual == name =>
                    {
                        return Ok((reply.payload, visibility))
                    }
                    ("err", Some(expected), Some("error"), None, Some("rate_limited"))
                        if expected == id && name == "capture.hide" && reply.payload.is_empty() =>
                    {
                        return Err(Error::CaptureBusy);
                    }
                    _ => return Err(Error::Protocol),
                }
            }
            Err(Error::Protocol)
        })
        .await
        .unwrap_or(Err(Error::Timeout))
    }

    async fn perform(&mut self, action: Action, dark: bool) -> Result<Status, Error> {
        let mut event = false;
        match action {
            Action::Toggle => event |= self.call("pet.toggle_visibility", json!({})).await?.1,
            Action::Idle
            | Action::Thinking
            | Action::Responding
            | Action::Listening
            | Action::Error => {
                let state = match action {
                    Action::Thinking => "thinking",
                    Action::Responding => "responding",
                    Action::Listening => "listening",
                    Action::Error => "error",
                    _ => "idle",
                };
                self.call("state.set", json!({"state":state})).await?;
            }
            Action::Dismiss => {
                self.call("bubble.hide", json!({})).await?;
            }
            Action::Theme => {
                self.call(
                    "bubble.theme",
                    json!({"theme":if dark{"dark"}else{"light"}}),
                )
                .await?;
            }
            Action::Answer { text } => {
                if text.trim().is_empty() || text.len() > 60 * 1024 || text.contains('\0') {
                    return Err(Error::BadInput);
                }
                self.call("bubble.show",json!({"theme":if dark{"dark"}else{"light"},"blocks":[{"type":"p","text":text}]})).await?;
            }
            #[cfg(test)]
            Action::Bubble => {
                self.call("state.set", json!({"state":"responding"}))
                    .await?;
                let theme = if dark { "dark" } else { "light" };
                self.call(
                    "bubble.show",
                    json!({"theme":theme,"blocks":[{"type":"p","text":"AskPane · 气泡测试"}]}),
                )
                .await?;
            }
            Action::Start | Action::Status => (),
            Action::Stop => return Err(Error::BadInput),
        }
        let (payload, pending_event) = self.call("pet.query", json!({})).await?;
        let state = payload
            .get("state")
            .and_then(Value::as_str)
            .filter(|s| {
                matches!(
                    *s,
                    "idle" | "thinking" | "listening" | "responding" | "error"
                )
            })
            .map(str::to_owned);
        Ok(Status {
            trusted: true,
            visible: payload.get("visible").and_then(Value::as_bool),
            state,
            visibility_event: event || pending_event,
        })
    }

    async fn shutdown(&mut self) {
        if self.connection.is_some() {
            let _ = self.call("quit", json!({})).await;
        }
        if tokio::time::timeout(CALL_TIMEOUT, self.child.wait())
            .await
            .is_err()
        {
            let _ = self.child.kill().await;
            let _ = self.child.wait().await;
        }
    }
}

fn hex(data: &[u8]) -> String {
    use std::fmt::Write;
    let mut result = String::with_capacity(data.len() * 2);
    for byte in data {
        let _ = write!(result, "{byte:02x}");
    }
    result
}

fn process_sid(process: HANDLE) -> Result<String, Error> {
    let mut token = std::ptr::null_mut();
    if unsafe { OpenProcessToken(process, TOKEN_QUERY, &mut token) } == 0 {
        return Err(Error::Identity);
    }
    let sid = token_sid(token);
    unsafe { CloseHandle(token) };
    sid
}

fn token_sid(token: HANDLE) -> Result<String, Error> {
    let mut size = 0;
    unsafe { GetTokenInformation(token, TokenUser, std::ptr::null_mut(), 0, &mut size) };
    if size < std::mem::size_of::<TOKEN_USER>() as u32 || size > 65536 {
        return Err(Error::Identity);
    }
    // TOKEN_USER and its SID share the returned buffer. Word storage preserves C alignment.
    let mut buffer = vec![0usize; (size as usize).div_ceil(std::mem::size_of::<usize>())];
    if unsafe {
        GetTokenInformation(
            token,
            TokenUser,
            buffer.as_mut_ptr().cast(),
            size,
            &mut size,
        )
    } == 0
    {
        return Err(Error::Identity);
    }
    let user = unsafe { &*buffer.as_ptr().cast::<TOKEN_USER>() };
    let mut text = std::ptr::null_mut();
    if unsafe { ConvertSidToStringSidW(user.User.Sid, &mut text) } == 0 {
        return Err(Error::Identity);
    }
    // Windows produces a terminated SID string. SID syntax and length are bounded.
    let length = (0..256).find(|index| unsafe { *text.add(*index) } == 0);
    let result = length
        .and_then(|len| String::from_utf16(unsafe { std::slice::from_raw_parts(text, len) }).ok());
    unsafe { LocalFree(text.cast()) };
    result.ok_or(Error::Identity)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn existing_pet_v1_owns_pid_connects_reconnects_and_exits() {
        let path =
            std::env::var_os("NAIWA_M1_PET_FIXTURE").expect("set legacy pet path in Windows suite");
        let path = std::fs::canonicalize(path).unwrap();
        let mut session = Session::launch(&path).await.unwrap();
        assert!(
            session
                .perform(Action::Status, false)
                .await
                .unwrap()
                .trusted
        );
        let initial = session
            .perform(Action::Status, false)
            .await
            .unwrap()
            .visible;
        let hidden = session.perform(Action::Toggle, false).await.unwrap();
        assert_eq!(hidden.visible, initial.map(|visible| !visible));
        assert!(hidden.visibility_event);
        let restored = session.perform(Action::Toggle, false).await.unwrap();
        assert_eq!(restored.visible, initial);
        assert_eq!(
            session
                .perform(Action::Bubble, true)
                .await
                .unwrap()
                .state
                .as_deref(),
            Some("responding")
        );
        session.perform(Action::Thinking, false).await.unwrap();
        session
            .perform(
                Action::Answer {
                    text: "合成回答".into(),
                },
                true,
            )
            .await
            .unwrap();
        session.perform(Action::Dismiss, true).await.unwrap();
        session.connection = None;
        session.connect().await.unwrap();
        session.shutdown().await;
        assert!(session.child.try_wait().unwrap().unwrap().success());

        let mut crashed = Session::launch(&path).await.unwrap();
        crashed.child.kill().await.unwrap();
        assert!(crashed.call("ping", json!({})).await.is_err());
        assert!(crashed.child.try_wait().unwrap().is_some());
        let mut relaunched = Session::launch(&path).await.unwrap();
        assert!(
            relaunched
                .perform(Action::Status, false)
                .await
                .unwrap()
                .trusted
        );
        relaunched.shutdown().await;
    }
}
