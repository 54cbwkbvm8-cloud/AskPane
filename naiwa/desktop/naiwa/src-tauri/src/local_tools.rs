#![allow(dead_code)] // Stage 4 local_computer agent calls all public tool primitives below.

use crate::{error::Error, projects, ui_preferences};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    io::{Read, Write},
    path::{Component, Path, PathBuf},
    process::Stdio,
    sync::Mutex,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tauri::AppHandle;
use tokio::process::Command;

const EXTENSIONS_FILE: &str = "extensions-v1.json";
const AUDIT_FILE: &str = "tool-audit-v1.json";
const FILE_LIMIT_BYTES: usize = 256 * 1024;
const MAX_ALLOWED_ROOTS: usize = 32;
const MAX_AUDIT_ENTRIES: usize = 100;
const MAX_READ_BYTES: usize = 16 * 1024;
const MAX_EDIT_BYTES: usize = 256 * 1024;
const MAX_SEARCH_FILE_BYTES: u64 = 512 * 1024;
const MAX_SEARCH_HITS: usize = 40;
const MAX_LIST_ENTRIES: usize = 200;
const MAX_GIT_OUTPUT_BYTES: usize = 24 * 1024;
const GIT_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Default)]
pub struct LocalToolsStore {
    lock: Mutex<()>,
    approved_roots: Mutex<HashSet<PathBuf>>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ExtensionsConfig {
    pub schema_version: u8,
    pub fs_enabled: bool,
    pub git_enabled: bool,
    pub command_enabled: bool,
    pub allowed_roots: Vec<String>,
}

impl Default for ExtensionsConfig {
    fn default() -> Self {
        Self {
            schema_version: 1,
            fs_enabled: true,
            git_enabled: true,
            command_enabled: true,
            allowed_roots: Vec::new(),
        }
    }
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct AuditEntry {
    pub id: String,
    pub timestamp: u64,
    pub source: String,
    pub tool: String,
    pub target: String,
    pub approved: bool,
    pub status: String,
    pub duration_ms: u64,
    pub summary: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
struct AuditLogFile {
    schema_version: u8,
    entries: Vec<AuditEntry>,
}

impl Default for AuditLogFile {
    fn default() -> Self {
        Self {
            schema_version: 1,
            entries: Vec::new(),
        }
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct DirEntryItem {
    pub path: String,
    pub is_dir: bool,
    pub size_bytes: u64,
}

#[derive(Clone, Debug, Serialize)]
pub struct SearchHit {
    pub path: String,
    pub line: usize,
    pub snippet: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct FileSnippet {
    pub path: String,
    pub start_line: usize,
    pub end_line: usize,
    pub total_lines: usize,
    pub content: String,
    pub truncated: bool,
}

#[derive(Clone, Debug, Serialize)]
pub struct ProposedEdit {
    pub relative_path: String,
    pub target_path: String,
    pub created: bool,
    pub diff: String,
    pub byte_len: usize,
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

fn config_path(app: &AppHandle) -> Result<PathBuf, Error> {
    Ok(ui_preferences::directory(app)?.join(EXTENSIONS_FILE))
}

fn audit_path(app: &AppHandle) -> Result<PathBuf, Error> {
    Ok(ui_preferences::directory(app)?.join(AUDIT_FILE))
}

fn read_json_bounded<T: for<'de> Deserialize<'de> + Default>(path: &Path) -> Result<T, Error> {
    if !path.exists() {
        return Ok(T::default());
    }
    let file = std::fs::File::open(path)?;
    let mut buf = Vec::new();
    file.take((FILE_LIMIT_BYTES + 1) as u64)
        .read_to_end(&mut buf)?;
    if buf.len() > FILE_LIMIT_BYTES {
        return Err(Error::UiConfiguration);
    }
    serde_json::from_slice(&buf).map_err(|_| Error::UiConfiguration)
}

fn write_json_atomic<T: Serialize>(path: &Path, value: &T) -> Result<(), Error> {
    let payload = serde_json::to_vec_pretty(value).map_err(|_| Error::Io)?;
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

impl LocalToolsStore {
    pub fn read_config(&self, app: &AppHandle) -> Result<ExtensionsConfig, Error> {
        let _guard = self.lock.lock().map_err(|_| Error::Io)?;
        read_json_bounded(&config_path(app)?)
    }

    pub fn update_flags(
        &self,
        app: &AppHandle,
        fs_enabled: Option<bool>,
        git_enabled: Option<bool>,
        command_enabled: Option<bool>,
    ) -> Result<ExtensionsConfig, Error> {
        let _guard = self.lock.lock().map_err(|_| Error::Io)?;
        let path = config_path(app)?;
        let mut cfg: ExtensionsConfig = read_json_bounded(&path)?;
        if let Some(v) = fs_enabled {
            cfg.fs_enabled = v;
        }
        if let Some(v) = git_enabled {
            cfg.git_enabled = v;
        }
        if let Some(v) = command_enabled {
            cfg.command_enabled = v;
        }
        write_json_atomic(&path, &cfg)?;
        Ok(cfg)
    }

    pub fn approve_and_add_root(
        &self,
        app: &AppHandle,
        raw: &Path,
    ) -> Result<ExtensionsConfig, Error> {
        let canonical = projects::validate_project_directory(raw)?;
        let display = display_path(&canonical);
        if let Ok(mut set) = self.approved_roots.lock() {
            set.insert(canonical);
        }
        let _guard = self.lock.lock().map_err(|_| Error::Io)?;
        let path = config_path(app)?;
        let mut cfg: ExtensionsConfig = read_json_bounded(&path)?;
        if !cfg
            .allowed_roots
            .iter()
            .any(|item| item.eq_ignore_ascii_case(&display))
        {
            if cfg.allowed_roots.len() >= MAX_ALLOWED_ROOTS {
                return Err(Error::BadInput);
            }
            cfg.allowed_roots.push(display);
            write_json_atomic(&path, &cfg)?;
        }
        Ok(cfg)
    }

    pub fn remove_root(&self, app: &AppHandle, root: &str) -> Result<ExtensionsConfig, Error> {
        let _guard = self.lock.lock().map_err(|_| Error::Io)?;
        let path = config_path(app)?;
        let mut cfg: ExtensionsConfig = read_json_bounded(&path)?;
        cfg.allowed_roots
            .retain(|item| !item.eq_ignore_ascii_case(root));
        write_json_atomic(&path, &cfg)?;
        Ok(cfg)
    }

    pub fn resolve_authorized_root(
        &self,
        app: &AppHandle,
        requested: Option<&str>,
        project_id: Option<&str>,
    ) -> Result<PathBuf, Error> {
        let cfg = self.read_config(app)?;
        let mut candidates: Vec<PathBuf> = cfg
            .allowed_roots
            .iter()
            .filter_map(|raw| projects::validate_project_directory(Path::new(raw)).ok())
            .collect();
        if let Some(pid) = project_id {
            if let Some(proj_dir) = projects::directory_for(app, pid) {
                if !candidates.contains(&proj_dir) {
                    candidates.insert(0, proj_dir);
                }
            }
        }
        match requested.map(str::trim).filter(|s| !s.is_empty()) {
            Some(req) => {
                let canonical = projects::validate_project_directory(Path::new(req))?;
                if candidates.iter().any(|root| canonical.starts_with(root)) {
                    Ok(canonical)
                } else {
                    Err(Error::BadInput)
                }
            }
            None => candidates.into_iter().next().ok_or(Error::BadInput),
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn record_audit(
        &self,
        app: &AppHandle,
        source: &str,
        tool: &str,
        target: &str,
        approved: bool,
        status: &str,
        duration_ms: u64,
        summary: &str,
    ) {
        let Ok(_guard) = self.lock.lock() else {
            return;
        };
        let Ok(path) = audit_path(app) else {
            return;
        };
        let mut log: AuditLogFile = read_json_bounded(&path).unwrap_or_default();
        let ts = now_ms();
        let clean_target: String = target
            .chars()
            .filter(|c| !c.is_control())
            .take(180)
            .collect();
        let clean_summary: String = summary
            .chars()
            .filter(|c| !c.is_control())
            .take(240)
            .collect();
        log.entries.insert(
            0,
            AuditEntry {
                id: format!("aud-{ts}-{}", log.entries.len()),
                timestamp: ts,
                source: source.to_owned(),
                tool: tool.to_owned(),
                target: clean_target,
                approved,
                status: status.to_owned(),
                duration_ms,
                summary: clean_summary,
            },
        );
        log.entries.truncate(MAX_AUDIT_ENTRIES);
        let _ = write_json_atomic(&path, &log);
    }

    pub fn read_audit(&self, app: &AppHandle) -> Result<Vec<AuditEntry>, Error> {
        let _guard = self.lock.lock().map_err(|_| Error::Io)?;
        let log: AuditLogFile = read_json_bounded(&audit_path(app)?)?;
        Ok(log.entries)
    }

    pub fn clear_audit(&self, app: &AppHandle) -> Result<(), Error> {
        let _guard = self.lock.lock().map_err(|_| Error::Io)?;
        write_json_atomic(&audit_path(app)?, &AuditLogFile::default())
    }
}

fn is_symlink_or_reparse(path: &Path) -> bool {
    let Ok(meta) = std::fs::symlink_metadata(path) else {
        return false;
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

fn validate_relative_subpath(relative: &str, allow_empty: bool) -> Result<PathBuf, Error> {
    let trimmed = relative.trim().trim_start_matches(['/', '\\']);
    if trimmed.is_empty() {
        return if allow_empty {
            Ok(PathBuf::new())
        } else {
            Err(Error::BadInput)
        };
    }
    if trimmed.len() > 512 || trimmed.contains('\0') {
        return Err(Error::BadInput);
    }
    let rel = Path::new(trimmed);
    if rel.is_absolute() {
        return Err(Error::BadInput);
    }
    for comp in rel.components() {
        match comp {
            Component::Normal(seg) => {
                let text = seg.to_string_lossy();
                if text.contains(':') || projects::is_blocked_secret_name(&text) {
                    return Err(Error::BadInput);
                }
            }
            _ => return Err(Error::BadInput),
        }
    }
    Ok(rel.to_path_buf())
}

fn ensure_no_symlink_ancestors(root: &Path, target: &Path) -> Result<(), Error> {
    let mut cursor = Some(target);
    while let Some(path) = cursor {
        if path.exists() && is_symlink_or_reparse(path) {
            return Err(Error::BadInput);
        }
        if path == root {
            break;
        }
        cursor = path.parent();
    }
    Ok(())
}

pub fn fs_list_dir(root: &Path, relative: &str) -> Result<Vec<DirEntryItem>, Error> {
    let canon_root = projects::validate_project_directory(root)?;
    let rel = validate_relative_subpath(relative, true)?;
    let joined = if rel.as_os_str().is_empty() {
        canon_root.clone()
    } else {
        canon_root.join(&rel)
    };
    ensure_no_symlink_ancestors(&canon_root, &joined)?;
    let canon_dir = std::fs::canonicalize(&joined).map_err(|_| Error::BadInput)?;
    if !canon_dir.starts_with(&canon_root) || !canon_dir.is_dir() {
        return Err(Error::BadInput);
    }
    let mut entries: Vec<PathBuf> = std::fs::read_dir(&canon_dir)?
        .filter_map(|e| e.ok().map(|v| v.path()))
        .collect();
    entries.sort();
    let mut out = Vec::new();
    for entry in entries {
        if out.len() >= MAX_LIST_ENTRIES {
            break;
        }
        let Some(name_os) = entry.file_name() else {
            continue;
        };
        let name = name_os.to_string_lossy();
        if projects::is_blocked_secret_name(&name)
            || is_symlink_or_reparse(&entry)
            || matches!(name.as_ref(), ".git" | "node_modules" | "target")
        {
            continue;
        }
        let Ok(meta) = std::fs::metadata(&entry) else {
            continue;
        };
        let rel_display = entry
            .strip_prefix(&canon_root)
            .unwrap_or(&entry)
            .to_string_lossy()
            .replace('\\', "/");
        out.push(DirEntryItem {
            path: rel_display,
            is_dir: meta.is_dir(),
            size_bytes: if meta.is_file() { meta.len() } else { 0 },
        });
    }
    Ok(out)
}

pub fn fs_search_text(root: &Path, query: &str) -> Result<Vec<SearchHit>, Error> {
    let needle = query.trim();
    if needle.is_empty() || needle.len() > 200 || needle.chars().any(char::is_control) {
        return Err(Error::BadInput);
    }
    let canon_root = projects::validate_project_directory(root)?;
    let needle_lower = needle.to_ascii_lowercase();
    let mut hits = Vec::new();
    search_walk(&canon_root, &canon_root, &needle_lower, 0, &mut hits);
    Ok(hits)
}

fn search_walk(
    root: &Path,
    current: &Path,
    needle_lower: &str,
    depth: usize,
    hits: &mut Vec<SearchHit>,
) {
    if depth > 5 || hits.len() >= MAX_SEARCH_HITS {
        return;
    }
    let Ok(entries) = std::fs::read_dir(current) else {
        return;
    };
    let mut paths: Vec<PathBuf> = entries.filter_map(|e| e.ok().map(|v| v.path())).collect();
    paths.sort();
    for entry in paths {
        if hits.len() >= MAX_SEARCH_HITS {
            break;
        }
        let Some(name_os) = entry.file_name() else {
            continue;
        };
        let name = name_os.to_string_lossy();
        if name.starts_with('.')
            || matches!(
                name.as_ref(),
                "node_modules" | "target" | "dist" | "__pycache__" | "vendor"
            )
            || projects::is_blocked_secret_name(&name)
            || is_symlink_or_reparse(&entry)
        {
            continue;
        }
        if entry.is_dir() {
            search_walk(root, &entry, needle_lower, depth + 1, hits);
        } else if entry.is_file() {
            let Ok(meta) = std::fs::metadata(&entry) else {
                continue;
            };
            if meta.len() > MAX_SEARCH_FILE_BYTES {
                continue;
            }
            let Ok(bytes) = std::fs::read(&entry) else {
                continue;
            };
            if bytes.contains(&0) {
                continue;
            }
            let Ok(text) = std::str::from_utf8(&bytes) else {
                continue;
            };
            let rel = entry
                .strip_prefix(root)
                .unwrap_or(&entry)
                .to_string_lossy()
                .replace('\\', "/");
            for (idx, line) in text.lines().enumerate() {
                if line.to_ascii_lowercase().contains(needle_lower) {
                    hits.push(SearchHit {
                        path: rel.clone(),
                        line: idx + 1,
                        snippet: line.chars().take(200).collect(),
                    });
                    if hits.len() >= MAX_SEARCH_HITS {
                        break;
                    }
                }
            }
        }
    }
}

pub fn fs_read_snippet(
    root: &Path,
    relative: &str,
    start_line: usize,
    max_lines: usize,
) -> Result<FileSnippet, Error> {
    let canon_file = projects::resolve_project_file_from_root(root, relative)?;
    let file = std::fs::File::open(&canon_file)?;
    let mut raw = Vec::new();
    file.take(MAX_SEARCH_FILE_BYTES + 1).read_to_end(&mut raw)?;
    if raw.contains(&0) {
        return Err(Error::BadInput);
    }
    let text = String::from_utf8_lossy(&raw);
    let all_lines: Vec<&str> = text.lines().collect();
    let total_lines = all_lines.len();
    let start = start_line.max(1);
    let limit = max_lines.clamp(1, 200);
    let mut out = String::new();
    let mut truncated = false;
    let mut end_line = start.saturating_sub(1);
    for (idx, line) in all_lines.iter().enumerate().skip(start - 1).take(limit) {
        let formatted = format!("{:>4} | {line}\n", idx + 1);
        if out.len() + formatted.len() > MAX_READ_BYTES {
            truncated = true;
            break;
        }
        out.push_str(&formatted);
        end_line = idx + 1;
    }
    if end_line < total_lines {
        truncated = true;
    }
    Ok(FileSnippet {
        path: relative.replace('\\', "/"),
        start_line: start,
        end_line,
        total_lines,
        content: out,
        truncated,
    })
}

fn build_unified_diff(rel: &str, old_text: &str, new_text: &str) -> String {
    let old_lines: Vec<&str> = old_text.lines().collect();
    let new_lines: Vec<&str> = new_text.lines().collect();
    let mut out = format!("--- a/{rel}\n+++ b/{rel}\n");
    let max_len = old_lines.len().max(new_lines.len());
    let mut emitted = 0usize;
    for i in 0..max_len {
        let o = old_lines.get(i).copied();
        let n = new_lines.get(i).copied();
        if o == n {
            continue;
        }
        if let Some(line) = o {
            out.push_str(&format!("-{line}\n"));
            emitted += 1;
        }
        if let Some(line) = n {
            out.push_str(&format!("+{line}\n"));
            emitted += 1;
        }
        if out.len() > 8192 || emitted >= 160 {
            out.push_str("... (diff truncated)\n");
            break;
        }
    }
    if emitted == 0 {
        out.push_str("(no line changes)\n");
    }
    out
}

pub fn fs_propose_edit(
    root: &Path,
    relative: &str,
    new_content: &str,
) -> Result<ProposedEdit, Error> {
    if new_content.len() > MAX_EDIT_BYTES {
        return Err(Error::BadInput);
    }
    let canon_root = projects::validate_project_directory(root)?;
    let rel = validate_relative_subpath(relative, false)?;
    let target = canon_root.join(&rel);
    ensure_no_symlink_ancestors(&canon_root, &target)?;
    let (created, old_text) = if target.exists() {
        let canon_target = std::fs::canonicalize(&target).map_err(|_| Error::BadInput)?;
        if !canon_target.starts_with(&canon_root) || !canon_target.is_file() {
            return Err(Error::BadInput);
        }
        let existing = std::fs::read_to_string(&canon_target).map_err(|_| Error::BadInput)?;
        (false, existing)
    } else {
        (true, String::new())
    };
    let rel_str = rel.to_string_lossy().replace('\\', "/");
    let diff = build_unified_diff(&rel_str, &old_text, new_content);
    Ok(ProposedEdit {
        relative_path: rel_str,
        target_path: display_path(&target),
        created,
        diff,
        byte_len: new_content.len(),
    })
}

pub fn fs_apply_approved_edit(
    root: &Path,
    relative: &str,
    new_content: &str,
) -> Result<String, Error> {
    if new_content.len() > MAX_EDIT_BYTES {
        return Err(Error::BadInput);
    }
    let canon_root = projects::validate_project_directory(root)?;
    let rel = validate_relative_subpath(relative, false)?;
    let target = canon_root.join(&rel);
    ensure_no_symlink_ancestors(&canon_root, &target)?;
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)?;
        let canon_parent = std::fs::canonicalize(parent).map_err(|_| Error::BadInput)?;
        if !canon_parent.starts_with(&canon_root) {
            return Err(Error::BadInput);
        }
    }
    if target.exists() {
        let canon_target = std::fs::canonicalize(&target).map_err(|_| Error::BadInput)?;
        if !canon_target.starts_with(&canon_root) || is_symlink_or_reparse(&canon_target) {
            return Err(Error::BadInput);
        }
    }
    let dir = target.parent().ok_or(Error::Io)?;
    let mut temp = tempfile::NamedTempFile::new_in(dir)?;
    temp.write_all(new_content.as_bytes())?;
    temp.as_file().sync_all()?;
    temp.persist(&target).map_err(|_| Error::Io)?;
    Ok(display_path(&target))
}

fn truncate_utf8_bytes(raw: &[u8], limit: usize) -> (String, bool) {
    if raw.len() <= limit {
        return (String::from_utf8_lossy(raw).into_owned(), false);
    }
    (String::from_utf8_lossy(&raw[..limit]).into_owned(), true)
}

pub async fn git_read_only(
    root: &Path,
    subcommand: &str,
    limit: Option<u8>,
) -> Result<(String, bool, u64), Error> {
    let canon_root = projects::validate_project_directory(root)?;
    let args: Vec<String> = match subcommand {
        "status" => vec!["status".into(), "--short".into(), "--branch".into()],
        "diff" => vec!["diff".into(), "--no-ext-diff".into()],
        "diff_stat" => vec!["diff".into(), "--stat".into(), "--no-ext-diff".into()],
        "log" => {
            let n = limit.unwrap_or(10).clamp(1, 20);
            vec![
                "log".into(),
                format!("-n{n}"),
                "--oneline".into(),
                "--decorate".into(),
            ]
        }
        "branch" => vec!["branch".into(), "--list".into()],
        _ => return Err(Error::BadInput),
    };

    let started = Instant::now();
    let mut cmd = Command::new("git");
    cmd.args(&args)
        .current_dir(&canon_root)
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000);

    #[cfg(windows)]
    let (child, _job) = crate::child_job::spawn(&mut cmd).await?;
    #[cfg(not(windows))]
    let child = cmd.spawn()?;

    let output = tokio::time::timeout(GIT_TIMEOUT, child.wait_with_output())
        .await
        .map_err(|_| Error::Timeout)??;
    let duration_ms = started.elapsed().as_millis() as u64;
    if !output.status.success() {
        let (err_text, _) = truncate_utf8_bytes(&output.stderr, 1024);
        if err_text
            .to_ascii_lowercase()
            .contains("not a git repository")
        {
            return Ok(("当前目录不是 Git 仓库。".to_owned(), false, duration_ms));
        }
        return Err(Error::Io);
    }
    let (text, truncated) = truncate_utf8_bytes(&output.stdout, MAX_GIT_OUTPUT_BYTES);
    Ok((text, truncated, duration_ms))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn safe_workspace() -> tempfile::TempDir {
        let base = if cfg!(windows) {
            let p = PathBuf::from(r"C:\Users\Public\askpane-tools-tests");
            let _ = std::fs::create_dir_all(&p);
            p
        } else {
            PathBuf::from("/tmp")
        };
        tempfile::tempdir_in(base).unwrap()
    }

    #[test]
    fn scoped_filesystem_lists_searches_reads_proposes_and_blocks_secrets_and_traversal() {
        let ws = safe_workspace();
        std::fs::write(
            ws.path().join("hello.rs"),
            "fn main() {\n    println!(\"askpane\");\n}\n",
        )
        .unwrap();
        std::fs::write(ws.path().join(".env"), "SECRET=123").unwrap();

        let listed = fs_list_dir(ws.path(), "").unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].path, "hello.rs");

        let hits = fs_search_text(ws.path(), "askpane").unwrap();
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].line, 2);

        let snippet = fs_read_snippet(ws.path(), "hello.rs", 1, 10).unwrap();
        assert!(snippet.content.contains("println!"));
        assert!(fs_read_snippet(ws.path(), ".env", 1, 10).is_err());
        assert!(fs_read_snippet(ws.path(), "../hello.rs", 1, 10).is_err());

        // Propose edit generates diff WITHOUT modifying disk
        let proposal = fs_propose_edit(
            ws.path(),
            "hello.rs",
            "fn main() {\n    println!(\"updated\");\n}\n",
        )
        .unwrap();
        assert!(proposal.diff.contains("-    println!(\"askpane\");"));
        assert!(proposal.diff.contains("+    println!(\"updated\");"));
        assert!(std::fs::read_to_string(ws.path().join("hello.rs"))
            .unwrap()
            .contains("askpane"));

        // Apply approved edit writes atomically inside root
        fs_apply_approved_edit(
            ws.path(),
            "hello.rs",
            "fn main() {\n    println!(\"updated\");\n}\n",
        )
        .unwrap();
        assert!(std::fs::read_to_string(ws.path().join("hello.rs"))
            .unwrap()
            .contains("updated"));

        // Reject writing secret file even if approved
        assert!(fs_apply_approved_edit(ws.path(), ".env", "BAD=1").is_err());
    }

    #[tokio::test]
    async fn git_tool_rejects_write_subcommands() {
        let ws = safe_workspace();
        for forbidden in ["push", "reset", "clean", "checkout", "commit", "-c"] {
            assert_eq!(
                git_read_only(ws.path(), forbidden, None).await.err(),
                Some(Error::BadInput)
            );
        }
    }
}
