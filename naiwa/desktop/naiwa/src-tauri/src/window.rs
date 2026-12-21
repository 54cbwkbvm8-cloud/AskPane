use crate::{
    error::Error,
    exit_application, hotkeys,
    window_preferences::{self, Preferences},
    Shutdown,
};
use serde::{Deserialize, Serialize};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    App, AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, State,
    WebviewWindow, WindowEvent,
};

#[derive(Default)]
pub struct Policies {
    preferences: Mutex<Preferences>,
    unreadable: AtomicBool,
    compact: AtomicBool,
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Operation {
    Topmost,
    Passive,
    Compact,
    Activate,
    Shortcut,
    CloseToTray,
    RestorePosition,
}

#[derive(Serialize)]
pub struct Options {
    passive: bool,
    hotkey: bool,
    topmost: bool,
    compact: bool,
    close_to_tray: bool,
    restore_position: bool,
    opacity: u8,
    configuration_error: bool,
}

#[tauri::command]
pub fn window_options(window: WebviewWindow, policies: State<'_, Policies>) -> Options {
    let preferences = get_preferences(&policies);
    Options {
        passive: preferences.passive,
        hotkey: hotkeys::visibility_enabled(window.app_handle()),
        compact: policies.compact.load(Ordering::Relaxed),
        topmost: window.is_always_on_top().unwrap_or(false),
        close_to_tray: preferences.close_to_tray,
        restore_position: preferences.restore_position,
        opacity: preferences.opacity,
        configuration_error: policies.unreadable.load(Ordering::Relaxed),
    }
}

#[tauri::command]
pub fn window_policy(
    window: WebviewWindow,
    operation: Operation,
    enabled: bool,
) -> Result<(), Error> {
    let app = window.app_handle();
    allow_window_mutation(&app.state::<Shutdown>())?;
    match operation {
        Operation::Topmost => {
            change_preferences(&window, |preferences| preferences.topmost = enabled)
        }
        Operation::CloseToTray => {
            change_preferences(&window, |preferences| preferences.close_to_tray = enabled)
        }
        Operation::RestorePosition => change_preferences(&window, |preferences| {
            preferences.restore_position = enabled
        }),
        Operation::Compact => set_compact(&window, enabled),
        Operation::Passive => {
            change_preferences(&window, |preferences| preferences.passive = enabled)
        }
        Operation::Activate => {
            set_passive(&window, false)?;
            window.set_focus().map_err(|_| Error::Io)
        }
        Operation::Shortcut => hotkeys::set_visibility(app, enabled),
    }
}

fn get_preferences(policies: &Policies) -> Preferences {
    policies
        .preferences
        .lock()
        .map_or_else(|_| Preferences::default(), |guard| *guard)
}

fn change_preferences(
    window: &WebviewWindow,
    change: impl FnOnce(&mut Preferences),
) -> Result<(), Error> {
    let policies = window.state::<Policies>();
    if policies.unreadable.load(Ordering::Relaxed) {
        return Err(Error::UiConfiguration);
    }
    let mut old = policies.preferences.lock().map_err(|_| Error::Io)?;
    let mut next = *old;
    change(&mut next);
    sync_native(window, *old, next)?;
    if let Err(error) = window_preferences::store(window.app_handle(), next) {
        let _ = sync_native(window, next, *old);
        return Err(error);
    }
    *old = next;
    drop(old);
    let _ = window.emit("naiwa-window-opacity", next.opacity);
    Ok(())
}

fn sync_native(window: &WebviewWindow, old: Preferences, new: Preferences) -> Result<(), Error> {
    if old.topmost != new.topmost {
        window
            .set_always_on_top(new.topmost)
            .map_err(|_| Error::Io)?;
    }
    if old.passive != new.passive {
        set_passive(window, new.passive)?;
    }
    Ok(())
}

#[tauri::command]
pub fn window_opacity(window: WebviewWindow, percent: u8) -> Result<(), Error> {
    allow_window_mutation(&window.state::<Shutdown>())?;
    if !(20..=100).contains(&percent) {
        return Err(Error::BadInput);
    }
    change_preferences(&window, |preferences| preferences.opacity = percent)
}

fn allow_window_mutation(shutdown: &Shutdown) -> Result<(), Error> {
    if shutdown.started() {
        Err(Error::Cancelled)
    } else {
        Ok(())
    }
}

fn set_passive(window: &WebviewWindow, passive: bool) -> Result<(), Error> {
    // Let the window runtime own both focusability and visibility. Native
    // ShowWindow calls would leave Tao's VISIBLE flag stale until a style change.
    window.set_focusable(!passive).map_err(|_| Error::Io)
}

pub fn show(app: &AppHandle, explicit: bool) {
    if allow_window_mutation(&app.state::<Shutdown>()).is_err()
        || app.state::<crate::capture::Capture>().active()
    {
        return;
    }
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let passive = !explicit && get_preferences(&app.state::<Policies>()).passive;
    if set_passive(&window, passive).is_err() {
        return;
    }
    let _ = window.unminimize();
    let _ = window.show();
    if !passive {
        let _ = window.set_focus();
    }
}

fn set_compact(window: &WebviewWindow, enabled: bool) -> Result<(), Error> {
    if window.is_maximized().map_err(|_| Error::Io)? {
        window.unmaximize().map_err(|_| Error::Io)?;
    }
    let (width, height) = if enabled { (480., 475.) } else { (1000., 700.) };
    resize(window, width, height).map_err(|_| Error::Io)?;
    window
        .state::<Policies>()
        .compact
        .store(enabled, Ordering::Relaxed);
    Ok(())
}

pub fn toggle_compact(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = set_compact(
            &window,
            !window.state::<Policies>().compact.load(Ordering::Relaxed),
        );
    }
}

