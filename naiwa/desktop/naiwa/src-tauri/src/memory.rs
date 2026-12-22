use crate::{error::Error, ui_preferences};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager};

pub const MAX_ENTRIES: usize = 50;
pub const MAX_CONTENT_CHARS: usize = 120;
pub const MAX_RECALL_ITEMS: usize = 6;
pub const MAX_INJECT_BYTES: usize = 800;
const FILE_LIMIT_BYTES: usize = 64 * 1024;
const FILE_NAME: &str = "memory-v1.json";
const HEADER: &str = "[用户长期记忆]";

#[derive(Default)]
pub struct MemoryStore(Mutex<()>);

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Category {
    Preference,
    Background,
    Project,
    Other,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Entry {
    pub id: String,
    pub content: String,
    pub category: Category,
    pub pinned: bool,
    pub created_at: u64,
    pub updated_at: u64,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Snapshot {
    pub schema_version: u8,
    pub enabled: bool,
    pub items: Vec<Entry>,
}

impl Default for Snapshot {
    fn default() -> Self {
        Self {
            schema_version: 1,
            enabled: true,
            items: Vec::new(),
        }
    }
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum MemoryAction {
    Read,
    SetEnabled {
        enabled: bool,
    },
    Add {
        content: String,
        category: Category,
        #[serde(default)]
        pinned: bool,
    },
    Update {
        id: String,
        content: String,
        category: Category,
        pinned: bool,
    },
    Delete {
        id: String,
    },
    ForgetQuery {
        query: String,
    },
    Clear,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |duration| duration.as_millis() as u64)
}

fn normalize_content(raw: &str) -> Result<String, Error> {
    let collapsed: String = raw
        .split_whitespace()
        .filter(|segment| !segment.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    let count = collapsed.chars().count();
    if count == 0 || count > MAX_CONTENT_CHARS {
        return Err(Error::BadInput);
    }
    if collapsed.chars().any(char::is_control) {
        return Err(Error::BadInput);
    }
    if contains_sensitive_secret(&collapsed) {
        return Err(Error::MemorySensitive);
    }
    Ok(collapsed)
}

pub fn contains_sensitive_secret(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    if lower.contains("-----begin ") || lower.contains("private key") {
        return true;
    }
    for prefix in [
        "sk-",
        "ghp_",
        "gho_",
        "github_pat_",
        "aiza",
        "akia",
        "xoxb-",
        "xoxp-",
        "glpat-",
    ] {
        let mut rest = lower.as_str();
        while let Some(index) = rest.find(prefix) {
            let after = &rest[index + prefix.len()..];
            let token_len = after
                .bytes()
                .take_while(|byte| {
                    byte.is_ascii_alphanumeric() || matches!(*byte, b'-' | b'_' | b'.')
                })
                .count();
            if token_len >= 12 {
                return true;
            }
            rest = after;
        }
    }
    if let Some(index) = lower.find("bearer ") {
        let after = lower[index + 7..].trim_start();
        let token_len = after
            .bytes()
            .take_while(|byte| !byte.is_ascii_whitespace())
            .count();
        if token_len >= 10 {
            return true;
        }
    }
    for keyword in [
        "api_key",
        "apikey",
        "api key",
        "access_token",
        "secret_key",
        "password",
        "passwd",
        "密码",
        "密钥",
        "口令",
        "令牌",
    ] {
        let mut rest = lower.as_str();
        while let Some(index) = rest.find(keyword) {
            let tail = &rest[index + keyword.len()..];
            let trimmed = tail.trim_start();
            let candidate = trimmed
                .strip_prefix(':')
                .or_else(|| trimmed.strip_prefix('：'))
                .or_else(|| trimmed.strip_prefix('='))
                .or_else(|| trimmed.strip_prefix("是"))
                .or_else(|| trimmed.strip_prefix("为"))
                .map(str::trim_start);
            if let Some(secret) = candidate {
                let value_len = secret
                    .chars()
                    .take_while(|ch| !ch.is_whitespace() && !matches!(*ch, '，' | '。' | ',' | ';'))
                    .count();
                if value_len >= 6 {
                    return true;
                }
            }
            rest = tail;
        }
    }
    false
}

fn validate_snapshot(snapshot: &Snapshot) -> Result<(), Error> {
    if snapshot.schema_version != 1 || snapshot.items.len() > MAX_ENTRIES {
        return Err(Error::UiConfiguration);
    }
    for item in &snapshot.items {
        if item.id.is_empty()
            || item.id.len() > 64
            || item.content.trim().is_empty()
            || item.content.chars().count() > MAX_CONTENT_CHARS
            || item.content.chars().any(char::is_control)
        {
            return Err(Error::UiConfiguration);
        }
    }
    Ok(())
}

fn load_file(path: &Path) -> Result<Snapshot, Error> {
    let file = match std::fs::File::open(path) {
        Ok(file) => file,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(Snapshot::default())
        }
        Err(error) => return Err(error.into()),
    };
    let mut buffer = Vec::new();
    file.take((FILE_LIMIT_BYTES + 1) as u64)
        .read_to_end(&mut buffer)?;
    if buffer.len() > FILE_LIMIT_BYTES {
        return Err(Error::UiConfiguration);
    }
    let snapshot: Snapshot = serde_json::from_slice(&buffer).map_err(|_| Error::UiConfiguration)?;
    validate_snapshot(&snapshot)?;
    Ok(snapshot)
}

fn save_file(path: &Path, snapshot: &Snapshot) -> Result<(), Error> {
    validate_snapshot(snapshot)?;
    let folder = path.parent().ok_or(Error::Io)?;
    std::fs::create_dir_all(folder)?;
    let bytes = serde_json::to_vec_pretty(snapshot).map_err(|_| Error::Io)?;
    if bytes.len() > FILE_LIMIT_BYTES {
        return Err(Error::MemoryFull);
    }
    let mut file = tempfile::NamedTempFile::new_in(folder)?;
    file.write_all(&bytes)?;
    file.as_file().sync_all()?;
    file.persist(path).map_err(|_| Error::Io)?;
    Ok(())
}

fn memory_path(app: &AppHandle) -> Result<PathBuf, Error> {
    Ok(ui_preferences::directory(app)?.join(FILE_NAME))
}

fn is_cjk(ch: char) -> bool {
    matches!(ch as u32, 0x4E00..=0x9FFF | 0x3400..=0x4DBF)
}

fn extract_terms(text: &str) -> (HashSet<String>, HashSet<char>) {
    let mut terms = HashSet::new();
    let mut cjk_chars = HashSet::new();
    let mut word = String::new();
    let mut cjk_run: Vec<char> = Vec::new();

    let flush_word = |buf: &mut String, out: &mut HashSet<String>| {
        if buf.len() >= 2 {
            out.insert(buf.to_ascii_lowercase());
        }
        buf.clear();
    };
    let flush_cjk = |run: &mut Vec<char>, out: &mut HashSet<String>| {
        for pair in run.windows(2) {
            let mut bigram = String::with_capacity(8);
            bigram.push(pair[0]);
            bigram.push(pair[1]);
            out.insert(bigram);
        }
        run.clear();
    };

    for ch in text.chars() {
        if ch.is_ascii_alphanumeric() || matches!(ch, '_' | '-' | '.' | '+' | '#') {
            flush_cjk(&mut cjk_run, &mut terms);
            word.push(ch);
        } else if is_cjk(ch) {
            flush_word(&mut word, &mut terms);
            cjk_chars.insert(ch);
            cjk_run.push(ch);
        } else {
            flush_word(&mut word, &mut terms);
            flush_cjk(&mut cjk_run, &mut terms);
        }
    }
    flush_word(&mut word, &mut terms);
    flush_cjk(&mut cjk_run, &mut terms);
    (terms, cjk_chars)
}

pub fn recall_block(snapshot: &Snapshot, query: &str) -> Option<String> {
    if !snapshot.enabled || snapshot.items.is_empty() {
        return None;
    }
    let (query_terms, query_chars) = extract_terms(query);
    let mut ranked: Vec<(u32, bool, u64, &Entry)> = snapshot
        .items
        .iter()
        .map(|entry| {
            let (item_terms, item_chars) = extract_terms(&entry.content);
            let term_hits = query_terms.intersection(&item_terms).count() as u32;
            let char_hits = query_chars.intersection(&item_chars).count().min(6) as u32;
            let pin_bonus = if entry.pinned { 6 } else { 0 };
            let score = term_hits * 10 + char_hits * 2 + pin_bonus;
            (score, entry.pinned, entry.updated_at, entry)
        })
        .collect();

    ranked.sort_by(|a, b| {
        b.0.cmp(&a.0)
            .then_with(|| b.1.cmp(&a.1))
            .then_with(|| b.2.cmp(&a.2))
            .then_with(|| a.3.id.cmp(&b.3.id))
    });

    let mut block = String::from(HEADER);
    let mut included = 0usize;
    for (_, _, _, entry) in ranked {
        if included >= MAX_RECALL_ITEMS {
            break;
        }
        let line = format!("\n- {}", entry.content.trim());
        if block.len() + line.len() > MAX_INJECT_BYTES {
            continue;
        }
        block.push_str(&line);
        included += 1;
    }
    if included == 0 {
        None
    } else {
        Some(block)
    }
}

pub fn recall_for_query(app: &AppHandle, query: &str) -> Option<String> {
    let path = memory_path(app).ok()?;
    let store = app.state::<MemoryStore>();
    let _guard = store.0.lock().ok()?;
    let snapshot = load_file(&path).ok()?;
    recall_block(&snapshot, query)
}

fn next_id(items: &[Entry], now: u64) -> String {
    let mut suffix = 0u32;
    loop {
        let candidate = if suffix == 0 {
            format!("mem-{now}")
        } else {
            format!("mem-{now}-{suffix}")
        };
        if !items.iter().any(|item| item.id == candidate) {
            return candidate;
        }
        suffix += 1;
    }
}

fn apply_action(snapshot: &mut Snapshot, action: MemoryAction, now: u64) -> Result<(), Error> {
    match action {
        MemoryAction::Read => Ok(()),
        MemoryAction::SetEnabled { enabled } => {
            snapshot.enabled = enabled;
            Ok(())
        }
        MemoryAction::Add {
            content,
            category,
            pinned,
        } => {
            let clean = normalize_content(&content)?;
            let key = clean.to_lowercase();
            if let Some(existing) = snapshot
                .items
                .iter_mut()
                .find(|item| item.content.to_lowercase() == key)
            {
                existing.content = clean;
                existing.category = category;
                existing.pinned = existing.pinned || pinned;
                existing.updated_at = now;
                return Ok(());
            }
            if snapshot.items.len() >= MAX_ENTRIES {
                return Err(Error::MemoryFull);
            }
            let id = next_id(&snapshot.items, now);
            snapshot.items.insert(
                0,
                Entry {
                    id,
                    content: clean,
                    category,
                    pinned,
                    created_at: now,
                    updated_at: now,
                },
            );
            Ok(())
        }
        MemoryAction::Update {
            id,
            content,
            category,
            pinned,
        } => {
            let clean = normalize_content(&content)?;
            let Some(entry) = snapshot.items.iter_mut().find(|item| item.id == id) else {
                return Err(Error::BadInput);
            };
            entry.content = clean;
            entry.category = category;
            entry.pinned = pinned;
            entry.updated_at = now;
            Ok(())
        }
        MemoryAction::Delete { id } => {
            snapshot.items.retain(|item| item.id != id);
            Ok(())
        }
        MemoryAction::ForgetQuery { query } => {
            let trimmed = query.trim();
            if trimmed.is_empty() {
                return Err(Error::BadInput);
            }
            let (q_terms, q_chars) = extract_terms(trimmed);
            let lower_q = trimmed.to_lowercase();
            snapshot.items.retain(|item| {
                let lower_c = item.content.to_lowercase();
                if lower_c.contains(&lower_q) {
                    return false;
                }
                let (i_terms, i_chars) = extract_terms(&item.content);
                let term_hits = q_terms.intersection(&i_terms).count();
                let char_hits = q_chars.intersection(&i_chars).count();
                if !q_terms.is_empty() {
                    term_hits == 0
                } else {
                    char_hits < 2
                }
            });
            Ok(())
        }
        MemoryAction::Clear => {
            snapshot.items.clear();
            Ok(())
        }
    }
}

#[tauri::command]
pub async fn memory_manage(app: AppHandle, action: MemoryAction) -> Result<Snapshot, Error> {
    let path = memory_path(&app)?;
    let mutate = !matches!(action, MemoryAction::Read);
    tauri::async_runtime::spawn_blocking(move || {
        let store = app.state::<MemoryStore>();
        let _guard = store.0.lock().map_err(|_| Error::Io)?;
        let mut snapshot = load_file(&path)?;
        if mutate {
            apply_action(&mut snapshot, action, now_ms())?;
            save_file(&path, &snapshot)?;
        }
        Ok(snapshot)
    })
    .await
    .map_err(|_| Error::Io)?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sensitive_secrets_are_blocked_and_normal_facts_pass() {
        assert!(contains_sensitive_secret(
            "我的密钥是 sk-1234567890abcdef123456"
        ));
        assert!(contains_sensitive_secret(
            "Authorization: Bearer abcdef1234567890"
        ));
        assert!(contains_sensitive_secret("密码：MySecret9988"));
        assert!(contains_sensitive_secret("api_key=token_value_12345"));
        assert!(!contains_sensitive_secret(
            "我平时写 Rust 和 TypeScript，偏好直接给结论"
        ));
        assert!(!contains_sensitive_secret(
            "正在开发 AskPane Windows 桌面客户端"
        ));
    }

    #[test]
    fn recall_enforces_top_6_and_800_byte_hard_budget_and_zero_when_disabled() {
        let mut snap = Snapshot::default();
        for index in 0..20 {
            apply_action(
                &mut snap,
                MemoryAction::Add {
                    content: format!(
                        "条目{index:02}：{}这是一条用于测试低字节预算上限的个人偏好记录",
                        if index == 3 {
                            "Rust 编译器优化 "
                        } else {
                            ""
                        }
                    ),
                    category: Category::Preference,
                    pinned: index == 1,
                },
                1000 + index,
            )
            .unwrap();
        }
        let recalled = recall_block(&snap, "Rust 编译器如何优化").expect("expected recall");
        assert!(recalled.len() <= MAX_INJECT_BYTES);
        assert!(recalled.starts_with(HEADER));
        let lines: Vec<_> = recalled.lines().skip(1).collect();
        assert!(!lines.is_empty() && lines.len() <= MAX_RECALL_ITEMS);
        assert!(lines[0].contains("Rust 编译器优化"));

        snap.enabled = false;
        assert!(recall_block(&snap, "Rust 编译器如何优化").is_none());
    }

    #[test]
    fn crud_limits_and_atomic_persistence_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(FILE_NAME);
        let mut snap = load_file(&path).unwrap();
        assert!(snap.enabled && snap.items.is_empty());

        for index in 0..MAX_ENTRIES {
            apply_action(
                &mut snap,
                MemoryAction::Add {
                    content: format!("偏好记录 {index}"),
                    category: Category::Other,
                    pinned: false,
                },
                2000 + index as u64,
            )
            .unwrap();
        }
        assert_eq!(
            apply_action(
                &mut snap,
                MemoryAction::Add {
                    content: "超过上限的一条".into(),
                    category: Category::Other,
                    pinned: false,
                },
                9999,
            ),
            Err(Error::MemoryFull)
        );
        save_file(&path, &snap).unwrap();
        let reloaded = load_file(&path).unwrap();
        assert_eq!(reloaded.items.len(), MAX_ENTRIES);

        apply_action(
            &mut snap,
            MemoryAction::ForgetQuery {
                query: "偏好记录 0".into(),
            },
            10000,
        )
        .unwrap();
        assert!(snap.items.len() < MAX_ENTRIES);
    }
}
