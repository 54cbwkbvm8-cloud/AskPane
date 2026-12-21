//! Current-user login only. Never change an older installation or a standalone pet.
use crate::{error::Error, screen_win32, Shutdown};
use serde::Serialize;
use std::{io::ErrorKind, path::Path, sync::Mutex};
use tauri::{Manager, WebviewWindow};
use winreg::{
    enums::{HKEY_CURRENT_USER, KEY_QUERY_VALUE, KEY_SET_VALUE, REG_SZ},
    RegKey,
};

const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const PRODUCT: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\AskPane";
const NAME: &str = "AskPane";
static OPERATION: Mutex<()> = Mutex::new(());

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    Enabled,
    Disabled,
    Other,
    NotInstalled,
}

fn command(exe: &Path, uninstall: &str) -> Option<String> {
    let path = exe.to_str()?;
    let expected = exe.with_file_name("uninstall.exe");
    let expected = expected.to_str()?;
    let quoted = format!("\"{path}\"");
    (exe.is_absolute()
        && !path.starts_with(r"\\")
        && !path.contains(['"', '%'])
        && exe.file_name()?.to_str()? == "AskPane.exe"
        && quoted.encode_utf16().count() <= 260
        && (uninstall == expected || uninstall == format!("\"{expected}\"")))
    .then_some(quoted)
}

fn status(key: &RegKey, desired: &str) -> Result<Status, Error> {
    if key.get_raw_value("NaiwaGlory").is_ok() && key.get_raw_value(NAME).is_err() {
        return Ok(Status::Other);
    }
    match key.get_raw_value(NAME) {
        Ok(value)
            if value.vtype == REG_SZ
                && value.bytes == winreg::types::ToRegValue::to_reg_value(&desired).bytes =>
        {
            Ok(Status::Enabled)
        }
        Ok(_) => Ok(Status::Other),
        Err(e) if e.kind() == ErrorKind::NotFound => match key.get_raw_value("NaiwaDesktopPet") {
            Ok(_) => Ok(Status::Other),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(Status::Disabled),
            Err(e) => Err(e.into()),
        },
        Err(e) => Err(e.into()),
    }
}

fn apply(owner: isize, enabled: Option<bool>, window: &WebviewWindow) -> Result<Status, Error> {
    let _guard = OPERATION.try_lock().map_err(|_| Error::Busy)?;
    let user = RegKey::predef(HKEY_CURRENT_USER);
    let registration = match user.open_subkey_with_flags(PRODUCT, KEY_QUERY_VALUE) {
        Ok(key) => key,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Status::NotInstalled),
        Err(e) => return Err(e.into()),
    };
    let uninstall: String = registration.get_value("UninstallString")?;
    let Some(target) = command(&std::env::current_exe()?, &uninstall) else {
        return Ok(Status::NotInstalled);
    };
    let read = user.open_subkey_with_flags(RUN, KEY_QUERY_VALUE)?;
    let before = status(&read, &target)?;
    if !matches!(
        (before, enabled),
        (Status::Disabled, Some(true)) | (Status::Enabled, Some(false))
    ) {
        return Ok(before);
    }
    let enable = enabled == Some(true);
    let question = if enable {
        "允许当前 Windows 账户登录时自动启动已安装的 AskPane？不会自动发送消息或开启录音。"
    } else {
        "移除当前安装版本的登录启动项？"
    };
    if !screen_win32::local_consent(owner, "登录时启动", question)? {
        return Err(Error::Cancelled);
    }
    let key = user.open_subkey_with_flags(RUN, KEY_QUERY_VALUE | KEY_SET_VALUE)?;
    if window.state::<Shutdown>().started() || status(&key, &target)? != before {
        return Err(Error::Busy);
    }
    if enable {
        key.set_value(NAME, &target)?;
    } else {
        key.delete_value(NAME)?;
    }
    status(&key, &target)
}

#[tauri::command]
pub async fn login_start(window: WebviewWindow, enabled: Option<bool>) -> Result<Status, Error> {
    if window.label() != "main" || window.state::<Shutdown>().started() {
        return Err(Error::Identity);
    }
    let owner = window.hwnd().map_err(|_| Error::Io)?.0 as isize;
    tauri::async_runtime::spawn_blocking(move || apply(owner, enabled, &window))
        .await
        .map_err(|_| Error::Io)?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn installed_path_only_quoted_without_arguments() {
        let exe = Path::new(r"C:\中文 名称\AskPane.exe");
        let uninstaller = r#""C:\中文 名称\uninstall.exe""#;
        assert_eq!(
            command(exe, uninstaller).as_deref(),
            Some(r#""C:\中文 名称\AskPane.exe""#)
        );
        assert_eq!(command(exe, r"C:\其它\uninstall.exe"), None);
        assert_eq!(command(exe, &format!("{uninstaller} /S")), None);
        assert_eq!(
            command(
                Path::new(r"\\host\share\AskPane.exe"),
                r"\\host\share\uninstall.exe"
            ),
            None
        );
        assert_eq!(command(Path::new("AskPane.exe"), "uninstall.exe"), None);
    }
}
