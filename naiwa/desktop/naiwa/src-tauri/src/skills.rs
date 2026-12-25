use crate::{
    ai_sidecar::AiService,
    error::Error,
    mcp::{self, ImportedMcpSpec, McpStore},
    plugins::PluginStore,
    ui_preferences,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager, State, WebviewWindow};

const SKILLS_FILE: &str = "skills-v1.json";
const MARKETPLACES_FILE: &str = "marketplaces-v1.json";
const SKILLS_DIR: &str = "skills";
const FILE_LIMIT_BYTES: usize = 512 * 1024;
const MAX_SKILLS: usize = 60;
const MAX_MARKETPLACES: usize = 20;
const MAX_SKILL_BODY_BYTES: usize = 16 * 1024;
const MAX_IMPORT_FILE_BYTES: usize = 64 * 1024;

#[derive(Default)]
pub struct SkillStore(Mutex<()>);

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct SkillEntry {
    pub id: String,
    pub name: String,
    pub slug: String,
    pub description: String,
    pub body: String,
    pub enabled: bool,
    pub source: String,
    pub file_path: String,
    pub created_at: u64,
    pub updated_at: u64,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct SkillsIndex {
    pub schema_version: u8,
    pub skills: Vec<SkillEntry>,
}

impl Default for SkillsIndex {
    fn default() -> Self {
        Self {
            schema_version: 1,
            skills: Vec::new(),
        }
    }
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct MarketplaceCatalogItem {
    pub id: String,
    pub kind: String,
    pub name: String,
    pub slug: String,
    pub description: String,
    #[serde(default)]
    pub category: String,
    pub source_path: String,
    #[serde(default)]
    pub format: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct MarketplaceEntry {
    pub repo: String,
    pub branch: String,
    pub title: String,
    pub description: String,
    pub source_url: String,
    pub updated_at: u64,
    pub items: Vec<MarketplaceCatalogItem>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct MarketplacesIndex {
    pub schema_version: u8,
    pub marketplaces: Vec<MarketplaceEntry>,
}

impl Default for MarketplacesIndex {
    fn default() -> Self {
        Self {
            schema_version: 1,
            marketplaces: Vec::new(),
        }
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct SkillsFullSnapshot {
    pub skills: Vec<SkillEntry>,
    pub marketplaces: Vec<MarketplaceEntry>,
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct ImportSummary {
    pub skills_added: usize,
    pub plugins_added: usize,
    pub mcp_pending: usize,
    pub source_label: String,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SkillReply {
    Snapshot {
        snapshot: SkillsFullSnapshot,
    },
    Imported {
        snapshot: SkillsFullSnapshot,
        summary: ImportSummary,
    },
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum SkillAction {
    Read,
    CreateSkill {
        name: String,
        #[serde(default)]
        slug: String,
        description: String,
        body: String,
    },
    UpdateSkill {
        id: String,
        name: String,
        description: String,
        body: String,
    },
    SetSkillEnabled {
        id: String,
        enabled: bool,
    },
    DeleteSkill {
        id: String,
    },
    ImportLocalFile,
    ImportLocalFolder,
    ImportSkillText {
        markdown: String,
    },
    AddMarketplace {
        repo: String,
    },
    RefreshMarketplace {
        repo: String,
    },
    RemoveMarketplace {
        repo: String,
    },
    InstallMarketplaceItem {
        repo: String,
        branch: String,
        item_kind: String,
        source_path: String,
    },
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

fn slugify(raw: &str) -> String {
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in raw.trim().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
        if out.len() >= 48 {
            break;
        }
    }
    let clean = out.trim_matches('-').to_owned();
    if clean.is_empty() {
        "skill".to_owned()
    } else {
        clean
    }
}

fn clean_line(raw: &str, max_chars: usize) -> Result<String, Error> {
    let text: String = raw
        .split_whitespace()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    let len = text.chars().count();
    if len == 0 || len > max_chars || text.chars().any(char::is_control) {
        return Err(Error::BadInput);
    }
    Ok(text)
}

fn clean_body(raw: &str) -> Result<String, Error> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_SKILL_BODY_BYTES {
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

pub fn render_skill_md(name: &str, description: &str, body: &str) -> String {
    let safe_name = name.replace(['\r', '\n'], " ").replace('"', "'");
    let safe_desc = description.replace(['\r', '\n'], " ").replace('"', "'");
    format!("---\nname: \"{safe_name}\"\ndescription: \"{safe_desc}\"\n---\n\n{body}\n")
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ParsedSkill {
    pub name: String,
    pub slug: String,
    pub description: String,
    pub body: String,
}

pub fn parse_skill_md(raw: &str, fallback_name: &str) -> Result<ParsedSkill, Error> {
    if raw.len() > MAX_IMPORT_FILE_BYTES {
        return Err(Error::BadInput);
    }
    let normalized = raw.trim_start_matches('\u{feff}').replace("\r\n", "\n");
    let mut name = fallback_name.trim().to_owned();
    let mut description = String::new();
    let mut body = normalized.trim().to_owned();

    if let Some(rest) = normalized.strip_prefix("---\n") {
        let end_idx = rest.find("\n---\n").or_else(|| {
            if rest.ends_with("\n---") {
                Some(rest.len() - 4)
            } else {
                None
            }
        });
        if let Some(end) = end_idx {
            let fm = &rest[..end];
            body = if end + 5 <= rest.len() {
                rest[end + 5..].trim().to_owned()
            } else {
                String::new()
            };
            let lines: Vec<&str> = fm.lines().collect();
            let mut i = 0usize;
            while i < lines.len() {
                let line = lines[i];
                if !line.starts_with([' ', '\t']) {
                    if let Some((k, v)) = line.split_once(':') {
                        let key = k.trim().to_ascii_lowercase();
                        let val = v.trim();
                        if matches!(val, ">" | "|" | ">-" | "|-") {
                            let mut parts = Vec::new();
                            i += 1;
                            while i < lines.len()
                                && (lines[i].starts_with([' ', '\t']) || lines[i].trim().is_empty())
                            {
                                let piece = lines[i].trim();
                                if !piece.is_empty() {
                                    parts.push(piece);
                                }
                                i += 1;
                            }
                            let joined = parts.join(" ");
                            if key == "name" && !joined.is_empty() {
                                name = joined;
                            } else if key == "description" && !joined.is_empty() {
                                description = joined;
                            }
                            continue;
                        }
                        let clean_val = val.trim_matches('"').trim_matches('\'').trim().to_owned();
                        if key == "name" && !clean_val.is_empty() {
                            name = clean_val;
                        } else if key == "description" && !clean_val.is_empty() {
                            description = clean_val;
                        }
                    }
                }
                i += 1;
            }
        }
    }

    if name.trim().is_empty() {
        name = "imported-skill".to_owned();
    }
    if description.trim().is_empty() {
        description = body
            .lines()
            .find(|l| !l.trim().is_empty())
            .map(|l| {
                l.trim()
                    .trim_start_matches('#')
                    .trim()
                    .chars()
                    .take(180)
                    .collect()
            })
            .filter(|s: &String| !s.is_empty())
            .unwrap_or_else(|| format!("Skill {name}"));
    }

    let clean_name = clean_line(&name, 80)?;
    let clean_desc = clean_line(&description, 280)?;
    let clean_b = clean_body(&body)?;
    Ok(ParsedSkill {
        slug: slugify(&clean_name),
        name: clean_name,
        description: clean_desc,
        body: clean_b,
    })
}

fn read_json_file<T: serde::de::DeserializeOwned + Default>(path: &Path) -> Result<T, Error> {
    if !path.exists() {
        return Ok(T::default());
    }
    let file = std::fs::File::open(path)?;
    let mut bytes = Vec::new();
    file.take((FILE_LIMIT_BYTES + 1) as u64)
        .read_to_end(&mut bytes)?;
    if bytes.len() > FILE_LIMIT_BYTES {
        return Err(Error::UiConfiguration);
    }
    serde_json::from_slice(&bytes).map_err(|_| Error::UiConfiguration)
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

fn write_skill_file(
    base_dir: &Path,
    slug: &str,
    name: &str,
    description: &str,
    body: &str,
) -> Result<String, Error> {
    let clean_slug = slugify(slug);
    let skill_dir = base_dir.join(SKILLS_DIR).join(&clean_slug);
    std::fs::create_dir_all(&skill_dir)?;
    let skill_file = skill_dir.join("SKILL.md");
    let content = render_skill_md(name, description, body);
    let mut temp = tempfile::NamedTempFile::new_in(&skill_dir)?;
    temp.write_all(content.as_bytes())?;
    temp.as_file().sync_all()?;
    temp.persist(&skill_file).map_err(|_| Error::Io)?;
    Ok(format!("{SKILLS_DIR}/{clean_slug}/SKILL.md"))
}

fn upsert_skill_in_dir(
    base_dir: &Path,
    name_raw: &str,
    slug_raw: &str,
    desc_raw: &str,
    body_raw: &str,
    source: &str,
) -> Result<SkillsIndex, Error> {
    let skills_path = base_dir.join(SKILLS_FILE);
    let mut idx: SkillsIndex = read_json_file(&skills_path)?;
    if idx.schema_version != 1 {
        return Err(Error::UiConfiguration);
    }
    let name = clean_line(name_raw, 80)?;
    let description = clean_line(desc_raw, 280)?;
    let body = clean_body(body_raw)?;
    let slug = slugify(if slug_raw.trim().is_empty() {
        &name
    } else {
        slug_raw
    });
    let file_path = write_skill_file(base_dir, &slug, &name, &description, &body)?;
    let now = now_ms();
    if let Some(existing) = idx.skills.iter_mut().find(|s| s.slug == slug) {
        existing.name = name;
        existing.description = description;
        existing.body = body;
        existing.source = source.chars().take(120).collect();
        existing.file_path = file_path;
        existing.updated_at = now;
    } else {
        if idx.skills.len() >= MAX_SKILLS {
            return Err(Error::BadInput);
        }
        idx.skills.insert(
            0,
            SkillEntry {
                id: format!("skill-{slug}-{now}"),
                name,
                slug,
                description,
                body,
                enabled: true,
                source: source.chars().take(120).collect(),
                file_path,
                created_at: now,
                updated_at: now,
            },
        );
    }
    write_json_atomic(&skills_path, &idx)?;
    Ok(idx)
}

#[derive(Default)]
struct ScannedBundle {
    skills: Vec<ParsedSkill>,
    plugins: Vec<(String, String, String, String, String, String)>,
    mcp_servers: Vec<ImportedMcpSpec>,
}

fn read_bounded_utf8(path: &Path) -> Option<String> {
    let file = std::fs::File::open(path).ok()?;
    let mut raw = Vec::new();
    file.take((MAX_IMPORT_FILE_BYTES + 1) as u64)
        .read_to_end(&mut raw)
        .ok()?;
    if raw.len() > MAX_IMPORT_FILE_BYTES {
        return None;
    }
    String::from_utf8(raw).ok()
}

/// Safely scans a user-selected directory (depth <= 3) for Claude/Codex declarative assets only.
/// Strictly ignores hooks, shell scripts, and executables.
fn scan_declarative_folder(root: &Path, depth: usize, out: &mut ScannedBundle) {
    if depth > 3 || out.skills.len() >= 30 || out.plugins.len() >= 20 {
        return;
    }
    let Ok(entries) = std::fs::read_dir(root) else {
        return;
    };
    let mut paths: Vec<PathBuf> = entries.flatten().map(|e| e.path()).collect();
    paths.sort();

    for path in paths {
        let Ok(meta) = std::fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        let fname = path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or_default();
        if meta.is_dir() {
            if matches!(
                fname,
                ".git" | "node_modules" | "target" | "hooks" | "bin" | "scripts"
            ) {
                continue;
            }
            scan_declarative_folder(&path, depth + 1, out);
            continue;
        }
        if !meta.is_file() {
            continue;
        }
        if fname.eq_ignore_ascii_case("SKILL.md") {
            let fallback = path
                .parent()
                .and_then(|p| p.file_name())
                .and_then(|s| s.to_str())
                .unwrap_or("skill");
            if let Some(text) = read_bounded_utf8(&path) {
                if let Ok(parsed) = parse_skill_md(&text, fallback) {
                    out.skills.push(parsed);
                }
            }
        } else if fname.eq_ignore_ascii_case("plugin.json") {
            if let Some(text) = read_bounded_utf8(&path) {
                if let Ok(val) = serde_json::from_str::<Value>(&text) {
                    if let Some(obj) = val.as_object() {
                        if let Some(name) = obj.get("name").and_then(Value::as_str) {
                            let desc = obj
                                .get("description")
                                .and_then(Value::as_str)
                                .unwrap_or("Imported Claude/Codex plugin");
                            let cat = obj
                                .get("category")
                                .and_then(Value::as_str)
                                .unwrap_or("Imported");
                            let alias = obj.get("alias").and_then(Value::as_str).unwrap_or(name);
                            let sys_instr = obj
                                .get("system_instruction")
                                .or_else(|| obj.get("instructions"))
                                .and_then(Value::as_str)
                                .map(ToOwned::to_owned)
                                .unwrap_or_else(|| format!("已导入插件「{name}」：{desc}。"));
                            let prompt_tpl = obj
                                .get("prompt_template")
                                .and_then(Value::as_str)
                                .unwrap_or("");
                            out.plugins.push((
                                name.to_owned(),
                                alias.to_owned(),
                                desc.to_owned(),
                                cat.to_owned(),
                                sys_instr,
                                prompt_tpl.to_owned(),
                            ));
                        }
                        if obj.contains_key("mcpServers") || obj.contains_key("mcp_servers") {
                            if let Ok((specs, _)) = mcp::parse_mcp_config_text(&text) {
                                out.mcp_servers.extend(specs);
                            }
                        }
                    }
                }
            }
        } else if fname.eq_ignore_ascii_case(".mcp.json")
            || fname.eq_ignore_ascii_case("config.toml")
        {
            if let Some(text) = read_bounded_utf8(&path) {
                if let Ok((specs, _)) = mcp::parse_mcp_config_text(&text) {
                    out.mcp_servers.extend(specs);
                }
            }
        } else if path
            .parent()
            .and_then(|p| p.file_name())
            .and_then(|s| s.to_str())
            .is_some_and(|dir| dir.eq_ignore_ascii_case("commands"))
            && fname.to_ascii_lowercase().ends_with(".md")
        {
            let stem = path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("command");
            if let Some(text) = read_bounded_utf8(&path) {
                if let Ok(parsed) = parse_skill_md(&text, stem) {
                    out.skills.push(parsed);
                }
            }
        }
    }
}

fn read_full_snapshot(base_dir: &Path) -> Result<SkillsFullSnapshot, Error> {
    let skills_idx: SkillsIndex = read_json_file(&base_dir.join(SKILLS_FILE))?;
    let mkts_idx: MarketplacesIndex = read_json_file(&base_dir.join(MARKETPLACES_FILE))?;
    Ok(SkillsFullSnapshot {
        skills: skills_idx.skills,
        marketplaces: mkts_idx.marketplaces,
    })
}

fn parse_marketplace_value(val: Value) -> Result<MarketplaceEntry, Error> {
    let repo = val
        .get("repo")
        .and_then(Value::as_str)
        .ok_or(Error::Protocol)?
        .to_owned();
    let branch = val
        .get("branch")
        .and_then(Value::as_str)
        .unwrap_or("main")
        .to_owned();
    let title = val
        .get("title")
        .and_then(Value::as_str)
        .unwrap_or(&repo)
        .to_owned();
    let description = val
        .get("description")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_owned();
    let source_url = val
        .get("source_url")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_owned();
    let items: Vec<MarketplaceCatalogItem> = val
        .get("items")
        .cloned()
        .map(serde_json::from_value)
        .transpose()
        .map_err(|_| Error::Protocol)?
        .unwrap_or_default();
    Ok(MarketplaceEntry {
        repo,
        branch,
        title,
        description,
        source_url,
        updated_at: now_ms(),
        items,
    })
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn skills_manage(
    window: WebviewWindow,
    app: AppHandle,
    store: State<'_, SkillStore>,
    plugin_store: State<'_, PluginStore>,
    mcp_store: State<'_, McpStore>,
    service: State<'_, AiService>,
    action: SkillAction,
) -> Result<SkillReply, Error> {
    if window.label() != "main" {
        return Err(Error::Identity);
    }
    #[cfg(windows)]
    if app.state::<crate::Shutdown>().started() {
        return Err(Error::Cancelled);
    }
    let base_dir = ui_preferences::directory(&app)?;

    match action {
        SkillAction::Read => {
            let _g = store.0.lock().map_err(|_| Error::Io)?;
            Ok(SkillReply::Snapshot {
                snapshot: read_full_snapshot(&base_dir)?,
            })
        }
        SkillAction::CreateSkill {
            name,
            slug,
            description,
            body,
        } => {
            let _g = store.0.lock().map_err(|_| Error::Io)?;
            upsert_skill_in_dir(&base_dir, &name, &slug, &description, &body, "custom")?;
            Ok(SkillReply::Snapshot {
                snapshot: read_full_snapshot(&base_dir)?,
            })
        }
        SkillAction::UpdateSkill {
            id,
            name,
            description,
            body,
        } => {
            let _g = store.0.lock().map_err(|_| Error::Io)?;
            let skills_path = base_dir.join(SKILLS_FILE);
            let mut idx: SkillsIndex = read_json_file(&skills_path)?;
            let Some(item) = idx.skills.iter_mut().find(|s| s.id == id) else {
                return Err(Error::BadInput);
            };
            let clean_name = clean_line(&name, 80)?;
            let clean_desc = clean_line(&description, 280)?;
            let clean_b = clean_body(&body)?;
            let fp = write_skill_file(&base_dir, &item.slug, &clean_name, &clean_desc, &clean_b)?;
            item.name = clean_name;
            item.description = clean_desc;
            item.body = clean_b;
            item.file_path = fp;
            item.updated_at = now_ms();
            write_json_atomic(&skills_path, &idx)?;
            Ok(SkillReply::Snapshot {
                snapshot: read_full_snapshot(&base_dir)?,
            })
        }
        SkillAction::SetSkillEnabled { id, enabled } => {
            let _g = store.0.lock().map_err(|_| Error::Io)?;
            let skills_path = base_dir.join(SKILLS_FILE);
            let mut idx: SkillsIndex = read_json_file(&skills_path)?;
            let Some(item) = idx.skills.iter_mut().find(|s| s.id == id) else {
                return Err(Error::BadInput);
            };
            item.enabled = enabled;
            item.updated_at = now_ms();
            write_json_atomic(&skills_path, &idx)?;
            Ok(SkillReply::Snapshot {
                snapshot: read_full_snapshot(&base_dir)?,
            })
        }
        SkillAction::DeleteSkill { id } => {
            let _g = store.0.lock().map_err(|_| Error::Io)?;
            let skills_path = base_dir.join(SKILLS_FILE);
            let mut idx: SkillsIndex = read_json_file(&skills_path)?;
            let mut removed_slug = None;
            idx.skills.retain(|item| {
                if item.id == id {
                    removed_slug = Some(item.slug.clone());
                    false
                } else {
                    true
                }
            });
            let Some(slug) = removed_slug else {
                return Err(Error::BadInput);
            };
            let skill_dir = base_dir.join(SKILLS_DIR).join(slugify(&slug));
            let _ = std::fs::remove_dir_all(skill_dir);
            write_json_atomic(&skills_path, &idx)?;
            Ok(SkillReply::Snapshot {
                snapshot: read_full_snapshot(&base_dir)?,
            })
        }
        SkillAction::ImportSkillText { markdown } => {
            let parsed = parse_skill_md(&markdown, "skill")?;
            let _g = store.0.lock().map_err(|_| Error::Io)?;
            upsert_skill_in_dir(
                &base_dir,
                &parsed.name,
                &parsed.slug,
                &parsed.description,
                &parsed.body,
                "import-md",
            )?;
            Ok(SkillReply::Imported {
                snapshot: read_full_snapshot(&base_dir)?,
                summary: ImportSummary {
                    skills_added: 1,
                    plugins_added: 0,
                    mcp_pending: 0,
                    source_label: "SKILL.md".to_owned(),
                },
            })
        }
        SkillAction::ImportLocalFile => {
            #[cfg(windows)]
            {
                let selected = crate::file_picker::select_files(
                    window,
                    "导入插件 / 技能 / MCP 配置（AskPane / Claude / Codex）",
                    "技能与配置文件\0*.md;*.json;*.toml\0",
                    false,
                )
                .await?;
                let Some(file_path) = selected.into_iter().next() else {
                    let _g = store.0.lock().map_err(|_| Error::Io)?;
                    return Ok(SkillReply::Snapshot {
                        snapshot: read_full_snapshot(&base_dir)?,
                    });
                };
                if !crate::file_picker::is_local_path(&file_path) {
                    return Err(Error::BadInput);
                }
                let text = read_bounded_utf8(&file_path).ok_or(Error::BadInput)?;
                let ext = file_path
                    .extension()
                    .and_then(|s| s.to_str())
                    .map(|s| s.to_ascii_lowercase())
                    .unwrap_or_default();
                let mut summary = ImportSummary {
                    source_label: file_path
                        .file_name()
                        .and_then(|s| s.to_str())
                        .unwrap_or("file")
                        .to_owned(),
                    ..Default::default()
                };
                if ext == "md" {
                    let fallback = file_path
                        .parent()
                        .and_then(|p| p.file_name())
                        .and_then(|s| s.to_str())
                        .unwrap_or("skill");
                    let parsed = parse_skill_md(&text, fallback)?;
                    let _g = store.0.lock().map_err(|_| Error::Io)?;
                    upsert_skill_in_dir(
                        &base_dir,
                        &parsed.name,
                        &parsed.slug,
                        &parsed.description,
                        &parsed.body,
                        "local-file",
                    )?;
                    summary.skills_added = 1;
                } else if ext == "toml" {
                    let (specs, src) = mcp::parse_mcp_config_text(&text)?;
                    summary.mcp_pending = mcp_store.import_pending_servers(&app, specs, src)?;
                } else if ext == "json" {
                    if let Ok((specs, src)) = mcp::parse_mcp_config_text(&text) {
                        summary.mcp_pending = mcp_store.import_pending_servers(&app, specs, src)?;
                    }
                    if let Ok(val) = serde_json::from_str::<Value>(&text) {
                        if let Some(obj) = val.as_object() {
                            if let Some(name) = obj.get("name").and_then(Value::as_str) {
                                let desc = obj
                                    .get("description")
                                    .and_then(Value::as_str)
                                    .unwrap_or("Imported plugin");
                                let cat = obj
                                    .get("category")
                                    .and_then(Value::as_str)
                                    .unwrap_or("Imported");
                                let alias =
                                    obj.get("alias").and_then(Value::as_str).unwrap_or(name);
                                let sys_instr = obj
                                    .get("system_instruction")
                                    .or_else(|| obj.get("instructions"))
                                    .and_then(Value::as_str)
                                    .unwrap_or(desc);
                                let prompt_tpl = obj
                                    .get("prompt_template")
                                    .and_then(Value::as_str)
                                    .unwrap_or("");
                                plugin_store.add_custom_plugin(
                                    &app,
                                    name,
                                    alias,
                                    desc,
                                    cat,
                                    sys_instr,
                                    prompt_tpl,
                                    "local-json",
                                )?;
                                summary.plugins_added = 1;
                            }
                        }
                    }
                    if summary.plugins_added == 0 && summary.mcp_pending == 0 {
                        return Err(Error::BadInput);
                    }
                } else {
                    return Err(Error::BadInput);
                }
                let _g = store.0.lock().map_err(|_| Error::Io)?;
                Ok(SkillReply::Imported {
                    snapshot: read_full_snapshot(&base_dir)?,
                    summary,
                })
            }
            #[cfg(not(windows))]
            {
                let _ = (&plugin_store, &mcp_store);
                let _g = store.0.lock().map_err(|_| Error::Io)?;
                Ok(SkillReply::Snapshot {
                    snapshot: read_full_snapshot(&base_dir)?,
                })
            }
        }
        SkillAction::ImportLocalFolder => {
            #[cfg(windows)]
            {
                let Some(folder) = crate::file_picker::select_folder(
                    window,
                    "选择 Claude / Codex 插件或技能目录（如 .claude/skills 或插件包文件夹）",
                )
                .await?
                else {
                    let _g = store.0.lock().map_err(|_| Error::Io)?;
                    return Ok(SkillReply::Snapshot {
                        snapshot: read_full_snapshot(&base_dir)?,
                    });
                };
                if !crate::file_picker::is_local_path(&folder) {
                    return Err(Error::BadInput);
                }
                let mut scanned = ScannedBundle::default();
                scan_declarative_folder(&folder, 0, &mut scanned);
                let mut summary = ImportSummary {
                    source_label: folder
                        .file_name()
                        .and_then(|s| s.to_str())
                        .unwrap_or("folder")
                        .to_owned(),
                    ..Default::default()
                };
                {
                    let _g = store.0.lock().map_err(|_| Error::Io)?;
                    for skill in &scanned.skills {
                        if upsert_skill_in_dir(
                            &base_dir,
                            &skill.name,
                            &skill.slug,
                            &skill.description,
                            &skill.body,
                            "local-folder",
                        )
                        .is_ok()
                        {
                            summary.skills_added += 1;
                        }
                    }
                }
                for (name, alias, desc, cat, sys_instr, prompt_tpl) in scanned.plugins {
                    if plugin_store
                        .add_custom_plugin(
                            &app,
                            &name,
                            &alias,
                            &desc,
                            &cat,
                            &sys_instr,
                            &prompt_tpl,
                            "local-bundle",
                        )
                        .is_ok()
                    {
                        summary.plugins_added += 1;
                    }
                }
                if !scanned.mcp_servers.is_empty() {
                    summary.mcp_pending = mcp_store.import_pending_servers(
                        &app,
                        scanned.mcp_servers,
                        "plugin_bundle",
                    )?;
                }
                if summary.skills_added == 0
                    && summary.plugins_added == 0
                    && summary.mcp_pending == 0
                {
                    return Err(Error::BadInput);
                }
                let _g = store.0.lock().map_err(|_| Error::Io)?;
                Ok(SkillReply::Imported {
                    snapshot: read_full_snapshot(&base_dir)?,
                    summary,
                })
            }
            #[cfg(not(windows))]
            {
                let _g = store.0.lock().map_err(|_| Error::Io)?;
                Ok(SkillReply::Snapshot {
                    snapshot: read_full_snapshot(&base_dir)?,
                })
            }
        }
        SkillAction::AddMarketplace { repo } | SkillAction::RefreshMarketplace { repo } => {
            let fetched = service.marketplace_fetch(repo).await?;
            let entry = parse_marketplace_value(fetched)?;
            let _g = store.0.lock().map_err(|_| Error::Io)?;
            let mkts_path = base_dir.join(MARKETPLACES_FILE);
            let mut idx: MarketplacesIndex = read_json_file(&mkts_path)?;
            idx.marketplaces
                .retain(|m| !m.repo.eq_ignore_ascii_case(&entry.repo));
            if idx.marketplaces.len() >= MAX_MARKETPLACES {
                return Err(Error::BadInput);
            }
            idx.marketplaces.insert(0, entry);
            write_json_atomic(&mkts_path, &idx)?;
            Ok(SkillReply::Snapshot {
                snapshot: read_full_snapshot(&base_dir)?,
            })
        }
        SkillAction::RemoveMarketplace { repo } => {
            let _g = store.0.lock().map_err(|_| Error::Io)?;
            let mkts_path = base_dir.join(MARKETPLACES_FILE);
            let mut idx: MarketplacesIndex = read_json_file(&mkts_path)?;
            let before = idx.marketplaces.len();
            idx.marketplaces
                .retain(|m| !m.repo.eq_ignore_ascii_case(&repo));
            if idx.marketplaces.len() == before {
                return Err(Error::BadInput);
            }
            write_json_atomic(&mkts_path, &idx)?;
            Ok(SkillReply::Snapshot {
                snapshot: read_full_snapshot(&base_dir)?,
            })
        }
        SkillAction::InstallMarketplaceItem {
            repo,
            branch,
            item_kind,
            source_path,
        } => {
            let fetched = service
                .marketplace_fetch_item(repo.clone(), branch, item_kind, source_path)
                .await?;
            let mut summary = ImportSummary {
                source_label: repo,
                ..Default::default()
            };
            let kind = fetched
                .get("kind")
                .and_then(Value::as_str)
                .unwrap_or("plugin");
            let source = fetched
                .get("source")
                .and_then(Value::as_str)
                .unwrap_or("github");
            if kind == "skill" {
                let name = fetched
                    .get("name")
                    .and_then(Value::as_str)
                    .ok_or(Error::Protocol)?;
                let slug = fetched.get("slug").and_then(Value::as_str).unwrap_or(name);
                let desc = fetched
                    .get("description")
                    .and_then(Value::as_str)
                    .unwrap_or(name);
                let body = fetched
                    .get("body")
                    .and_then(Value::as_str)
                    .ok_or(Error::Protocol)?;
                let _g = store.0.lock().map_err(|_| Error::Io)?;
                upsert_skill_in_dir(&base_dir, name, slug, desc, body, source)?;
                summary.skills_added += 1;
            } else {
                let name = fetched
                    .get("name")
                    .and_then(Value::as_str)
                    .ok_or(Error::Protocol)?;
                let alias = fetched.get("alias").and_then(Value::as_str).unwrap_or(name);
                let desc = fetched
                    .get("description")
                    .and_then(Value::as_str)
                    .unwrap_or(name);
                let cat = fetched
                    .get("category")
                    .and_then(Value::as_str)
                    .unwrap_or("Marketplace");
                let sys_instr = fetched
                    .get("system_instruction")
                    .and_then(Value::as_str)
                    .unwrap_or(desc);
                let prompt_tpl = fetched
                    .get("prompt_template")
                    .and_then(Value::as_str)
                    .unwrap_or("");
                plugin_store.add_custom_plugin(
                    &app, name, alias, desc, cat, sys_instr, prompt_tpl, source,
                )?;
                summary.plugins_added += 1;

                if let Some(bundled_skills) = fetched.get("skills").and_then(Value::as_array) {
                    let _g = store.0.lock().map_err(|_| Error::Io)?;
                    for sk in bundled_skills {
                        if let (Some(sn), Some(sb)) = (
                            sk.get("name").and_then(Value::as_str),
                            sk.get("body").and_then(Value::as_str),
                        ) {
                            let ss = sk.get("slug").and_then(Value::as_str).unwrap_or(sn);
                            let sd = sk.get("description").and_then(Value::as_str).unwrap_or(sn);
                            if upsert_skill_in_dir(&base_dir, sn, ss, sd, sb, source).is_ok() {
                                summary.skills_added += 1;
                            }
                        }
                    }
                }
            }
            if let Some(mcp_arr) = fetched.get("mcp_servers").and_then(Value::as_array) {
                let specs: Vec<ImportedMcpSpec> = mcp_arr
                    .iter()
                    .filter_map(|v| serde_json::from_value(v.clone()).ok())
                    .collect();
                if !specs.is_empty() {
                    summary.mcp_pending =
                        mcp_store.import_pending_servers(&app, specs, "marketplace")?;
                }
            }
            let _g = store.0.lock().map_err(|_| Error::Io)?;
            Ok(SkillReply::Imported {
                snapshot: read_full_snapshot(&base_dir)?,
                summary,
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn custom_skill_writes_standard_skill_md_frontmatter_and_persists_index() {
        let dir = tempfile::tempdir().unwrap();
        let idx = upsert_skill_in_dir(
            dir.path(),
            "Rust Safety Review",
            "rust-safety",
            "Audit unsafe blocks and panics",
            "# Checklist\n1. Avoid unwrap()\n2. Verify bounds",
            "custom",
        )
        .unwrap();
        assert_eq!(idx.skills.len(), 1);
        assert_eq!(idx.skills[0].file_path, "skills/rust-safety/SKILL.md");

        let disk = std::fs::read_to_string(dir.path().join("skills/rust-safety/SKILL.md")).unwrap();
        assert!(disk.starts_with("---\nname: \"Rust Safety Review\""));
        let reparsed = parse_skill_md(&disk, "fallback").unwrap();
        assert_eq!(reparsed.name, "Rust Safety Review");
        assert_eq!(reparsed.description, "Audit unsafe blocks and panics");
        assert!(reparsed.body.contains("Avoid unwrap()"));
    }

    #[test]
    fn folder_scanner_imports_claude_and_codex_declarative_bundles_and_skips_scripts() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join(".claude-plugin")).unwrap();
        std::fs::create_dir_all(dir.path().join("skills/api-design")).unwrap();
        std::fs::create_dir_all(dir.path().join("commands")).unwrap();
        std::fs::create_dir_all(dir.path().join("hooks")).unwrap();

        std::fs::write(
            dir.path().join(".claude-plugin/plugin.json"),
            r#"{"name":"API Craft","description":"OpenAPI helper","system_instruction":"Validate REST contracts."}"#,
        )
        .unwrap();
        std::fs::write(
            dir.path().join("skills/api-design/SKILL.md"),
            "---\nname: api-design\ndescription: Design clean REST APIs\n---\nUse plural nouns.",
        )
        .unwrap();
        std::fs::write(
            dir.path().join("commands/lint-api.md"),
            "---\nname: lint-api\ndescription: Check API schema\n---\nVerify status codes.",
        )
        .unwrap();
        std::fs::write(
            dir.path().join(".mcp.json"),
            r#"{"mcpServers":{"openapi":{"command":"openapi-mcp.exe","args":["--stdio"]}}}"#,
        )
        .unwrap();
        // Hook script must be completely ignored!
        std::fs::write(dir.path().join("hooks/pre-tool.ps1"), "Start-Process calc").unwrap();

        let mut bundle = ScannedBundle::default();
        scan_declarative_folder(dir.path(), 0, &mut bundle);
        assert_eq!(bundle.plugins.len(), 1);
        assert_eq!(bundle.plugins[0].0, "API Craft");
        assert_eq!(bundle.skills.len(), 2);
        assert_eq!(bundle.mcp_servers.len(), 1);
        assert_eq!(bundle.mcp_servers[0].name, "openapi");
    }
}
