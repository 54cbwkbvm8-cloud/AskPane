#![cfg_attr(all(not(debug_assertions), not(test)), windows_subsystem = "windows")]

mod ai_sidecar;
#[cfg(windows)]
mod attachments;
mod auth;
#[cfg(windows)]
mod avatar;
#[cfg(windows)]
mod browser;
#[cfg(windows)]
mod capture;
#[cfg(windows)]
mod capture_pixels;
#[cfg(windows)]
mod child_job;
mod cloud_workspace;
mod error;
#[cfg(windows)]
mod file_picker;
mod history;
#[cfg(windows)]
mod hotkeys;
mod ipc;
mod local_computer;
mod local_tools;
mod mcp;
mod memory;
#[cfg(windows)]
mod ocr;
#[cfg(windows)]
mod pet;
#[cfg(windows)]
mod pet_payload;
mod plugins;
mod projects;
mod schedules;
#[cfg(windows)]
mod screen_win32;
mod sidecar;
mod skills;
#[cfg(windows)]
mod startup;
mod ui_preferences;
#[cfg(windows)]
mod voice;
#[cfg(windows)]
mod window;
#[cfg(windows)]
mod window_preferences;

use ai_sidecar::{
    AiService, Chunk, SettingsAction, SettingsData, SettingsError, Start, Status, Terminal,
};
use error::Error;
use tauri::{
    ipc::Channel,
    webview::{NewWindowResponse, WebviewWindowBuilder},
    Manager, State,
};

#[tauri::command]
async fn ai_start(
    service: State<'_, AiService>,
    app: tauri::AppHandle,
    mut request: Start,
    output: Channel<Chunk>,
) -> Result<Terminal, Error> {
    #[cfg(windows)]
    {
        if let Some(grant) = request.image_grant.as_deref() {
            if !request.attachment_ids.is_empty() {
                return Err(Error::BadInput);
            }
            request.picture = Some(app.state::<capture::Capture>().consume(grant)?);
        }
        request.selected = app
            .state::<attachments::AttachmentStore>()
            .take(&request.attachment_ids)?;
    }
    #[cfg(not(windows))]
    if !request.attachment_ids.is_empty() {
        return Err(Error::BadInput);
    }
    let query = request.text.clone();
    let project_id = request.project_id.clone();
    let app_for_memory = app.clone();
    let (memory_block, project_instruction) = tauri::async_runtime::spawn_blocking(move || {
        let mem = memory::recall_for_query(&app_for_memory, &query);
        let pref = auth::preference_instruction(&app_for_memory);
        let proj = project_id
            .as_deref()
            .and_then(|pid| projects::instruction_for(&app_for_memory, pid));
        let combined = match (pref, proj) {
            (Some(p), Some(i)) => Some(format!("{p}\n\n{i}")),
            (Some(p), None) => Some(p),
            (None, Some(i)) => Some(i),
            (None, None) => None,
        };
        (mem, combined)
    })
    .await
    .unwrap_or((None, None));
    request.memory = memory_block;
    request.project_instruction = project_instruction;
    service.start(request, output).await
}

#[tauri::command]
fn ai_cancel(service: State<'_, AiService>, id: u32, session: u32) {
    service.cancel(id, session);
}

#[tauri::command]
async fn ai_status(service: State<'_, AiService>) -> Result<Status, Error> {
    service.status().await
}

#[tauri::command]
async fn ai_save_key(
    service: State<'_, AiService>,
    key: String,
    target: Option<String>,
    provider: Option<String>,
) -> Result<(), Error> {
    service.save_key(key, target, provider).await
}

#[tauri::command]
async fn ai_settings(
    window: tauri::WebviewWindow,
    service: State<'_, AiService>,
    action: SettingsAction,
) -> Result<Option<SettingsData>, SettingsError> {
    if let Some(origin) = action.target() {
        ai_sidecar::confirm_target(&window, origin).await?;
    }
    service.settings(action).await
}

#[allow(clippy::match_like_matches_macro)]
fn trusted_navigation(url: &tauri::Url) -> bool {
    if !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    match (url.scheme(), url.host_str(), url.port()) {
        ("tauri", Some("localhost"), None) | ("http", Some("tauri.localhost"), None) => true,
        ("http", Some("127.0.0.1"), Some(1420)) => cfg!(debug_assertions),
        _ => false,
    }
}

#[cfg(windows)]
#[derive(Default)]
struct Shutdown(std::sync::atomic::AtomicBool);

#[cfg(windows)]
impl Shutdown {
    fn begin(&self) -> bool {
        !self.0.swap(true, std::sync::atomic::Ordering::AcqRel)
    }

    fn started(&self) -> bool {
        self.0.load(std::sync::atomic::Ordering::Acquire)
    }
}

#[cfg(windows)]
fn exit_application(app: &tauri::AppHandle) {
    if !app.state::<Shutdown>().begin() {
        return;
    }
    app.state::<AiService>().shutdown();
    app.state::<local_computer::LocalComputerStore>().shutdown();
    app.state::<cloud_workspace::CloudWorkspaceStore>()
        .shutdown();
    app.state::<schedules::ScheduleStore>().notify_shutdown();
    app.state::<voice::Voice>().shutdown();
    app.state::<capture::Capture>().discard();
    if let Some(selector) = app.get_webview_window("capture") {
        let _ = selector.destroy();
    }
    let app = app.clone();
    if let Some(window) = app.get_webview_window("main") {
        window::remember(&window);
        let _ = window.hide();
    }
    tauri::async_runtime::spawn(async move {
        let service = app.state::<AiService>();
        let _ = tokio::time::timeout(std::time::Duration::from_secs(2), async {
            while !service.idle() {
                tokio::time::sleep(std::time::Duration::from_millis(25)).await;
            }
        })
        .await;
        app.state::<pet::Pet>().stop().await;
        app.state::<auth::AuthStore>().shutdown().await;
        app.state::<browser::Browser>().shutdown().await;
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.destroy();
        }
        app.exit(0);
    });
}

