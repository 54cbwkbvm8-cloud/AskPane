fn main() {
    let commands = &[
        "ai_start",
        "ai_cancel",
        "ai_status",
        "ai_save_key",
        "ai_settings",
        "chat_history",
        "memory_manage",
        "projects_manage",
        "plugins_manage",
        "skills_manage",
        "schedules_manage",
        "extensions_manage",
        "local_computer_run",
        "local_computer_decide",
        "local_computer_cancel",
        "cloud_workspace_manage",
        "cloud_workspace_run",
        "cloud_workspace_cancel",
        "auth_manage",
        "appearance_preferences",
        "profile_avatar",
        "chat_personalization",
        "voice",
        "official_browser",
        "attachment_manage",
        "login_start",
        "window_policy",
        "window_options",
        "window_opacity",
        "window_theme_icon",
        "shortcut_bindings",
        "screenshot_control",
        "screenshot_pixels",
        "pet_demo",
    ];
    let manifest = tauri_build::AppManifest::new().commands(commands);
    let mut attributes = tauri_build::Attributes::new().app_manifest(manifest);
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        attributes = attributes
            .windows_attributes(tauri_build::WindowsAttributes::new().window_icon_path("app.ico"));
    }
    tauri_build::try_build(attributes)
        .expect("Naiwa application permission or resource configuration failed");
}
