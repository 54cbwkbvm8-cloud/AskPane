use crate::{error::Error, ui_preferences};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashSet},
    io::{Read, Write},
    path::{Component, Path, PathBuf, Prefix},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager, State};

pub const MAX_PROJECTS: usize = 100;
pub const MAX_NAME_CHARS: usize = 80;
pub const MAX_SUMMARY_CHARS: usize = 240;
pub const MAX_INSTRUCTION_BYTES: usize = 1500;
const FILE_LIMIT_BYTES: usize = 256 * 1024;
const FILE_NAME: &str = "projects-v1.json";
const MAX_LISTED_FILES: usize = 200;

#[derive(Default)]
pub struct ProjectStore(Mutex<StoreGate>);

#[derive(Default)]
struct StoreGate {
    approved_dirs: HashSet<PathBuf>,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ProjectStatus {
    Active,
    Archived,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Project {
    pub id: String,
    pub name: String,
    pub summary: String,
    pub directory: Option<String>,
    pub instruction: String,
    pub status: ProjectStatus,
    pub created_at: u64,
    pub updated_at: u64,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ProjectSnapshot {
    pub schema_version: u8,
    pub projects: Vec<Project>,
    #[serde(default)]
    pub session_projects: BTreeMap<u32, String>,
}

impl Default for ProjectSnapshot {
    fn default() -> Self {
        Self {
            schema_version: 1,
            projects: Vec::new(),
            session_projects: BTreeMap::new(),
        }
    }
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
pub struct ProjectFileEntry {
    pub relative_path: String,
    pub size_bytes: u64,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ProjectReply {
    Snapshot { snapshot: ProjectSnapshot },
    Picked { directory: Option<String> },
    Files { files: Vec<ProjectFileEntry> },
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum ProjectAction {
    Read,
    PickDirectory,
    Create {
        name: String,
        #[serde(default)]
        summary: String,
        #[serde(default)]
        directory: Option<String>,
        #[serde(default)]
        instruction: String,
    },
    Update {
        id: String,
        name: String,
        #[serde(default)]
        summary: String,
        #[serde(default)]
        directory: Option<String>,
        #[serde(default)]
        instruction: String,
    },
    SetStatus {
        id: String,
        status: ProjectStatus,
    },
    Delete {
        id: String,
    },
    BindSession {
        session_id: u32,
        project_id: Option<String>,
    },
    ListFiles {
        id: String,
    },
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |duration| duration.as_millis() as u64)
}

fn store_path(app: &AppHandle) -> Result<PathBuf, Error> {
    Ok(ui_preferences::directory(app)?.join(FILE_NAME))
}

fn normalize_single_line(raw: &str, max_chars: usize, required: bool) -> Result<String, Error> {
    let cleaned: String = raw
        .split_whitespace()
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    let count = cleaned.chars().count();
    if (required && count == 0) || count > max_chars || cleaned.chars().any(char::is_control) {
        return Err(Error::BadInput);
    }
    Ok(cleaned)
}

fn normalize_instruction(raw: &str) -> Result<String, Error> {
    let trimmed = raw.trim();
    if trimmed.len() > MAX_INSTRUCTION_BYTES {
        return Err(Error::BadInput);
    }
    if trimmed
        .chars()
        .any(|ch| ch.is_control() && !matches!(ch, '\n' | '\r' | '\t'))
    {
        return Err(Error::BadInput);
    }
    Ok(trimmed.to_owned())
}

pub(crate) fn is_blocked_secret_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    if lower == ".env" || lower.starts_with(".env.") || lower.ends_with(".env") {
        return true;
    }
    if matches!(
        lower.as_str(),
        "id_rsa"
            | "id_ed25519"
            | "id_ecdsa"
            | "credentials"
            | "credentials.json"
            | "secrets.json"
            | "secrets.yaml"
            | "secrets.yml"
            | ".npmrc"
            | ".pypirc"
            | ".netrc"
    ) {
        return true;
    }
    for ext in [".key", ".pem", ".pfx", ".p12", ".jks", ".kdbx", ".ppk"] {
        if lower.ends_with(ext) {
            return true;
        }
    }
    lower.contains("secret") || lower.contains("credential") || lower.contains("private_key")
}

fn is_symlink_or_reparse(path: &Path) -> bool {
    let Ok(meta) = std::fs::symlink_metadata(path) else {
        return true;
    };
    if meta.file_type().is_symlink() {
        return true;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0400;
        if (meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT) != 0 {
            return true;
        }
    }
    false
}

fn normalize_compare_path(path: &Path) -> String {
    let raw = path.to_string_lossy();
    let stripped = raw.strip_prefix(r"\\?\").unwrap_or(&raw);
    stripped
        .trim_end_matches(['\\', '/'])
        .replace('/', "\\")
        .to_ascii_lowercase()
}

fn is_local_directory_prefix(path: &Path) -> bool {
    #[cfg(windows)]
    {
        let mut parts = path.components();
        let ok_prefix = matches!(
            parts.next(),
            Some(Component::Prefix(part))
                if matches!(part.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_))
        );
        let ok_root = matches!(parts.next(), Some(Component::RootDir));
        let mut has_normal = false;
        let ok_rest = parts.all(|part| match part {
            Component::Normal(name) => {
                has_normal = true;
                !name.to_string_lossy().contains(':')
            }
            _ => false,
        });
        ok_prefix && ok_root && has_normal && ok_rest
    }
    #[cfg(not(windows))]
    {
        let mut parts = path.components();
        let ok_root = matches!(parts.next(), Some(Component::RootDir));
        let mut has_normal = false;
        let ok_rest = parts.all(|part| match part {
            Component::Normal(_) => {
                has_normal = true;
                true
            }
            _ => false,
        });
        ok_root && has_normal && ok_rest
    }
}

fn is_sensitive_directory(canonical: &Path) -> bool {
    let norm = normalize_compare_path(canonical);
    if norm.len() <= 3 {
        return true;
    }
    // Check blocked Windows system directories and sensitive credential folders.
    let blocked_suffixes = [
        r"\windows",
        r"\program files",
        r"\program files (x86)",
        r"\programdata",
        r"\system32",
        r"\syswow64",
        r"\appdata",
        r"\.ssh",
        r"\.aws",
        r"\.gnupg",
        r"\.kube",
        r"\.azure",
        r"\.config\gcloud",
    ];
    for suffix in blocked_suffixes {
        if norm.ends_with(suffix) || norm.contains(&format!("{suffix}\\")) {
            return true;
        }
    }
    // Block system root prefixes via environment variables.
    for var in [
        "WINDIR",
        "SYSTEMROOT",
        "PROGRAMFILES",
        "PROGRAMFILES(X86)",
        "PROGRAMDATA",
        "APPDATA",
        "LOCALAPPDATA",
    ] {
        if let Ok(value) = std::env::var(var) {
            let blocked = normalize_compare_path(Path::new(&value));
            if !blocked.is_empty() && (norm == blocked || norm.starts_with(&format!("{blocked}\\")))
            {
                return true;
            }
        }
    }
    if let Ok(profile) = std::env::var("USERPROFILE") {
        let home = normalize_compare_path(Path::new(&profile));
        if norm == home {
            return true;
        }
    }
    #[cfg(not(windows))]
    {
        for blocked in [
            "/etc",
            "/usr",
            "/bin",
            "/sbin",
            "/system",
            "/library",
            "/private/etc",
        ] {
            if norm == blocked || norm.starts_with(&format!("{blocked}\\")) {
                return true;
            }
        }
    }
    false
}

pub(crate) fn validate_project_directory(raw: &Path) -> Result<PathBuf, Error> {
    if !raw.is_absolute() || is_symlink_or_reparse(raw) {
        return Err(Error::BadInput);
    }
    let canonical = std::fs::canonicalize(raw).map_err(|_| Error::BadInput)?;
    if !canonical.is_dir() || is_symlink_or_reparse(&canonical) {
        return Err(Error::BadInput);
    }
    if !is_local_directory_prefix(&canonical) || is_sensitive_directory(&canonical) {
        return Err(Error::BadInput);
    }
    Ok(canonical)
}

fn display_path(path: &Path) -> String {
    let raw = path.to_string_lossy();
    raw.strip_prefix(r"\\?\").unwrap_or(&raw).to_owned()
}

fn read_snapshot(path: &Path) -> Result<ProjectSnapshot, Error> {
    if !path.exists() {
        return Ok(ProjectSnapshot::default());
    }
    let file = std::fs::File::open(path)?;
    let mut bytes = Vec::new();
    file.take((FILE_LIMIT_BYTES + 1) as u64)
        .read_to_end(&mut bytes)?;
    if bytes.len() > FILE_LIMIT_BYTES {
        return Err(Error::UiConfiguration);
    }
    let snapshot: ProjectSnapshot =
        serde_json::from_slice(&bytes).map_err(|_| Error::UiConfiguration)?;
    if snapshot.schema_version != 1 || snapshot.projects.len() > MAX_PROJECTS {
        return Err(Error::UiConfiguration);
    }
    Ok(snapshot)
}

fn write_snapshot(path: &Path, snapshot: &ProjectSnapshot) -> Result<(), Error> {
    let payload = serde_json::to_vec_pretty(snapshot).map_err(|_| Error::Io)?;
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

fn next_id(existing: &[Project]) -> String {
    let base = now_ms();
    let mut seq = 0u64;
    loop {
        let candidate = format!("proj-{base}-{seq}");
        if !existing.iter().any(|item| item.id == candidate) {
            return candidate;
        }
        seq += 1;
    }
}

fn walk_safe_files(root: &Path, current: &Path, depth: usize, out: &mut Vec<ProjectFileEntry>) {
    if depth > 4 || out.len() >= MAX_LISTED_FILES {
        return;
    }
    let Ok(entries) = std::fs::read_dir(current) else {
        return;
    };
    let mut paths: Vec<PathBuf> = entries.filter_map(|e| e.ok().map(|v| v.path())).collect();
    paths.sort();
    for entry_path in paths {
        if out.len() >= MAX_LISTED_FILES {
            break;
        }
        let Some(name_os) = entry_path.file_name() else {
            continue;
        };
        let name = name_os.to_string_lossy();
        if name.starts_with('.')
            || matches!(
                name.as_ref(),
                "node_modules" | "target" | "dist" | "__pycache__" | ".git" | "vendor"
            )
            || is_blocked_secret_name(&name)
            || is_symlink_or_reparse(&entry_path)
        {
            continue;
        }
        if entry_path.is_dir() {
            walk_safe_files(root, &entry_path, depth + 1, out);
        } else if entry_path.is_file() {
            let Ok(meta) = std::fs::metadata(&entry_path) else {
                continue;
            };
            if meta.len() > 20 * 1024 * 1024 {
                continue;
            }
            if let Ok(rel) = entry_path.strip_prefix(root) {
                let rel_str = rel.to_string_lossy().replace('\\', "/");
                out.push(ProjectFileEntry {
                    relative_path: rel_str,
                    size_bytes: meta.len(),
                });
            }
        }
    }
}

pub(crate) fn resolve_project_file_from_root(
    root: &Path,
    relative: &str,
) -> Result<PathBuf, Error> {
    if relative.is_empty() || relative.len() > 512 || relative.contains('\0') {
        return Err(Error::BadInput);
    }
    let rel = Path::new(relative);
    if rel.is_absolute() {
        return Err(Error::BadInput);
    }
    for comp in rel.components() {
        match comp {
            Component::Normal(seg) => {
                let text = seg.to_string_lossy();
                if text.contains(':') || is_blocked_secret_name(&text) {
                    return Err(Error::BadInput);
                }
            }
            _ => return Err(Error::BadInput),
        }
    }
    let canon_root = validate_project_directory(root)?;
    let joined = canon_root.join(rel);
    if is_symlink_or_reparse(&joined) || !joined.is_file() {
        return Err(Error::BadInput);
    }
    let canon_file = std::fs::canonicalize(&joined).map_err(|_| Error::BadInput)?;
    if !canon_file.starts_with(&canon_root) {
        return Err(Error::BadInput);
    }
    // Check every ancestor between root and file for symlinks/reparse points.
    let mut cursor = canon_file.parent();
    while let Some(dir) = cursor {
        if dir == canon_root {
            break;
        }
        if is_symlink_or_reparse(dir) {
            return Err(Error::BadInput);
        }
        cursor = dir.parent();
    }
    Ok(canon_file)
}

pub(crate) fn instruction_for(app: &AppHandle, project_id: &str) -> Option<String> {
    let path = store_path(app).ok()?;
    let snapshot = read_snapshot(&path).ok()?;
    let project = snapshot.projects.into_iter().find(|p| p.id == project_id)?;
    let trimmed = project.instruction.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_INSTRUCTION_BYTES {
        return None;
    }
    Some(trimmed.to_owned())
}

pub(crate) fn directory_for(app: &AppHandle, project_id: &str) -> Option<PathBuf> {
    let path = store_path(app).ok()?;
    let snapshot = read_snapshot(&path).ok()?;
    let project = snapshot.projects.into_iter().find(|p| p.id == project_id)?;
    let dir = project.directory?;
    validate_project_directory(Path::new(&dir)).ok()
}

pub(crate) fn resolve_project_file(
    app: &AppHandle,
    project_id: &str,
    relative: &str,
) -> Result<PathBuf, Error> {
    let root = directory_for(app, project_id).ok_or(Error::BadInput)?;
    resolve_project_file_from_root(&root, relative)
}

fn resolve_approved_directory(
    gate: &StoreGate,
    existing: Option<&str>,
    requested: Option<String>,
) -> Result<Option<String>, Error> {
    let Some(raw) = requested
        .map(|v| v.trim().to_owned())
        .filter(|v| !v.is_empty())
    else {
        return Ok(None);
    };
    let canonical = validate_project_directory(Path::new(&raw))?;
    let unchanged = existing
        .and_then(|old| validate_project_directory(Path::new(old)).ok())
        .is_some_and(|old| old == canonical);
    if !unchanged && !gate.approved_dirs.contains(&canonical) {
        return Err(Error::BadInput);
    }
    Ok(Some(display_path(&canonical)))
}

fn apply_action(
    path: &Path,
    gate: &StoreGate,
    action: ProjectAction,
) -> Result<ProjectReply, Error> {
    match action {
        ProjectAction::Read => Ok(ProjectReply::Snapshot {
            snapshot: read_snapshot(path)?,
        }),
        ProjectAction::PickDirectory => Err(Error::BadInput),
        ProjectAction::Create {
            name,
            summary,
            directory,
            instruction,
        } => {
            let mut snapshot = read_snapshot(path)?;
            if snapshot.projects.len() >= MAX_PROJECTS {
                return Err(Error::BadInput);
            }
            let clean_name = normalize_single_line(&name, MAX_NAME_CHARS, true)?;
            let clean_summary = normalize_single_line(&summary, MAX_SUMMARY_CHARS, false)?;
            let clean_instruction = normalize_instruction(&instruction)?;
            let clean_dir = resolve_approved_directory(gate, None, directory)?;
            let now = now_ms();
            let project = Project {
                id: next_id(&snapshot.projects),
                name: clean_name,
                summary: clean_summary,
                directory: clean_dir,
                instruction: clean_instruction,
                status: ProjectStatus::Active,
                created_at: now,
                updated_at: now,
            };
            snapshot.projects.insert(0, project);
            write_snapshot(path, &snapshot)?;
            Ok(ProjectReply::Snapshot { snapshot })
        }
        ProjectAction::Update {
            id,
            name,
            summary,
            directory,
            instruction,
        } => {
            let mut snapshot = read_snapshot(path)?;
            let clean_name = normalize_single_line(&name, MAX_NAME_CHARS, true)?;
            let clean_summary = normalize_single_line(&summary, MAX_SUMMARY_CHARS, false)?;
            let clean_instruction = normalize_instruction(&instruction)?;
            let Some(item) = snapshot.projects.iter_mut().find(|p| p.id == id) else {
                return Err(Error::BadInput);
            };
            let clean_dir = resolve_approved_directory(gate, item.directory.as_deref(), directory)?;
            item.name = clean_name;
            item.summary = clean_summary;
            item.directory = clean_dir;
            item.instruction = clean_instruction;
            item.updated_at = now_ms();
            write_snapshot(path, &snapshot)?;
            Ok(ProjectReply::Snapshot { snapshot })
        }
        ProjectAction::SetStatus { id, status } => {
            let mut snapshot = read_snapshot(path)?;
            let Some(item) = snapshot.projects.iter_mut().find(|p| p.id == id) else {
                return Err(Error::BadInput);
            };
            item.status = status;
            item.updated_at = now_ms();
            write_snapshot(path, &snapshot)?;
            Ok(ProjectReply::Snapshot { snapshot })
        }
        ProjectAction::Delete { id } => {
            let mut snapshot = read_snapshot(path)?;
            let before = snapshot.projects.len();
            snapshot.projects.retain(|p| p.id != id);
            if snapshot.projects.len() == before {
                return Err(Error::BadInput);
            }
            snapshot.session_projects.retain(|_, pid| pid != &id);
            write_snapshot(path, &snapshot)?;
            Ok(ProjectReply::Snapshot { snapshot })
        }
        ProjectAction::BindSession {
            session_id,
            project_id,
        } => {
            if session_id == 0 {
                return Err(Error::BadInput);
            }
            let mut snapshot = read_snapshot(path)?;
            match project_id {
                Some(pid) => {
                    if !snapshot.projects.iter().any(|p| p.id == pid) {
                        return Err(Error::BadInput);
                    }
                    snapshot.session_projects.insert(session_id, pid);
                }
                None => {
                    snapshot.session_projects.remove(&session_id);
                }
            }
            write_snapshot(path, &snapshot)?;
            Ok(ProjectReply::Snapshot { snapshot })
        }
        ProjectAction::ListFiles { id } => {
            let snapshot = read_snapshot(path)?;
            let Some(project) = snapshot.projects.iter().find(|p| p.id == id) else {
                return Err(Error::BadInput);
            };
            let Some(dir) = project.directory.as_deref() else {
                return Ok(ProjectReply::Files { files: Vec::new() });
            };
            let canonical = validate_project_directory(Path::new(dir))?;
            let mut files = Vec::new();
            walk_safe_files(&canonical, &canonical, 0, &mut files);
            Ok(ProjectReply::Files { files })
        }
    }
}

#[tauri::command]
pub async fn projects_manage(
    window: tauri::WebviewWindow,
    app: AppHandle,
    store: State<'_, ProjectStore>,
    action: ProjectAction,
) -> Result<ProjectReply, Error> {
    if window.label() != "main" {
        return Err(Error::Identity);
    }
    #[cfg(windows)]
    if app.state::<crate::Shutdown>().started() {
        return Err(Error::Cancelled);
    }
    if matches!(action, ProjectAction::PickDirectory) {
        #[cfg(windows)]
        {
            let picked =
                crate::file_picker::select_folder(window, "选择要绑定的本地项目目录").await?;
            let Some(raw_dir) = picked else {
                return Ok(ProjectReply::Picked { directory: None });
            };
            let canonical = validate_project_directory(&raw_dir)?;
            let display = display_path(&canonical);
            store
                .0
                .lock()
                .map_err(|_| Error::Io)?
                .approved_dirs
                .insert(canonical);
            return Ok(ProjectReply::Picked {
                directory: Some(display),
            });
        }
        #[cfg(not(windows))]
        {
            return Ok(ProjectReply::Picked { directory: None });
        }
    }
    let path = store_path(&app)?;
    let gate = store.0.lock().map_err(|_| Error::Io)?;
    apply_action(&path, &gate, action)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn safe_temp_workspace() -> tempfile::TempDir {
        // On Windows, TEMP lives inside LOCALAPPDATA which is sensitive; place test
        // workspaces in a sibling folder under C:\Users\Public or fallback to temp
        // outside blocked dirs when possible, or test directly via validate helpers.
        let base = if cfg!(windows) {
            let root = PathBuf::from(r"C:\Users\Public\askpane-proj-tests");
            let _ = std::fs::create_dir_all(&root);
            root
        } else {
            PathBuf::from("/tmp")
        };
        tempfile::tempdir_in(base).unwrap()
    }

    #[test]
    fn rejects_system_unc_and_unapproved_directories_and_secret_files() {
        assert!(validate_project_directory(Path::new(r"\\server\share\proj")).is_err());
        if cfg!(windows) {
            assert!(validate_project_directory(Path::new(r"C:\Windows\System32")).is_err());
            assert!(validate_project_directory(Path::new(r"C:\")).is_err());
            if let Ok(local) = std::env::var("LOCALAPPDATA") {
                assert!(validate_project_directory(Path::new(&local)).is_err());
            }
        }
        assert!(is_blocked_secret_name(".env"));
        assert!(is_blocked_secret_name(".env.local"));
        assert!(is_blocked_secret_name("prod.pem"));
        assert!(is_blocked_secret_name("api_secret.txt"));
        assert!(!is_blocked_secret_name("main.rs"));
    }

    #[test]
    fn project_crud_session_binding_and_safe_file_listing_round_trip() {
        let store_dir = tempfile::tempdir().unwrap();
        let store_file = store_dir.path().join(FILE_NAME);
        let ws = safe_temp_workspace();
        std::fs::write(ws.path().join("README.md"), "# hello").unwrap();
        std::fs::write(ws.path().join(".env"), "API_KEY=secret").unwrap();
        let canon = validate_project_directory(ws.path()).unwrap();

        let mut gate = StoreGate::default();
        // Unapproved directory must be rejected.
        assert_eq!(
            apply_action(
                &store_file,
                &gate,
                ProjectAction::Create {
                    name: "Test".into(),
                    summary: "desc".into(),
                    directory: Some(display_path(&canon)),
                    instruction: "Answer concisely".into(),
                }
            )
            .err(),
            Some(Error::BadInput)
        );

        gate.approved_dirs.insert(canon.clone());
        let ProjectReply::Snapshot { snapshot } = apply_action(
            &store_file,
            &gate,
            ProjectAction::Create {
                name: "AskPane Demo".into(),
                summary: "Local workspace".into(),
                directory: Some(display_path(&canon)),
                instruction: "Always cite filenames.".into(),
            },
        )
        .unwrap() else {
            panic!("expected snapshot");
        };
        assert_eq!(snapshot.projects.len(), 1);
        let pid = snapshot.projects[0].id.clone();

        // Bind session and verify persistence.
        let ProjectReply::Snapshot { snapshot } = apply_action(
            &store_file,
            &gate,
            ProjectAction::BindSession {
                session_id: 42,
                project_id: Some(pid.clone()),
            },
        )
        .unwrap() else {
            panic!("expected snapshot");
        };
        assert_eq!(snapshot.session_projects.get(&42), Some(&pid));

        // List safe files excludes .env
        let ProjectReply::Files { files } = apply_action(
            &store_file,
            &gate,
            ProjectAction::ListFiles { id: pid.clone() },
        )
        .unwrap() else {
            panic!("expected files");
        };
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].relative_path, "README.md");

        // Resolve file blocks traversal and secrets
        assert!(resolve_project_file_from_root(&canon, "README.md").is_ok());
        assert!(resolve_project_file_from_root(&canon, ".env").is_err());
        assert!(resolve_project_file_from_root(&canon, "../README.md").is_err());

        // Instruction over 1500 bytes rejected
        assert_eq!(
            apply_action(
                &store_file,
                &gate,
                ProjectAction::Update {
                    id: pid,
                    name: "Too Long".into(),
                    summary: String::new(),
                    directory: None,
                    instruction: "a".repeat(MAX_INSTRUCTION_BYTES + 1),
                }
            )
            .err(),
            Some(Error::BadInput)
        );
    }
}
