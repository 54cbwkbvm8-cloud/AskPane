use crate::{error::Error, local_tools::LocalToolsStore, projects, ui_preferences};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashSet,
    io::{Read, Write},
    path::{Path, PathBuf},
    process::Stdio,
    sync::Mutex,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tokio::{
    io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader},
    process::Command,
};

const SERVERS_FILE: &str = "mcp-servers-v1.json";
const FILE_LIMIT_BYTES: usize = 256 * 1024;
const MAX_SERVERS: usize = 20;
const MAX_ARGS: usize = 24;
const MAX_RPC_LINE_BYTES: usize = 128 * 1024;
const MAX_TOOL_OUTPUT_BYTES: usize = 24 * 1024;
const DISCOVER_TIMEOUT: Duration = Duration::from_secs(15);
const CALL_TIMEOUT: Duration = Duration::from_secs(25);

#[derive(Default)]
pub struct McpStore {
    lock: Mutex<()>,
    approved_exes: Mutex<HashSet<PathBuf>>,
    approved_dirs: Mutex<HashSet<PathBuf>>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct McpToolInfo {
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub read_only_hint: bool,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct McpServerConfig {
    pub id: String,
    pub name: String,
    pub executable: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub working_dir: Option<String>,
    pub enabled: bool,
    #[serde(default)]
    pub pending_review: bool,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub allow_write_tools: bool,
    #[serde(default)]
    pub tools: Vec<McpToolInfo>,
    #[serde(default)]
    pub last_status: Option<String>,
    #[serde(default)]
    pub last_checked_at: Option<u64>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub struct ImportedMcpSpec {
    pub name: String,
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub working_dir: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct McpSnapshot {
    pub schema_version: u8,
    pub servers: Vec<McpServerConfig>,
}

impl Default for McpSnapshot {
    fn default() -> Self {
        Self {
            schema_version: 1,
            servers: Vec::new(),
        }
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct NativeExtensionStatus {
    pub ocr_ready: bool,
    pub voice_ready: bool,
    pub pet_connected: bool,
    pub pet_visible: Option<bool>,
}

#[derive(Clone, Debug, Serialize)]
pub struct ExtensionsSnapshot {
    pub native: NativeExtensionStatus,
    pub config: crate::local_tools::ExtensionsConfig,
    pub mcp: McpSnapshot,
    pub audit: Vec<crate::local_tools::AuditEntry>,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum ExtensionAction {
    Read,
    SetBuiltins {
        #[serde(default)]
        fs_enabled: Option<bool>,
        #[serde(default)]
        git_enabled: Option<bool>,
        #[serde(default)]
        command_enabled: Option<bool>,
    },
    PickAllowedRoot,
    RemoveAllowedRoot {
        root: String,
    },
    PickMcpExecutable,
    PickMcpWorkingDir,
    AddMcpServer {
        name: String,
        executable: String,
        #[serde(default)]
        args: Vec<String>,
        #[serde(default)]
        working_dir: Option<String>,
        #[serde(default)]
        allow_write_tools: bool,
    },
    SetMcpEnabled {
        id: String,
        enabled: bool,
    },
    ImportMcpConfig {
        config_text: String,
    },
    ApprovePendingMcp {
        id: String,
    },
    RemoveMcpServer {
        id: String,
    },
    TestMcpServer {
        id: String,
    },
    ClearAudit,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ExtensionReply {
    Snapshot { snapshot: ExtensionsSnapshot },
    Picked { path: Option<String> },
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

fn display_path(path: &Path) -> String {
    let raw = path.to_string_lossy();
    raw.strip_prefix(r"\\?\").unwrap_or(&raw).to_owned()
}

fn servers_path(app: &AppHandle) -> Result<PathBuf, Error> {
    Ok(ui_preferences::directory(app)?.join(SERVERS_FILE))
}

fn read_mcp(path: &Path) -> Result<McpSnapshot, Error> {
    if !path.exists() {
        return Ok(McpSnapshot::default());
    }
    let file = std::fs::File::open(path)?;
    let mut bytes = Vec::new();
    file.take((FILE_LIMIT_BYTES + 1) as u64)
        .read_to_end(&mut bytes)?;
    if bytes.len() > FILE_LIMIT_BYTES {
        return Err(Error::UiConfiguration);
    }
    let snap: McpSnapshot = serde_json::from_slice(&bytes).map_err(|_| Error::UiConfiguration)?;
    if snap.schema_version != 1 || snap.servers.len() > MAX_SERVERS {
        return Err(Error::UiConfiguration);
    }
    Ok(snap)
}

fn write_mcp(path: &Path, snap: &McpSnapshot) -> Result<(), Error> {
    let payload = serde_json::to_vec_pretty(snap).map_err(|_| Error::Io)?;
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

const BLOCKED_MCP_SHELLS: &[&str] = &[
    "cmd",
    "cmd.exe",
    "powershell",
    "powershell.exe",
    "pwsh",
    "pwsh.exe",
    "bash",
    "sh",
    "zsh",
    "wsl",
    "wsl.exe",
    "wscript",
    "wscript.exe",
    "cscript",
    "cscript.exe",
    "mshta",
    "mshta.exe",
    "rundll32",
    "rundll32.exe",
    "regsvr32",
    "regsvr32.exe",
];

fn is_blocked_shell_command(cmd: &str) -> bool {
    let lower = cmd.trim().to_ascii_lowercase();
    let base = Path::new(&lower)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(&lower);
    BLOCKED_MCP_SHELLS.contains(&base)
}

fn validate_imported_command(cmd: &str) -> Result<String, Error> {
    let trimmed = cmd.trim();
    if trimmed.is_empty()
        || trimmed.len() > 260
        || trimmed.chars().any(char::is_control)
        || is_blocked_shell_command(trimmed)
    {
        return Err(Error::BadInput);
    }
    Ok(trimmed.to_owned())
}

fn unquote_toml_string(raw: &str) -> Option<String> {
    let s = raw.trim();
    if s.len() >= 2 && s.starts_with('"') && s.ends_with('"') {
        serde_json::from_str::<String>(s).ok()
    } else if s.len() >= 2 && s.starts_with('\'') && s.ends_with('\'') {
        Some(s[1..s.len() - 1].to_owned())
    } else {
        None
    }
}

fn strip_toml_comment(line: &str) -> &str {
    let mut in_double = false;
    let mut in_single = false;
    let mut escaped = false;
    for (idx, ch) in line.char_indices() {
        if escaped {
            escaped = false;
            continue;
        }
        if ch == '\\' && in_double {
            escaped = true;
            continue;
        }
        if ch == '"' && !in_single {
            in_double = !in_double;
        } else if ch == '\'' && !in_double {
            in_single = !in_single;
        } else if ch == '#' && !in_double && !in_single {
            return &line[..idx];
        }
    }
    line
}

fn parse_toml_string_array(raw: &str) -> Result<Vec<String>, Error> {
    let trimmed = raw.trim();
    if !trimmed.starts_with('[') || !trimmed.ends_with(']') {
        return Err(Error::BadInput);
    }
    let inner = &trimmed[1..trimmed.len() - 1];
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut quote: Option<char> = None;
    let mut escaped = false;
    for ch in inner.chars() {
        if let Some(q) = quote {
            if escaped {
                cur.push(ch);
                escaped = false;
                continue;
            }
            if ch == '\\' && q == '"' {
                escaped = true;
                continue;
            }
            if ch == q {
                out.push(cur.clone());
                cur.clear();
                quote = None;
            } else {
                cur.push(ch);
            }
        } else if ch == '"' || ch == '\'' {
            quote = Some(ch);
        }
    }
    if quote.is_some() {
        return Err(Error::BadInput);
    }
    validate_args(&out)
}

/// Parse Claude `mcpServers` JSON or Codex `config.toml` `[mcp_servers.*]` definitions.
pub fn parse_mcp_config_text(raw: &str) -> Result<(Vec<ImportedMcpSpec>, &'static str), Error> {
    let trimmed = raw.trim().trim_start_matches('\u{feff}');
    if trimmed.is_empty() || trimmed.len() > 64 * 1024 {
        return Err(Error::BadInput);
    }
    if trimmed.starts_with('{') {
        let val: Value = serde_json::from_str(trimmed).map_err(|_| Error::BadInput)?;
        let obj = val.as_object().ok_or(Error::BadInput)?;
        let map = obj
            .get("mcpServers")
            .and_then(Value::as_object)
            .or_else(|| obj.get("mcp_servers").and_then(Value::as_object))
            .unwrap_or(obj);
        let mut specs = Vec::new();
        for (name, entry) in map {
            let Some(cfg) = entry.as_object() else {
                continue;
            };
            let Some(cmd) = cfg.get("command").and_then(Value::as_str) else {
                continue;
            };
            let clean_name = name.trim();
            if clean_name.is_empty() || clean_name.chars().count() > 64 {
                return Err(Error::BadInput);
            }
            let command = validate_imported_command(cmd)?;
            let raw_args: Vec<String> = cfg
                .get("args")
                .and_then(Value::as_array)
                .map(|arr| {
                    arr.iter()
                        .filter_map(|v| v.as_str().map(ToOwned::to_owned))
                        .collect()
                })
                .unwrap_or_default();
            let args = validate_args(&raw_args)?;
            let working_dir = cfg
                .get("cwd")
                .or_else(|| cfg.get("working_dir"))
                .and_then(Value::as_str)
                .map(|s| s.trim().to_owned())
                .filter(|s| !s.is_empty());
            specs.push(ImportedMcpSpec {
                name: clean_name.to_owned(),
                command,
                args,
                working_dir,
            });
        }
        if specs.is_empty() {
            return Err(Error::BadInput);
        }
        return Ok((specs, "claude_json"));
    }

    // Codex TOML: [mcp_servers.<name>] or [mcp_servers."<name>"]
    let mut specs = Vec::new();
    let mut current_name: Option<String> = None;
    let mut cur_cmd: Option<String> = None;
    let mut cur_args: Vec<String> = Vec::new();
    let mut cur_cwd: Option<String> = None;
    let mut pending_array: Option<String> = None;

    let flush = |name: &mut Option<String>,
                 cmd: &mut Option<String>,
                 args: &mut Vec<String>,
                 cwd: &mut Option<String>,
                 out: &mut Vec<ImportedMcpSpec>|
     -> Result<(), Error> {
        if let Some(n) = name.take() {
            if let Some(c) = cmd.take() {
                out.push(ImportedMcpSpec {
                    name: n,
                    command: validate_imported_command(&c)?,
                    args: validate_args(args)?,
                    working_dir: cwd.take(),
                });
            }
        }
        args.clear();
        *cwd = None;
        Ok(())
    };

    for raw_line in trimmed.lines() {
        let line = strip_toml_comment(raw_line).trim();
        if line.is_empty() {
            continue;
        }
        if let Some(mut buf) = pending_array.take() {
            buf.push(' ');
            buf.push_str(line);
            if buf.contains(']') {
                cur_args = parse_toml_string_array(&buf)?;
            } else {
                pending_array = Some(buf);
            }
            continue;
        }
        if line.starts_with('[') && line.ends_with(']') {
            flush(
                &mut current_name,
                &mut cur_cmd,
                &mut cur_args,
                &mut cur_cwd,
                &mut specs,
            )?;
            let header = line[1..line.len() - 1].trim();
            if let Some(rest) = header.strip_prefix("mcp_servers.") {
                let server_name =
                    unquote_toml_string(rest).unwrap_or_else(|| rest.trim().to_owned());
                if !server_name.is_empty()
                    && !server_name.contains('.')
                    && server_name.chars().count() <= 64
                {
                    current_name = Some(server_name);
                }
            }
            continue;
        }
        if current_name.is_none() {
            continue;
        }
        if let Some((k, v)) = line.split_once('=') {
            let key = k.trim();
            let val = v.trim();
            match key {
                "command" => {
                    cur_cmd = unquote_toml_string(val);
                }
                "args" => {
                    if val.starts_with('[') && val.ends_with(']') {
                        cur_args = parse_toml_string_array(val)?;
                    } else if val.starts_with('[') {
                        pending_array = Some(val.to_owned());
                    }
                }
                "cwd" | "working_dir" => {
                    cur_cwd = unquote_toml_string(val).filter(|s| !s.trim().is_empty());
                }
                _ => {}
            }
        }
    }
    flush(
        &mut current_name,
        &mut cur_cmd,
        &mut cur_args,
        &mut cur_cwd,
        &mut specs,
    )?;
    if specs.is_empty() {
        return Err(Error::BadInput);
    }
    Ok((specs, "codex_toml"))
}

fn validate_executable(path: &Path) -> Result<PathBuf, Error> {
    if !path.is_absolute() || !path.is_file() {
        return Err(Error::BadInput);
    }
    if is_blocked_shell_command(&path.to_string_lossy()) {
        return Err(Error::BadInput);
    }
    #[cfg(windows)]
    if !crate::file_picker::is_local_path(path) {
        return Err(Error::BadInput);
    }
    let canon = std::fs::canonicalize(path).map_err(|_| Error::BadInput)?;
    let ext = canon
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if cfg!(windows) && ext != "exe" {
        return Err(Error::BadInput);
    }
    Ok(canon)
}

fn validate_args(args: &[String]) -> Result<Vec<String>, Error> {
    if args.len() > MAX_ARGS {
        return Err(Error::BadInput);
    }
    let mut cleaned = Vec::with_capacity(args.len());
    for arg in args {
        if arg.len() > 512 || arg.chars().any(char::is_control) {
            return Err(Error::BadInput);
        }
        cleaned.push(arg.clone());
    }
    Ok(cleaned)
}

async fn write_rpc_line<W: AsyncWrite + Unpin>(writer: &mut W, msg: &Value) -> Result<(), Error> {
    let mut line = serde_json::to_string(msg).map_err(|_| Error::Protocol)?;
    line.push('\n');
    writer.write_all(line.as_bytes()).await?;
    writer.flush().await?;
    Ok(())
}

async fn read_rpc_response<R: AsyncRead + Unpin>(
    reader: &mut BufReader<R>,
    expected_id: u64,
) -> Result<Value, Error> {
    for _ in 0..32 {
        let mut line = String::new();
        let n = reader.read_line(&mut line).await?;
        if n == 0 {
            return Err(Error::Exited);
        }
        if line.len() > MAX_RPC_LINE_BYTES {
            return Err(Error::Protocol);
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        // Skip non-JSON diagnostic lines or notifications until matching response id arrives.
        let Ok(val) = serde_json::from_str::<Value>(trimmed) else {
            continue;
        };
        if val.get("jsonrpc").and_then(Value::as_str) != Some("2.0") {
            continue;
        }
        if val.get("id").and_then(Value::as_u64) == Some(expected_id) {
            if val.get("error").is_some() {
                return Err(Error::Protocol);
            }
            return val.get("result").cloned().ok_or(Error::Protocol);
        }
    }
    Err(Error::Protocol)
}

pub async fn mcp_handshake_and_list<R, W>(
    reader: &mut BufReader<R>,
    writer: &mut W,
) -> Result<Vec<McpToolInfo>, Error>
where
    R: AsyncRead + Unpin,
    W: AsyncWrite + Unpin,
{
    write_rpc_line(
        writer,
        &json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2024-11-05",
                "capabilities": {},
                "clientInfo": { "name": "AskPane", "version": "1.2.0" }
            }
        }),
    )
    .await?;
    let _init = read_rpc_response(reader, 1).await?;
    write_rpc_line(
        writer,
        &json!({
            "jsonrpc": "2.0",
            "method": "notifications/initialized"
        }),
    )
    .await?;
    write_rpc_line(
        writer,
        &json!({
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/list",
            "params": {}
        }),
    )
    .await?;
    let result = read_rpc_response(reader, 2).await?;
    let tools_arr = result
        .get("tools")
        .and_then(Value::as_array)
        .ok_or(Error::Protocol)?;
    let mut out = Vec::new();
    for item in tools_arr.iter().take(64) {
        let Some(name) = item.get("name").and_then(Value::as_str) else {
            continue;
        };
        if name.is_empty() || name.len() > 128 {
            continue;
        }
        let desc = item
            .get("description")
            .and_then(Value::as_str)
            .unwrap_or("")
            .chars()
            .take(300)
            .collect();
        let read_only_hint = item
            .get("annotations")
            .and_then(|a| a.get("readOnlyHint"))
            .and_then(Value::as_bool)
            .unwrap_or(false);
        out.push(McpToolInfo {
            name: name.to_owned(),
            description: desc,
            read_only_hint,
        });
    }
    Ok(out)
}

pub async fn mcp_handshake_and_call<R, W>(
    reader: &mut BufReader<R>,
    writer: &mut W,
    tool_name: &str,
    arguments: Value,
) -> Result<String, Error>
where
    R: AsyncRead + Unpin,
    W: AsyncWrite + Unpin,
{
    write_rpc_line(
        writer,
        &json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2024-11-05",
                "capabilities": {},
                "clientInfo": { "name": "AskPane", "version": "1.2.0" }
            }
        }),
    )
    .await?;
    let _init = read_rpc_response(reader, 1).await?;
    write_rpc_line(
        writer,
        &json!({
            "jsonrpc": "2.0",
            "method": "notifications/initialized"
        }),
    )
    .await?;
    write_rpc_line(
        writer,
        &json!({
            "jsonrpc": "2.0",
            "id": 2,
            "method": "tools/call",
            "params": {
                "name": tool_name,
                "arguments": arguments
            }
        }),
    )
    .await?;
    let result = read_rpc_response(reader, 2).await?;
    let mut parts = Vec::new();
    if let Some(content) = result.get("content").and_then(Value::as_array) {
        for block in content {
            if let Some(text) = block.get("text").and_then(Value::as_str) {
                parts.push(text.to_owned());
            }
        }
    }
    let joined = if parts.is_empty() {
        serde_json::to_string(&result).unwrap_or_default()
    } else {
        parts.join("\n")
    };
    if joined.len() <= MAX_TOOL_OUTPUT_BYTES {
        Ok(joined)
    } else {
        let mut end = MAX_TOOL_OUTPUT_BYTES;
        while end > 0 && !joined.is_char_boundary(end) {
            end -= 1;
        }
        Ok(format!("{}\n...(output truncated)", &joined[..end]))
    }
}

fn build_mcp_command(server: &McpServerConfig) -> Result<Command, Error> {
    if server.pending_review {
        return Err(Error::BadInput);
    }
    let exe = validate_executable(Path::new(&server.executable))?;
    let args = validate_args(&server.args)?;
    let mut cmd = Command::new(exe);
    cmd.args(&args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    if let Some(dir) = server.working_dir.as_deref() {
        let canon = projects::validate_project_directory(Path::new(dir))?;
        cmd.current_dir(canon);
    }
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000);
    Ok(cmd)
}

pub async fn discover_server_tools(server: &McpServerConfig) -> Result<Vec<McpToolInfo>, Error> {
    let mut cmd = build_mcp_command(server)?;
    #[cfg(windows)]
    let (mut child, _job) = crate::child_job::spawn(&mut cmd).await?;
    #[cfg(not(windows))]
    let mut child = cmd.spawn()?;
    let mut stdin = child.stdin.take().ok_or(Error::Io)?;
    let stdout = child.stdout.take().ok_or(Error::Io)?;
    let mut reader = BufReader::new(stdout);
    let outcome = tokio::time::timeout(
        DISCOVER_TIMEOUT,
        mcp_handshake_and_list(&mut reader, &mut stdin),
    )
    .await;
    drop(stdin);
    let _ = child.kill().await;
    let _ = child.wait().await;
    match outcome {
        Ok(res) => res,
        Err(_) => Err(Error::Timeout),
    }
}

pub async fn call_server_tool(
    server: &McpServerConfig,
    tool_name: &str,
    arguments: Value,
) -> Result<(String, u64), Error> {
    let started = Instant::now();
    let mut cmd = build_mcp_command(server)?;
    #[cfg(windows)]
    let (mut child, _job) = crate::child_job::spawn(&mut cmd).await?;
    #[cfg(not(windows))]
    let mut child = cmd.spawn()?;
    let mut stdin = child.stdin.take().ok_or(Error::Io)?;
    let stdout = child.stdout.take().ok_or(Error::Io)?;
    let mut reader = BufReader::new(stdout);
    let outcome = tokio::time::timeout(
        CALL_TIMEOUT,
        mcp_handshake_and_call(&mut reader, &mut stdin, tool_name, arguments),
    )
    .await;
    drop(stdin);
    let _ = child.kill().await;
    let _ = child.wait().await;
    let elapsed = started.elapsed().as_millis() as u64;
    match outcome {
        Ok(Ok(text)) => Ok((text, elapsed)),
        Ok(Err(err)) => Err(err),
        Err(_) => Err(Error::Timeout),
    }
}

impl McpStore {
    pub fn read_servers(&self, app: &AppHandle) -> Result<McpSnapshot, Error> {
        let _guard = self.lock.lock().map_err(|_| Error::Io)?;
        read_mcp(&servers_path(app)?)
    }

    pub fn import_pending_servers(
        &self,
        app: &AppHandle,
        specs: Vec<ImportedMcpSpec>,
        source: &str,
    ) -> Result<usize, Error> {
        let _guard = self.lock.lock().map_err(|_| Error::Io)?;
        let path = servers_path(app)?;
        let mut snap = read_mcp(&path)?;
        let now = now_ms();
        let mut added = 0usize;
        for (idx, spec) in specs.into_iter().enumerate() {
            if snap.servers.len() >= MAX_SERVERS {
                break;
            }
            let cmd = validate_imported_command(&spec.command)?;
            let args = validate_args(&spec.args)?;
            if snap
                .servers
                .iter()
                .any(|s| s.name == spec.name && s.executable == cmd)
            {
                continue;
            }
            snap.servers.insert(
                0,
                McpServerConfig {
                    id: format!("mcp-imp-{now}-{}", snap.servers.len() + idx),
                    name: spec.name,
                    executable: cmd,
                    args,
                    working_dir: spec.working_dir,
                    enabled: false,
                    pending_review: true,
                    source: Some(source.to_owned()),
                    allow_write_tools: false,
                    tools: Vec::new(),
                    last_status: Some("pending_review".to_owned()),
                    last_checked_at: None,
                },
            );
            added += 1;
        }
        write_mcp(&path, &snap)?;
        Ok(added)
    }
}

async fn probe_native_status(app: &AppHandle) -> NativeExtensionStatus {
    #[cfg(windows)]
    let ocr_ready = crate::ocr::is_available();
    #[cfg(not(windows))]
    let ocr_ready = false;

    let voice_ready = ui_preferences::directory(app)
        .map(|dir| {
            let model_dir = dir.join("models/sensevoice-small-int8");
            model_dir.join("model.int8.onnx").is_file() && model_dir.join("tokens.txt").is_file()
        })
        .unwrap_or(false);

    #[cfg(windows)]
    let (pet_connected, pet_visible) = {
        let st = app.state::<crate::pet::Pet>().quick_status().await;
        let json = serde_json::to_value(&st).unwrap_or_default();
        let trusted = json
            .get("trusted")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let visible = json.get("visible").and_then(Value::as_bool);
        (trusted, visible)
    };
    #[cfg(not(windows))]
    let (pet_connected, pet_visible) = (false, None);

    NativeExtensionStatus {
        ocr_ready,
        voice_ready,
        pet_connected,
        pet_visible,
    }
}

async fn build_snapshot(
    app: &AppHandle,
    tools: &LocalToolsStore,
    mcp: &McpStore,
) -> Result<ExtensionsSnapshot, Error> {
    let native = probe_native_status(app).await;
    let config = tools.read_config(app)?;
    let mcp_snap = mcp.read_servers(app)?;
    let audit = tools.read_audit(app)?;
    Ok(ExtensionsSnapshot {
        native,
        config,
        mcp: mcp_snap,
        audit,
    })
}

#[tauri::command]
pub async fn extensions_manage(
    window: WebviewWindow,
    app: AppHandle,
    tools: State<'_, LocalToolsStore>,
    mcp: State<'_, McpStore>,
    action: ExtensionAction,
) -> Result<ExtensionReply, Error> {
    if window.label() != "main" {
        return Err(Error::Identity);
    }
    #[cfg(windows)]
    if app.state::<crate::Shutdown>().started() {
        return Err(Error::Cancelled);
    }

    match action {
        ExtensionAction::Read => Ok(ExtensionReply::Snapshot {
            snapshot: build_snapshot(&app, &tools, &mcp).await?,
        }),
        ExtensionAction::SetBuiltins {
            fs_enabled,
            git_enabled,
            command_enabled,
        } => {
            tools.update_flags(&app, fs_enabled, git_enabled, command_enabled)?;
            Ok(ExtensionReply::Snapshot {
                snapshot: build_snapshot(&app, &tools, &mcp).await?,
            })
        }
        ExtensionAction::PickAllowedRoot => {
            #[cfg(windows)]
            {
                let picked =
                    crate::file_picker::select_folder(window, "选择受控工具白名单目录").await?;
                if let Some(dir) = picked {
                    tools.approve_and_add_root(&app, &dir)?;
                }
            }
            Ok(ExtensionReply::Snapshot {
                snapshot: build_snapshot(&app, &tools, &mcp).await?,
            })
        }
        ExtensionAction::RemoveAllowedRoot { root } => {
            tools.remove_root(&app, &root)?;
            Ok(ExtensionReply::Snapshot {
                snapshot: build_snapshot(&app, &tools, &mcp).await?,
            })
        }
        ExtensionAction::PickMcpExecutable => {
            #[cfg(windows)]
            {
                let picked = crate::file_picker::select_files(
                    window,
                    "选择本地 stdio MCP 可执行程序",
                    "可执行程序\0*.exe\0",
                    false,
                )
                .await?
                .into_iter()
                .next();
                if let Some(exe) = picked {
                    let canon = validate_executable(&exe)?;
                    let display = display_path(&canon);
                    if let Ok(mut set) = mcp.approved_exes.lock() {
                        set.insert(canon);
                    }
                    return Ok(ExtensionReply::Picked {
                        path: Some(display),
                    });
                }
            }
            Ok(ExtensionReply::Picked { path: None })
        }
        ExtensionAction::PickMcpWorkingDir => {
            #[cfg(windows)]
            {
                let picked =
                    crate::file_picker::select_folder(window, "选择 MCP 服务工作目录").await?;
                if let Some(dir) = picked {
                    let canon = projects::validate_project_directory(&dir)?;
                    let display = display_path(&canon);
                    if let Ok(mut set) = mcp.approved_dirs.lock() {
                        set.insert(canon);
                    }
                    return Ok(ExtensionReply::Picked {
                        path: Some(display),
                    });
                }
            }
            Ok(ExtensionReply::Picked { path: None })
        }
        ExtensionAction::AddMcpServer {
            name,
            executable,
            args,
            working_dir,
            allow_write_tools,
        } => {
            let clean_name: String = name
                .split_whitespace()
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(" ");
            if clean_name.is_empty()
                || clean_name.chars().count() > 64
                || clean_name.chars().any(char::is_control)
            {
                return Err(Error::BadInput);
            }
            let canon_exe = validate_executable(Path::new(&executable))?;
            {
                let approved = mcp.approved_exes.lock().map_err(|_| Error::Io)?;
                if !approved.contains(&canon_exe) {
                    return Err(Error::BadInput);
                }
            }
            let clean_args = validate_args(&args)?;
            let clean_dir = match working_dir
                .map(|v| v.trim().to_owned())
                .filter(|v| !v.is_empty())
            {
                Some(raw) => {
                    let canon = projects::validate_project_directory(Path::new(&raw))?;
                    let approved = mcp.approved_dirs.lock().map_err(|_| Error::Io)?;
                    if !approved.contains(&canon) {
                        return Err(Error::BadInput);
                    }
                    Some(display_path(&canon))
                }
                None => None,
            };
            {
                let _guard = mcp.lock.lock().map_err(|_| Error::Io)?;
                let path = servers_path(&app)?;
                let mut snap = read_mcp(&path)?;
                if snap.servers.len() >= MAX_SERVERS {
                    return Err(Error::BadInput);
                }
                let now = now_ms();
                snap.servers.insert(
                    0,
                    McpServerConfig {
                        id: format!("mcp-{now}-{}", snap.servers.len()),
                        name: clean_name,
                        executable: display_path(&canon_exe),
                        args: clean_args,
                        working_dir: clean_dir,
                        enabled: true,
                        pending_review: false,
                        source: Some("manual".to_owned()),
                        allow_write_tools,
                        tools: Vec::new(),
                        last_status: None,
                        last_checked_at: None,
                    },
                );
                write_mcp(&path, &snap)?;
            }
            Ok(ExtensionReply::Snapshot {
                snapshot: build_snapshot(&app, &tools, &mcp).await?,
            })
        }
        ExtensionAction::SetMcpEnabled { id, enabled } => {
            {
                let _guard = mcp.lock.lock().map_err(|_| Error::Io)?;
                let path = servers_path(&app)?;
                let mut snap = read_mcp(&path)?;
                let Some(srv) = snap.servers.iter_mut().find(|s| s.id == id) else {
                    return Err(Error::BadInput);
                };
                if srv.pending_review && enabled {
                    return Err(Error::BadInput);
                }
                srv.enabled = enabled;
                write_mcp(&path, &snap)?;
            }
            Ok(ExtensionReply::Snapshot {
                snapshot: build_snapshot(&app, &tools, &mcp).await?,
            })
        }
        ExtensionAction::ImportMcpConfig { config_text } => {
            let (specs, source) = parse_mcp_config_text(&config_text)?;
            mcp.import_pending_servers(&app, specs, source)?;
            Ok(ExtensionReply::Snapshot {
                snapshot: build_snapshot(&app, &tools, &mcp).await?,
            })
        }
        ExtensionAction::ApprovePendingMcp { id } => {
            {
                let _guard = mcp.lock.lock().map_err(|_| Error::Io)?;
                let path = servers_path(&app)?;
                let mut snap = read_mcp(&path)?;
                let Some(srv) = snap.servers.iter_mut().find(|s| s.id == id) else {
                    return Err(Error::BadInput);
                };
                if is_blocked_shell_command(&srv.executable) {
                    return Err(Error::BadInput);
                }
                srv.pending_review = false;
                srv.enabled = true;
                srv.last_status = Some("approved".to_owned());
                write_mcp(&path, &snap)?;
            }
            Ok(ExtensionReply::Snapshot {
                snapshot: build_snapshot(&app, &tools, &mcp).await?,
            })
        }
        ExtensionAction::RemoveMcpServer { id } => {
            {
                let _guard = mcp.lock.lock().map_err(|_| Error::Io)?;
                let path = servers_path(&app)?;
                let mut snap = read_mcp(&path)?;
                let before = snap.servers.len();
                snap.servers.retain(|s| s.id != id);
                if snap.servers.len() == before {
                    return Err(Error::BadInput);
                }
                write_mcp(&path, &snap)?;
            }
            Ok(ExtensionReply::Snapshot {
                snapshot: build_snapshot(&app, &tools, &mcp).await?,
            })
        }
        ExtensionAction::TestMcpServer { id } => {
            let server = {
                let _guard = mcp.lock.lock().map_err(|_| Error::Io)?;
                read_mcp(&servers_path(&app)?)?
                    .servers
                    .into_iter()
                    .find(|s| s.id == id)
                    .ok_or(Error::BadInput)?
            };
            let started = Instant::now();
            let discovered = discover_server_tools(&server).await;
            let elapsed = started.elapsed().as_millis() as u64;
            let (status_str, discovered_tools, summary) = match discovered {
                Ok(list) => {
                    let msg = format!("connected ({} tools)", list.len());
                    ("connected".to_owned(), Some(list), msg)
                }
                Err(err) => ("error".to_owned(), None, format!("failed: {err:?}")),
            };
            tools.record_audit(
                &app,
                "mcp",
                "tools/list",
                &server.name,
                true,
                &status_str,
                elapsed,
                &summary,
            );
            {
                let _guard = mcp.lock.lock().map_err(|_| Error::Io)?;
                let path = servers_path(&app)?;
                let mut snap = read_mcp(&path)?;
                if let Some(srv) = snap.servers.iter_mut().find(|s| s.id == id) {
                    srv.last_status = Some(status_str);
                    srv.last_checked_at = Some(now_ms());
                    if let Some(list) = discovered_tools {
                        srv.tools = list;
                    }
                    write_mcp(&path, &snap)?;
                }
            }
            Ok(ExtensionReply::Snapshot {
                snapshot: build_snapshot(&app, &tools, &mcp).await?,
            })
        }
        ExtensionAction::ClearAudit => {
            tools.clear_audit(&app)?;
            Ok(ExtensionReply::Snapshot {
                snapshot: build_snapshot(&app, &tools, &mcp).await?,
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn jsonrpc_stdio_mcp_discovers_and_calls_tools_cleanly() {
        let (mut client_write, server_read) = tokio::io::duplex(4096);
        let (mut server_write, client_read) = tokio::io::duplex(4096);

        let server_task = tokio::spawn(async move {
            let mut reader = BufReader::new(server_read);
            let mut line = String::new();
            // 1. initialize
            reader.read_line(&mut line).await.unwrap();
            let req: Value = serde_json::from_str(&line).unwrap();
            assert_eq!(req["method"], "initialize");
            write_rpc_line(
                &mut server_write,
                &json!({
                    "jsonrpc": "2.0",
                    "id": 1,
                    "result": { "protocolVersion": "2024-11-05", "capabilities": { "tools": {} } }
                }),
            )
            .await
            .unwrap();
            // 2. notifications/initialized
            line.clear();
            reader.read_line(&mut line).await.unwrap();
            let notif: Value = serde_json::from_str(&line).unwrap();
            assert_eq!(notif["method"], "notifications/initialized");
            // 3. tools/list
            line.clear();
            reader.read_line(&mut line).await.unwrap();
            let req2: Value = serde_json::from_str(&line).unwrap();
            assert_eq!(req2["method"], "tools/list");
            write_rpc_line(
                &mut server_write,
                &json!({
                    "jsonrpc": "2.0",
                    "id": 2,
                    "result": {
                        "tools": [{
                            "name": "ping_tool",
                            "description": "Echo ping",
                            "annotations": { "readOnlyHint": true }
                        }]
                    }
                }),
            )
            .await
            .unwrap();
        });

        let mut reader = BufReader::new(client_read);
        let tools = mcp_handshake_and_list(&mut reader, &mut client_write)
            .await
            .unwrap();
        server_task.await.unwrap();
        assert_eq!(tools.len(), 1);
        assert_eq!(tools[0].name, "ping_tool");
        assert!(tools[0].read_only_hint);
    }

    #[tokio::test]
    async fn jsonrpc_stdio_mcp_tool_call_returns_bounded_text() {
        let (mut client_write, server_read) = tokio::io::duplex(4096);
        let (mut server_write, client_read) = tokio::io::duplex(4096);

        let server_task = tokio::spawn(async move {
            let mut reader = BufReader::new(server_read);
            let mut line = String::new();
            reader.read_line(&mut line).await.unwrap();
            write_rpc_line(
                &mut server_write,
                &json!({"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2024-11-05"}}),
            )
            .await
            .unwrap();
            line.clear();
            reader.read_line(&mut line).await.unwrap(); // initialized notification
            line.clear();
            reader.read_line(&mut line).await.unwrap(); // tools/call
            let call: Value = serde_json::from_str(&line).unwrap();
            assert_eq!(call["method"], "tools/call");
            assert_eq!(call["params"]["name"], "echo");
            write_rpc_line(
                &mut server_write,
                &json!({
                    "jsonrpc": "2.0",
                    "id": 2,
                    "result": { "content": [{ "type": "text", "text": "hello from mcp" }] }
                }),
            )
            .await
            .unwrap();
        });

        let mut reader = BufReader::new(client_read);
        let text = mcp_handshake_and_call(&mut reader, &mut client_write, "echo", json!({"x": 1}))
            .await
            .unwrap();
        server_task.await.unwrap();
        assert_eq!(text, "hello from mcp");
    }

    #[test]
    fn parses_claude_json_and_codex_toml_mcp_configs_and_blocks_shells() {
        let claude = r#"{
            "mcpServers": {
                "filesystem": {
                    "command": "C:\\Tools\\fs-mcp.exe",
                    "args": ["--readonly", "--root", "C:\\work"],
                    "cwd": "C:\\work"
                }
            }
        }"#;
        let (specs, src) = parse_mcp_config_text(claude).unwrap();
        assert_eq!(src, "claude_json");
        assert_eq!(specs.len(), 1);
        assert_eq!(specs[0].name, "filesystem");
        assert_eq!(specs[0].args, vec!["--readonly", "--root", "C:\\work"]);

        let codex = r#"
# Codex config.toml example
model = "gpt-6.3-astra"

[mcp_servers.docs_search]
command = "C:\\Tools\\docs-mcp.exe"
args = [
  "--stdio",
  "--index=local"
]
cwd = "C:\\docs"

[mcp_servers."git-helper"]
command = "git-mcp.exe"
args = ["--ro"]
"#;
        let (specs, src) = parse_mcp_config_text(codex).unwrap();
        assert_eq!(src, "codex_toml");
        assert_eq!(specs.len(), 2);
        assert_eq!(specs[0].name, "docs_search");
        assert_eq!(specs[0].args, vec!["--stdio", "--index=local"]);
        assert_eq!(specs[1].name, "git-helper");

        let evil_shell =
            r#"{"mcpServers":{"bad":{"command":"powershell.exe","args":["-c","calc"]}}}"#;
        assert_eq!(
            parse_mcp_config_text(evil_shell).err(),
            Some(Error::BadInput)
        );
    }
}
