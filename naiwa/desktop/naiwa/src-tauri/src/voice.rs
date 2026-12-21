//! One bounded operation per process. No PCM, URL, model path or executable from the webview.
use crate::{
    ai_sidecar, child_job, error::Error, file_picker, ipc, screen_win32, ui_preferences, Shutdown,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{sync::Mutex, time::Duration};
use tauri::{ipc::Channel, Manager, State, WebviewWindow};
use tokio::{sync::watch, time::timeout};

const LIMIT: usize = 65536;
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Request {
    Status {},
    Download { source: String },
    Import {},
    Record { device: String },
    Stop {},
    Cancel {},
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Control {
    Running,
    Stop,
    Cancel,
}
type Active = (u32, watch::Sender<Control>);
#[derive(Default)]
pub struct Voice(Mutex<Option<Active>>);
struct Lease<'a>(&'a Voice);
impl Drop for Lease<'_> {
    fn drop(&mut self) {
        if let Ok(mut active) = self.0 .0.lock() {
            active.take();
        }
    }
}
impl Voice {
    pub fn shutdown(&self) {
        if let Ok(active) = self.0.lock() {
            if let Some((_, tx)) = active.as_ref() {
                let _ = tx.send(Control::Cancel);
            }
        }
    }
}

#[derive(Serialize, Deserialize, Default)]
#[serde(deny_unknown_fields)]
pub struct Reply {
    ready: Option<bool>,
    devices: Option<Vec<String>>,
    text: Option<String>,
    error: Option<String>,
    phase: Option<String>,
    progress: Option<u8>,
}

#[tauri::command]
pub async fn voice(
    window: WebviewWindow,
    store: State<'_, Voice>,
    id: u32,
    request: Request,
    events: Channel<Reply>,
) -> Result<Reply, Error> {
    if window.label() != "main" || id == 0 || window.state::<Shutdown>().started() {
        return Err(Error::Identity);
    }
    let (tx, rx) = watch::channel(Control::Running);
    {
        let mut active = store.0.lock().map_err(|_| Error::Io)?;
        if matches!(request, Request::Stop {} | Request::Cancel {}) {
            let (token, signal) = active.as_ref().ok_or(Error::Cancelled)?;
            if *token != id {
                return Err(Error::Identity);
            }
            signal.send_modify(|value| {
                if matches!(request, Request::Cancel {}) {
                    *value = Control::Cancel
                } else if *value == Control::Running {
                    *value = Control::Stop
                }
            });
            return Ok(Reply::default());
        }
        if active.is_some() {
            return Err(Error::Busy);
        }
        *active = Some((id, tx));
    }
    let _lease = Lease(&store);
    let directory =
        ui_preferences::directory(window.app_handle())?.join("models/sensevoice-small-int8");
    let (message, seconds) = match request {
        Request::Status {} => (json!({"kind":"status"}), 30),
        Request::Import {} => {
            let path = file_picker::select_files(
                window.clone(),
                "选择 model.int8.onnx（同目录需有 tokens.txt）",
                "SenseVoice\0model.int8.onnx\0",
                false,
            )
            .await?
            .pop()
            .ok_or(Error::Cancelled)?;
            if path.file_name().and_then(|s| s.to_str()) != Some("model.int8.onnx") {
                return Err(Error::BadInput);
            }
            (
                json!({"kind":"import","path":path.to_str().ok_or(Error::BadInput)?}),
                90,
            )
        }
        Request::Download { source }
            if matches!(source.as_str(), "github_release" | "hf_mirror") =>
        {
            (json!({"kind":"download","source":source}), 1200)
        }
        Request::Record { device }
            if device.len() <= 256 && !device.chars().any(char::is_control) =>
        {
            let owner = window.hwnd().map_err(|_| Error::Io)?.0 as isize;
            if !tauri::async_runtime::spawn_blocking(move||screen_win32::local_consent(owner,"本地语音输入","允许本次使用麦克风？最多录音 60 秒，静音后自动停止。仅在本机处理，文字由你确认后发送。")).await.map_err(|_|Error::Io)?? {return Err(Error::Cancelled)}
            (json!({"kind":"record","device":device}), 120)
        }
        _ => return Err(Error::BadInput),
    };
    if *rx.borrow() != Control::Running || window.state::<Shutdown>().started() {
        return Err(Error::Cancelled);
    }
    let mut command = ai_sidecar::worker_command()?;
    command.arg("--voice").env("NAIWA_VOICE_ROOT", directory);
    let (mut child, _job) = child_job::spawn(&mut command).await?;
    let mut input = child.stdin.take().ok_or(Error::Io)?;
    let mut output = child.stdout.take().ok_or(Error::Io)?;
    let mut controls = rx.clone();
    let result = timeout(Duration::from_secs(seconds), async {
        ipc::write(&mut input, &message, LIMIT).await?;
        let receive = async {
            loop {
                let reply: Reply = ipc::read(&mut output, LIMIT).await?;
                if reply.phase.is_some() || reply.progress.is_some() {
                    events.send(reply).map_err(|_| Error::Cancelled)?;
                } else {
                    return Ok::<_, Error>(reply);
                }
            }
        };
        tokio::pin!(receive);
        let mut cancelled = false;
        loop {
            tokio::select! {
            response=&mut receive=>return response,
            _=tokio::time::sleep(Duration::from_secs(4)),if cancelled=>return Err(Error::Cancelled),
            changed=controls.changed(),if !cancelled=>{
            changed.map_err(|_|Error::Cancelled)?;
            cancelled=*controls.borrow_and_update()==Control::Cancel;
            ipc::write(&mut input,&json!({"kind":if cancelled{"cancel"}else{"stop"}}),LIMIT).await?;
            }
            }
        }
    })
    .await
    .map_err(|_| Error::Timeout)
    .and_then(|r| r);
    drop(input);
    if result.is_err() {
        let _ = child.start_kill();
    }
    if timeout(Duration::from_secs(3), child.wait()).await.is_err() {
        let _ = child.kill().await;
        return Err(Error::Timeout);
    }
    if *rx.borrow() == Control::Cancel {
        return Err(Error::Cancelled);
    }
    result
}