fn main() {
    let builder = tauri::Builder::default()
        .manage(AiService::default())
        .manage(history::History::default())
        .manage(memory::MemoryStore::default())
        .manage(projects::ProjectStore::default())
        .manage(plugins::PluginStore::default())
        .manage(schedules::ScheduleStore::default())
        .manage(skills::SkillStore::default())
        .manage(local_tools::LocalToolsStore::default())
        .manage(mcp::McpStore::default())
        .manage(local_computer::LocalComputerStore::default())
        .manage(cloud_workspace::CloudWorkspaceStore::default())
        .manage(auth::AuthStore::default())
        .manage(ui_preferences::UiPreferences::default());
    #[cfg(windows)]
    let builder = builder
        .manage(Shutdown::default())
        .manage(attachments::AttachmentStore::default())
        .manage(avatar::AvatarStore::default())
        .manage(voice::Voice::default())
        .manage(browser::Browser::default())
        .manage(capture::Capture::default())
        .manage(window::Policies::default())
        .manage(hotkeys::Hotkeys::default())
        .manage(pet::Pet::default())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            window::show(app, true);
        }))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(hotkeys::dispatch)
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            ai_start,
            ai_cancel,
            ai_status,
            ai_save_key,
            ai_settings,
            history::chat_history,
            memory::memory_manage,
            projects::projects_manage,
            plugins::plugins_manage,
            skills::skills_manage,
            schedules::schedules_manage,
            mcp::extensions_manage,
            local_computer::local_computer_run,
            local_computer::local_computer_decide,
            local_computer::local_computer_cancel,
            cloud_workspace::cloud_workspace_manage,
            cloud_workspace::cloud_workspace_run,
            cloud_workspace::cloud_workspace_cancel,
            auth::auth_manage,
            ui_preferences::appearance_preferences,
            avatar::profile_avatar,
            avatar::personal::chat_personalization,
            voice::voice,
            browser::official_browser,
            attachments::attachment_manage,
            startup::login_start,
            window::window_policy,
            window::window_options,
            window::window_opacity,
            window::window_theme_icon,
            hotkeys::shortcut_bindings,
            capture::screenshot_control,
            capture::screenshot_pixels,
            pet::pet_demo
        ]);
    #[cfg(not(windows))]
    let builder = builder.invoke_handler(tauri::generate_handler![
        ai_start,
        ai_cancel,
        ai_status,
        ai_save_key,
        ai_settings,
        history::chat_history,
        memory::memory_manage,
        projects::projects_manage,
        plugins::plugins_manage,
        skills::skills_manage,
        schedules::schedules_manage,
        mcp::extensions_manage,
        local_computer::local_computer_run,
        local_computer::local_computer_decide,
        local_computer::local_computer_cancel,
        cloud_workspace::cloud_workspace_manage,
        cloud_workspace::cloud_workspace_run,
        cloud_workspace::cloud_workspace_cancel,
        auth::auth_manage,
        ui_preferences::appearance_preferences
    ]);

    builder
        .setup(|app| {
            let window = WebviewWindowBuilder::from_config(app, &app.config().app.windows[0])?;
            #[cfg(windows)]
            let window = window.visible(false);
            window
                .on_navigation(trusted_navigation)
                .on_new_window(|_, _| NewWindowResponse::Deny)
                .on_download(|_, _| false)
                .build()?;
            #[cfg(windows)]
            {
                window::setup(app)?;
                schedules::start_scheduler(app.handle().clone());
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    let mut last_ping = std::time::Instant::now();
                    loop {
                        tokio::time::sleep(std::time::Duration::from_millis(250)).await;
                        if handle.state::<Shutdown>().started() {
                            break;
                        }
                        let due = last_ping.elapsed() >= std::time::Duration::from_secs(5);
                        handle.state::<pet::Pet>().keep_alive(&handle, due).await;
                        if due {
                            last_ping = std::time::Instant::now()
                        }
                    }
                });
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Naiwa native shell could not start");
}

#[cfg(test)]
mod tests {
    use super::trusted_navigation;

    #[cfg(windows)]
    #[test]
    fn shutdown_starts_once_even_with_competing_requests() {
        let state = super::Shutdown::default();
        std::thread::scope(|scope| {
            let contenders: Vec<_> = (0..8).map(|_| scope.spawn(|| state.begin())).collect();
            assert_eq!(
                contenders
                    .into_iter()
                    .map(|task| task.join().unwrap())
                    .filter(|started| *started)
                    .count(),
                1
            );
        });
        assert!(state.started());
    }

    #[test]
    fn excludes_external_privileged_and_ambiguous_origins() {
        for url in [
            "https://example.org",
            "http://tauri.localhost.evil.test",
            "http://tauri.localhost:8899",
            "http://a@tauri.localhost",
            "file:///C:/secrets.txt",
            "javascript:alert(1)",
        ] {
            assert!(!trusted_navigation(&url.parse().unwrap()), "{url}");
        }
        assert!(trusted_navigation(
            &"http://tauri.localhost/".parse().unwrap()
        ));
        assert_eq!(
            trusted_navigation(&"http://127.0.0.1:1420/".parse().unwrap()),
            cfg!(debug_assertions)
        );
    }
}
