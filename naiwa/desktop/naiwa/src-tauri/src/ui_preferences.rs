use crate::error::Error;
use serde::{Deserialize, Serialize};
use std::{
    io::{Read, Write},
    path::PathBuf,
    sync::Mutex,
};
use tauri::{AppHandle, Manager};

#[derive(Default)]
pub struct UiPreferences(Mutex<()>);

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Theme {
    Light,
    Dark,
    System,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Emphasis {
    Light,
    Lighter,
    Faint,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
pub enum Language {
    #[serde(rename = "system")]
    System,
    #[serde(rename = "zh-CN")]
    ZhCn,
    #[serde(rename = "en")]
    En,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Appearance {
    schema_version: u8,
    theme: Theme,
    reduced: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    emphasis: Option<Emphasis>,
    font_scale: u8,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    language: Option<Language>,
}

impl Appearance {
    fn validate(&self) -> Result<(), Error> {
        if self.schema_version != 1 || !matches!(self.font_scale, 90 | 100 | 110 | 120) {
            return Err(Error::BadInput);
        }
        Ok(())
    }
}

pub(crate) fn directory(app: &AppHandle) -> Result<PathBuf, Error> {
    match std::env::var_os("LOCALAPPDATA").map(PathBuf::from) {
        Some(path) if path.is_absolute() => Ok(path.join("NaiwaModern")),
        Some(_) => Err(Error::Io),
        None => app.path().app_local_data_dir().map_err(|_| Error::Io),
    }
}

fn load(path: &std::path::Path) -> Result<Option<Appearance>, Error> {
    let file = match std::fs::File::open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.into()),
    };
    let mut buffer = Vec::new();
    file.take(2049).read_to_end(&mut buffer)?;
    if buffer.len() > 2048 {
        return Err(Error::UiConfiguration);
    }
    let data: Appearance = serde_json::from_slice(&buffer).map_err(|_| Error::UiConfiguration)?;
    data.validate().map_err(|_| Error::UiConfiguration)?;
    Ok(Some(data))
}

#[tauri::command]
pub async fn appearance_preferences(
    app: AppHandle,
    update: Option<Appearance>,
) -> Result<Option<Appearance>, Error> {
    let folder = directory(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let store = app.state::<UiPreferences>();
        let _guard = store.0.lock().map_err(|_| Error::Io)?;
        let path = folder.join("appearance-v1.json");
        let current = load(&path)?;
        if let Some(update) = update {
            update.validate()?;
            std::fs::create_dir_all(&folder)?;
            let mut file = tempfile::NamedTempFile::new_in(&folder)?;
            let bytes = serde_json::to_vec(&update).map_err(|_| Error::UiConfiguration)?;
            file.write_all(&bytes)?;
            file.as_file().sync_all()?;
            file.persist(path).map_err(|_| Error::Io)?;
            Ok(Some(update))
        } else {
            Ok(current)
        }
    })
    .await
    .map_err(|_| Error::Io)?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_appearance_without_language_loads_cleanly_and_new_language_round_trips() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("appearance-v1.json");
        std::fs::write(
            &path,
            r#"{"schema_version":1,"theme":"light","reduced":false,"emphasis":"lighter","font_scale":100}"#,
        )
        .unwrap();
        let loaded = load(&path).unwrap().expect("legacy file should load");
        assert_eq!(loaded.language, None);

        let updated = Appearance {
            schema_version: 1,
            theme: Theme::Dark,
            reduced: true,
            emphasis: None,
            font_scale: 110,
            language: Some(Language::En),
        };
        let encoded = serde_json::to_vec(&updated).unwrap();
        assert!(!String::from_utf8_lossy(&encoded).contains("emphasis"));
        std::fs::write(&path, encoded).unwrap();
        let reloaded = load(&path).unwrap().expect("updated file should load");
        assert_eq!(reloaded.language, Some(Language::En));
        assert!(reloaded.emphasis.is_none());
    }
}
