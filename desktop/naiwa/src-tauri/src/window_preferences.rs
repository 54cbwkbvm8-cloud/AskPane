use crate::{error::Error, ui_preferences};
use serde::{Deserialize, Serialize};
use std::io::Read;
use tauri::AppHandle;

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Preferences {
    version: u8,
    pub topmost: bool,
    pub passive: bool,
    pub close_to_tray: bool,
    pub restore_position: bool,
    pub opacity: u8,
}

impl Default for Preferences {
    fn default() -> Self {
        Self {
            version: 1,
            topmost: true,
            passive: false,
            close_to_tray: true,
            restore_position: true,
            opacity: 100,
        }
    }
}

fn path(app: &AppHandle) -> Result<std::path::PathBuf, Error> {
    Ok(ui_preferences::directory(app)?.join("window-policy-v1.json"))
}

pub fn load(app: &AppHandle) -> Result<Preferences, Error> {
    let file = match std::fs::File::open(path(app)?) {
        Ok(file) => file,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(Preferences::default())
        }
        Err(error) => return Err(error.into()),
    };
    let mut data = Vec::new();
    file.take(1025).read_to_end(&mut data)?;
    if data.len() > 1024 {
        return Err(Error::UiConfiguration);
    }
    let policy: Preferences = serde_json::from_slice(&data).map_err(|_| Error::UiConfiguration)?;
    if policy.version != 1 || !(70..=100).contains(&policy.opacity) {
        return Err(Error::UiConfiguration);
    }
    Ok(policy)
}

pub fn store(app: &AppHandle, preferences: Preferences) -> Result<(), Error> {
    let location = path(app)?;
    let folder = location.parent().ok_or(Error::Io)?;
    std::fs::create_dir_all(folder)?;
    let mut temp = tempfile::NamedTempFile::new_in(folder)?;
    serde_json::to_writer(&mut temp, &preferences).map_err(|_| Error::Io)?;
    temp.as_file().sync_all()?;
    temp.persist(location).map_err(|_| Error::Io)?;
    Ok(())
}
