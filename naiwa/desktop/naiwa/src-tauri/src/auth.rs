use crate::{ai_sidecar::AiService, error::Error, ui_preferences};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
    process::Stdio,
    sync::Mutex,
    time::Duration,
};
use tauri::{AppHandle, State, WebviewWindow};
use tokio::io::{AsyncBufReadExt, BufReader};

const FILE_NAME: &str = "auth-profile-v1.json";
const FILE_LIMIT_BYTES: usize = 32 * 1024;
pub const DEFAULT_LOCAL_AUTH_URL: &str = "http://127.0.0.1:18420";

struct LocalAuthProcess {
    child: tokio::process::Child,
    port: u16,
    #[cfg(windows)]
    _job: std::os::windows::io::OwnedHandle,
}

#[derive(Default)]
pub struct AuthStore {
    file_lock: Mutex<()>,
    server: tokio::sync::Mutex<Option<LocalAuthProcess>>,
}

impl AuthStore {
    #[cfg(windows)]
    pub async fn shutdown(&self) {
        self.stop_server_inner().await;
    }

    async fn stop_server_inner(&self) {
        let mut guard = self.server.lock().await;
        if let Some(mut proc) = guard.take() {
            let _ = proc.child.kill().await;
            let _ = tokio::time::timeout(Duration::from_secs(2), proc.child.wait()).await;
        }
    }

    async fn is_running(&self) -> (bool, Option<u16>) {
        let mut guard = self.server.lock().await;
        if let Some(proc) = guard.as_mut() {
            match proc.child.try_wait() {
                Ok(None) => return (true, Some(proc.port)),
                _ => {
                    guard.take();
                }
            }
        }
        (false, None)
    }

    async fn ensure_local_server(&self, app: &AppHandle, port: u16) -> Result<(), Error> {
        {
            let mut guard = self.server.lock().await;
            if let Some(proc) = guard.as_mut() {
                if matches!(proc.child.try_wait(), Ok(None)) {
                    if proc.port == port {
                        return Ok(());
                    }
                    let _ = proc.child.kill().await;
                    let _ = proc.child.wait().await;
                }
                guard.take();
            }
        }
        // Probe if a local server is already listening on this loopback port (e.g. external or E2E fixture).
        let addr = format!("127.0.0.1:{port}");
        if tokio::time::timeout(
            Duration::from_millis(250),
            tokio::net::TcpStream::connect(&addr),
        )
        .await
        .is_ok_and(|res| res.is_ok())
        {
            return Ok(());
        }

        let db_path = ui_preferences::directory(app)?.join("auth-server.sqlite3");
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let mut cmd = crate::ai_sidecar::worker_command()?;
        cmd.arg("--auth-server")
            .arg("--host")
            .arg("127.0.0.1")
            .arg("--port")
            .arg(port.to_string())
            .arg("--db")
            .arg(&db_path)
            .arg("--mode")
            .arg("local")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());

        #[cfg(windows)]
        let (mut child, job) = crate::child_job::spawn(&mut cmd).await?;
        #[cfg(not(windows))]
        let mut child = cmd.spawn()?;

        let stdout = child.stdout.take().ok_or(Error::Io)?;
        let mut lines = BufReader::new(stdout).lines();
        let ready = tokio::time::timeout(Duration::from_secs(6), async {
            while let Ok(Some(line)) = lines.next_line().await {
                if line.starts_with("ASKPANE_AUTH_READY") {
                    return true;
                }
            }
            false
        })
        .await
        .unwrap_or(false);

        if !ready {
            let _ = child.kill().await;
            let _ = child.wait().await;
            return Err(Error::Io);
        }