pub fn toggle_visibility(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        if window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(false) {
            let _ = window.hide();
        } else {
            show(app, false);
        }
    }
}

pub fn setup(app: &App) -> Result<(), Box<dyn std::error::Error>> {
    let window = app
        .get_webview_window("main")
        .ok_or("missing main window")?;
    let policies = app.state::<Policies>();
    let preferences = match window_preferences::load(app.handle()) {
        Ok(value) => value,
        Err(_) => {
            policies.unreadable.store(true, Ordering::Relaxed);
            Preferences::default()
        }
    };
    *policies
        .preferences
        .lock()
        .map_err(|_| "window preferences unavailable")? = preferences;
    window.set_always_on_top(preferences.topmost)?;
    if preferences.restore_position {
        restore(&window)?;
    }
    let copied = window.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            if allow_window_mutation(&copied.state::<Shutdown>()).is_ok() {
                if get_preferences(&copied.state::<Policies>()).close_to_tray {
                    remember(&copied);
                    let _ = copied.hide();
                } else {
                    exit_application(copied.app_handle());
                }
            }
        }
    });
    let show_item = MenuItem::with_id(app, "show", "显示窗口", true, None::<&str>)?;
    let hide_item = MenuItem::with_id(app, "hide", "隐藏窗口", true, None::<&str>)?;
    let pet_item = MenuItem::with_id(
        app,
        "pet",
        "显示或隐藏桌宠",
        cfg!(feature = "private-pet"),
        None::<&str>,
    )?;
    let quiz_item = MenuItem::with_id(app, "quiz", "搜题模式", true, None::<&str>)?;
    let assistant_item = MenuItem::with_id(app, "assistant", "通用助手模式", true, None::<&str>)?;
    let settings_item = MenuItem::with_id(app, "settings", "设置", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "退出 AskPane", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &show_item,
            &hide_item,
            &pet_item,
            &quiz_item,
            &assistant_item,
            &settings_item,
            &quit_item,
        ],
    )?;
    let icon = app
        .default_window_icon()
        .cloned()
        .ok_or("missing application icon")?;
    TrayIconBuilder::with_id("m1-tray")
        .icon(icon)
        .tooltip("AskPane")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show(app, true),
            "hide" if allow_window_mutation(&app.state::<Shutdown>()).is_ok() => {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                }
            }
            "pet" => hotkeys::run_action(app, hotkeys::Action::Pet),
            "quiz" => hotkeys::run_action(app, hotkeys::Action::Quiz),
            "assistant" => hotkeys::run_action(app, hotkeys::Action::Assistant),
            "settings" if allow_window_mutation(&app.state::<Shutdown>()).is_ok() => {
                show(app, true);
                let _ = app.emit_to("main", "naiwa-shortcut", "settings");
            }
            "quit" => exit_application(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if matches!(
                event,
                tauri::tray::TrayIconEvent::Click {
                    button: tauri::tray::MouseButton::Left,
                    button_state: tauri::tray::MouseButtonState::Up,
                    ..
                }
            ) {
                show(tray.app_handle(), true);
            }
        })
        .build(app)?;
    // Startup remains usable if Windows reports a shortcut conflict. Settings can retry explicitly.
    hotkeys::boot(app.handle());
    window.show()?;
    Ok(())
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Position {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

fn position_path(window: &WebviewWindow) -> Option<std::path::PathBuf> {
    let root = std::path::PathBuf::from(std::env::var_os("LOCALAPPDATA")?);
    root.is_absolute().then(|| {
        root.join(&window.config().identifier)
            .join("m1-window.json")
    })
}

pub fn remember(window: &WebviewWindow) {
    if !get_preferences(&window.state::<Policies>()).restore_position {
        return;
    }
    if window.is_maximized().unwrap_or(true) || window.is_minimized().unwrap_or(true) {
        return;
    }
    let (Some(path), Ok(position), Ok(size)) = (
        position_path(window),
        window.outer_position(),
        window.inner_size(),
    ) else {
        return;
    };
    let saved = Position {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
    };
    let Ok(data) = serde_json::to_vec(&saved) else {
        return;
    };
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent).and_then(|()| std::fs::write(path, data));
    }
}

