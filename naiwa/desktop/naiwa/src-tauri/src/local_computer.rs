use crate::{
    ai_sidecar::AiService,
    error::Error,
    local_tools::{self, LocalToolsStore},
    mcp::{self, McpStore},
    projects,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    process::Stdio,
    sync::Mutex,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{ipc::Channel, AppHandle, Manager, State, WebviewWindow};
use tokio::{
    process::Command,
    sync::{oneshot, watch},
};

const MAX_AGENT_STEPS: usize = 8;
const COMMAND_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_COMMAND_OUTPUT_BYTES: usize = 24 * 1024;
const MAX_TOOL_RESULT_CHARS: usize = 12_000;

const SAFE_DEV_PROGRAMS: &[&str] = &[
    "rg", "findstr", "where", "python", "python3", "py", "node", "npm", "npx", "cargo", "rustc",
    "git", "dotnet", "pytest", "mypy", "ruff", "eslint", "tsc", "echo", "dir", "ls", "cat", "wc",
    "head", "tail", "sort", "whoami",
];

const FORBIDDEN_PROGRAMS: &[&str] = &[
    "cmd",
    "powershell",
    "pwsh",
    "runas",
    "format",
    "diskpart",
    "reg",
    "regedit",
    "bcdedit",
    "shutdown",
    "net",
    "net1",
    "sc",
    "icacls",
    "takeown",
    "wmic",
    "cipher",
    "del",
    "erase",
    "rmdir",
    "rd",
    "sudo",
    "su",
];

const FORBIDDEN_GIT_SUBCOMMANDS: &[&str] = &[
    "push",
    "reset",
    "clean",
    "checkout",
    "rebase",
    "merge",
    "cherry-pick",
    "am",
    "apply",
    "gc",
    "prune",
    "filter-branch",
    "remote",
    "config",
];

#[derive(Default)]
pub struct LocalComputerStore(Mutex<RuntimeState>);

#[derive(Default)]
struct RuntimeState {
    active_cancel: Option<watch::Sender<bool>>,
    approvals: HashMap<String, oneshot::Sender<bool>>,
}

impl LocalComputerStore {
    #[cfg(windows)]
    pub fn shutdown(&self) {
        self.cancel_active();
    }

    pub fn cancel_active(&self) {
        if let Ok(mut state) = self.0.lock() {
            if let Some(tx) = state.active_cancel.take() {
                let _ = tx.send(true);
            }
            for (_, tx) in state.approvals.drain() {
                let _ = tx.send(false);
            }
        }
    }

    fn register_approval(&self, id: String) -> Result<oneshot::Receiver<bool>, Error> {
        let (tx, rx) = oneshot::channel();
        let mut state = self.0.lock().map_err(|_| Error::Io)?;
        state.approvals.insert(id, tx);
        Ok(rx)
    }

    fn resolve_approval(&self, id: &str, allow: bool) -> Result<(), Error> {
        let mut state = self.0.lock().map_err(|_| Error::Io)?;
        let tx = state.approvals.remove(id).ok_or(Error::BadInput)?;
        let _ = tx.send(allow);
        Ok(())
    }
}

#[derive(Clone, Copy, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AgentPermission {
    ReadOnly,
    #[default]
    Ask,
    AutoEdit,
    FullAllow,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum ToolActionKind {
    ReadOnly,
    FileWrite,
    FileDelete,
    Command,
    McpWrite,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum PermissionDecision {
    AllowAuto,
    RequireApproval,
    DenyReadOnly,
}

pub fn evaluate_permission(
    permission: AgentPermission,
    action: ToolActionKind,
) -> PermissionDecision {
    match action {
        ToolActionKind::ReadOnly => PermissionDecision::AllowAuto,
        ToolActionKind::FileWrite => match permission {
            AgentPermission::ReadOnly => PermissionDecision::DenyReadOnly,
            AgentPermission::Ask => PermissionDecision::RequireApproval,
            AgentPermission::AutoEdit | AgentPermission::FullAllow => PermissionDecision::AllowAuto,
        },
        ToolActionKind::FileDelete | ToolActionKind::Command | ToolActionKind::McpWrite => {
            match permission {
                AgentPermission::ReadOnly => PermissionDecision::DenyReadOnly,
                AgentPermission::Ask | AgentPermission::AutoEdit => {
                    PermissionDecision::RequireApproval
                }
                AgentPermission::FullAllow => PermissionDecision::AllowAuto,
            }
        }
    }
}

#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LocalComputerRequest {
    pub prompt: String,
    #[serde(default)]
    pub history: Vec<crate::ai_sidecar::Message>,
    #[serde(default)]
    pub project_id: Option<String>,
    #[serde(default)]
    pub root_dir: Option<String>,
    #[serde(default)]
    pub permission: AgentPermission,
}

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AgentEvent {
    StepStarted {
        step: usize,
        tool: String,
        read_only: bool,
        target: String,
        summary: String,
    },
    ApprovalRequired {
        approval_id: String,
        step: usize,
        action_kind: String,
        tool: String,
        target: String,
        detail: String,
    },
    StepFinished {
        step: usize,
        tool: String,
        status: String,
        duration_ms: u64,
        output_preview: String,
    },
    TextDelta {
        text: String,
    },
    Completed {
        final_text: String,
    },
    Failed {
        code: String,
        message: String,
    },
    Cancelled,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

pub fn validate_safe_command(
    program: &str,
    args: &[String],
) -> Result<(String, Vec<String>), Error> {
    let trimmed = program.trim();
    if trimmed.is_empty()
        || trimmed.len() > 64
        || trimmed.contains(['/', '\\', ' ', ';', '&', '|', '>', '<', '`', '$'])
        || trimmed.chars().any(char::is_control)
    {
        return Err(Error::BadInput);
    }
    let stem = trimmed
        .strip_suffix(".exe")
        .or_else(|| trimmed.strip_suffix(".EXE"))
        .unwrap_or(trimmed)
        .to_ascii_lowercase();
    if FORBIDDEN_PROGRAMS.contains(&stem.as_str()) || !SAFE_DEV_PROGRAMS.contains(&stem.as_str()) {
        return Err(Error::BadInput);
    }
    if args.len() > 24 {
        return Err(Error::BadInput);
    }
    for arg in args {
        if arg.len() > 1024 || arg.chars().any(char::is_control) {
            return Err(Error::BadInput);
        }
    }
    if stem == "git" {
        if let Some(sub) = args.iter().find(|a| !a.starts_with('-')) {
            if FORBIDDEN_GIT_SUBCOMMANDS.contains(&sub.to_ascii_lowercase().as_str()) {
                return Err(Error::BadInput);
            }
        }
        if args.iter().any(|a| {
            matches!(
                a.as_str(),
                "-c" | "--exec-path" | "--upload-pack" | "--git-dir" | "--work-tree"
            )
        }) {
            return Err(Error::BadInput);
        }
    }
    Ok((trimmed.to_owned(), args.to_vec()))
}

pub async fn run_scoped_command(
    root: &Path,
    program: &str,
    args: &[String],
    mut cancel_rx: watch::Receiver<bool>,
) -> Result<(String, i32, bool, u64), Error> {
    let canon_root = projects::validate_project_directory(root)?;
    let (clean_prog, clean_args) = validate_safe_command(program, args)?;
    let started = Instant::now();

    let mut cmd = Command::new(&clean_prog);
    cmd.args(&clean_args)
        .current_dir(&canon_root)
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000);

    #[cfg(windows)]
    let (mut child, _job) = crate::child_job::spawn(&mut cmd).await?;
    #[cfg(not(windows))]
    let mut child = cmd.spawn()?;

    let mut stdout = child.stdout.take().ok_or(Error::Io)?;
    let mut stderr = child.stderr.take().ok_or(Error::Io)?;

    let read_out = tokio::spawn(async move {
        use tokio::io::AsyncReadExt;
        let mut buf = Vec::new();
        let _ = (&mut stdout)
            .take((MAX_COMMAND_OUTPUT_BYTES + 1) as u64)
            .read_to_end(&mut buf)
            .await;
        buf
    });
    let read_err = tokio::spawn(async move {
        use tokio::io::AsyncReadExt;
        let mut buf = Vec::new();
        let _ = (&mut stderr)
            .take((MAX_COMMAND_OUTPUT_BYTES + 1) as u64)
            .read_to_end(&mut buf)
            .await;
        buf
    });

    let wait_status = tokio::select! {
        biased;
        _ = cancel_rx.changed() => {
            let _ = child.kill().await;
            let _ = child.wait().await;
            return Err(Error::Cancelled);
        }
        res = tokio::time::timeout(COMMAND_TIMEOUT, child.wait()) => {
            match res {
                Ok(Ok(status)) => status,
                Ok(Err(e)) => return Err(e.into()),
                Err(_) => {
                    let _ = child.kill().await;
                    let _ = child.wait().await;
                    return Err(Error::Timeout);
                }
            }
        }
    };

    let out_bytes = read_out.await.unwrap_or_default();
    let err_bytes = read_err.await.unwrap_or_default();
    let mut combined = Vec::new();
    combined.extend_from_slice(&out_bytes);
    if !err_bytes.is_empty() {
        if !combined.is_empty() {
            combined.push(b'\n');
        }
        combined.extend_from_slice(&err_bytes);
    }
    let truncated = combined.len() > MAX_COMMAND_OUTPUT_BYTES;
    if truncated {
        combined.truncate(MAX_COMMAND_OUTPUT_BYTES);
    }
    let text = String::from_utf8_lossy(&combined).into_owned();
    let code = wait_status.code().unwrap_or(-1);
    Ok((text, code, truncated, started.elapsed().as_millis() as u64))
}

fn build_tool_schemas(
    cfg: &local_tools::ExtensionsConfig,
    has_root: bool,
    mcp_snap: &mcp::McpSnapshot,
) -> (
    Vec<Value>,
    HashMap<String, (mcp::McpServerConfig, mcp::McpToolInfo)>,
) {
    let mut schemas = Vec::new();
    let mut mcp_map = HashMap::new();

    if has_root && cfg.fs_enabled {
        schemas.push(json!({
            "type": "function",
            "function": {
                "name": "fs_list_dir",
                "description": "List files and directories inside the authorized workspace directory (read-only).",
                "parameters": {
                    "type": "object",
                    "properties": { "relative_path": { "type": "string", "description": "Subdirectory path relative to root, or empty string for root." } }
                }
            }
        }));
        schemas.push(json!({
            "type": "function",
            "function": {
                "name": "fs_search_text",
                "description": "Search UTF-8 text inside the authorized workspace directory (read-only).",
                "parameters": {
                    "type": "object",
                    "properties": { "query": { "type": "string" } },
                    "required": ["query"]
                }
            }
        }));
        schemas.push(json!({
            "type": "function",
            "function": {
                "name": "fs_read_snippet",
                "description": "Read a bounded line snippet from a file inside the authorized workspace (read-only).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "relative_path": { "type": "string" },
                        "start_line": { "type": "integer" },
                        "max_lines": { "type": "integer" }
                    },
                    "required": ["relative_path"]
                }
            }
        }));
        schemas.push(json!({
            "type": "function",
            "function": {
                "name": "fs_write_file",
                "description": "Create or overwrite a UTF-8 file inside the authorized workspace. Always pauses for explicit user diff approval before writing.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "relative_path": { "type": "string" },
                        "content": { "type": "string" }
                    },
                    "required": ["relative_path", "content"]
                }
            }
        }));
        schemas.push(json!({
            "type": "function",
            "function": {
                "name": "fs_delete_file",
                "description": "Delete a single file inside the authorized workspace. Always pauses for explicit user approval.",
                "parameters": {
                    "type": "object",
                    "properties": { "relative_path": { "type": "string" } },
                    "required": ["relative_path"]
                }
            }
        }));
    }

    if has_root && cfg.git_enabled {
        schemas.push(json!({
            "type": "function",
            "function": {
                "name": "git_readonly",
                "description": "Run read-only git inspection (status, diff_stat, diff, log, branch) inside the authorized workspace.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "subcommand": { "type": "string", "enum": ["status", "diff_stat", "diff", "log", "branch"] },
                        "limit": { "type": "integer" }
                    },
                    "required": ["subcommand"]
                }
            }
        }));
    }

    if has_root && cfg.command_enabled {
        schemas.push(json!({
            "type": "function",
            "function": {
                "name": "run_command",
                "description": "Run an allowlisted non-elevated developer command inside the authorized workspace. Always requires explicit user approval.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "program": { "type": "string" },
                        "args": { "type": "array", "items": { "type": "string" } }
                    },
                    "required": ["program"]
                }
            }
        }));
    }

    for srv in &mcp_snap.servers {
        if !srv.enabled || srv.pending_review {
            continue;
        }
        for tool in &srv.tools {
            if !tool.read_only_hint && !srv.allow_write_tools {
                continue;
            }
            let alias = format!("mcp__{}__{}", srv.id.replace('-', "_"), tool.name);
            schemas.push(json!({
                "type": "function",
                "function": {
                    "name": alias,
                    "description": format!("[MCP: {}] {}", srv.name, tool.description),
                    "parameters": { "type": "object", "additionalProperties": true }
                }
            }));
            mcp_map.insert(alias, (srv.clone(), tool.clone()));
        }
    }

    (schemas, mcp_map)
}