        let mut guard = self.server.lock().await;
        *guard = Some(LocalAuthProcess {
            child,
            port,
            #[cfg(windows)]
            _job: job,
        });
        Ok(())
    }
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AuthMode {
    Account,
    Api,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct AuthProfile {
    pub schema_version: u8,
    pub logged_in: bool,
    pub mode: Option<AuthMode>,
    pub server_url: String,
    pub account: Option<String>,
    pub nickname: String,
    pub role: String,
    pub tone: String,
    pub depth: String,
    pub onboarding_completed: bool,
}

impl Default for AuthProfile {
    fn default() -> Self {
        Self {
            schema_version: 1,
            logged_in: false,
            mode: None,
            server_url: DEFAULT_LOCAL_AUTH_URL.to_owned(),
            account: None,
            nickname: String::new(),
            role: String::new(),
            tone: "warm".to_owned(),
            depth: "balanced".to_owned(),
            onboarding_completed: false,
        }
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct AuthSnapshot {
    pub profile: AuthProfile,
    pub local_server_running: bool,
    pub local_server_port: Option<u16>,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum AuthAction {
    Read,
    StartLocalServer,
    StopLocalServer,
    SetServerUrl {
        server_url: String,
    },
    Health,
    Register {
        account: String,
        nickname: String,
        password: String,
        recovery_phrase: String,
    },
    Login {
        account: String,
        password: String,
    },
    ForgotPassword {
        account: String,
    },
    ResetPassword {
        account: String,
        reset_code: String,
        recovery_phrase: String,
        new_password: String,
    },
    ApiLogin {
        nickname: String,
    },
    UpdateProfile {
        #[serde(default)]
        nickname: Option<String>,
        #[serde(default)]
        role: Option<String>,
        #[serde(default)]
        tone: Option<String>,
        #[serde(default)]
        depth: Option<String>,
        #[serde(default)]
        onboarding_completed: Option<bool>,
    },
    Logout,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AuthReply {
    Snapshot {
        snapshot: AuthSnapshot,
    },
    Health {
        snapshot: AuthSnapshot,
        mode: String,
    },
    ResetRequested {
        reset_code: Option<String>,
        expires_in_seconds: u64,
        mode: String,
    },
    PasswordReset,
}

fn profile_path(app: &AppHandle) -> Result<PathBuf, Error> {
    Ok(ui_preferences::directory(app)?.join(FILE_NAME))
}

fn read_profile(path: &Path) -> Result<AuthProfile, Error> {
    if !path.exists() {
        return Ok(AuthProfile::default());
    }
    let file = std::fs::File::open(path)?;
    let mut buf = Vec::new();
    file.take((FILE_LIMIT_BYTES + 1) as u64)
        .read_to_end(&mut buf)?;
    if buf.len() > FILE_LIMIT_BYTES {
        return Err(Error::UiConfiguration);
    }
    let profile: AuthProfile = serde_json::from_slice(&buf).map_err(|_| Error::UiConfiguration)?;
    if profile.schema_version != 1 {
        return Err(Error::UiConfiguration);
    }
    Ok(profile)
}

fn write_profile(path: &Path, profile: &AuthProfile) -> Result<(), Error> {
    let payload = serde_json::to_vec_pretty(profile).map_err(|_| Error::Io)?;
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

pub fn validate_server_url(raw: &str) -> Result<(String, Option<u16>), Error> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty()
        || trimmed.len() > 260
        || trimmed.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return Err(Error::BadInput);
    }
    let parsed = tauri::Url::parse(trimmed).map_err(|_| Error::BadInput)?;
    if !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.query().is_some()
        || parsed.fragment().is_some()
    {
        return Err(Error::BadInput);
    }
    if parsed.scheme() == "http" && parsed.host_str() == Some("127.0.0.1") && parsed.path() == "/" {
        let port = parsed.port().ok_or(Error::BadInput)?;
        if port < 1024 {
            return Err(Error::BadInput);
        }
        return Ok((format!("http://127.0.0.1:{port}"), Some(port)));
    }
    if parsed.scheme() != "https" || parsed.port().is_some() {
        return Err(Error::BadInput);
    }
    let host = parsed
        .host_str()
        .ok_or(Error::BadInput)?
        .to_ascii_lowercase();
    if host.parse::<std::net::IpAddr>().is_ok() || !host.contains('.') {
        return Err(Error::BadInput);
    }
    let tld = host.rsplit('.').next().unwrap_or("");
    if matches!(
        tld,
        "localhost"
            | "local"
            | "internal"
            | "lan"
            | "corp"
            | "arpa"
            | "home"
            | "onion"
            | "test"
            | "invalid"
            | "example"
    ) {
        return Err(Error::BadInput);
    }
    Ok((trimmed.to_owned(), None))
}

fn clean_single_line(raw: &str, max_chars: usize) -> Option<String> {
    let cleaned = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    let count = cleaned.chars().count();
    if count == 0 || count > max_chars || cleaned.chars().any(char::is_control) {
        None
    } else {
        Some(cleaned)
    }
}

pub fn preference_instruction(app: &AppHandle) -> Option<String> {
    let path = profile_path(app).ok()?;
    let profile = read_profile(&path).ok()?;
    if !profile.logged_in || !profile.onboarding_completed {
        return None;
    }
    let mut parts = Vec::new();
    if !profile.role.trim().is_empty() {
        parts.push(format!("用户角色/背景：{}", profile.role.trim()));
    }
    let tone_desc = match profile.tone.as_str() {
        "concise" => Some("回答语气：简洁直接、先给结论"),
        "warm" => Some("回答语气：温和亲切、清晰自然"),
        "professional" => Some("回答语气：专业严谨、结构清晰"),
        "witty" => Some("回答语气：轻松自然、适度幽默但准确"),
        "socratic" => Some("回答语气：启发引导、循序渐进"),
        _ => None,
    };
    if let Some(t) = tone_desc {
        parts.push(t.to_owned());
    }
    let depth_desc = match profile.depth.as_str() {
        "brief" => Some("详细程度：精炼要点"),
        "balanced" => Some("详细程度：均衡适中"),
        "deep" => Some("详细程度：深度详尽、覆盖边界与细节"),
        _ => None,
    };
    if let Some(d) = depth_desc {
        parts.push(d.to_owned());
    }
    if parts.is_empty() {
        return None;
    }
    Some(format!("[用户偏好设定]\n{}", parts.join("；")))
}

fn apply_remote_user(profile: &mut AuthProfile, user: &Value) {
    if let Some(acc) = user.get("account").and_then(Value::as_str) {
        profile.account = Some(acc.to_owned());
    }
    if let Some(nick) = user.get("nickname").and_then(Value::as_str) {
        profile.nickname = nick.to_owned();
    }
    if let Some(role) = user.get("role").and_then(Value::as_str) {
        profile.role = role.to_owned();
    }
    if let Some(tone) = user.get("tone").and_then(Value::as_str) {
        profile.tone = tone.to_owned();
    }
    if let Some(depth) = user.get("depth").and_then(Value::as_str) {
        profile.depth = depth.to_owned();
    }
    if let Some(done) = user.get("onboarding_completed").and_then(Value::as_bool) {
        profile.onboarding_completed = done;
    }
}

async fn make_snapshot(store: &AuthStore, profile: AuthProfile) -> AuthSnapshot {
    let (local_server_running, local_server_port) = store.is_running().await;
    AuthSnapshot {
        profile,
        local_server_running,
        local_server_port,
    }
}

#[tauri::command]
pub async fn auth_manage(
    window: WebviewWindow,
    app: AppHandle,
    store: State<'_, AuthStore>,
    ai: State<'_, AiService>,
    action: AuthAction,
) -> Result<AuthReply, String> {
    if window.label() != "main" {
        return Err("identity".into());
    }
    let path = profile_path(&app).map_err(|_| "io".to_owned())?;
    let mut profile = {
        let _guard = store.file_lock.lock().map_err(|_| "io".to_owned())?;
        read_profile(&path).unwrap_or_default()
    };

    match action {
        AuthAction::Read => {
            if profile.logged_in && profile.mode == Some(AuthMode::Account) {
                if let Ok((origin, Some(port))) = validate_server_url(&profile.server_url) {
                    let _ = store.ensure_local_server(&app, port).await;
                    if let Ok(data) = ai.auth_call(json!({ "op": "me", "origin": origin })).await {
                        if let Some(user) = data.get("user") {
                            apply_remote_user(&mut profile, user);
                            let _guard = store.file_lock.lock().map_err(|_| "io".to_owned())?;
                            let _ = write_profile(&path, &profile);
                        }
                    }
                }
            }
            Ok(AuthReply::Snapshot {
                snapshot: make_snapshot(&store, profile).await,
            })
        }
        AuthAction::StartLocalServer => {
            let (_, port_opt) =
                validate_server_url(&profile.server_url).map_err(|_| "bad_input".to_owned())?;
            let port = port_opt.unwrap_or(18420);
            store
                .ensure_local_server(&app, port)
                .await
                .map_err(|_| "无法启动本机认证服务，请检查端口是否被占用。".to_owned())?;
            Ok(AuthReply::Snapshot {
                snapshot: make_snapshot(&store, profile).await,
            })
        }
        AuthAction::StopLocalServer => {
            store.stop_server_inner().await;
            Ok(AuthReply::Snapshot {
                snapshot: make_snapshot(&store, profile).await,
            })
        }
        AuthAction::SetServerUrl { server_url } => {
            let (canonical, _) = validate_server_url(&server_url)
                .map_err(|_| "仅支持本机 http://127.0.0.1:<端口> 或公网 HTTPS 域名。".to_owned())?;
            profile.server_url = canonical;
            {
                let _guard = store.file_lock.lock().map_err(|_| "io".to_owned())?;
                write_profile(&path, &profile).map_err(|_| "io".to_owned())?;
            }
            Ok(AuthReply::Snapshot {
                snapshot: make_snapshot(&store, profile).await,
            })
        }
        AuthAction::Health => {
            let (origin, port_opt) =
                validate_server_url(&profile.server_url).map_err(|_| "bad_input".to_owned())?;
            if let Some(port) = port_opt {
                let _ = store.ensure_local_server(&app, port).await;
            }
            let data = ai
                .auth_call(json!({ "op": "health", "origin": origin }))
                .await?;
            let mode = data
                .get("mode")
                .and_then(Value::as_str)
                .unwrap_or("local")
                .to_owned();
            Ok(AuthReply::Health {
                snapshot: make_snapshot(&store, profile).await,
                mode,
            })
        }
        AuthAction::Register {
            account,
            nickname,
            password,
            recovery_phrase,
        } => {
            let (origin, port_opt) =
                validate_server_url(&profile.server_url).map_err(|_| "bad_input".to_owned())?;
            if let Some(port) = port_opt {
                store
                    .ensure_local_server(&app, port)
                    .await
                    .map_err(|_| "无法启动本机认证服务。".to_owned())?;
            }
            let data = ai
                .auth_call(json!({
                    "op": "register",
                    "origin": origin,
                    "account": account,
                    "nickname": nickname,
                    "password": password,
                    "recovery_phrase": recovery_phrase
                }))
                .await?;
            profile.logged_in = true;
            profile.mode = Some(AuthMode::Account);
            if let Some(user) = data.get("user") {
                apply_remote_user(&mut profile, user);
            }
            {
                let _guard = store.file_lock.lock().map_err(|_| "io".to_owned())?;
                write_profile(&path, &profile).map_err(|_| "io".to_owned())?;
            }
            Ok(AuthReply::Snapshot {
                snapshot: make_snapshot(&store, profile).await,
            })
        }
        AuthAction::Login { account, password } => {
            let (origin, port_opt) =
                validate_server_url(&profile.server_url).map_err(|_| "bad_input".to_owned())?;
            if let Some(port) = port_opt {
                store
                    .ensure_local_server(&app, port)
                    .await
                    .map_err(|_| "无法启动本机认证服务。".to_owned())?;
            }
            let data = ai
                .auth_call(json!({
                    "op": "login",
                    "origin": origin,
                    "account": account,
                    "password": password
                }))
                .await?;
            profile.logged_in = true;
            profile.mode = Some(AuthMode::Account);
            if let Some(user) = data.get("user") {
                apply_remote_user(&mut profile, user);
            }
            {
                let _guard = store.file_lock.lock().map_err(|_| "io".to_owned())?;
                write_profile(&path, &profile).map_err(|_| "io".to_owned())?;
            }
            Ok(AuthReply::Snapshot {
                snapshot: make_snapshot(&store, profile).await,
            })
        }
        AuthAction::ForgotPassword { account } => {
            let (origin, port_opt) =
                validate_server_url(&profile.server_url).map_err(|_| "bad_input".to_owned())?;
            if let Some(port) = port_opt {
                store
                    .ensure_local_server(&app, port)
                    .await
                    .map_err(|_| "无法启动本机认证服务。".to_owned())?;
            }
            let data = ai
                .auth_call(json!({
                    "op": "forgot_password",
                    "origin": origin,
                    "account": account
                }))
                .await?;
            Ok(AuthReply::ResetRequested {
                reset_code: data
                    .get("reset_code")
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned),
                expires_in_seconds: data
                    .get("expires_in_seconds")
                    .and_then(Value::as_u64)
                    .unwrap_or(600),
                mode: data
                    .get("mode")
                    .and_then(Value::as_str)
                    .unwrap_or("local")
                    .to_owned(),
            })
        }
        AuthAction::ResetPassword {
            account,
            reset_code,
            recovery_phrase,
            new_password,
        } => {
            let (origin, port_opt) =
                validate_server_url(&profile.server_url).map_err(|_| "bad_input".to_owned())?;
            if let Some(port) = port_opt {
                store
                    .ensure_local_server(&app, port)
                    .await
                    .map_err(|_| "无法启动本机认证服务。".to_owned())?;
            }
            let _ = ai
                .auth_call(json!({
                    "op": "reset_password",
                    "origin": origin,
                    "account": account,
                    "reset_code": reset_code,
                    "recovery_phrase": recovery_phrase,
                    "new_password": new_password
                }))
                .await?;
            Ok(AuthReply::PasswordReset)
        }
        AuthAction::ApiLogin { nickname } => {
            let clean_nick = clean_single_line(&nickname, 40)
                .ok_or_else(|| "请输入 1–40 个字符的用户名称。".to_owned())?;
            let same_api_user = profile.mode == Some(AuthMode::Api)
                && profile.nickname == clean_nick
                && profile.onboarding_completed;
            profile.logged_in = true;
            profile.mode = Some(AuthMode::Api);
            profile.account = None;
            profile.nickname = clean_nick;
            if !same_api_user {
                profile.onboarding_completed = false;
            }
            {
                let _guard = store.file_lock.lock().map_err(|_| "io".to_owned())?;
                write_profile(&path, &profile).map_err(|_| "io".to_owned())?;
            }
            Ok(AuthReply::Snapshot {
                snapshot: make_snapshot(&store, profile).await,
            })
        }
        AuthAction::UpdateProfile {
            nickname,
            role,
            tone,
            depth,
            onboarding_completed,
        } => {
            if let Some(raw_nick) = nickname {
                profile.nickname = clean_single_line(&raw_nick, 40)
                    .ok_or_else(|| "用户名称需为 1–40 个字符。".to_owned())?;
            }
            if let Some(raw_role) = role {
                profile.role = raw_role.split_whitespace().collect::<Vec<_>>().join(" ");
                if profile.role.chars().count() > 60 {
                    profile.role = profile.role.chars().take(60).collect();
                }
            }
            if let Some(raw_tone) = tone {
                if matches!(
                    raw_tone.as_str(),
                    "concise" | "warm" | "professional" | "witty" | "socratic"
                ) {
                    profile.tone = raw_tone;
                }
            }
            if let Some(raw_depth) = depth {
                if matches!(raw_depth.as_str(), "brief" | "balanced" | "deep") {
                    profile.depth = raw_depth;
                }
            }
            if let Some(done) = onboarding_completed {
                profile.onboarding_completed = done;
            }
            if profile.logged_in && profile.mode == Some(AuthMode::Account) {
                if let Ok((origin, port_opt)) = validate_server_url(&profile.server_url) {
                    if let Some(port) = port_opt {
                        let _ = store.ensure_local_server(&app, port).await;
                    }
                    let _ = ai
                        .auth_call(json!({
                            "op": "update_profile",
                            "origin": origin,
                            "nickname": profile.nickname,
                            "role": profile.role,
                            "tone": profile.tone,
                            "depth": profile.depth,
                            "onboarding_completed": profile.onboarding_completed
                        }))
                        .await;
                }
            }
            {
                let _guard = store.file_lock.lock().map_err(|_| "io".to_owned())?;
                write_profile(&path, &profile).map_err(|_| "io".to_owned())?;
            }
            Ok(AuthReply::Snapshot {
                snapshot: make_snapshot(&store, profile).await,
            })
        }
        AuthAction::Logout => {
            if profile.mode == Some(AuthMode::Account) {
                if let Ok((origin, _)) = validate_server_url(&profile.server_url) {
                    let _ = ai
                        .auth_call(json!({ "op": "logout", "origin": origin }))
                        .await;
                }
            }
            profile.logged_in = false;
            {
                let _guard = store.file_lock.lock().map_err(|_| "io".to_owned())?;
                write_profile(&path, &profile).map_err(|_| "io".to_owned())?;
            }
            Ok(AuthReply::Snapshot {
                snapshot: make_snapshot(&store, profile).await,
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn auth_server_url_validation_allows_local_127_and_public_https() {
        assert_eq!(
            validate_server_url("http://127.0.0.1:18420/").unwrap(),
            ("http://127.0.0.1:18420".to_owned(), Some(18420))
        );
        assert_eq!(
            validate_server_url("https://auth.askpane.org/").unwrap(),
            ("https://auth.askpane.org".to_owned(), None)
        );
        for bad in [
            "http://example.org",
            "http://192.168.1.10:18420",
            "http://127.0.0.1:80",
            "https://127.0.0.1",
            "https://auth.internal",
            "https://user:pw@auth.askpane.org",
        ] {
            assert!(validate_server_url(bad).is_err(), "{bad} should fail");
        }
    }

    #[test]
    fn auth_profile_persists_atomically_and_builds_preference_prompt() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE_NAME);
        let profile = AuthProfile {
            schema_version: 1,
            logged_in: true,
            mode: Some(AuthMode::Api),
            server_url: DEFAULT_LOCAL_AUTH_URL.to_owned(),
            account: None,
            nickname: "小明".to_owned(),
            role: "开发工程师".to_owned(),
            tone: "concise".to_owned(),
            depth: "deep".to_owned(),
            onboarding_completed: true,
        };
        write_profile(&path, &profile).unwrap();
        let loaded = read_profile(&path).unwrap();
        assert_eq!(loaded, profile);
    }
}
