use crate::{error::Error, ui_preferences, window, Shutdown};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    io::{Read, Write},
    path::Path,
    sync::Mutex,
};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    Visibility,
    Assistant,
    Quiz,
    Pet,
    Region,
    Screen,
    Compact,
}

type Bindings = BTreeMap<Action, String>;
type Registered = BTreeMap<String, Action>;

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Stored {
    version: u8,
    bindings: Bindings,
}

fn defaults() -> Bindings {
    [
        (Action::Visibility, "Ctrl+Alt+F10"),
        (Action::Assistant, "Ctrl+Alt+Space"),
        (Action::Quiz, "Ctrl+Alt+Q"),
        (Action::Pet, "Ctrl+Alt+B"),
        (Action::Region, "Ctrl+Alt+A"),
        (Action::Screen, "Ctrl+Alt+S"),
    ]
    .map(|(action, chord)| (action, chord.into()))
    .into_iter()
    .collect()
}

fn canonical(input: &str) -> Result<String, Problem> {
    if input.len() > 36 || !input.is_ascii() {
        return Err(Problem::Invalid);
    }
    let mut parts = input.split('+').map(str::trim);
    let key = parts
        .next_back()
        .ok_or(Problem::Invalid)?
        .to_ascii_uppercase();
    let mut modifiers = BTreeSet::new();
    let order = ["Ctrl", "Alt", "Shift", "Super"];
    for part in parts {
        let part = if part.eq_ignore_ascii_case("win") {
            "Super"
        } else {
            part
        };
        let modifier = order
            .iter()
            .find(|name| name.eq_ignore_ascii_case(part))
            .ok_or(Problem::Invalid)?;
        if !modifiers.insert(*modifier) {
            return Err(Problem::Invalid);
        }
    }
    if !modifiers
        .iter()
        .any(|key| matches!(*key, "Ctrl" | "Alt" | "Super"))
    {
        return Err(Problem::Invalid);
    }
    let key = match key.as_str() {
        "SPACE" => "Space".to_owned(),
        key if key.len() == 1 && key.bytes().all(|byte| byte.is_ascii_alphanumeric()) => key.into(),
        key if (1..=24).any(|number| key == format!("F{number}")) => key.into(),
        _ => return Err(Problem::Invalid),
    };
    let chord = order
        .into_iter()
        .filter(|name| modifiers.contains(name))
        .chain(std::iter::once(key.as_str()))
        .collect::<Vec<_>>()
        .join("+");
    chord.parse::<Shortcut>().map_err(|_| Problem::Invalid)?;
    Ok(chord)
}

