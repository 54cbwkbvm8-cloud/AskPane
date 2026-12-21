// Only the native picker can supply pixels. This store is independent of chat history.
use super::{decode, image_url, read_file, Error, FILE_LIMIT, IMAGE_EDGE, MAX_PIXELS};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use image::ImageFormat;
use serde::{Deserialize, Serialize};
use std::{fs, io::Write, path::Path};
use tauri::{Manager, WebviewWindow};

const EDGE: u32 = 1600;
const LIMIT: u64 = 8 * 1024 * 1024;
static BUSY: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Style {
    title: String,
    alias: String,
    fit: String,
    dim: u8,
    blur: u8,
    color: bool,
}
impl Style {
    fn check(&self) -> Result<(), Error> {
        if self.dim > 100
            || self.blur > 24
            || !matches!(self.fit.as_str(), "cover" | "contain" | "center")
            || [&self.title, &self.alias].iter().any(|s| {
                s.encode_utf16().count() > 32
                    || s.chars().any(|c| {
                        c.is_control()
                            || matches!(c,'\u{2028}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
                    })
            })
        {
            return Err(Error::BadInput);
        }
        Ok(())
    }
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Saved {
    style: Style,
    photo: Option<String>,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Action {
    Load {},
    Save { style: Style },
    Choose { style: Style },
    Clear {},
}

fn load(file: &Path) -> Result<Option<Saved>, Error> {
    match fs::symlink_metadata(file) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err(Error::Io),
        _ => {}
    }
    let mut saved: Saved =
        serde_json::from_slice(&read_file(file, LIMIT)?).map_err(|_| Error::UiConfiguration)?;
    saved.style.check()?;
    if let Some(url) = &saved.photo {
        let encoded = url
            .strip_prefix("data:image/png;base64,")
            .ok_or(Error::UiConfiguration)?;
        let bytes = STANDARD
            .decode(encoded)
            .map_err(|_| Error::UiConfiguration)?;
        let image = decode(&bytes, Some(ImageFormat::Png), EDGE, u64::from(EDGE).pow(2))?;
        saved.photo = Some(image_url(&image, EDGE)?);
    }
    Ok(Some(saved))
}

fn store(file: &Path, saved: &Saved) -> Result<(), Error> {
    saved.style.check()?;
    let bytes = serde_json::to_vec(saved).map_err(|_| Error::Io)?;
    if bytes.len() as u64 > LIMIT {
        return Err(Error::BadInput);
    }
    let dir = file.parent().ok_or(Error::Io)?;
    fs::create_dir_all(dir)?;
    let mut tmp = tempfile::NamedTempFile::new_in(dir)?;
    tmp.write_all(&bytes)?;
    tmp.as_file().sync_all()?;
    tmp.persist(file).map_err(|_| Error::Io)?;
    Ok(())
}

#[tauri::command]
pub async fn chat_personalization(
    window: WebviewWindow,
    action: Action,
) -> Result<Option<Saved>, Error> {
    if window.label() != "main" {
        return Err(Error::Identity);
    }
    let _lock = BUSY.try_lock().map_err(|_| Error::Busy)?;
    let file = crate::ui_preferences::directory(window.app_handle())?
        .join("personalization/chat-style-v1.json");
    let path = if let Action::Choose { style } = &action {
        style.check()?;
        Some(
            crate::file_picker::select_files(
                window.clone(),
                "选择聊天背景图片",
                "图片文件\0*.png;*.jpg;*.jpeg;*.webp;*.bmp;*.gif\0",
                false,
            )
            .await?
            .pop()
            .ok_or(Error::Cancelled)?,
        )
    } else {
        None
    };
    let saved = tauri::async_runtime::spawn_blocking(move || {
        let saved = match action {
            Action::Load {} => return load(&file),
            Action::Clear {} => {
                match fs::remove_file(&file) {
                    Ok(()) => {}
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                    Err(_) => return Err(Error::Io),
                }
                return Ok(None);
            }
            Action::Save { style } => Saved {
                style,
                photo: load(&file)?.and_then(|s| s.photo),
            },
            Action::Choose { style } => {
                let path = path.ok_or(Error::BadInput)?;
                if !crate::file_picker::is_local_path(&path) {
                    return Err(Error::BadInput);
                }
                let path = fs::canonicalize(path)?;
                if !crate::file_picker::is_local_path(&path) {
                    return Err(Error::BadInput);
                }
                let bytes = read_file(&path, FILE_LIMIT)?;
                let image = decode(&bytes, None, IMAGE_EDGE, MAX_PIXELS)?;
                Saved {
                    style,
                    photo: Some(image_url(&image, EDGE)?),
                }
            }
        };
        store(&file, &saved)?;
        Ok(Some(saved))
    })
    .await
    .map_err(|_| Error::Io)??;
    let alias = saved.as_ref().map_or("", |v| v.style.alias.trim());
    let caption = if alias.is_empty() {
        "AskPane".to_owned()
    } else {
        format!("{alias} · AskPane")
    };
    window.set_title(&caption).map_err(|_| Error::Io)?;
    if let Some(tray) = window.app_handle().tray_by_id("m1-tray") {
        let tip = if alias.is_empty() {
            "AskPane"
        } else {
            &caption
        };
        tray.set_tooltip(Some(tip)).map_err(|_| Error::Io)?;
    }
    Ok(saved)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_style_rejects_remote_images_and_invalid_settings() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("style.json");
        let mut s = Saved {
            style: Style {
                title: "问答".into(),
                alias: String::new(),
                fit: "cover".into(),
                dim: 55,
                blur: 0,
                color: false,
            },
            photo: None,
        };
        store(&path, &s).unwrap();
        s.style.dim = 110;
        assert!(store(&path, &s).is_err());
        assert_eq!(load(&path).unwrap().unwrap().style.dim, 55);
        s.style.dim = 55;
        s.photo = Some("https://invalid.example/avatar".into());
        fs::write(&path, serde_json::to_vec(&s).unwrap()).unwrap();
        assert!(load(&path).is_err());
        assert!(serde_json::from_str::<Action>(r#"{"kind":"choose","path":"x"}"#).is_err());
    }
}