fn restore(window: &WebviewWindow) -> tauri::Result<()> {
    let saved: Option<Position> = position_path(window).and_then(|path| {
        let file = std::fs::File::open(path).ok()?;
        if file.metadata().ok()?.len() > 1024 {
            return None;
        }
        serde_json::from_reader(file).ok()
    });
    if let Some(saved) = saved {
        let monitor = window.monitor_from_point(f64::from(saved.x), f64::from(saved.y))?;
        if let Some(monitor) = monitor {
            let area = monitor.work_area();
            let minimum = LogicalSize::new(460.0, 400.0).to_physical::<u32>(monitor.scale_factor());
            let width = saved
                .width
                .clamp(minimum.width.min(area.size.width), area.size.width);
            let height = saved
                .height
                .clamp(minimum.height.min(area.size.height), area.size.height);
            let x = saved.x.clamp(
                area.position.x,
                area.position
                    .x
                    .saturating_add((area.size.width - width) as i32),
            );
            let y = saved.y.clamp(
                area.position.y,
                area.position
                    .y
                    .saturating_add((area.size.height - height) as i32),
            );
            window.set_size(PhysicalSize::new(width, height))?;
            return window.set_position(PhysicalPosition::new(x, y));
        }
    }
    resize(window, 1000.0, 700.0)
}

fn resize(window: &WebviewWindow, width: f64, height: f64) -> tauri::Result<()> {
    if let Some(monitor) = window.current_monitor()?.or(window.primary_monitor()?) {
        let area = monitor.work_area();
        let margin = (12.0 * monitor.scale_factor()) as u32;
        let desired = LogicalSize::new(width, height).to_physical::<u32>(monitor.scale_factor());
        let width = desired
            .width
            .min(area.size.width.saturating_sub(margin * 2));
        let height = desired
            .height
            .min(area.size.height.saturating_sub(margin * 2));
        window.set_size(PhysicalSize::new(width, height))?;
        return window.set_position(PhysicalPosition::new(
            area.position.x + ((area.size.width - width) / 2) as i32,
            area.position.y + ((area.size.height - height) / 2) as i32,
        ));
    }
    window.set_size(LogicalSize::new(width, height))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn window_mutations_are_rejected_after_shutdown_begins() {
        let shutdown = Shutdown::default();
        assert!(allow_window_mutation(&shutdown).is_ok());
        assert!(shutdown.begin());
        assert!(matches!(
            allow_window_mutation(&shutdown),
            Err(Error::Cancelled)
        ));
    }
}