fn normalize(bindings: Bindings) -> Result<(Bindings, Registered), Problem> {
    let mut configured = Bindings::new();
    let mut keys = Registered::new();
    for (action, chord) in bindings {
        let chord = canonical(&chord)?;
        if action == Action::Pet && !cfg!(any(test, feature = "private-pet")) {
            configured.insert(action, chord);
            continue;
        }
        if keys.insert(chord.clone(), action).is_some() {
            return Err(Problem::Duplicate);
        }
        configured.insert(action, chord);
    }
    Ok((configured, keys))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum Problem {
    Invalid,
    Duplicate,
    Conflict,
    Storage,
    Rollback,
    Stale,
}

#[derive(Serialize)]
pub struct Snapshot {
    revision: u64,
    configured: Bindings,
    effective: Registered,
    problem: Option<Problem>,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Operation {
    Read,
    Replace { revision: u64, bindings: Bindings },
    Reset { revision: u64 },
}

struct State {
    revision: u64,
    configured: Bindings,
    active: Registered,
    problem: Option<Problem>,
}

impl Default for State {
    fn default() -> Self {
        Self {
            revision: 0,
            configured: defaults(),
            active: Registered::new(),
            problem: None,
        }
    }
}

#[derive(Default)]
pub struct Hotkeys(Mutex<State>);

impl State {
    fn snapshot(&self, problem: Option<Problem>) -> Snapshot {
        Snapshot {
            revision: self.revision,
            configured: self.configured.clone(),
            effective: self.active.clone(),
            problem: problem.or(self.problem),
        }
    }

    fn replace(
        &mut self,
        proposed: Bindings,
        mut register: impl FnMut(&str) -> bool,
        mut unregister: impl FnMut(&str) -> bool,
        persist: impl FnOnce(&Bindings) -> bool,
    ) -> Result<(), Problem> {
        let (proposed, target) = normalize(proposed)?;
        let previous = self.active.clone();
        let mut added = Vec::new();
        let mut removed = Vec::new();
        let result = (|| {
            for (chord, action) in &target {
                if !previous.contains_key(chord) {
                    if !register(chord) {
                        return Err(Problem::Conflict);
                    }
                    self.active.insert(chord.clone(), *action);
                    added.push(chord.as_str());
                }
            }
            for chord in previous.keys().filter(|chord| !target.contains_key(*chord)) {
                if !unregister(chord) {
                    return Err(Problem::Conflict);
                }
                self.active.remove(chord);
                removed.push(chord.as_str());
            }
            if !persist(&proposed) {
                return Err(Problem::Storage);
            }
            Ok(())
        })();

        if let Err(problem) = result {
            let mut rollback = true;
            for chord in removed {
                if register(chord) {
                    self.active.insert(chord.into(), previous[chord]);
                } else {
                    rollback = false;
                }
            }
            for chord in added.into_iter().rev() {
                if unregister(chord) {
                    self.active.remove(chord);
                } else {
                    rollback = false;
                }
            }
            if !rollback {
                self.revision += 1;
                self.problem = Some(Problem::Rollback);
                return Err(Problem::Rollback);
            }
            return Err(problem);
        }
        self.configured = proposed;
        self.active = target;
        self.revision += 1;
        self.problem = None;
        Ok(())
    }
}

fn read(path: &Path) -> Result<Bindings, Error> {
    let mut bytes = Vec::new();
    match std::fs::File::open(path) {
        Ok(file) => file.take(2049).read_to_end(&mut bytes)?,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(defaults()),
        Err(error) => return Err(error.into()),
    };
    let data: Stored = serde_json::from_slice(&bytes).map_err(|_| Error::UiConfiguration)?;
    if data.version != 1 || bytes.len() > 2048 {
        return Err(Error::UiConfiguration);
    }
    normalize(data.bindings)
        .map(|(keys, _)| keys)
        .map_err(|_| Error::UiConfiguration)
}

fn write(path: &Path, bindings: &Bindings) -> Result<(), Error> {
    let folder = path.parent().ok_or(Error::Io)?;
    std::fs::create_dir_all(folder)?;
    let mut file = tempfile::NamedTempFile::new_in(folder)?;
    let data = Stored {
        version: 1,
        bindings: bindings.clone(),
    };
    serde_json::to_writer(&mut file, &data).map_err(|_| Error::Io)?;
    file.flush()?;
    file.as_file().sync_all()?;
    file.persist(path).map_err(|_| Error::Io)?;
    Ok(())
}

fn register(app: &AppHandle, chord: &str) -> bool {
    app.global_shortcut().register(chord).is_ok()
}

fn unregister(app: &AppHandle, chord: &str) -> bool {
    app.global_shortcut().unregister(chord).is_ok()
}

fn path(app: &AppHandle) -> Result<std::path::PathBuf, Error> {
    Ok(ui_preferences::directory(app)?.join("shortcuts-v1.json"))
}

pub fn boot(app: &AppHandle) {
    let hotkeys = app.state::<Hotkeys>();
    let Ok(mut state) = hotkeys.0.lock() else {
        return;
    };
    // Preserve an unreadable configuration. Its explicit reset may replace it.
    match path(app).and_then(|path| read(&path)) {
        Ok(configured) => state.configured = configured,
        Err(_) => state.problem = Some(Problem::Storage),
    }
    for (action, chord) in state.configured.clone() {
        if action == Action::Pet && !cfg!(feature = "private-pet") {
            continue;
        }
        if register(app, &chord) {
            state.active.insert(chord, action);
        } else if state.problem.is_none() {
            state.problem = Some(Problem::Conflict);
        }
    }
}

pub fn visibility_enabled(app: &AppHandle) -> bool {
    app.state::<Hotkeys>().0.try_lock().is_ok_and(|state| {
        state
            .active
            .values()
            .any(|action| *action == Action::Visibility)
    })
}

pub fn set_visibility(app: &AppHandle, enabled: bool) -> Result<(), Error> {
    let hotkeys = app.state::<Hotkeys>();
    let mut state = hotkeys.0.try_lock().map_err(|_| Error::Busy)?;
    let stored = path(app)?;
    let mut target = state.configured.clone();
    if enabled {
        target
            .entry(Action::Visibility)
            .or_insert_with(|| "Ctrl+Alt+F10".into());
    } else {
        target.remove(&Action::Visibility);
    }
    state
        .replace(
            target,
            |key| register(app, key),
            |key| unregister(app, key),
            |keys| write(&stored, keys).is_ok(),
        )
        .map_err(|problem| match problem {
            Problem::Duplicate | Problem::Conflict => Error::Busy,
            _ => Error::Io,
        })
}

#[tauri::command]
pub async fn shortcut_bindings(
    window: WebviewWindow,
    operation: Operation,
) -> Result<Snapshot, Error> {
    if window.label() != "main" {
        return Err(Error::Identity);
    }
    let app = window.app_handle().clone();
    tauri::async_runtime::spawn_blocking(move || {
        if app.state::<Shutdown>().started() {
            return Err(Error::Cancelled);
        }
        let hotkeys = app.state::<Hotkeys>();
        let mut state = hotkeys.0.lock().map_err(|_| Error::Io)?;
        let (revision, proposed) = match operation {
            Operation::Read => return Ok(state.snapshot(None)),
            Operation::Replace { revision, bindings } => (revision, bindings),
            Operation::Reset { revision } => (revision, defaults()),
        };
        if revision != state.revision {
            return Ok(state.snapshot(Some(Problem::Stale)));
        }
        let stored = path(&app)?;
        let failure = state
            .replace(
                proposed,
                |key| register(&app, key),
                |key| unregister(&app, key),
                |keys| write(&stored, keys).is_ok(),
            )
            .err();
        Ok(state.snapshot(failure))
    })
    .await
    .map_err(|_| Error::Io)?
}

pub fn dispatch(app: &AppHandle, shortcut: &Shortcut, event: ShortcutEvent) {
    if event.state() != ShortcutState::Pressed || app.state::<Shutdown>().started() {
        return;
    }
    let action = app.state::<Hotkeys>().0.try_lock().ok().and_then(|state| {
        state.active.iter().find_map(|(key, action)| {
            (key.parse::<Shortcut>().ok()?.id() == shortcut.id()).then_some(*action)
        })
    });
    if let Some(action) = action {
        run_action(app, action);
    }
}

pub fn run_action(app: &AppHandle, action: Action) {
    if app.state::<Shutdown>().started() || app.state::<crate::capture::Capture>().active() {
        return;
    }
    match action {
        Action::Visibility => window::toggle_visibility(app),
        Action::Compact => window::toggle_compact(app),
        Action::Pet => {
            let handle = app.clone();
            tauri::async_runtime::spawn(async move {
                let pet = handle.state::<crate::pet::Pet>();
                let result = pet.toggle().await;
                let result = if matches!(result, Err(Error::Exited)) {
                    crate::pet::pet_demo(
                        pet,
                        handle.state::<Shutdown>(),
                        crate::pet::Action::Start,
                        false,
                    )
                    .await
                    .map(|_| ())
                } else {
                    result
                };
                match result {
                    Ok(()) => {
                        let _ = handle.emit("naiwa-pet-state-changed", ());
                    }
                    Err(error) => {
                        let _ = handle.emit_to("main", "naiwa-system-error", error);
                    }
                }
            });
        }
        _ => {
            if matches!(action, Action::Region | Action::Screen) {
                app.state::<crate::capture::Capture>().remember_target();
                window::show(app, true);
            } else {
                window::show(app, false);
            }
            let _ = app.emit_to("main", "naiwa-shortcut", action);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    #[test]
    fn preserves_legacy_keys_and_rejects_collision_after_canonicalization() {
        assert!(normalize(defaults()).is_ok());
        assert_eq!(canonical("ALT + ctrl + F10"), Ok("Ctrl+Alt+F10".into()));
        assert_eq!(canonical("win+f1"), Ok("Super+F1".into()));
        assert_eq!(canonical("Shift+A"), Err(Problem::Invalid));
        assert_eq!(canonical("Ctrl+Alt+F01"), Err(Problem::Invalid));
        assert_eq!(canonical("Ctrl+Ctrl+A"), Err(Problem::Invalid));
        let duplicate = [
            (Action::Quiz, "Alt+Ctrl+A".into()),
            (Action::Region, "Ctrl+Alt+a".into()),
        ]
        .into_iter()
        .collect();
        assert_eq!(normalize(duplicate), Err(Problem::Duplicate));
    }

    #[test]
    fn external_conflict_rolls_back_every_staged_key_without_touching_old_ones() {
        let mut state = State::default();
        state.active.insert("Ctrl+Alt+Q".into(), Action::Quiz);
        let original = state.active.clone();
        let os = RefCell::new(BTreeSet::from([
            "Ctrl+Alt+Q".to_owned(),
            "Ctrl+Alt+Z".to_owned(),
        ]));
        let target = [
            (Action::Quiz, "Ctrl+Alt+Z".into()),
            (Action::Assistant, "Ctrl+Alt+X".into()),
        ]
        .into_iter()
        .collect();
        let result = state.replace(
            target,
            |key| os.borrow_mut().insert(key.into()),
            |key| os.borrow_mut().remove(key),
            |_| panic!("must not save a partial registration"),
        );
        assert_eq!(result, Err(Problem::Conflict));
        assert_eq!(state.active, original);
        assert_eq!(
            os.into_inner(),
            BTreeSet::from(["Ctrl+Alt+Q".into(), "Ctrl+Alt+Z".into()])
        );
    }

    #[test]
    fn save_failure_restores_old_bindings_and_a_failed_rollback_updates_effective_state() {
        let mut state = State::default();
        state.active.insert("Ctrl+Alt+Q".into(), Action::Quiz);
        let target: Bindings = [(Action::Quiz, "Ctrl+Alt+X".into())].into_iter().collect();
        assert_eq!(
            state.replace(target.clone(), |_| true, |_| true, |_| false),
            Err(Problem::Storage)
        );
        assert_eq!(state.active["Ctrl+Alt+Q"], Action::Quiz);
        assert_eq!(
            state.replace(target, |key| key != "Ctrl+Alt+Q", |_| true, |_| false),
            Err(Problem::Rollback)
        );
        assert!(state.snapshot(None).effective.is_empty());
        assert_eq!(state.configured, defaults());
    }

    #[test]
    fn swapping_actions_keeps_registered_chords_and_replaces_the_dispatch_mapping() {
        let mut state = State::default();
        state.active.insert("Ctrl+Alt+Q".into(), Action::Quiz);
        state.active.insert("Ctrl+Alt+B".into(), Action::Pet);
        let target = [
            (Action::Quiz, "Ctrl+Alt+B".into()),
            (Action::Pet, "Ctrl+Alt+Q".into()),
        ]
        .into_iter()
        .collect();
        assert_eq!(
            state.replace(
                target,
                |_| panic!("duplicate register"),
                |_| panic!("unexpected remove"),
                |_| true
            ),
            Ok(())
        );
        assert_eq!(state.active["Ctrl+Alt+Q"], Action::Pet);
        assert_eq!(state.active["Ctrl+Alt+B"], Action::Quiz);
    }
}
