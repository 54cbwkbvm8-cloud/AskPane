use crate::{
    ai_sidecar::{AiService, CloudArtifactInfo, CloudHealthInfo, CloudTaskResult},
    error::Error,
    projects, ui_preferences,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{ipc::Channel, AppHandle, Manager, State, WebviewWindow};
use tokio::sync::watch;

const FILE_NAME: &str = "cloud-workspace-v1.json";
const FILE_LIMIT_BYTES: usize = 64 * 1024;
const MAX_AGENT_STEPS: usize = 6;

#[derive(Default)]
pub struct CloudWorkspaceStore {
    lock: Mutex<()>,
    active_cancel: Mutex<Option<watch::Sender<bool>>>,
}

impl CloudWorkspaceStore {
    #[cfg(windows)]
    pub fn shutdown(&self) {
        self.cancel_active();
    }

    pub fn cancel_active(&self) {
        if let Ok(mut guard) = self.active_cancel.lock() {
            if let Some(tx) = guard.take() {
                let _ = tx.send(true);
            }
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct CloudConfig {
    pub schema_version: u8,
    pub endpoint: String,
    pub timeout_seconds: u16,
    #[serde(default)]
    pub last_health: Option<CloudHealthInfo>,
}

impl Default for CloudConfig {
    fn default() -> Self {
        Self {
            schema_version: 1,
            endpoint: String::new(),
            timeout_seconds: 30,
            last_health: None,
        }
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct CloudSnapshot {
    pub config: CloudConfig,
    pub token_configured: bool,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum CloudAction {
    Read,
    SaveConfig {
        endpoint: String,
        timeout_seconds: u16,
    },
    SaveToken {
        token: String,
    },
    DeleteToken,
    TestHealth,
    DownloadArtifact {
        session_id: String,
        artifact_name: String,
    },
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum CloudReply {
    Snapshot {
        snapshot: CloudSnapshot,
    },
    Health {
        snapshot: CloudSnapshot,
        health: CloudHealthInfo,
    },
    Downloaded {
        path: String,
        size_bytes: u64,
    },
}

#[derive(Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum CloudRunRequest {
    Command {
        #[serde(default)]
        session_id: Option<String>,
        command: String,
        #[serde(default)]
        args: Vec<String>,
        #[serde(default)]
        file_name: Option<String>,
        #[serde(default)]
        file_content: Option<String>,
    },
    Agent {
        prompt: String,
        #[serde(default)]
        session_id: Option<String>,
        #[serde(default)]
        history: Vec<crate::ai_sidecar::Message>,
        #[serde(default)]
        project_id: Option<String>,
        #[serde(default)]
        permission: crate::local_computer::AgentPermission,
    },
}

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum CloudEvent {
    Log {
        stream: String,
        text: String,
    },
    TaskFinished {
        result: CloudTaskResult,
    },
    TextDelta {
        text: String,
    },
    Completed {
        final_text: String,
        session_id: Option<String>,
        artifacts: Vec<CloudArtifactInfo>,
    },
    Failed {
        code: String,
        message: String,
    },
    Cancelled,
}

fn config_path(app: &AppHandle) -> Result<PathBuf, Error> {
    Ok(ui_preferences::directory(app)?.join(FILE_NAME))
}

fn read_config(path: &Path) -> Result<CloudConfig, Error> {
    if !path.exists() {
        return Ok(CloudConfig::default());
    }
    let file = std::fs::File::open(path)?;
    let mut buf = Vec::new();
    file.take((FILE_LIMIT_BYTES + 1) as u64)
        .read_to_end(&mut buf)?;
    if buf.len() > FILE_LIMIT_BYTES {
        return Err(Error::UiConfiguration);
    }
    let cfg: CloudConfig = serde_json::from_slice(&buf).map_err(|_| Error::UiConfiguration)?;
    if cfg.schema_version != 1 {
        return Err(Error::UiConfiguration);
    }
    Ok(cfg)
}

fn write_config(path: &Path, cfg: &CloudConfig) -> Result<(), Error> {
    let payload = serde_json::to_vec_pretty(cfg).map_err(|_| Error::Io)?;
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

pub fn validate_cloud_endpoint(raw: &str, allow_fixture_loopback: bool) -> Result<String, Error> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    if trimmed.len() > 260 || trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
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
    if allow_fixture_loopback
        && parsed.scheme() == "http"
        && parsed.host_str() == Some("127.0.0.1")
        && parsed.port().is_some()
        && parsed.path() == "/"
    {
        return Ok(trimmed.to_owned());
    }
    if parsed.scheme() != "https" || parsed.port().is_some() {
        return Err(Error::BadInput);
    }
    let host = parsed
        .host_str()
        .ok_or(Error::BadInput)?
        .to_ascii_lowercase();
    if host.parse::<std::net::IpAddr>().is_ok() {
        return Err(Error::BadInput);
    }
    let tld = host.rsplit('.').next().unwrap_or("");
    if !host.contains('.')
        || matches!(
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
        )
    {
        return Err(Error::BadInput);
    }
    Ok(trimmed.to_owned())
}

fn fixture_loopback_allowed() -> bool {
    std::env::var("NAIWA_M4_FIXTURE").as_deref() == Ok("1")
}

async fn load_snapshot(
    app: &AppHandle,
    store: &CloudWorkspaceStore,
    ai: &AiService,
) -> Result<CloudSnapshot, Error> {
    let cfg = {
        let _guard = store.lock.lock().map_err(|_| Error::Io)?;
        read_config(&config_path(app)?)?
    };
    let token_configured = if cfg.endpoint.is_empty() {
        false
    } else {
        ai.cloud_token_status(cfg.endpoint.clone())
            .await
            .unwrap_or(false)
    };
    Ok(CloudSnapshot {
        config: cfg,
        token_configured,
    })
}

fn sanitize_artifact_basename(raw: &str) -> Result<String, Error> {
    let name = Path::new(raw)
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or(Error::BadInput)?;
    if name.is_empty()
        || name.len() > 128
        || name.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|'])
        || name.chars().any(char::is_control)
    {
        return Err(Error::BadInput);
    }
    Ok(name.to_owned())
}

#[tauri::command]
pub async fn cloud_workspace_manage(
    window: WebviewWindow,
    app: AppHandle,
    store: State<'_, CloudWorkspaceStore>,
    ai: State<'_, AiService>,
    action: CloudAction,
) -> Result<CloudReply, Error> {
    if window.label() != "main" {
        return Err(Error::Identity);
    }
    #[cfg(windows)]
    if app.state::<crate::Shutdown>().started() {
        return Err(Error::Cancelled);
    }
    match action {
        CloudAction::Read => Ok(CloudReply::Snapshot {
            snapshot: load_snapshot(&app, &store, &ai).await?,
        }),
        CloudAction::SaveConfig {
            endpoint,
            timeout_seconds,
        } => {
            if !(5..=60).contains(&timeout_seconds) {
                return Err(Error::BadInput);
            }
            let clean = validate_cloud_endpoint(&endpoint, fixture_loopback_allowed())?;
            {
                let _guard = store.lock.lock().map_err(|_| Error::Io)?;
                let path = config_path(&app)?;
                let mut cfg = read_config(&path)?;
                if cfg.endpoint != clean {
                    cfg.last_health = None;
                }
                cfg.endpoint = clean;
                cfg.timeout_seconds = timeout_seconds;
                write_config(&path, &cfg)?;
            }
            Ok(CloudReply::Snapshot {
                snapshot: load_snapshot(&app, &store, &ai).await?,
            })
        }
        CloudAction::SaveToken { token } => {
            let endpoint = {
                let _guard = store.lock.lock().map_err(|_| Error::Io)?;
                read_config(&config_path(&app)?)?.endpoint
            };
            if endpoint.is_empty() {
                return Err(Error::BadInput);
            }
            ai.cloud_save_token(endpoint, token).await?;
            Ok(CloudReply::Snapshot {
                snapshot: load_snapshot(&app, &store, &ai).await?,
            })
        }
        CloudAction::DeleteToken => {
            let endpoint = {
                let _guard = store.lock.lock().map_err(|_| Error::Io)?;
                read_config(&config_path(&app)?)?.endpoint
            };
            if !endpoint.is_empty() {
                ai.cloud_delete_token(endpoint).await?;
            }
            Ok(CloudReply::Snapshot {
                snapshot: load_snapshot(&app, &store, &ai).await?,
            })
        }
        CloudAction::TestHealth => {
            let endpoint = {
                let _guard = store.lock.lock().map_err(|_| Error::Io)?;
                read_config(&config_path(&app)?)?.endpoint
            };
            if endpoint.is_empty() {
                return Err(Error::BadInput);
            }
            let health = ai.cloud_health(endpoint).await?;
            {
                let _guard = store.lock.lock().map_err(|_| Error::Io)?;
                let path = config_path(&app)?;
                let mut cfg = read_config(&path)?;
                cfg.last_health = Some(health.clone());
                write_config(&path, &cfg)?;
            }
            Ok(CloudReply::Health {
                snapshot: load_snapshot(&app, &store, &ai).await?,
                health,
            })
        }
        CloudAction::DownloadArtifact {
            session_id,
            artifact_name,
        } => {
            let endpoint = {
                let _guard = store.lock.lock().map_err(|_| Error::Io)?;
                read_config(&config_path(&app)?)?.endpoint
            };
            if endpoint.is_empty() || session_id.trim().is_empty() {
                return Err(Error::BadInput);
            }
            let basename = sanitize_artifact_basename(&artifact_name)?;
            #[cfg(windows)]
            let dest_dir = {
                let picked =
                    crate::file_picker::select_folder(window, "选择云端产物保存目录").await?;
                let Some(dir) = picked else {
                    return Err(Error::Cancelled);
                };
                projects::validate_project_directory(&dir)?
            };
            #[cfg(not(windows))]
            let dest_dir = {
                let _ = projects::validate_project_directory;
                return Err(Error::Cancelled);
            };
            let dest_path = dest_dir.join(&basename);
            let dest_str = dest_path
                .to_string_lossy()
                .trim_start_matches(r"\\?\")
                .to_owned();
            let size_bytes = ai
                .cloud_download(endpoint, session_id, artifact_name, dest_str.clone())
                .await?;
            Ok(CloudReply::Downloaded {
                path: dest_str,
                size_bytes,
            })
        }
    }
}

#[tauri::command]
pub fn cloud_workspace_cancel(
    window: WebviewWindow,
    store: State<'_, CloudWorkspaceStore>,
) -> Result<(), Error> {
    if window.label() != "main" {
        return Err(Error::Identity);
    }
    store.cancel_active();
    Ok(())
}

#[tauri::command]
pub async fn cloud_workspace_run(
    window: WebviewWindow,
    app: AppHandle,
    store: State<'_, CloudWorkspaceStore>,
    ai: State<'_, AiService>,
    request: CloudRunRequest,
    channel: Channel<CloudEvent>,
) -> Result<(), Error> {
    if window.label() != "main" {
        return Err(Error::Identity);
    }
    #[cfg(windows)]
    if app.state::<crate::Shutdown>().started() {
        return Err(Error::Cancelled);
    }
    let cfg = {
        let _guard = store.lock.lock().map_err(|_| Error::Io)?;
        read_config(&config_path(&app)?)?
    };
    if cfg.endpoint.is_empty() {
        let _ = channel.send(CloudEvent::Failed {
            code: "cloud_unconfigured".into(),
            message: "请先在「设置 → 云端电脑」中配置自托管云端沙箱 HTTPS 地址与访问令牌。".into(),
        });
        return Ok(());
    }

    let (cancel_tx, cancel_rx) = watch::channel(false);
    {
        let mut guard = store.active_cancel.lock().map_err(|_| Error::Io)?;
        if guard.is_some() {
            return Err(Error::Busy);
        }
        *guard = Some(cancel_tx);
    }
    struct Guard<'a>(&'a CloudWorkspaceStore);
    impl Drop for Guard<'_> {
        fn drop(&mut self) {
            if let Ok(mut guard) = self.0.active_cancel.lock() {
                *guard = None;
            }
        }
    }
    let _guard = Guard(&store);

    match request {
        CloudRunRequest::Command {
            session_id,
            command,
            args,
            file_name,
            file_content,
        } => {
            let write_file = match (file_name, file_content) {
                (Some(n), Some(c)) if !n.trim().is_empty() => Some((n, c)),
                _ => None,
            };
            let res = ai
                .cloud_exec(
                    cfg.endpoint,
                    session_id,
                    command,
                    args,
                    write_file,
                    cfg.timeout_seconds,
                    cancel_rx,
                    |stream, text| {
                        let _ = channel.send(CloudEvent::Log { stream, text });
                    },
                )
                .await;
            match res {
                Ok(task_res) => {
                    let sid = Some(task_res.session_id.clone());
                    let artifacts = task_res.artifacts.clone();
                    let summary = format!(
                        "云端任务完成（status={}, exit_code={}，耗时 {}ms）。",
                        task_res.status,
                        task_res
                            .exit_code
                            .map(|v| v.to_string())
                            .unwrap_or_else(|| "-".into()),
                        task_res.duration_ms
                    );
                    let _ = channel.send(CloudEvent::TaskFinished { result: task_res });
                    let _ = channel.send(CloudEvent::Completed {
                        final_text: summary,
                        session_id: sid,
                        artifacts,
                    });
                }
                Err(Error::Cancelled) => {
                    let _ = channel.send(CloudEvent::Cancelled);
                }
                Err(e) => {
                    let _ = channel.send(CloudEvent::Failed {
                        code: format!("{e:?}").to_ascii_lowercase(),
                        message: "云端沙箱执行失败，请检查沙箱地址、令牌与连通性。".into(),
                    });
                }
            }
            Ok(())
        }
        CloudRunRequest::Agent {
            prompt,
            mut session_id,
            history,
            project_id,
            permission,
        } => {
            if permission == crate::local_computer::AgentPermission::ReadOnly {
                let _ = channel.send(CloudEvent::Completed {
                    final_text: "当前云端电脑权限为「仅规划 / 只读」，已拦截远端命令执行。请切换为「每次询问」「自动编辑」或「完全允许」后再执行远端沙箱任务。".into(),
                    session_id,
                    artifacts: Vec::new(),
                });
                return Ok(());
            }
            let tools = vec![json!({
                "type": "function",
                "function": {
                    "name": "cloud_exec",
                    "description": "Execute a command (and optionally write a script/data file first) inside the isolated remote Cloud Workspace sandbox.",
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "command": { "type": "string" },
                            "args": { "type": "array", "items": { "type": "string" } },
                            "file_name": { "type": "string" },
                            "file_content": { "type": "string" }
                        },
                        "required": ["command"]
                    }
                }
            })];
            let memory = crate::memory::recall_for_query(&app, &prompt);
            let project_instruction = project_id
                .as_deref()
                .and_then(|pid| projects::instruction_for(&app, pid));
            let system_prompt = format!(
                "你正运行在 AskPane「云端电脑（Cloud Computer）」模式，连接至用户自托管远端沙箱 {}。\n使用 `cloud_exec` 工具在远端沙箱执行脚本或命令、生成产物并汇总结果。最多执行 {MAX_AGENT_STEPS} 步。",
                cfg.endpoint
            );
            let mut messages: Vec<Value> = history
                .iter()
                .filter_map(|m| serde_json::to_value(m).ok())
                .collect();
            messages.push(json!({ "role": "user", "content": prompt }));
            let mut latest_artifacts: Vec<CloudArtifactInfo> = Vec::new();

            for _ in 1..=MAX_AGENT_STEPS {
                let turn = ai
                    .agent_turn(
                        messages.clone(),
                        tools.clone(),
                        system_prompt.clone(),
                        memory.clone(),
                        project_instruction.clone(),
                        cancel_rx.clone(),
                        |delta| {
                            let _ = channel.send(CloudEvent::TextDelta { text: delta });
                        },
                    )
                    .await;
                let outcome = match turn {
                    Ok(o) => o,
                    Err(Error::Cancelled) => {
                        let _ = channel.send(CloudEvent::Cancelled);
                        return Ok(());
                    }
                    Err(e) => {
                        let _ = channel.send(CloudEvent::Failed {
                            code: format!("{e:?}").to_ascii_lowercase(),
                            message: "云端电脑代理模型调用失败，请检查模型配置。".into(),
                        });
                        return Ok(());
                    }
                };
                if outcome.tool_calls.is_empty() {
                    let _ = channel.send(CloudEvent::Completed {
                        final_text: outcome.text,
                        session_id,
                        artifacts: latest_artifacts,
                    });
                    return Ok(());
                }
                let wire_calls: Vec<Value> = outcome
                    .tool_calls
                    .iter()
                    .map(|tc| {
                        json!({
                            "id": tc.id,
                            "type": "function",
                            "function": { "name": tc.name, "arguments": tc.arguments }
                        })
                    })
                    .collect();
                messages.push(json!({
                    "role": "assistant",
                    "content": outcome.text,
                    "tool_calls": wire_calls
                }));
                for tc in outcome.tool_calls {
                    let args_val: Value = serde_json::from_str(&tc.arguments).unwrap_or(json!({}));
                    let cmd_name = args_val
                        .get("command")
                        .and_then(Value::as_str)
                        .unwrap_or("python3")
                        .to_owned();
                    let cmd_args: Vec<String> = args_val
                        .get("args")
                        .and_then(Value::as_array)
                        .map(|a| {
                            a.iter()
                                .filter_map(|v| v.as_str().map(ToOwned::to_owned))
                                .collect()
                        })
                        .unwrap_or_default();
                    let write_file = match (
                        args_val.get("file_name").and_then(Value::as_str),
                        args_val.get("file_content").and_then(Value::as_str),
                    ) {
                        (Some(n), Some(c)) if !n.trim().is_empty() => {
                            Some((n.to_owned(), c.to_owned()))
                        }
                        _ => None,
                    };
                    let res = ai
                        .cloud_exec(
                            cfg.endpoint.clone(),
                            session_id.clone(),
                            cmd_name,
                            cmd_args,
                            write_file,
                            cfg.timeout_seconds,
                            cancel_rx.clone(),
                            |stream, text| {
                                let _ = channel.send(CloudEvent::Log { stream, text });
                            },
                        )
                        .await;
                    let tool_reply = match res {
                        Ok(task_res) => {
                            session_id = Some(task_res.session_id.clone());
                            latest_artifacts = task_res.artifacts.clone();
                            let out = format!(
                                "status={} exit_code={:?}\nartifacts={}\noutput:\n{}",
                                task_res.status,
                                task_res.exit_code,
                                serde_json::to_string(&task_res.artifacts).unwrap_or_default(),
                                task_res.output
                            );
                            let _ = channel.send(CloudEvent::TaskFinished { result: task_res });
                            out
                        }
                        Err(Error::Cancelled) => {
                            let _ = channel.send(CloudEvent::Cancelled);
                            return Ok(());
                        }
                        Err(e) => format!("Cloud sandbox execution error: {e:?}"),
                    };
                    messages.push(json!({
                        "role": "tool",
                        "tool_call_id": tc.id,
                        "name": tc.name,
                        "content": tool_reply
                    }));
                }
            }
            let _ = channel.send(CloudEvent::Completed {
                final_text: "云端任务已达单轮步骤上限，请查看上方实时日志与产物列表。".into(),
                session_id,
                artifacts: latest_artifacts,
            });
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cloud_endpoint_enforces_public_https_unless_fixture_loopback() {
        assert!(validate_cloud_endpoint("https://sandbox.python.org", false).is_ok());
        assert!(validate_cloud_endpoint("http://sandbox.python.org", false).is_err());
        assert!(validate_cloud_endpoint("https://127.0.0.1", false).is_err());
        assert!(validate_cloud_endpoint("http://127.0.0.1:8787", false).is_err());
        assert!(validate_cloud_endpoint("http://127.0.0.1:8787", true).is_ok());
        assert!(validate_cloud_endpoint("https://box.internal", false).is_err());
        assert!(validate_cloud_endpoint("https://user:pw@sandbox.python.org", false).is_err());
    }

    #[test]
    fn cloud_config_round_trips_atomically() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join(FILE_NAME);
        let cfg = CloudConfig {
            schema_version: 1,
            endpoint: "https://sandbox.python.org".into(),
            timeout_seconds: 45,
            last_health: None,
        };
        write_config(&file, &cfg).unwrap();
        let loaded = read_config(&file).unwrap();
        assert_eq!(loaded.endpoint, "https://sandbox.python.org");
        assert_eq!(loaded.timeout_seconds, 45);
    }
}
