use crate::{error::Error, ipc, sidecar::bundled};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::HashMap, process::Stdio, sync::Mutex, time::Duration};
use tauri::ipc::Channel;
use tokio::{io::AsyncRead, process::Command, sync::oneshot, time::timeout};

const OFFICIAL_PROVIDERS: [(&str, &str); 4] = [
    ("deepseek", "https://api.deepseek.com"),
    ("openai", "https://api.openai.com"),
    ("anthropic", "https://api.anthropic.com"),
    ("google", "https://generativelanguage.googleapis.com"),
];

fn valid_provider(value: &str) -> bool {
    matches!(
        value,
        "deepseek" | "openai" | "anthropic" | "google" | "compatible"
    )
}

fn official_origin(provider: &str) -> Option<&'static str> {
    OFFICIAL_PROVIDERS
        .iter()
        .find(|(name, _)| *name == provider)
        .map(|(_, origin)| *origin)
}

const VERSION: u8 = 2;
const FRAME_LIMIT: usize = 256 * 1024;
const START_LIMIT: Duration = Duration::from_secs(8);
const CANCEL_LIMIT: Duration = Duration::from_millis(800);
const EXIT_LIMIT: Duration = Duration::from_secs(1);
const REQUEST_LIMIT: Duration = Duration::from_secs(300);

#[derive(Default)]
pub struct AiService(Mutex<Requests>);

type Active = (u32, u32, Option<oneshot::Sender<()>>);

#[derive(Default)]
struct Requests {
    active: Option<Active>,
    closed: bool,
    latest: u32,
    early_cancel: Option<(u32, u32)>,
}

struct Reservation<'a>(&'a AiService);