fn truncate_str(s: &str, max_chars: usize) -> String {
    let mut out: String = s.chars().take(max_chars).collect();
    if s.chars().count() > max_chars {
        out.push_str("\n...(truncated)");
    }
    out
}

async fn await_user_approval(
    store: &LocalComputerStore,
    approval_id: String,
    rx: oneshot::Receiver<bool>,
    cancel_rx: &mut watch::Receiver<bool>,
) -> Result<bool, Error> {
    let outcome = tokio::select! {
        biased;
        _ = cancel_rx.changed() => Err(Error::Cancelled),
        res = rx => Ok(res.unwrap_or(false)),
    };
    if let Ok(mut state) = store.0.lock() {
        state.approvals.remove(&approval_id);
    }
    outcome
}

#[tauri::command]
pub async fn local_computer_decide(
    window: WebviewWindow,
    store: State<'_, LocalComputerStore>,
    approval_id: String,
    allow: bool,
) -> Result<(), Error> {
    if window.label() != "main" {
        return Err(Error::Identity);
    }
    store.resolve_approval(&approval_id, allow)
}

#[tauri::command]
pub fn local_computer_cancel(
    window: WebviewWindow,
    store: State<'_, LocalComputerStore>,
) -> Result<(), Error> {
    if window.label() != "main" {
        return Err(Error::Identity);
    }
    store.cancel_active();
    Ok(())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn local_computer_run(
    window: WebviewWindow,
    app: AppHandle,
    store: State<'_, LocalComputerStore>,
    ai: State<'_, AiService>,
    tools_store: State<'_, LocalToolsStore>,
    mcp_store: State<'_, McpStore>,
    request: LocalComputerRequest,
    channel: Channel<AgentEvent>,
) -> Result<(), Error> {
    if window.label() != "main" {
        return Err(Error::Identity);
    }
    #[cfg(windows)]
    if app.state::<crate::Shutdown>().started() {
        return Err(Error::Cancelled);
    }
    if request.prompt.trim().is_empty() || request.prompt.len() > 2000 {
        return Err(Error::BadInput);
    }

    let (cancel_tx, mut cancel_rx) = watch::channel(false);
    {
        let mut guard = store.0.lock().map_err(|_| Error::Io)?;
        if guard.active_cancel.is_some() {
            return Err(Error::Busy);
        }
        guard.active_cancel = Some(cancel_tx);
    }

    struct ActiveGuard<'a>(&'a LocalComputerStore);
    impl Drop for ActiveGuard<'_> {
        fn drop(&mut self) {
            if let Ok(mut state) = self.0 .0.lock() {
                state.active_cancel = None;
                state.approvals.clear();
            }
        }
    }
    let _active_guard = ActiveGuard(&store);

    let cfg = tools_store.read_config(&app)?;
    let mcp_snap = mcp_store.read_servers(&app)?;
    let root: Option<PathBuf> = tools_store
        .resolve_authorized_root(
            &app,
            request.root_dir.as_deref(),
            request.project_id.as_deref(),
        )
        .ok();
    let (tool_schemas, mcp_map) = build_tool_schemas(&cfg, root.is_some(), &mcp_snap);

    let memory = crate::memory::recall_for_query(&app, &request.prompt);
    let project_instruction = request
        .project_id
        .as_deref()
        .and_then(|pid| projects::instruction_for(&app, pid));

    let root_desc = root
        .as_ref()
        .map(|p| p.to_string_lossy().trim_start_matches(r"\\?\").to_owned())
        .unwrap_or_else(|| "（未绑定工作目录，仅可进行纯问答或只读安全说明）".to_owned());
    let permission = request.permission;
    let perm_note = match permission {
        AgentPermission::ReadOnly => "当前权限：仅规划 / 只读（禁止任何文件写入、删除与命令执行）。",
        AgentPermission::Ask => "当前权限：每次询问（所有写操作、删除与命令均须人工审批）。",
        AgentPermission::AutoEdit => "当前权限：自动编辑（授权目录内文件写入自动执行并记录 Diff，删除与命令仍需人工审批）。",
        AgentPermission::FullAllow => "当前权限：完全允许（授权目录与安全白名单内自动执行，仍禁止越权、敏感密钥文件与危险命令）。",
    };
    let system_prompt = format!(
        "你正运行在 AskPane「本地电脑（Local Computer）」受控代理模式中。\n当前授权工作目录: {root_desc}\n{perm_note}\n规则:\n1. 只能通过提供的受控工具访问授权目录内的文件或信息，严禁尝试读取敏感密钥或越权目录。\n2. 严格遵守当前权限档位；如操作被权限策略拦截或被用户拒绝，请礼貌接受并停止尝试该写操作。\n3. 保持精简、清晰、准确，在最多 {MAX_AGENT_STEPS} 步内完成任务并给出最终总结。"
    );

    let mut messages: Vec<Value> = request
        .history
        .iter()
        .filter_map(|m| serde_json::to_value(m).ok())
        .collect();
    messages.push(json!({ "role": "user", "content": request.prompt }));

    let mut final_text = String::new();
    for step in 1..=MAX_AGENT_STEPS {
        if *cancel_rx.borrow() {
            let _ = channel.send(AgentEvent::Cancelled);
            return Ok(());
        }
        let turn = ai
            .agent_turn(
                messages.clone(),
                tool_schemas.clone(),
                system_prompt.clone(),
                memory.clone(),
                project_instruction.clone(),
                cancel_rx.clone(),
                |delta| {
                    let _ = channel.send(AgentEvent::TextDelta { text: delta });
                },
            )
            .await;

        let outcome = match turn {
            Ok(o) => o,
            Err(Error::Cancelled) => {
                let _ = channel.send(AgentEvent::Cancelled);
                return Ok(());
            }
            Err(Error::BadInput) => {
                let _ = channel.send(AgentEvent::Failed {
                    code: "tools_unsupported".into(),
                    message: "当前模型或接口不支持结构化工具调用，请切换至支持工具调用的官方模型（如 DeepSeek / OpenAI / Anthropic / Google）。".into(),
                });
                return Ok(());
            }
            Err(err) => {
                let _ = channel.send(AgentEvent::Failed {
                    code: format!("{err:?}").to_ascii_lowercase(),
                    message: "本地电脑代理执行中断，请检查模型配置或网络状态。".into(),
                });
                return Ok(());
            }
        };

        if outcome.tool_calls.is_empty() {
            final_text = outcome.text;
            let _ = channel.send(AgentEvent::Completed {
                final_text: final_text.clone(),
            });
            return Ok(());
        }

        // Record assistant message with tool_calls in OpenAI-compatible wire shape.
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
            let parsed_args: Value = serde_json::from_str(&tc.arguments).unwrap_or(json!({}));
            let started = Instant::now();
            let tool_name = tc.name.as_str();

            let (result_text, status_label) = match tool_name {
                "fs_list_dir" => {
                    let rel = parsed_args
                        .get("relative_path")
                        .and_then(Value::as_str)
                        .unwrap_or("");
                    let _ = channel.send(AgentEvent::StepStarted {
                        step,
                        tool: "fs_list_dir".into(),
                        read_only: true,
                        target: if rel.is_empty() {
                            ".".into()
                        } else {
                            rel.into()
                        },
                        summary: "列举授权目录文件".into(),
                    });
                    match root
                        .as_deref()
                        .ok_or(Error::BadInput)
                        .and_then(|r| local_tools::fs_list_dir(r, rel))
                    {
                        Ok(items) => {
                            let body = serde_json::to_string_pretty(&items).unwrap_or_default();
                            tools_store.record_audit(
                                &app,
                                "filesystem",
                                "fs_list_dir",
                                rel,
                                true,
                                "ok",
                                started.elapsed().as_millis() as u64,
                                &format!("{} entries", items.len()),
                            );
                            (body, "ok")
                        }
                        Err(e) => {
                            tools_store.record_audit(
                                &app,
                                "filesystem",
                                "fs_list_dir",
                                rel,
                                true,
                                "error",
                                started.elapsed().as_millis() as u64,
                                &format!("{e:?}"),
                            );
                            (format!("Error: {e:?}"), "error")
                        }
                    }
                }
                "fs_search_text" => {
                    let q = parsed_args
                        .get("query")
                        .and_then(Value::as_str)
                        .unwrap_or("");
                    let _ = channel.send(AgentEvent::StepStarted {
                        step,
                        tool: "fs_search_text".into(),
                        read_only: true,
                        target: q.to_owned(),
                        summary: format!("搜索文本: {q}"),
                    });
                    match root
                        .as_deref()
                        .ok_or(Error::BadInput)
                        .and_then(|r| local_tools::fs_search_text(r, q))
                    {
                        Ok(hits) => {
                            let body = serde_json::to_string_pretty(&hits).unwrap_or_default();
                            tools_store.record_audit(
                                &app,
                                "filesystem",
                                "fs_search_text",
                                q,
                                true,
                                "ok",
                                started.elapsed().as_millis() as u64,
                                &format!("{} hits", hits.len()),
                            );
                            (body, "ok")
                        }
                        Err(e) => {
                            tools_store.record_audit(
                                &app,
                                "filesystem",
                                "fs_search_text",
                                q,
                                true,
                                "error",
                                started.elapsed().as_millis() as u64,
                                &format!("{e:?}"),
                            );
                            (format!("Error: {e:?}"), "error")
                        }
                    }
                }
                "fs_read_snippet" => {
                    let rel = parsed_args
                        .get("relative_path")
                        .and_then(Value::as_str)
                        .unwrap_or("");
                    let start_line = parsed_args
                        .get("start_line")
                        .and_then(Value::as_u64)
                        .unwrap_or(1) as usize;
                    let max_lines = parsed_args
                        .get("max_lines")
                        .and_then(Value::as_u64)
                        .unwrap_or(120) as usize;
                    let _ = channel.send(AgentEvent::StepStarted {
                        step,
                        tool: "fs_read_snippet".into(),
                        read_only: true,
                        target: rel.to_owned(),
                        summary: format!("读取文件片段: {rel}"),
                    });
                    match root
                        .as_deref()
                        .ok_or(Error::BadInput)
                        .and_then(|r| local_tools::fs_read_snippet(r, rel, start_line, max_lines))
                    {
                        Ok(snip) => {
                            tools_store.record_audit(
                                &app,
                                "filesystem",
                                "fs_read_snippet",
                                rel,
                                true,
                                "ok",
                                started.elapsed().as_millis() as u64,
                                &format!("lines {}-{}", snip.start_line, snip.end_line),
                            );
                            (snip.content, "ok")
                        }
                        Err(e) => {
                            tools_store.record_audit(
                                &app,
                                "filesystem",
                                "fs_read_snippet",
                                rel,
                                true,
                                "error",
                                started.elapsed().as_millis() as u64,
                                &format!("{e:?}"),
                            );
                            (format!("Error: {e:?}"), "error")
                        }
                    }
                }
                "git_readonly" => {
                    let sub = parsed_args
                        .get("subcommand")
                        .and_then(Value::as_str)
                        .unwrap_or("status");
                    let lim = parsed_args
                        .get("limit")
                        .and_then(Value::as_u64)
                        .map(|v| v as u8);
                    let _ = channel.send(AgentEvent::StepStarted {
                        step,
                        tool: "git_readonly".into(),
                        read_only: true,
                        target: format!("git {sub}"),
                        summary: format!("只读 Git 检查: {sub}"),
                    });
                    match root.as_deref() {
                        Some(r) => match local_tools::git_read_only(r, sub, lim).await {
                            Ok((out, _, dur)) => {
                                tools_store.record_audit(
                                    &app,
                                    "git",
                                    "git_readonly",
                                    sub,
                                    true,
                                    "ok",
                                    dur,
                                    "read-only git ok",
                                );
                                (out, "ok")
                            }
                            Err(e) => {
                                tools_store.record_audit(
                                    &app,
                                    "git",
                                    "git_readonly",
                                    sub,
                                    true,
                                    "error",
                                    started.elapsed().as_millis() as u64,
                                    &format!("{e:?}"),
                                );
                                (format!("Error: {e:?}"), "error")
                            }
                        },
                        None => ("No authorized workspace directory.".into(), "error"),
                    }
                }
                "fs_write_file" => {
                    let rel = parsed_args
                        .get("relative_path")
                        .and_then(Value::as_str)
                        .unwrap_or("");
                    let content = parsed_args
                        .get("content")
                        .and_then(Value::as_str)
                        .unwrap_or("");
                    let decision = evaluate_permission(permission, ToolActionKind::FileWrite);
                    let _ = channel.send(AgentEvent::StepStarted {
                        step,
                        tool: "fs_write_file".into(),
                        read_only: false,
                        target: rel.to_owned(),
                        summary: match decision {
                            PermissionDecision::DenyReadOnly => {
                                format!("仅规划/只读模式已拦截写入: {rel}")
                            }
                            PermissionDecision::AllowAuto => {
                                format!("自动编辑写入文件: {rel}")
                            }
                            PermissionDecision::RequireApproval => {
                                format!("请求写入文件（等待审批）: {rel}")
                            }
                        },
                    });
                    if decision == PermissionDecision::DenyReadOnly {
                        tools_store.record_audit(
                            &app,
                            "filesystem",
                            "fs_write_file",
                            rel,
                            false,
                            "blocked_read_only",
                            started.elapsed().as_millis() as u64,
                            "blocked by read_only permission",
                        );
                        (
                            "Blocked: current permission is read_only (planning mode). File writes are not allowed."
                                .into(),
                            "rejected",
                        )
                    } else {
                        match root
                            .as_deref()
                            .ok_or(Error::BadInput)
                            .and_then(|r| local_tools::fs_propose_edit(r, rel, content))
                        {
                            Ok(proposal) => {
                                let approved = if decision == PermissionDecision::AllowAuto {
                                    true
                                } else {
                                    let approval_id = format!("appr-{}-{step}", now_ms());
                                    let rx = store.register_approval(approval_id.clone())?;
                                    let _ = channel.send(AgentEvent::ApprovalRequired {
                                        approval_id: approval_id.clone(),
                                        step,
                                        action_kind: "file_write".into(),
                                        tool: "fs_write_file".into(),
                                        target: proposal.target_path.clone(),
                                        detail: proposal.diff.clone(),
                                    });
                                    match await_user_approval(
                                        &store,
                                        approval_id,
                                        rx,
                                        &mut cancel_rx,
                                    )
                                    .await
                                    {
                                        Ok(v) => v,
                                        Err(_) => {
                                            let _ = channel.send(AgentEvent::Cancelled);
                                            return Ok(());
                                        }
                                    }
                                };
                                if !approved {
                                    tools_store.record_audit(
                                        &app,
                                        "filesystem",
                                        "fs_write_file",
                                        &proposal.target_path,
                                        false,
                                        "denied",
                                        started.elapsed().as_millis() as u64,
                                        "rejected by user",
                                    );
                                    ("User rejected the file write request.".into(), "rejected")
                                } else {
                                    match local_tools::fs_apply_approved_edit(
                                        root.as_deref().unwrap(),
                                        rel,
                                        content,
                                    ) {
                                        Ok(written) => {
                                            let mode_tag =
                                                if decision == PermissionDecision::AllowAuto {
                                                    "auto"
                                                } else {
                                                    "approved"
                                                };
                                            tools_store.record_audit(
                                                &app,
                                                "filesystem",
                                                "fs_write_file",
                                                &written,
                                                true,
                                                "ok",
                                                started.elapsed().as_millis() as u64,
                                                &format!(
                                                    "wrote {} bytes ({mode_tag})",
                                                    content.len()
                                                ),
                                            );
                                            (
                                                format!(
                                                    "Successfully wrote {written} ({} bytes).\n{}",
                                                    content.len(),
                                                    proposal.diff
                                                ),
                                                "ok",
                                            )
                                        }
                                        Err(e) => {
                                            tools_store.record_audit(
                                                &app,
                                                "filesystem",
                                                "fs_write_file",
                                                &proposal.target_path,
                                                true,
                                                "error",
                                                started.elapsed().as_millis() as u64,
                                                &format!("{e:?}"),
                                            );
                                            (format!("Write failed: {e:?}"), "error")
                                        }
                                    }
                                }
                            }
                            Err(e) => {
                                tools_store.record_audit(
                                    &app,
                                    "filesystem",
                                    "fs_write_file",
                                    rel,
                                    false,
                                    "error",
                                    started.elapsed().as_millis() as u64,
                                    &format!("{e:?}"),
                                );
                                (format!("Invalid write target: {e:?}"), "error")
                            }
                        }
                    }
                }
                "fs_delete_file" => {
                    let rel = parsed_args
                        .get("relative_path")
                        .and_then(Value::as_str)
                        .unwrap_or("");
                    let decision = evaluate_permission(permission, ToolActionKind::FileDelete);
                    let _ = channel.send(AgentEvent::StepStarted {
                        step,
                        tool: "fs_delete_file".into(),
                        read_only: false,
                        target: rel.to_owned(),
                        summary: match decision {
                            PermissionDecision::DenyReadOnly => {
                                format!("仅规划/只读模式已拦截删除: {rel}")
                            }
                            PermissionDecision::AllowAuto => format!("自动允许删除文件: {rel}"),
                            PermissionDecision::RequireApproval => {
                                format!("请求删除文件（等待审批）: {rel}")
                            }
                        },
                    });
                    if decision == PermissionDecision::DenyReadOnly {
                        tools_store.record_audit(
                            &app,
                            "filesystem",
                            "fs_delete_file",
                            rel,
                            false,
                            "blocked_read_only",
                            started.elapsed().as_millis() as u64,
                            "blocked by read_only permission",
                        );
                        (
                            "Blocked: current permission is read_only. File deletion is not allowed."
                                .into(),
                            "rejected",
                        )
                    } else {
                        match root
                            .as_deref()
                            .ok_or(Error::BadInput)
                            .and_then(|r| projects::resolve_project_file_from_root(r, rel))
                        {
                            Ok(canon_file) => {
                                let target_display = canon_file
                                    .to_string_lossy()
                                    .trim_start_matches(r"\\?\")
                                    .to_owned();
                                let approved = if decision == PermissionDecision::AllowAuto {
                                    true
                                } else {
                                    let approval_id = format!("appr-{}-{step}", now_ms());
                                    let rx = store.register_approval(approval_id.clone())?;
                                    let _ = channel.send(AgentEvent::ApprovalRequired {
                                        approval_id: approval_id.clone(),
                                        step,
                                        action_kind: "file_delete".into(),
                                        tool: "fs_delete_file".into(),
                                        target: target_display.clone(),
                                        detail: format!("DELETE {target_display}"),
                                    });
                                    match await_user_approval(
                                        &store,
                                        approval_id,
                                        rx,
                                        &mut cancel_rx,
                                    )
                                    .await
                                    {
                                        Ok(v) => v,
                                        Err(_) => {
                                            let _ = channel.send(AgentEvent::Cancelled);
                                            return Ok(());
                                        }
                                    }
                                };
                                if !approved {
                                    tools_store.record_audit(
                                        &app,
                                        "filesystem",
                                        "fs_delete_file",
                                        &target_display,
                                        false,
                                        "denied",
                                        started.elapsed().as_millis() as u64,
                                        "rejected by user",
                                    );
                                    ("User rejected the file delete request.".into(), "rejected")
                                } else {
                                    match std::fs::remove_file(&canon_file) {
                                        Ok(()) => {
                                            tools_store.record_audit(
                                                &app,
                                                "filesystem",
                                                "fs_delete_file",
                                                &target_display,
                                                true,
                                                "ok",
                                                started.elapsed().as_millis() as u64,
                                                "deleted",
                                            );
                                            (format!("Deleted {target_display}."), "ok")
                                        }
                                        Err(e) => {
                                            tools_store.record_audit(
                                                &app,
                                                "filesystem",
                                                "fs_delete_file",
                                                &target_display,
                                                true,
                                                "error",
                                                started.elapsed().as_millis() as u64,
                                                &format!("{e}"),
                                            );
                                            (format!("Delete failed: {e}"), "error")
                                        }
                                    }
                                }
                            }
                            Err(e) => (format!("Invalid delete target: {e:?}"), "error"),
                        }
                    }
                }
                "run_command" => {
                    let program = parsed_args
                        .get("program")
                        .and_then(Value::as_str)
                        .unwrap_or("");
                    let args: Vec<String> = parsed_args
                        .get("args")
                        .and_then(Value::as_array)
                        .map(|arr| {
                            arr.iter()
                                .filter_map(|v| v.as_str().map(ToOwned::to_owned))
                                .collect()
                        })
                        .unwrap_or_default();
                    let cmd_preview = if args.is_empty() {
                        program.to_owned()
                    } else {
                        format!("{program} {}", args.join(" "))
                    };
                    let decision = evaluate_permission(permission, ToolActionKind::Command);
                    let _ = channel.send(AgentEvent::StepStarted {
                        step,
                        tool: "run_command".into(),
                        read_only: false,
                        target: cmd_preview.clone(),
                        summary: match decision {
                            PermissionDecision::DenyReadOnly => {
                                format!("仅规划/只读模式已拦截命令: {cmd_preview}")
                            }
                            PermissionDecision::AllowAuto => {
                                format!("完全允许执行白名单命令: {cmd_preview}")
                            }
                            PermissionDecision::RequireApproval => {
                                format!("请求执行命令（等待审批）: {cmd_preview}")
                            }
                        },
                    });
                    if decision == PermissionDecision::DenyReadOnly {
                        tools_store.record_audit(
                            &app,
                            "command",
                            "run_command",
                            &cmd_preview,
                            false,
                            "blocked_read_only",
                            started.elapsed().as_millis() as u64,
                            "blocked by read_only permission",
                        );
                        (
                            "Blocked: current permission is read_only. Command execution is not allowed."
                                .into(),
                            "rejected",
                        )
                    } else {
                        match (root.as_deref(), validate_safe_command(program, &args)) {
                            (Some(r), Ok((clean_p, clean_a))) => {
                                let approved = if decision == PermissionDecision::AllowAuto {
                                    true
                                } else {
                                    let approval_id = format!("appr-{}-{step}", now_ms());
                                    let rx = store.register_approval(approval_id.clone())?;
                                    let _ = channel.send(AgentEvent::ApprovalRequired {
                                        approval_id: approval_id.clone(),
                                        step,
                                        action_kind: "command".into(),
                                        tool: "run_command".into(),
                                        target: root_desc.clone(),
                                        detail: format!(
                                            "cwd: {root_desc}\ncommand: {clean_p} {}",
                                            clean_a.join(" ")
                                        ),
                                    });
                                    match await_user_approval(
                                        &store,
                                        approval_id,
                                        rx,
                                        &mut cancel_rx,
                                    )
                                    .await
                                    {
                                        Ok(v) => v,
                                        Err(_) => {
                                            let _ = channel.send(AgentEvent::Cancelled);
                                            return Ok(());
                                        }
                                    }
                                };
                                if !approved {
                                    tools_store.record_audit(
                                        &app,
                                        "command",
                                        "run_command",
                                        &cmd_preview,
                                        false,
                                        "denied",
                                        started.elapsed().as_millis() as u64,
                                        "rejected by user",
                                    );
                                    ("User rejected command execution.".into(), "rejected")
                                } else {
                                    match run_scoped_command(
                                        r,
                                        &clean_p,
                                        &clean_a,
                                        cancel_rx.clone(),
                                    )
                                    .await
                                    {
                                        Ok((out, exit_code, truncated, dur)) => {
                                            tools_store.record_audit(
                                                &app,
                                                "command",
                                                "run_command",
                                                &cmd_preview,
                                                true,
                                                "ok",
                                                dur,
                                                &format!("exit={exit_code}"),
                                            );
                                            (
                                                format!(
                                                    "exit_code={exit_code}{}\n{out}",
                                                    if truncated { " (truncated)" } else { "" }
                                                ),
                                                "ok",
                                            )
                                        }
                                        Err(Error::Cancelled) => {
                                            let _ = channel.send(AgentEvent::Cancelled);
                                            return Ok(());
                                        }
                                        Err(e) => {
                                            tools_store.record_audit(
                                                &app,
                                                "command",
                                                "run_command",
                                                &cmd_preview,
                                                true,
                                                "error",
                                                started.elapsed().as_millis() as u64,
                                                &format!("{e:?}"),
                                            );
                                            (format!("Command failed: {e:?}"), "error")
                                        }
                                    }
                                }
                            }
                            _ => {
                                tools_store.record_audit(
                                    &app,
                                    "command",
                                    "run_command",
                                    &cmd_preview,
                                    false,
                                    "error",
                                    started.elapsed().as_millis() as u64,
                                    "blocked by allowlist or missing root",
                                );
                                ("Command rejected by safety allowlist or missing authorized workspace directory.".into(), "error")
                            }
                        }
                    }
                }
                alias => {
                    if let Some((srv, info)) = mcp_map.get(alias) {
                        let mcp_action = if info.read_only_hint {
                            ToolActionKind::ReadOnly
                        } else {
                            ToolActionKind::McpWrite
                        };
                        let decision = evaluate_permission(permission, mcp_action);
                        let _ = channel.send(AgentEvent::StepStarted {
                            step,
                            tool: info.name.clone(),
                            read_only: info.read_only_hint,
                            target: srv.name.clone(),
                            summary: format!("MCP ({}) · {}", srv.name, info.name),
                        });
                        if decision == PermissionDecision::DenyReadOnly {
                            tools_store.record_audit(
                                &app,
                                "mcp",
                                &info.name,
                                &srv.name,
                                false,
                                "blocked_read_only",
                                started.elapsed().as_millis() as u64,
                                "blocked by read_only permission",
                            );
                            (
                                "Blocked: current permission is read_only. MCP write tools are not allowed."
                                    .into(),
                                "rejected",
                            )
                        } else {
                            let approved = if decision == PermissionDecision::AllowAuto {
                                true
                            } else {
                                let approval_id = format!("appr-{}-{step}", now_ms());
                                let rx = store.register_approval(approval_id.clone())?;
                                let _ = channel.send(AgentEvent::ApprovalRequired {
                                    approval_id: approval_id.clone(),
                                    step,
                                    action_kind: "mcp_write".into(),
                                    tool: info.name.clone(),
                                    target: srv.name.clone(),
                                    detail: format!(
                                        "MCP Server: {}\nTool: {}\nArgs: {}",
                                        srv.name,
                                        info.name,
                                        serde_json::to_string_pretty(&parsed_args)
                                            .unwrap_or_default()
                                    ),
                                });
                                match await_user_approval(&store, approval_id, rx, &mut cancel_rx)
                                    .await
                                {
                                    Ok(v) => v,
                                    Err(_) => {
                                        let _ = channel.send(AgentEvent::Cancelled);
                                        return Ok(());
                                    }
                                }
                            };
                            if !approved {
                                tools_store.record_audit(
                                    &app,
                                    "mcp",
                                    &info.name,
                                    &srv.name,
                                    false,
                                    "denied",
                                    started.elapsed().as_millis() as u64,
                                    "rejected by user",
                                );
                                ("User rejected MCP write tool call.".into(), "rejected")
                            } else {
                                match mcp::call_server_tool(srv, &info.name, parsed_args).await {
                                    Ok((text, dur)) => {
                                        tools_store.record_audit(
                                            &app,
                                            "mcp",
                                            &info.name,
                                            &srv.name,
                                            true,
                                            "ok",
                                            dur,
                                            if info.read_only_hint {
                                                "mcp read-only call ok"
                                            } else {
                                                "mcp call ok"
                                            },
                                        );
                                        (text, "ok")
                                    }
                                    Err(e) => {
                                        tools_store.record_audit(
                                            &app,
                                            "mcp",
                                            &info.name,
                                            &srv.name,
                                            true,
                                            "error",
                                            started.elapsed().as_millis() as u64,
                                            &format!("{e:?}"),
                                        );
                                        (format!("MCP error: {e:?}"), "error")
                                    }
                                }
                            }
                        }
                    } else {
                        ("Unknown tool requested.".into(), "error")
                    }
                }
            };

            let bounded_result = truncate_str(&result_text, MAX_TOOL_RESULT_CHARS);
            let _ = channel.send(AgentEvent::StepFinished {
                step,
                tool: tc.name.clone(),
                status: status_label.to_owned(),
                duration_ms: started.elapsed().as_millis() as u64,
                output_preview: truncate_str(&bounded_result, 600),
            });
            messages.push(json!({
                "role": "tool",
                "tool_call_id": tc.id,
                "name": tc.name,
                "content": bounded_result
            }));
        }
    }

    let _ = channel.send(AgentEvent::Completed {
        final_text: if final_text.is_empty() {
            format!("已达到单轮最大 {MAX_AGENT_STEPS} 步安全上限，请查看上方工具步骤卡片。")
        } else {
            final_text
        },
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn command_guard_blocks_shells_privilege_tools_and_git_writes() {
        for forbidden in [
            "cmd",
            "powershell",
            "pwsh",
            "runas",
            "format",
            "shutdown",
            "del",
        ] {
            assert!(
                validate_safe_command(forbidden, &[]).is_err(),
                "{forbidden}"
            );
        }
        assert!(validate_safe_command("git", &["push".into()]).is_err());
        assert!(validate_safe_command("git", &["reset".into(), "--hard".into()]).is_err());
        assert!(validate_safe_command(
            "git",
            &["-c".into(), "core.sshCommand=bad".into(), "status".into()]
        )
        .is_err());
        assert!(validate_safe_command("git", &["status".into(), "--short".into()]).is_ok());
        assert!(validate_safe_command("cargo", &["--version".into()]).is_ok());
        assert!(validate_safe_command("python", &["--version".into()]).is_ok());
    }

    #[tokio::test]
    async fn approval_gate_requires_explicit_decision_and_honors_reject_and_cancel() {
        let store = LocalComputerStore::default();
        let (_tx, mut cancel_rx) = watch::channel(false);

        let rx1 = store.register_approval("appr-1".into()).unwrap();
        store.resolve_approval("appr-1", true).unwrap();
        assert!(
            await_user_approval(&store, "appr-1".into(), rx1, &mut cancel_rx)
                .await
                .unwrap()
        );

        let rx2 = store.register_approval("appr-2".into()).unwrap();
        store.resolve_approval("appr-2", false).unwrap();
        assert!(
            !await_user_approval(&store, "appr-2".into(), rx2, &mut cancel_rx)
                .await
                .unwrap()
        );
    }

    #[test]
    fn four_tier_permission_matrix_enforces_claude_codex_boundaries() {
        use AgentPermission::*;
        use PermissionDecision::*;
        use ToolActionKind::*;

        // ReadOnly: only read-only allowed, everything else denied
        assert_eq!(
            evaluate_permission(AgentPermission::ReadOnly, ToolActionKind::ReadOnly),
            AllowAuto
        );
        assert_eq!(
            evaluate_permission(AgentPermission::ReadOnly, FileWrite),
            DenyReadOnly
        );
        assert_eq!(
            evaluate_permission(AgentPermission::ReadOnly, FileDelete),
            DenyReadOnly
        );
        assert_eq!(
            evaluate_permission(AgentPermission::ReadOnly, Command),
            DenyReadOnly
        );
        assert_eq!(
            evaluate_permission(AgentPermission::ReadOnly, McpWrite),
            DenyReadOnly
        );

        // Ask (default): every mutation/command requires explicit approval
        assert_eq!(
            evaluate_permission(Ask, ToolActionKind::ReadOnly),
            AllowAuto
        );
        assert_eq!(evaluate_permission(Ask, FileWrite), RequireApproval);
        assert_eq!(evaluate_permission(Ask, FileDelete), RequireApproval);
        assert_eq!(evaluate_permission(Ask, Command), RequireApproval);
        assert_eq!(evaluate_permission(Ask, McpWrite), RequireApproval);

        // AutoEdit: file writes auto-apply; delete/command/MCP write still ask
        assert_eq!(evaluate_permission(AutoEdit, FileWrite), AllowAuto);
        assert_eq!(evaluate_permission(AutoEdit, FileDelete), RequireApproval);
        assert_eq!(evaluate_permission(AutoEdit, Command), RequireApproval);
        assert_eq!(evaluate_permission(AutoEdit, McpWrite), RequireApproval);

        // FullAllow: auto-approves within whitelist & safety guardrails
        assert_eq!(evaluate_permission(FullAllow, FileWrite), AllowAuto);
        assert_eq!(evaluate_permission(FullAllow, FileDelete), AllowAuto);
        assert_eq!(evaluate_permission(FullAllow, Command), AllowAuto);
        assert_eq!(evaluate_permission(FullAllow, McpWrite), AllowAuto);
    }
}
