//! Pinned external browser. No page channel or arbitrary command line.
use crate::{
    ai_sidecar, child_job, error::Error, file_picker, ipc, screen_win32, ui_preferences, Shutdown,
};
use serde::Deserialize;
use serde_json::json;
use std::{os::windows::io::OwnedHandle, time::Duration};
use tauri::{Manager, State, WebviewWindow};
use tokio::{
    process::{Child, ChildStdin, ChildStdout},
    sync::Mutex,
    time::timeout,
};

#[derive(Default)]
pub struct Browser(Mutex<Option<Host>>);
struct Host {
    child: Child,
    input: ChildStdin,
    output: ChildStdout,
    _job: OwnedHandle,
}
impl Browser {
    pub async fn shutdown(&self) {
        if let Some(mut host) = self.0.lock().await.take() {
            drop(host.input);
            if timeout(Duration::from_secs(4), host.child.wait())
                .await
                .is_err()
            {
                let _ = host.child.kill().await;
            }
        }
    }
}
#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    Import,
    Open,
    Close,
}

#[tauri::command]
pub async fn official_browser(
    window: WebviewWindow,
    store: State<'_, Browser>,
    action: Action,
) -> Result<String, Error> {
    if window.label() != "main" || window.state::<Shutdown>().started() {
        return Err(Error::Identity);
    }
    if matches!(action, Action::Close) {
        store.shutdown().await;
        return Ok("closed".into());
    }
    let message = match action {
        Action::Import => {
            let path = file_picker::select_files(
                window.clone(),
                "选择官网独立组件",
                "组件压缩包\0*.zip\0",
                false,
            )
            .await?
            .pop()
            .ok_or(Error::Cancelled)?;
            json!({"kind":"import","path":path.to_str().ok_or(Error::BadInput)?})
        }
        Action::Open => {
            let handle = window.hwnd().map_err(|_| Error::Io)?.0 as isize;
            if !tauri::async_runtime::spawn_blocking(move||screen_win32::local_consent(handle,"打开独立官网浏览器","这是非官方浏览组件，可能不被官网允许，账号存在受限风险。网页会在独立本地目录保留登录状态、Cookie 和缓存。官网自行处理你提交的内容。仅手动浏览，不读取聊天、不自动代发。确认已了解官网条款和隐私政策，继续打开？")).await.map_err(|_|Error::Io)??{return Err(Error::Cancelled)}
            json!({"kind":"open"})
        }
        Action::Close => unreachable!(),
    };
    let mut guard = store.0.try_lock().map_err(|_| Error::Busy)?;
    if window.state::<Shutdown>().started() {
        return Err(Error::Cancelled);
    }
    if let Some(mut host) = guard.take() {
        if host.child.try_wait()?.is_none() {
            if matches!(action, Action::Import) {
                *guard = Some(host);
                return Err(Error::Busy);
            }
            let reply = timeout(Duration::from_secs(5), async {
                ipc::write(&mut host.input, &json!({"kind":"show"}), 1024).await?;
                ipc::read::<String>(&mut host.output, 1024).await
            })
            .await
            .map_err(|_| Error::Timeout)??;
            if reply != "started" {
                return Err(Error::Protocol);
            }
            *guard = Some(host);
            return Ok(reply);
        }
    }
    let mut command = ai_sidecar::worker_command()?;
    command.arg("--manual-browser").env(
        "NAIWA_BROWSER_ROOT",
        ui_preferences::directory(window.app_handle())?.join("manual-browser"),
    );
    let (mut child, job) = child_job::spawn(&mut command).await?;
    let mut input = child.stdin.take().ok_or(Error::Io)?;
    let mut output = child.stdout.take().ok_or(Error::Io)?;
    ipc::write(&mut input, &message, 65536).await?;
    let result: String = timeout(Duration::from_secs(90), ipc::read(&mut output, 1024))
        .await
        .map_err(|_| Error::Timeout)??;
    if result == "started" && matches!(action, Action::Open) {
        *guard = Some(Host {
            child,
            input,
            output,
            _job: job,
        });
    } else {
        drop(input);
        let status = timeout(Duration::from_secs(5), child.wait())
            .await
            .map_err(|_| Error::Timeout)??;
        if !status.success() || !matches!(result.as_str(), "missing" | "installed") {
            return Err(Error::Protocol);
        }
    }
    Ok(result)
}