impl Drop for Reservation<'_> {
    fn drop(&mut self) {
        if let Ok(mut requests) = (self.0).0.lock() {
            requests.active = None;
        }
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Message {
    role: String,
    content: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Start {
    id: u32,
    session: u32,
    pub(crate) text: String,
    history: Vec<Message>,
    #[serde(default, rename = "attachmentIds")]
    pub(crate) attachment_ids: Vec<u32>,
    #[cfg(windows)]
    #[serde(skip)]
    pub(crate) selected: Vec<crate::attachments::Confirmed>,
    #[cfg(windows)]
    #[serde(default, rename = "imageGrant")]
    pub(crate) image_grant: Option<String>,
    #[cfg(windows)]
    #[serde(skip)]
    pub(crate) picture: Option<Vec<u8>>,
    #[serde(default, rename = "projectId")]
    pub(crate) project_id: Option<String>,
    #[serde(default, rename = "pluginContext")]
    pub(crate) plugin_context: Option<String>,
    #[serde(skip)]
    pub(crate) project_instruction: Option<String>,
    #[serde(skip)]
    pub(crate) memory: Option<String>,
}

impl Start {
    fn validate(&self) -> Result<(), Error> {
        if self.id == 0
            || self.session == 0
            || self.text.trim().is_empty()
            || self.text.len() > 2000
            || self.history.len() > 32
            || !self.history.len().is_multiple_of(2)
        {
            return Err(Error::BadInput);
        }
        let mut bytes = 0;
        for (index, message) in self.history.iter().enumerate() {
            let user = index % 2 == 0;
            let role = if user { "user" } else { "assistant" };
            if message.role != role
                || message.content.trim().is_empty()
                || (user && message.content.len() > 2000)
            {
                return Err(Error::BadInput);
            }
            bytes += message.content.len();
        }
        if bytes > 48 * 1024 {
            return Err(Error::BadInput);
        }
        Ok(())
    }
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Status {
    credential: CredentialState,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    credentials: Option<HashMap<String, CredentialState>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    provider: Option<String>,
    model: String,
    mode: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    thinking_effort: Option<String>,
    streaming: bool,
    images: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    compatible_origin: Option<String>,
    timeout_seconds: u16,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
enum CredentialState {
    Configured,
    Missing,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Code {
    ApiKeyInvalid,
    InsufficientBalance,
    PermissionDenied,
    RateLimited,
    UnsupportedModel,
    InvalidRequest,
    ConnectError,
    DnsError,
    TlsError,
    NetworkError,
    ConnectTimeout,
    ReadTimeout,
    ServerError,
    InvalidResponse,
    ResponseLimit,
    InternalError,
    ProviderError,
    CredentialError,
    CredentialMissing,
    ProviderUnavailable,
    ConfigError,
    BadInput,
    BadVersion,
    AttachmentChanged,
    AttachmentInvalid,
    UnsafeUrl,
    RedirectBlocked,
    HttpError,
    UnsupportedContent,
    EmptyContent,
    ToolsUnsupported,
    NotFound,
    UnsafeFile,
}

fn deserialize_tool_arguments<'de, D>(deserializer: D) -> Result<String, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let val = Value::deserialize(deserializer)?;
    match val {
        Value::String(s) => Ok(s),
        other => serde_json::to_string(&other).map_err(serde::de::Error::custom),
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct AgentToolCall {
    pub id: String,
    pub name: String,
    #[serde(deserialize_with = "deserialize_tool_arguments")]
    pub arguments: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AgentTurnOutcome {
    pub text: String,
    #[serde(default)]
    pub tool_calls: Vec<AgentToolCall>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct CloudHealthInfo {
    pub endpoint: String,
    pub status: String,
    pub protocol_version: u32,
    pub runtime: String,
    pub os: String,
    pub max_task_seconds: u32,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct CloudArtifactInfo {
    pub name: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct CloudTaskResult {
    pub session_id: String,
    pub task_id: String,
    pub status: String,
    pub exit_code: Option<i32>,
    pub duration_ms: u64,
    pub output: String,
    #[serde(default)]
    pub artifacts: Vec<CloudArtifactInfo>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct WebFetchData {
    pub title: String,
    pub url: String,
    pub text: String,
    pub truncated: bool,
    pub byte_len: usize,
}

#[derive(Debug, Deserialize)]
pub(crate) struct TableInspectData {
    pub kind: String,
    pub sheet: String,
    pub row_count: usize,
    pub summary_text: String,
    pub truncated: bool,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Frame {
    v: u8,
    kind: String,
    id: Option<u32>,
    session: Option<u32>,
    seq: Option<u32>,
    text: Option<String>,
    code: Option<Code>,
    data: Option<Value>,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum SettingsAction {
    Get {},
    Update {
        settings: SettingsInput,
    },
    Reset {},
    DeleteKey {
        target: Option<String>,
        #[serde(default)]
        provider: Option<String>,
    },
    TestConnection {
        #[serde(default)]
        provider: Option<String>,
        #[serde(default)]
        model: Option<String>,
        #[serde(default)]
        target: Option<String>,
    },
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Persona {
    strength: String,
    style: String,
    prompt: String,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct SettingsInput {
    schema_version: u8,
    model: String,
    mode: String,
    timeout_seconds: u16,
    system_prompt: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    persona: Option<Persona>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    provider: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    provider_models: Option<HashMap<String, String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    compatible_origin: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    thinking: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    thinking_effort: Option<String>,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct SettingsData {
    schema_version: u8,
    source: String,
    provider: String,
    origin: String,
    model: String,
    mode: String,
    timeout_seconds: u16,
    system_prompt: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    persona: Option<Persona>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    provider_models: Option<HashMap<String, String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    compatible_origin: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    thinking: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    thinking_effort: Option<String>,
    credential: CredentialState,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    credentials: Option<HashMap<String, CredentialState>>,
}

#[derive(Serialize)]
#[serde(untagged)]
pub enum SettingsError {
    Native(Error),
    Provider(Code),
}

impl From<Error> for SettingsError {
    fn from(error: Error) -> Self {
        Self::Native(error)
    }
}

#[derive(Clone, Serialize)]
pub struct Chunk {
    id: u32,
    session: u32,
    seq: u32,
    text: String,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum Terminal {
    Completed,
    Cancelled,
    TimedOut { code: Code },
    Failed { code: Code },
}

impl AiService {
    fn reserve(
        &self,
        id: u32,
        session: u32,
    ) -> Result<(Reservation<'_>, oneshot::Receiver<()>), Error> {
        let mut requests = self.0.lock().map_err(|_| Error::Busy)?;
        if requests.closed {
            return Err(Error::Cancelled);
        }
        if requests.active.is_some() {
            return Err(Error::Busy);
        }
        if id != 0 && id <= requests.latest {
            return Err(Error::BadInput);
        }
        if id != 0 {
            requests.latest = id;
        }
        let (sender, receiver) = oneshot::channel();
        let sender = if id != 0 && requests.early_cancel.take() == Some((id, session)) {
            let _ = sender.send(());
            None
        } else {
            Some(sender)
        };
        requests.active = Some((id, session, sender));
        Ok((Reservation(self), receiver))
    }

    pub fn cancel(&self, id: u32, session: u32) {
        if let Ok(mut requests) = self.0.lock() {
            if let Some((active_id, active_session, sender)) = &mut requests.active {
                if (id, session) == (*active_id, *active_session) {
                    if let Some(sender) = sender.take() {
                        let _ = sender.send(());
                    }
                    return;
                }
            }
            if !requests.closed && id > requests.latest && session != 0 {
                requests.early_cancel = Some((id, session));
            }
        }
    }

    #[cfg(windows)]
    pub fn shutdown(&self) {
        if let Ok(mut requests) = self.0.lock() {
            requests.closed = true;
            if let Some((_, _, sender)) = &mut requests.active {
                if let Some(sender) = sender.take() {
                    let _ = sender.send(());
                }
            }
        }
    }

    #[cfg(windows)]
    pub fn idle(&self) -> bool {
        self.0
            .lock()
            .is_ok_and(|requests| requests.active.is_none())
    }

    async fn control(&self, request: Value) -> Result<Frame, Error> {
        self.control_with_budget(request, START_LIMIT).await
    }

    async fn control_with_budget(&self, request: Value, budget: Duration) -> Result<Frame, Error> {
        let (_reservation, mut cancelled) = self.reserve(0, 0)?;
        let result = tokio::select! {
            biased;
            _ = &mut cancelled => return Err(Error::Cancelled),
            result = timeout(budget, control_worker(request)) => result,
        };
        result.map_err(|_| Error::Timeout)?
    }

    pub async fn status(&self) -> Result<Status, Error> {
        let reply = self
            .control(json!({ "v": VERSION, "kind": "health", "id": 1 }))
            .await?;
        let data: Option<Status> = reply
            .data
            .map(serde_json::from_value)
            .transpose()
            .map_err(|_| Error::Protocol)?;
        match (reply.kind.as_str(), data, reply.code) {
            ("ready", Some(data), None)
                if data.model.len() <= 256
                    && data.provider.as_deref().is_none_or(valid_provider)
                    && matches!(data.mode.as_str(), "quiz" | "global_assistant")
                    && data
                        .thinking_effort
                        .as_deref()
                        .is_none_or(|v| matches!(v, "off" | "low" | "medium" | "high"))
                    && (1..=300).contains(&data.timeout_seconds) =>
            {
                Ok(data)
            }
            ("rejected", None, Some(Code::ConfigError)) => Err(Error::AiConfiguration),
            _ => Err(Error::Protocol),
        }
    }

    pub async fn save_key(
        &self,
        key: String,
        target: Option<String>,
        provider: Option<String>,
    ) -> Result<(), Error> {
        if key.is_empty() || key.len() > 512 || !key.bytes().all(|byte| (33..=126).contains(&byte))
        {
            return Err(Error::BadInput);
        }
        if provider.as_deref().is_some_and(|p| !valid_provider(p)) {
            return Err(Error::BadInput);
        }
        let mut request = json!({ "v": VERSION, "kind": "save_key", "id": 1, "key": key });
        if let Some(origin) = target {
            if !valid_target(&origin) {
                return Err(Error::BadInput);
            }
            request["target"] = Value::String(origin);
        }
        if let Some(provider_name) = provider {
            request["provider"] = Value::String(provider_name);
        }
        let reply = self.control(request).await?;
        match (reply.kind.as_str(), reply.data, reply.code) {
            ("saved", None, None) => Ok(()),
            ("rejected", None, Some(Code::CredentialError)) => Err(Error::AiConfiguration),
            _ => Err(Error::Protocol),
        }
    }

    pub async fn settings(
        &self,
        action: SettingsAction,
    ) -> Result<Option<SettingsData>, SettingsError> {
        let mut extra_target = None;
        let mut extra_provider = None;
        let mut extra_model = None;
        let (operation, fields, expected, budget) = match action {
            SettingsAction::Get {} => ("settings_get", None, "settings", START_LIMIT),
            SettingsAction::Update { settings } => {
                if settings.schema_version != 1
                    || settings.model.is_empty()
                    || settings.model.len() > 128
                    || !(1..=300).contains(&settings.timeout_seconds)
                    || settings
                        .provider
                        .as_deref()
                        .is_some_and(|p| !valid_provider(p))
                    || settings
                        .system_prompt
                        .as_ref()
                        .is_some_and(|prompt| prompt.len() > 4096)
                    || settings
                        .thinking_effort
                        .as_deref()
                        .is_some_and(|v| !matches!(v, "off" | "low" | "medium" | "high"))
                {
                    return Err(Error::BadInput.into());
                }
                ("settings_update", Some(settings), "settings", START_LIMIT)
            }
            SettingsAction::Reset {} => ("settings_reset", None, "settings", START_LIMIT),
            SettingsAction::DeleteKey { target, provider } => {
                if target
                    .as_deref()
                    .is_some_and(|origin| !valid_target(origin))
                    || provider.as_deref().is_some_and(|p| !valid_provider(p))
                {
                    return Err(Error::BadInput.into());
                }
                extra_target = target;
                extra_provider = provider;
                ("delete_key", None, "deleted", START_LIMIT)
            }
            SettingsAction::TestConnection {
                provider,
                model,
                target,
            } => {
                if provider.as_deref().is_some_and(|p| !valid_provider(p))
                    || target
                        .as_deref()
                        .is_some_and(|origin| !valid_target(origin))
                    || model
                        .as_deref()
                        .is_some_and(|m| m.trim().is_empty() || m.len() > 128)
                {
                    return Err(Error::BadInput.into());
                }
                extra_provider = provider;
                extra_model = model;
                extra_target = target;
                (
                    "test_connection",
                    None,
                    "connection_tested",
                    Duration::from_secs(35),
                )
            }
        };
        let mut request = json!({ "v": VERSION, "kind": operation, "id": 1 });
        if let Some(origin) = extra_target {
            request["target"] = Value::String(origin);
        }
        if let Some(provider_name) = extra_provider {
            request["provider"] = Value::String(provider_name);
        }
        if let Some(model_name) = extra_model {
            request["model"] = Value::String(model_name);
        }
        if let Some(settings) = fields {
            request["settings"] = serde_json::to_value(settings).map_err(|_| Error::Protocol)?;
        }
        let reply = self.control_with_budget(request, budget).await?;
        match (reply.kind.as_str(), reply.data, reply.code) {
            ("rejected", None, Some(code)) => Err(SettingsError::Provider(code)),
            ("settings", Some(data), None) if expected == "settings" => {
                let settings: SettingsData =
                    serde_json::from_value(data).map_err(|_| Error::Protocol)?;
                if settings.schema_version != 1
                    || match &settings.compatible_origin {
                        Some(origin) => {
                            settings.provider != "compatible"
                                || settings.origin != *origin
                                || !valid_target(origin)
                        }
                        None => {
                            official_origin(&settings.provider) != Some(settings.origin.as_str())
                        }
                    }
                    || settings.model.len() > 128
                    || !(1..=300).contains(&settings.timeout_seconds)
                    || !matches!(settings.mode.as_str(), "quiz" | "global_assistant")
                    || !matches!(
                        settings.source.as_str(),
                        "defaults" | "legacy" | "legacy_invalid" | "saved"
                    )
                    || settings
                        .system_prompt
                        .as_ref()
                        .is_some_and(|prompt| prompt.len() > 4096)
                    || settings
                        .thinking_effort
                        .as_deref()
                        .is_some_and(|v| !matches!(v, "off" | "low" | "medium" | "high"))
                {
                    return Err(Error::Protocol.into());
                }
                Ok(Some(settings))
            }
            (kind, None, None) if kind == expected && expected != "settings" => Ok(None),
            _ => Err(Error::Protocol.into()),
        }
    }

    pub async fn start(&self, request: Start, channel: Channel<Chunk>) -> Result<Terminal, Error> {
        request.validate()?;
        self.start_with(request, |chunk| {
            channel.send(chunk).map_err(|_| Error::Cancelled)
        })
        .await
    }

    pub async fn web_fetch(&self, url: String) -> Result<WebFetchData, Error> {
        if url.trim().is_empty() || url.len() > 1024 {
            return Err(Error::BadInput);
        }
        let reply = self
            .control_with_budget(
                json!({ "v": VERSION, "kind": "web_fetch", "id": 1, "url": url }),
                Duration::from_secs(20),
            )
            .await?;
        match (reply.kind.as_str(), reply.data, reply.code) {
            ("web_fetched", Some(data), None) => {
                serde_json::from_value(data).map_err(|_| Error::Protocol)
            }
            ("rejected", None, Some(Code::BadInput | Code::UnsafeUrl | Code::RedirectBlocked)) => {
                Err(Error::BadInput)
            }
            ("rejected", None, Some(_)) => Err(Error::Io),
            _ => Err(Error::Protocol),
        }
    }

    pub async fn table_inspect(
        &self,
        path: Option<String>,
        csv_text: Option<String>,
    ) -> Result<TableInspectData, Error> {
        let mut req = json!({ "v": VERSION, "kind": "table_inspect", "id": 1 });
        if let Some(p) = path {
            req["path"] = Value::String(p);
        } else if let Some(csv) = csv_text {
            if csv.trim().is_empty() || csv.len() > 128 * 1024 {
                return Err(Error::BadInput);
            }
            req["csvText"] = Value::String(csv);
        } else {
            return Err(Error::BadInput);
        }
        let reply = self
            .control_with_budget(req, Duration::from_secs(15))
            .await?;
        match (reply.kind.as_str(), reply.data, reply.code) {
            ("table_inspected", Some(data), None) => {
                serde_json::from_value(data).map_err(|_| Error::Protocol)
            }
            ("rejected", None, Some(Code::BadInput)) => Err(Error::BadInput),
            _ => Err(Error::Protocol),
        }
    }

    pub async fn collect_once(
        &self,
        text: String,
        memory: Option<String>,
        project_instruction: Option<String>,
    ) -> Result<String, Error> {
        let next_id = self
            .0
            .lock()
            .map_err(|_| Error::Io)?
            .latest
            .saturating_add(1)
            .max(1);
        let request = Start {
            id: next_id,
            session: 999_999,
            text,
            history: Vec::new(),
            attachment_ids: Vec::new(),
            #[cfg(windows)]
            selected: Vec::new(),
            #[cfg(windows)]
            image_grant: None,
            #[cfg(windows)]
            picture: None,
            project_id: None,
            plugin_context: None,
            project_instruction,
            memory,
        };
        request.validate()?;
        let mut answer = String::new();
        let terminal = self
            .start_with(request, |chunk| {
                answer.push_str(&chunk.text);
                Ok(())
            })
            .await?;
        match terminal {
            Terminal::Completed => Ok(answer),
            Terminal::Cancelled => Err(Error::Cancelled),
            Terminal::TimedOut { .. } => Err(Error::Timeout),
            Terminal::Failed { .. } => Err(Error::AiConfiguration),
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn agent_turn(
        &self,
        messages: Vec<Value>,
        tools: Vec<Value>,
        system_prompt: String,
        memory: Option<String>,
        project_instruction: Option<String>,
        mut cancel_rx: tokio::sync::watch::Receiver<bool>,
        mut on_delta: impl FnMut(String),
    ) -> Result<AgentTurnOutcome, Error> {
        let (_reservation, mut shutdown_cancel) = self.reserve(0, 0)?;
        if *cancel_rx.borrow() {
            return Err(Error::Cancelled);
        }
        let mut command = worker_command()?;
        #[cfg(windows)]
        let (mut child, _job) = crate::child_job::spawn(&mut command).await?;
        #[cfg(not(windows))]
        let mut child = command.spawn()?;
        let mut stdin = child.stdin.take().ok_or(Error::Io)?;
        let mut stdout = child.stdout.take().ok_or(Error::Io)?;

        let mut payload = json!({
            "v": VERSION,
            "kind": "agent_turn",
            "id": 1,
            "messages": messages,
            "tools": tools,
            "systemPrompt": system_prompt,
        });
        if let Some(mem) = memory.as_deref().filter(|s| !s.trim().is_empty()) {
            payload["memory"] = Value::String(mem.to_owned());
        }
        if let Some(instr) = project_instruction
            .as_deref()
            .filter(|s| !s.trim().is_empty())
        {
            payload["projectInstruction"] = Value::String(instr.to_owned());
        }

        let ready = timeout(START_LIMIT, async {
            handshake(&mut stdout).await?;
            ipc::write(&mut stdin, &payload, FRAME_LIMIT).await?;
            let accepted: Frame = ipc::read(&mut stdout, FRAME_LIMIT).await?;
            if accepted.v != VERSION || accepted.kind != "accepted" {
                return Err(Error::Protocol);
            }
            Ok(())
        });
        tokio::select! {
            biased;
            _ = &mut shutdown_cancel => {
                let _ = child.kill().await;
                return Err(Error::Cancelled);
            }
            _ = cancel_rx.changed() => {
                let _ = child.kill().await;
                return Err(Error::Cancelled);
            }
            res = ready => res.map_err(|_| Error::Timeout)??,
        }

        let outcome = loop {
            let next_frame = ipc::read::<Frame>(&mut stdout, FRAME_LIMIT);
            tokio::select! {
                biased;
                _ = &mut shutdown_cancel => {
                    let _ = child.kill().await;
                    break Err(Error::Cancelled);
                }
                _ = cancel_rx.changed() => {
                    let _ = ipc::write(&mut stdin, &json!({"v": VERSION, "kind": "cancel", "id": 1}), FRAME_LIMIT).await;
                    let _ = child.kill().await;
                    break Err(Error::Cancelled);
                }
                res = timeout(REQUEST_LIMIT, next_frame) => {
                    let frame = match res {
                        Ok(Ok(f)) => f,
                        Ok(Err(e)) => break Err(e),
                        Err(_) => {
                            let _ = child.kill().await;
                            break Err(Error::Timeout);
                        }
                    };
                    if frame.v != VERSION {
                        break Err(Error::Protocol);
                    }
                    match frame.kind.as_str() {
                        "chunk" => {
                            if let Some(text) = frame.text {
                                on_delta(text);
                            }
                        }
                        "agent_result" => {
                            let data = frame.data.ok_or(Error::Protocol)?;
                            let parsed: AgentTurnOutcome = serde_json::from_value(data).map_err(|_| Error::Protocol)?;
                            break Ok(parsed);
                        }
                        "cancelled" => break Err(Error::Cancelled),
                        "timed_out" => break Err(Error::Timeout),
                        "failed" | "rejected" => {
                            if matches!(frame.code, Some(Code::UnsupportedModel | Code::ToolsUnsupported | Code::InvalidRequest)) {
                                break Err(Error::BadInput);
                            }
                            break Err(Error::AiConfiguration);
                        }
                        _ => break Err(Error::Protocol),
                    }
                }
            }
        };
        drop(stdin);
        let _ = timeout(EXIT_LIMIT, child.wait()).await;
        outcome
    }

    pub async fn marketplace_fetch(&self, repo: String) -> Result<Value, Error> {
        if repo.trim().is_empty() || repo.len() > 256 {
            return Err(Error::BadInput);
        }
        let reply = self
            .control_with_budget(
                json!({ "v": VERSION, "kind": "marketplace_fetch", "id": 1, "repo": repo }),
                Duration::from_secs(20),
            )
            .await?;
        match (reply.kind.as_str(), reply.data, reply.code) {
            ("marketplace_fetched", Some(data), None) => Ok(data),
            (
                "rejected",
                None,
                Some(Code::BadInput | Code::UnsafeUrl | Code::RedirectBlocked | Code::UnsafeFile),
            ) => Err(Error::BadInput),
            ("rejected", None, Some(_)) => Err(Error::Io),
            _ => Err(Error::Protocol),
        }
    }

    pub async fn marketplace_fetch_item(
        &self,
        repo: String,
        branch: String,
        item_kind: String,
        source_path: String,
    ) -> Result<Value, Error> {
        let reply = self
            .control_with_budget(
                json!({
                    "v": VERSION,
                    "kind": "marketplace_fetch_item",
                    "id": 1,
                    "repo": repo,
                    "branch": branch,
                    "itemKind": item_kind,
                    "sourcePath": source_path
                }),
                Duration::from_secs(20),
            )
            .await?;
        match (reply.kind.as_str(), reply.data, reply.code) {
            ("marketplace_item", Some(data), None) => Ok(data),
            (
                "rejected",
                None,
                Some(Code::BadInput | Code::UnsafeUrl | Code::RedirectBlocked | Code::UnsafeFile),
            ) => Err(Error::BadInput),
            ("rejected", None, Some(_)) => Err(Error::Io),
            _ => Err(Error::Protocol),
        }
    }

    pub async fn auth_call(&self, payload: Value) -> Result<Value, String> {
        let reply = self
            .control_with_budget(
                json!({ "v": VERSION, "kind": "auth_call", "id": 1, "payload": payload }),
                Duration::from_secs(15),
            )
            .await
            .map_err(|e| format!("{e:?}"))?;
        match (reply.kind.as_str(), reply.data) {
            ("auth_ok", Some(data)) => Ok(data),
            ("auth_err", Some(data)) => Err(data
                .get("message")
                .and_then(Value::as_str)
                .or_else(|| data.get("code").and_then(Value::as_str))
                .unwrap_or("认证请求失败，请稍后重试。")
                .to_owned()),
            _ => Err("认证服务响应异常。".to_owned()),
        }
    }

    pub async fn cloud_save_token(&self, endpoint: String, token: String) -> Result<(), Error> {
        if token.is_empty() || token.len() > 512 || !token.bytes().all(|b| (33..=126).contains(&b))
        {
            return Err(Error::BadInput);
        }
        let reply = self
            .control(json!({
                "v": VERSION, "kind": "cloud_save_token", "id": 1,
                "endpoint": endpoint, "token": token
            }))
            .await?;
        match (reply.kind.as_str(), reply.code) {
            ("saved", None) => Ok(()),
            _ => Err(Error::AiConfiguration),
        }
    }

    pub async fn cloud_delete_token(&self, endpoint: String) -> Result<(), Error> {
        let reply = self
            .control(json!({
                "v": VERSION, "kind": "cloud_delete_token", "id": 1, "endpoint": endpoint
            }))
            .await?;
        match (reply.kind.as_str(), reply.code) {
            ("deleted", None) => Ok(()),
            _ => Err(Error::AiConfiguration),
        }
    }

    pub async fn cloud_token_status(&self, endpoint: String) -> Result<bool, Error> {
        let reply = self
            .control(json!({
                "v": VERSION, "kind": "cloud_token_status", "id": 1, "endpoint": endpoint
            }))
            .await?;
        match (reply.kind.as_str(), reply.data) {
            ("cloud_status", Some(data)) => {
                Ok(data.get("credential").and_then(Value::as_str) == Some("configured"))
            }
            _ => Err(Error::Protocol),
        }
    }

    pub async fn cloud_health(&self, endpoint: String) -> Result<CloudHealthInfo, Error> {
        let reply = self
            .control_with_budget(
                json!({ "v": VERSION, "kind": "cloud_health", "id": 1, "endpoint": endpoint }),
                Duration::from_secs(15),
            )
            .await?;
        match (reply.kind.as_str(), reply.data, reply.code) {
            ("cloud_health", Some(data), None) => {
                serde_json::from_value(data).map_err(|_| Error::Protocol)
            }
            ("rejected", None, Some(Code::BadInput | Code::UnsafeUrl | Code::RedirectBlocked)) => {
                Err(Error::BadInput)
            }
            ("rejected", None, Some(_)) => Err(Error::Io),
            _ => Err(Error::Protocol),
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn cloud_exec(
        &self,
        endpoint: String,
        session_id: Option<String>,
        command: String,
        args: Vec<String>,
        write_file: Option<(String, String)>,
        timeout_seconds: u16,
        mut cancel_rx: tokio::sync::watch::Receiver<bool>,
        mut on_log: impl FnMut(String, String),
    ) -> Result<CloudTaskResult, Error> {
        let (_reservation, mut shutdown_cancel) = self.reserve(0, 0)?;
        if *cancel_rx.borrow() {
            return Err(Error::Cancelled);
        }
        let mut cmd = worker_command()?;
        #[cfg(windows)]
        let (mut child, _job) = crate::child_job::spawn(&mut cmd).await?;
        #[cfg(not(windows))]
        let mut child = cmd.spawn()?;
        let mut stdin = child.stdin.take().ok_or(Error::Io)?;
        let mut stdout = child.stdout.take().ok_or(Error::Io)?;

        let mut payload = json!({
            "v": VERSION,
            "kind": "cloud_exec",
            "id": 1,
            "endpoint": endpoint,
            "command": command,
            "args": args,
            "timeoutSeconds": timeout_seconds,
        });
        if let Some(sid) = session_id {
            payload["sessionId"] = Value::String(sid);
        }
        if let Some((name, content)) = write_file {
            payload["writeFile"] = json!({ "name": name, "content": content });
        }

        let ready = timeout(START_LIMIT, async {
            handshake(&mut stdout).await?;
            ipc::write(&mut stdin, &payload, FRAME_LIMIT).await?;
            let accepted: Frame = ipc::read(&mut stdout, FRAME_LIMIT).await?;
            if accepted.v != VERSION {
                return Err(Error::Protocol);
            }
            if accepted.kind == "rejected" {
                return Err(match accepted.code {
                    Some(Code::CredentialMissing | Code::CredentialError) => Error::AiConfiguration,
                    _ => Error::BadInput,
                });
            }
            if accepted.kind != "accepted" {
                return Err(Error::Protocol);
            }
            Ok(())
        });
        tokio::select! {
            biased;
            _ = &mut shutdown_cancel => {
                let _ = child.kill().await;
                return Err(Error::Cancelled);
            }
            _ = cancel_rx.changed() => {
                let _ = child.kill().await;
                return Err(Error::Cancelled);
            }
            res = ready => res.map_err(|_| Error::Timeout)??,
        }

        let budget = Duration::from_secs(u64::from(timeout_seconds) + 20);
        let outcome = loop {
            let next_frame = ipc::read::<Frame>(&mut stdout, FRAME_LIMIT);
            tokio::select! {
                biased;
                _ = &mut shutdown_cancel => {
                    let _ = child.kill().await;
                    break Err(Error::Cancelled);
                }
                _ = cancel_rx.changed() => {
                    let _ = ipc::write(&mut stdin, &json!({"v": VERSION, "kind": "cancel", "id": 1}), FRAME_LIMIT).await;
                    let _ = timeout(Duration::from_secs(2), ipc::read::<Frame>(&mut stdout, FRAME_LIMIT)).await;
                    let _ = child.kill().await;
                    break Err(Error::Cancelled);
                }
                res = timeout(budget, next_frame) => {
                    let frame = match res {
                        Ok(Ok(f)) => f,
                        Ok(Err(e)) => break Err(e),
                        Err(_) => {
                            let _ = child.kill().await;
                            break Err(Error::Timeout);
                        }
                    };
                    if frame.v != VERSION {
                        break Err(Error::Protocol);
                    }
                    match frame.kind.as_str() {
                        "cloud_log" => {
                            if let Some(data) = frame.data {
                                let stream = data.get("stream").and_then(Value::as_str).unwrap_or("stdout").to_owned();
                                let text = data.get("text").and_then(Value::as_str).unwrap_or("").to_owned();
                                on_log(stream, text);
                            }
                        }
                        "cloud_done" => {
                            let data = frame.data.ok_or(Error::Protocol)?;
                            let parsed: CloudTaskResult = serde_json::from_value(data).map_err(|_| Error::Protocol)?;
                            break Ok(parsed);
                        }
                        "failed" | "rejected" => {
                            break Err(match frame.code {
                                Some(Code::ApiKeyInvalid | Code::CredentialMissing) => Error::AiConfiguration,
                                Some(Code::BadInput | Code::UnsafeUrl | Code::RedirectBlocked) => Error::BadInput,
                                _ => Error::Io,
                            });
                        }
                        _ => break Err(Error::Protocol),
                    }
                }
            }
        };
        drop(stdin);
        let _ = timeout(EXIT_LIMIT, child.wait()).await;
        outcome
    }

    pub async fn cloud_download(
        &self,
        endpoint: String,
        session_id: String,
        artifact_name: String,
        dest_path: String,
    ) -> Result<u64, Error> {
        let reply = self
            .control_with_budget(
                json!({
                    "v": VERSION,
                    "kind": "cloud_download",
                    "id": 1,
                    "endpoint": endpoint,
                    "sessionId": session_id,
                    "artifactName": artifact_name,
                    "destPath": dest_path,
                }),
                Duration::from_secs(35),
            )
            .await?;
        match (reply.kind.as_str(), reply.data) {
            ("cloud_downloaded", Some(data)) => {
                Ok(data.get("size_bytes").and_then(Value::as_u64).unwrap_or(0))
            }
            _ => Err(Error::Io),
        }
    }

    async fn start_with(
        &self,
        request: Start,
        emit: impl FnMut(Chunk) -> Result<(), Error>,
    ) -> Result<Terminal, Error> {
        let (_reservation, mut cancelled) = self.reserve(request.id, request.session)?;
        if cancelled.try_recv().is_ok() {
            return Ok(Terminal::Cancelled);
        }
        let mut command = worker_command()?;
        #[cfg(windows)]
        let (mut child, _job) = crate::child_job::spawn(&mut command).await?;
        #[cfg(not(windows))]
        let mut child = command.spawn()?;
        let mut stdin = child.stdin.take().ok_or(Error::Io)?;
        let mut stdout = child.stdout.take().ok_or(Error::Io)?;
        let ready = timeout(START_LIMIT, async {
            handshake(&mut stdout).await?;
            #[allow(unused_mut)]
            let mut start = json!({
                "v": VERSION, "kind": "start", "id": request.id, "session": request.session,
                "text": request.text, "history": request.history,
            });
            if let Some(memory) = request.memory.as_deref() {
                if !memory.trim().is_empty() && memory.len() <= crate::memory::MAX_INJECT_BYTES {
                    start["memory"] = Value::String(memory.to_owned());
                }
            }
            if let Some(instr) = request.project_instruction.as_deref() {
                if !instr.trim().is_empty() && instr.len() <= crate::projects::MAX_INSTRUCTION_BYTES
                {
                    start["projectInstruction"] = Value::String(instr.to_owned());
                }
            }
            if let Some(ctx) = request.plugin_context.as_deref() {
                if !ctx.trim().is_empty() && ctx.len() <= 16 * 1024 {
                    start["pluginContext"] = Value::String(ctx.to_owned());
                }
            }
            #[cfg(windows)]
            if !request.selected.is_empty() {
                start["attachments"] =
                    serde_json::to_value(&request.selected).map_err(|_| Error::BadInput)?;
            }
            #[cfg(windows)]
            if let Some(png) = request.picture.as_ref() {
                use tokio::io::AsyncWriteExt;
                start["pictureBytes"] = json!(png.len());
                ipc::write(&mut stdin, &start, FRAME_LIMIT).await?;
                stdin.write_all(png).await?;
                stdin.flush().await?;
                return Ok(());
            }
            ipc::write(&mut stdin, &start, FRAME_LIMIT).await
        });
        tokio::select! {
            biased;
            _ = &mut cancelled => {
                child.kill().await?;
                return Ok(Terminal::Cancelled);
            }
            result = ready => result.map_err(|_| Error::Timeout)??,
        }

        // Keep this same read future across select branches. Restarting a read
        // at cancellation could discard a partly received binary frame.
        let exchange = read_stream(&mut stdout, &request, emit);
        tokio::pin!(exchange);
        let terminal = tokio::select! {
            biased;
            _ = &mut cancelled => {
                let cancelled = timeout(CANCEL_LIMIT, async {
                    ipc::write(&mut stdin, &json!({
                        "v": VERSION, "kind": "cancel", "id": request.id, "session": request.session,
                    }), FRAME_LIMIT).await?;
                    exchange.await
                }).await;
                if !matches!(cancelled, Ok(Ok(_))) {
                    child.kill().await?;
                }
                Terminal::Cancelled
            }
            _ = tokio::time::sleep(REQUEST_LIMIT) => {
                child.kill().await?;
                return Ok(Terminal::TimedOut { code: Code::ReadTimeout });
            }
            result = &mut exchange => result?,
        };
        drop(stdin);
        match timeout(EXIT_LIMIT, child.wait()).await {
            Ok(Ok(status)) if status.success() || terminal == Terminal::Cancelled => Ok(terminal),
            Ok(Ok(_)) => Err(Error::Exited),
            Ok(Err(error)) => Err(error.into()),
            Err(_) => {
                child.kill().await?;
                if terminal == Terminal::Cancelled {
                    Ok(terminal)
                } else {
                    Err(Error::Timeout)
                }
            }
        }
    }
}

pub(crate) fn worker_command() -> Result<Command, Error> {
    let path = bundled(&["sidecars", "python", "naiwa-ai.exe"])?;
    let mut command = Command::new(&path);
    command
        .current_dir(path.parent().ok_or(Error::MissingComponent)?)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x0800_0000);
    Ok(command)
}

#[cfg(windows)]
pub(crate) async fn preview_attachment(
    path: &std::path::Path,
) -> Result<crate::attachments::Preview, Error> {
    let path = path.to_str().ok_or(Error::BadInput)?;
    let request = json!({ "v": VERSION, "kind": "preview_attachment", "id": 1, "path": path });
    let reply = timeout(Duration::from_secs(25), control_worker(request))
        .await
        .map_err(|_| Error::Timeout)??;
    match (reply.kind.as_str(), reply.data, reply.code) {
        ("attachment_preview", Some(data), None) => {
            let preview: crate::attachments::Preview =
                serde_json::from_value(data).map_err(|_| Error::Protocol)?;
            preview.validate()?;
            Ok(preview)
        }
        _ => Err(Error::Protocol),
    }
}

async fn control_worker(request: Value) -> Result<Frame, Error> {
    let mut command = worker_command()?;
    #[cfg(windows)]
    let (mut child, _job) = crate::child_job::spawn(&mut command).await?;
    #[cfg(not(windows))]
    let mut child = command.spawn()?;
    let mut stdin = child.stdin.take().ok_or(Error::Io)?;
    let mut stdout = child.stdout.take().ok_or(Error::Io)?;
    handshake(&mut stdout).await?;
    ipc::write(&mut stdin, &request, FRAME_LIMIT).await?;
    drop(stdin);
    let reply: Frame = ipc::read(&mut stdout, FRAME_LIMIT).await?;
    if reply.v != VERSION
        || reply.id != Some(1)
        || reply.session.is_some()
        || reply.seq.is_some()
        || reply.text.is_some()
    {
        return Err(Error::Protocol);
    }
    if !child.wait().await?.success() {
        return Err(Error::Exited);
    }
    Ok(reply)
}

async fn handshake(stdout: &mut (impl AsyncRead + Unpin)) -> Result<(), Error> {
    let frame: Frame = ipc::read(stdout, FRAME_LIMIT).await?;
    if frame.v != VERSION
        || frame.kind != "hello"
        || frame.id.is_some()
        || frame.session.is_some()
        || frame.seq.is_some()
        || frame.text.is_some()
        || frame.code.is_some()
        || frame.data.is_some()
    {
        return Err(Error::Protocol);
    }
    Ok(())
}

async fn read_stream(
    stdout: &mut (impl AsyncRead + Unpin),
    request: &Start,
    mut emit: impl FnMut(Chunk) -> Result<(), Error>,
) -> Result<Terminal, Error> {
    let mut accepted = false;
    let mut seq = 0;
    let mut bytes = 0;
    loop {
        let frame: Frame = ipc::read(stdout, FRAME_LIMIT).await?;
        if frame.v != VERSION
            || frame.id != Some(request.id)
            || frame.session != Some(request.session)
            || frame.data.is_some()
        {
            return Err(Error::Protocol);
        }
        match (frame.kind.as_str(), frame.seq, frame.text, frame.code) {
            ("accepted", None, None, None) if !accepted => accepted = true,
            ("chunk", Some(index), Some(text), None)
                if accepted && index == seq && !text.is_empty() && text.len() <= 2048 =>
            {
                bytes += text.len();
                if bytes > 512 * 1024 || seq == 16384 {
                    return Err(Error::Protocol);
                }
                emit(Chunk {
                    id: request.id,
                    session: request.session,
                    seq,
                    text,
                })?;
                seq += 1;
            }
            ("completed", None, None, None) if accepted && seq > 0 => {
                return Ok(Terminal::Completed)
            }
            ("cancelled", None, None, None) if accepted => return Ok(Terminal::Cancelled),
            ("timed_out", None, None, Some(code @ (Code::ConnectTimeout | Code::ReadTimeout)))
                if accepted =>
            {
                return Ok(Terminal::TimedOut { code });
            }
            ("failed", None, None, Some(code)) if accepted => return Ok(Terminal::Failed { code }),
            _ => return Err(Error::Protocol),
        }
    }
}

fn valid_target(origin: &str) -> bool {
    let Some(host) = origin.strip_prefix("https://") else {
        return false;
    };
    let host = host.strip_suffix("/v1").unwrap_or(host);
    origin.len() <= 260
        && host.contains('.')
        && host != "api.deepseek.com"
        && host
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'.')
        && host
            .rsplit('.')
            .next()
            .is_some_and(|s| s.len() >= 2 && s.bytes().all(|b| b.is_ascii_lowercase()))
        && host
            .split('.')
            .all(|s| !s.is_empty() && s.len() <= 63 && !s.starts_with('-') && !s.ends_with('-'))
}

impl SettingsAction {
    pub fn target(&self) -> Option<&str> {
        if let Self::Update { settings } = self {
            settings.compatible_origin.as_deref()
        } else {
            None
        }
    }
}

pub async fn confirm_target(window: &tauri::WebviewWindow, origin: &str) -> Result<(), Error> {
    if !valid_target(origin) || window.label() != "main" {
        return Err(Error::BadInput);
    }
    #[cfg(windows)]
    {
        let owner = window.hwnd().map_err(|_| Error::Io)?.0 as isize;
        let prompt=format!("将文本服务设为 {origin} 。新问题、上下文和确认的附件文字将交给该第三方，可能产生费用。请核实域名并使用独立凭据。继续吗？");
        if tauri::async_runtime::spawn_blocking(move || {
            crate::screen_win32::local_consent(owner, "确认第三方服务", &prompt)
        })
        .await
        .map_err(|_| Error::Io)??
        {
            return Ok(());
        }
    }
    Err(Error::Cancelled)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn reservation_rejects_replay_and_early_cancel_is_scoped() {
        let service = AiService::default();
        service.cancel(2, 8);
        let (reservation, mut first) = service.reserve(2, 7).unwrap();
        assert!(first.try_recv().is_err());
        assert!(matches!(service.reserve(3, 7), Err(Error::Busy)));
        drop(reservation);
        assert!(matches!(service.reserve(2, 8), Err(Error::BadInput)));
        service.cancel(3, 8);
        let (_, mut cancelled) = service.reserve(3, 8).unwrap();
        assert_eq!(cancelled.try_recv(), Ok(()));
    }

    #[tokio::test]
    async fn stream_requires_acceptance_scope_order_and_valid_terminal() {
        let request = Start {
            id: 11,
            session: 4,
            text: String::from("测试"),
            history: Vec::new(),
            attachment_ids: Vec::new(),
            #[cfg(windows)]
            selected: Vec::new(),
            #[cfg(windows)]
            image_grant: None,
            #[cfg(windows)]
            picture: None,
            project_id: None,
            plugin_context: None,
            project_instruction: None,
            memory: None,
        };
        for invalid in [
            json!({"kind":"chunk","seq":2,"text":"out of order"}),
            json!({"kind":"chunk","seq":0,"text":"different session","session":3}),
            json!({"kind":"timed_out","code":"server_error"}),
            json!({"kind":"missing"}),
        ] {
            let (mut write, mut read) = tokio::io::duplex(512);
            ipc::write(
                &mut write,
                &json!({"kind":"accepted","v":2,"id":11,"session":4}),
                FRAME_LIMIT,
            )
            .await
            .unwrap();
            let mut message = json!({"v":2,"id":11,"session":4});
            message
                .as_object_mut()
                .unwrap()
                .extend(invalid.as_object().unwrap().clone());
            ipc::write(&mut write, &message, FRAME_LIMIT).await.unwrap();
            drop(write);
            assert!(matches!(
                read_stream(&mut read, &request, |_| panic!(
                    "invalid chunk was forwarded"
                ))
                .await,
                Err(Error::Protocol)
            ));
        }
    }

    #[test]
    fn agent_tool_call_accepts_object_and_string_arguments() {
        let from_obj: AgentTurnOutcome = serde_json::from_value(json!({
            "text": "",
            "tool_calls": [
                { "id": "call_1", "name": "fs_list_dir", "arguments": { "relative_path": "src" } }
            ]
        }))
        .expect("object arguments should deserialize");
        assert_eq!(from_obj.tool_calls.len(), 1);
        let parsed: Value = serde_json::from_str(&from_obj.tool_calls[0].arguments).unwrap();
        assert_eq!(parsed["relative_path"], "src");

        let from_str: AgentTurnOutcome = serde_json::from_value(json!({
            "text": "ok",
            "tool_calls": [
                { "id": "call_2", "name": "fs_write_file", "arguments": "{\"relative_path\":\"a.txt\"}" }
            ]
        }))
        .expect("string arguments should deserialize");
        assert_eq!(
            from_str.tool_calls[0].arguments,
            "{\"relative_path\":\"a.txt\"}"
        );
    }
}
