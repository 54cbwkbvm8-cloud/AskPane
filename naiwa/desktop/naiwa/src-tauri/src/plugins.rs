use crate::{ai_sidecar::AiService, error::Error, projects, ui_preferences};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Manager, State};

const FILE_NAME: &str = "plugins-v1.json";
const FILE_LIMIT_BYTES: usize = 256 * 1024;
const MAX_CUSTOM_PLUGINS: usize = 30;
const MAX_INSTRUCTION_BYTES: usize = 2000;
const MAX_PROMPT_BYTES: usize = 2000;

pub const BUILTIN_WEB_READER: &str = "plug-web-reader";
pub const BUILTIN_CODE_REVIEW: &str = "plug-code-review";
pub const BUILTIN_TABLE_CLEAN: &str = "plug-table-clean";
pub const BUILTIN_CITATION: &str = "plug-bib";

#[derive(Default)]
pub struct PluginStore(Mutex<()>);

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct CustomPlugin {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub alias: String,
    pub description: String,
    pub category: String,
    pub system_instruction: String,
    pub prompt_template: String,
    #[serde(default)]
    pub source: String,
    pub enabled: bool,
    pub created_at: u64,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
struct DeclarativePluginImport {
    name: String,
    #[serde(default)]
    alias: Option<String>,
    description: String,
    #[serde(default)]
    category: Option<String>,
    system_instruction: String,
    #[serde(default)]
    prompt_template: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PluginSnapshot {
    pub schema_version: u8,
    pub builtin_enabled: BTreeMap<String, bool>,
    pub custom: Vec<CustomPlugin>,
}

impl Default for PluginSnapshot {
    fn default() -> Self {
        let mut builtin_enabled = BTreeMap::new();
        builtin_enabled.insert(BUILTIN_WEB_READER.to_owned(), true);
        builtin_enabled.insert(BUILTIN_CODE_REVIEW.to_owned(), true);
        builtin_enabled.insert(BUILTIN_TABLE_CLEAN.to_owned(), false);
        builtin_enabled.insert(BUILTIN_CITATION.to_owned(), false);
        Self {
            schema_version: 1,
            builtin_enabled,
            custom: Vec::new(),
        }
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct CitationResult {
    pub style: String,
    pub formatted: String,
    pub missing_fields: Vec<String>,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum PluginReply {
    Snapshot {
        snapshot: PluginSnapshot,
    },
    WebPage {
        title: String,
        url: String,
        text: String,
        truncated: bool,
        byte_len: usize,
    },
    TableSummary {
        format: String,
        sheet: String,
        row_count: usize,
        summary_text: String,
        truncated: bool,
    },
    Citation {
        result: CitationResult,
    },
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum PluginAction {
    Read,
    SetEnabled {
        id: String,
        enabled: bool,
    },
    CreateCustom {
        name: String,
        #[serde(default)]
        alias: String,
        description: String,
        #[serde(default)]
        category: String,
        system_instruction: String,
        #[serde(default)]
        prompt_template: String,
    },
    ImportDeclarative {
        json_text: String,
    },
    ImportFromFile,
    RemoveCustom {
        id: String,
    },
    RunWebReader {
        url: String,
    },
    RunTableInspect {
        #[serde(default)]
        csv_text: Option<String>,
        #[serde(default)]
        project_id: Option<String>,
        #[serde(default)]
        relative_path: Option<String>,
    },
    RunCitationFormat {
        raw_text: String,
        style: String,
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

fn read_snapshot(path: &Path) -> Result<PluginSnapshot, Error> {
    if !path.exists() {
        return Ok(PluginSnapshot::default());
    }
    let file = std::fs::File::open(path)?;
    let mut bytes = Vec::new();
    file.take((FILE_LIMIT_BYTES + 1) as u64)
        .read_to_end(&mut bytes)?;
    if bytes.len() > FILE_LIMIT_BYTES {
        return Err(Error::UiConfiguration);
    }
    let mut snap: PluginSnapshot =
        serde_json::from_slice(&bytes).map_err(|_| Error::UiConfiguration)?;
    if snap.schema_version != 1 || snap.custom.len() > MAX_CUSTOM_PLUGINS {
        return Err(Error::UiConfiguration);
    }
    let defaults = PluginSnapshot::default();
    for (k, v) in defaults.builtin_enabled {
        snap.builtin_enabled.entry(k).or_insert(v);
    }
    Ok(snap)
}

fn write_snapshot(path: &Path, snapshot: &PluginSnapshot) -> Result<(), Error> {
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

fn clean_block(raw: &str, max_bytes: usize, required: bool) -> Result<String, Error> {
    let trimmed = raw.trim();
    if (required && trimmed.is_empty()) || trimmed.len() > max_bytes {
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

fn clean_alias(raw: &str, fallback_name: &str) -> String {
    let source = if raw.trim().is_empty() {
        fallback_name
    } else {
        raw
    };
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in source.trim().chars() {
        if ch.is_ascii_alphanumeric() || ('\u{4e00}'..='\u{9fff}').contains(&ch) {
            out.push(ch.to_ascii_lowercase());
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
        if out.chars().count() >= 32 {
            break;
        }
    }
    let trimmed = out.trim_matches('-').to_owned();
    if trimmed.is_empty() {
        "plugin".to_owned()
    } else {
        trimmed
    }
}

#[allow(clippy::too_many_arguments)]
fn build_custom_plugin(
    name_raw: &str,
    alias_raw: &str,
    desc_raw: &str,
    cat_raw: Option<&str>,
    sys_raw: &str,
    prompt_raw: &str,
    source: &str,
    existing: &[CustomPlugin],
) -> Result<CustomPlugin, Error> {
    let name = clean_line(name_raw, 64)?;
    let description = clean_line(desc_raw, 200)?;
    let category = match cat_raw {
        Some(cat) if !cat.trim().is_empty() => clean_line(cat, 32)?,
        _ => "声明式模板".to_owned(),
    };
    let system_instruction = clean_block(sys_raw, MAX_INSTRUCTION_BYTES, true)?;
    let prompt_template = clean_block(prompt_raw, MAX_PROMPT_BYTES, false)?;
    let alias = clean_alias(alias_raw, &name);
    let now = now_ms();
    let mut seq = 0u64;
    let id = loop {
        let candidate = format!("custom-{now}-{seq}");
        if !existing.iter().any(|item| item.id == candidate) {
            break candidate;
        }
        seq += 1;
    };
    Ok(CustomPlugin {
        id,
        name,
        alias,
        description,
        category,
        system_instruction,
        prompt_template,
        source: source.chars().take(120).collect(),
        enabled: true,
        created_at: now,
    })
}

fn parse_import(json_text: &str, existing: &[CustomPlugin]) -> Result<CustomPlugin, Error> {
    if json_text.len() > 16 * 1024 {
        return Err(Error::BadInput);
    }
    let parsed: DeclarativePluginImport =
        serde_json::from_str(json_text).map_err(|_| Error::BadInput)?;
    build_custom_plugin(
        &parsed.name,
        parsed.alias.as_deref().unwrap_or(""),
        &parsed.description,
        parsed.category.as_deref(),
        &parsed.system_instruction,
        &parsed.prompt_template,
        "import",
        existing,
    )
}

impl PluginStore {
    #[allow(clippy::too_many_arguments)]
    pub fn add_custom_plugin(
        &self,
        app: &AppHandle,
        name: &str,
        alias: &str,
        description: &str,
        category: &str,
        system_instruction: &str,
        prompt_template: &str,
        source: &str,
    ) -> Result<PluginSnapshot, Error> {
        let _guard = self.0.lock().map_err(|_| Error::Io)?;
        let path = store_path(app)?;
        let mut snap = read_snapshot(&path)?;
        if snap.custom.len() >= MAX_CUSTOM_PLUGINS {
            return Err(Error::BadInput);
        }
        let plugin = build_custom_plugin(
            name,
            alias,
            description,
            Some(category),
            system_instruction,
            prompt_template,
            source,
            &snap.custom,
        )?;
        snap.custom.retain(|item| item.name != plugin.name);
        snap.custom.insert(0, plugin);
        write_snapshot(&path, &snap)?;
        Ok(snap)
    }
}

pub fn format_citation_local(raw_text: &str, style: &str) -> Result<CitationResult, Error> {
    if raw_text.trim().is_empty() || raw_text.len() > 8192 {
        return Err(Error::BadInput);
    }
    let style = style.trim().to_ascii_lowercase();
    if !matches!(style.as_str(), "bibtex" | "apa" | "gbt7714") {
        return Err(Error::BadInput);
    }

    let mut fields: BTreeMap<String, String> = BTreeMap::new();
    let text = raw_text.trim();

    // Parse BibTeX lines like `author = {Name}` or key: value lines.
    for line in text.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix('@') {
            if let Some(brace) = rest.find('{') {
                let entry_type = rest[..brace].trim().to_ascii_lowercase();
                if !entry_type.is_empty() && entry_type.chars().all(|c| c.is_ascii_alphabetic()) {
                    fields.entry("entry_type".into()).or_insert(entry_type);
                }
                let after = &rest[brace + 1..];
                if let Some(comma) = after.find(',') {
                    let key = after[..comma].trim();
                    if !key.is_empty() {
                        fields.entry("cite_key".into()).or_insert(key.to_owned());
                    }
                }
            }
            continue;
        }
        let split = trimmed
            .split_once('=')
            .or_else(|| trimmed.split_once(':'))
            .or_else(|| trimmed.split_once('：'));
        if let Some((raw_key, raw_val)) = split {
            let key = match raw_key.trim().to_ascii_lowercase().as_str() {
                "title" | "标题" | "题目" | "篇名" => Some("title"),
                "author" | "authors" | "作者" => Some("author"),
                "year" | "年份" | "出版年" => Some("year"),
                "journal" | "venue" | "期刊" | "会议" | "来源" => Some("journal"),
                "publisher" | "出版社" => Some("publisher"),
                "volume" | "卷" => Some("volume"),
                "number" | "issue" | "期" => Some("number"),
                "pages" | "页码" => Some("pages"),
                "doi" => Some("doi"),
                "url" => Some("url"),
                _ => None,
            };
            if let Some(mapped) = key {
                let val = raw_val
                    .trim()
                    .trim_end_matches(',')
                    .trim()
                    .trim_start_matches(['{', '"'])
                    .trim_end_matches(['}', '"'])
                    .trim();
                if !val.is_empty() {
                    fields.entry(mapped.to_owned()).or_insert(val.to_owned());
                }
            }
        }
    }

    // Extract DOI if present inline.
    if !fields.contains_key("doi") {
        if let Some(idx) = text.find("10.") {
            let candidate: String = text[idx..]
                .chars()
                .take_while(|c| !c.is_whitespace() && !matches!(c, ',' | ';' | ')' | '}'))
                .collect();
            if candidate.contains('/') && candidate.len() > 7 {
                fields.insert("doi".into(), candidate.trim_end_matches('.').to_owned());
            }
        }
    }

    // Fallback: single-line `Author (2024). Title. Journal.`
    if !fields.contains_key("title") {
        let single = text.split_whitespace().collect::<Vec<_>>().join(" ");
        if let Some(open) = single.find('(').or_else(|| single.find('（')) {
            let open_len = if single[open..].starts_with('(') {
                1
            } else {
                '（'.len_utf8()
            };
            let after_open = &single[open + open_len..];
            if let Some(close) = after_open.find(')').or_else(|| after_open.find('）')) {
                let year = after_open[..close].trim();
                if year.len() == 4 && year.chars().all(|c| c.is_ascii_digit()) {
                    let author = single[..open].trim().trim_end_matches('.');
                    let close_len = if after_open[close..].starts_with(')') {
                        1
                    } else {
                        '）'.len_utf8()
                    };
                    let rest = after_open[close + close_len..]
                        .trim()
                        .trim_start_matches('.')
                        .trim();
                    if !author.is_empty() {
                        fields.entry("author".into()).or_insert(author.to_owned());
                    }
                    fields.entry("year".into()).or_insert(year.to_owned());
                    if let Some((t, venue)) = rest.split_once('.') {
                        if !t.trim().is_empty() {
                            fields.entry("title".into()).or_insert(t.trim().to_owned());
                        }
                        let v = venue.trim().trim_end_matches('.');
                        if !v.is_empty() {
                            fields.entry("journal".into()).or_insert(v.to_owned());
                        }
                    } else if !rest.is_empty() {
                        fields.entry("title".into()).or_insert(rest.to_owned());
                    }
                }
            }
        }
    }

    let mut missing = Vec::new();
    for req in ["author", "year", "title", "journal"] {
        if !fields.contains_key(req) && !(req == "journal" && fields.contains_key("publisher")) {
            missing.push(req.to_owned());
        }
    }

    let author = fields.get("author").cloned().unwrap_or_default();
    let year = fields.get("year").cloned().unwrap_or_default();
    let title = fields.get("title").cloned().unwrap_or_default();
    let journal = fields
        .get("journal")
        .or_else(|| fields.get("publisher"))
        .cloned()
        .unwrap_or_default();
    let volume = fields.get("volume").cloned().unwrap_or_default();
    let number = fields.get("number").cloned().unwrap_or_default();
    let pages = fields.get("pages").cloned().unwrap_or_default();
    let doi = fields.get("doi").cloned().unwrap_or_default();
    let url = fields.get("url").cloned().unwrap_or_default();

    let formatted = match style.as_str() {
        "bibtex" => {
            let lead: String = author
                .split([',', ' '])
                .next()
                .unwrap_or("ref")
                .chars()
                .filter(char::is_ascii_alphanumeric)
                .collect::<String>()
                .to_ascii_lowercase();
            let lead = if lead.is_empty() {
                "ref".to_owned()
            } else {
                lead
            };
            let cite_key = fields
                .get("cite_key")
                .cloned()
                .unwrap_or_else(|| format!("{lead}{}", if year.is_empty() { "nd" } else { &year }));
            let entry_type = fields.get("entry_type").cloned().unwrap_or_else(|| {
                if journal.is_empty() {
                    "misc".into()
                } else {
                    "article".into()
                }
            });
            let mut lines = vec![format!("@{entry_type}{{{cite_key},")];
            for key in [
                "author",
                "title",
                "journal",
                "publisher",
                "year",
                "volume",
                "number",
                "pages",
                "doi",
                "url",
            ] {
                if let Some(val) = fields.get(key) {
                    lines.push(format!("  {key} = {{{val}}},"));
                }
            }
            lines.push("}".into());
            lines.join("\n")
        }
        "apa" => {
            let mut parts = Vec::new();
            if !author.is_empty() {
                parts.push(format!("{author}."));
            }
            if !year.is_empty() {
                parts.push(format!("({year})."));
            }
            if !title.is_empty() {
                parts.push(format!("{title}."));
            }
            if !journal.is_empty() {
                let mut v = format!("*{journal}*");
                if !volume.is_empty() {
                    v.push_str(&format!(", {volume}"));
                }
                if !number.is_empty() {
                    v.push_str(&format!("({number})"));
                }
                if !pages.is_empty() {
                    v.push_str(&format!(", {pages}"));
                }
                v.push('.');
                parts.push(v);
            }
            if !doi.is_empty() {
                parts.push(format!("https://doi.org/{doi}"));
            } else if !url.is_empty() {
                parts.push(url);
            }
            if parts.is_empty() {
                text.to_owned()
            } else {
                parts.join(" ")
            }
        }
        _ => {
            let mut parts = Vec::new();
            if !author.is_empty() {
                parts.push(format!("{author}."));
            }
            if !title.is_empty() {
                let tag = if journal.is_empty() { "[Z]." } else { "[J]." };
                parts.push(format!("{title}{tag}"));
            }
            let mut tail_bits = Vec::new();
            if !journal.is_empty() {
                tail_bits.push(journal);
            }
            if !year.is_empty() {
                tail_bits.push(year);
            }
            if !volume.is_empty() && !number.is_empty() {
                tail_bits.push(format!("{volume}({number})"));
            } else if !volume.is_empty() {
                tail_bits.push(volume);
            } else if !number.is_empty() {
                tail_bits.push(format!("({number})"));
            }
            let mut tail = tail_bits.join(", ");
            if !pages.is_empty() {
                if tail.is_empty() {
                    tail = pages;
                } else {
                    tail = format!("{tail}: {pages}");
                }
            }
            if !tail.is_empty() {
                parts.push(format!("{tail}."));
            }
            if !doi.is_empty() {
                parts.push(format!("DOI:{doi}."));
            } else if !url.is_empty() {
                parts.push(url);
            }
            if parts.is_empty() {
                text.to_owned()
            } else {
                parts.join(" ")
            }
        }
    };

    Ok(CitationResult {
        style,
        formatted,
        missing_fields: missing,
    })
}

fn mutate_snapshot(path: &Path, action: PluginAction) -> Result<PluginSnapshot, Error> {
    match action {
        PluginAction::Read => read_snapshot(path),
        PluginAction::SetEnabled { id, enabled } => {
            let mut snap = read_snapshot(path)?;
            if let Some(slot) = snap.builtin_enabled.get_mut(&id) {
                *slot = enabled;
            } else if let Some(custom) = snap.custom.iter_mut().find(|item| item.id == id) {
                custom.enabled = enabled;
            } else {
                return Err(Error::BadInput);
            }
            write_snapshot(path, &snap)?;
            Ok(snap)
        }
        PluginAction::CreateCustom {
            name,
            alias,
            description,
            category,
            system_instruction,
            prompt_template,
        } => {
            let mut snap = read_snapshot(path)?;
            if snap.custom.len() >= MAX_CUSTOM_PLUGINS {
                return Err(Error::BadInput);
            }
            let plugin = build_custom_plugin(
                &name,
                &alias,
                &description,
                Some(&category),
                &system_instruction,
                &prompt_template,
                "custom",
                &snap.custom,
            )?;
            snap.custom.insert(0, plugin);
            write_snapshot(path, &snap)?;
            Ok(snap)
        }
        PluginAction::ImportDeclarative { json_text } => {
            let mut snap = read_snapshot(path)?;
            if snap.custom.len() >= MAX_CUSTOM_PLUGINS {
                return Err(Error::BadInput);
            }
            let plugin = parse_import(&json_text, &snap.custom)?;
            snap.custom.insert(0, plugin);
            write_snapshot(path, &snap)?;
            Ok(snap)
        }
        PluginAction::RemoveCustom { id } => {
            let mut snap = read_snapshot(path)?;
            let before = snap.custom.len();
            snap.custom.retain(|item| item.id != id);
            if snap.custom.len() == before {
                return Err(Error::BadInput);
            }
            write_snapshot(path, &snap)?;
            Ok(snap)
        }
        _ => Err(Error::BadInput),
    }
}

#[tauri::command]
pub async fn plugins_manage(
    window: tauri::WebviewWindow,
    app: AppHandle,
    store: State<'_, PluginStore>,
    service: State<'_, AiService>,
    action: PluginAction,
) -> Result<PluginReply, Error> {
    if window.label() != "main" {
        return Err(Error::Identity);
    }
    #[cfg(windows)]
    if app.state::<crate::Shutdown>().started() {
        return Err(Error::Cancelled);
    }
    let path = store_path(&app)?;
    match action {
        PluginAction::Read
        | PluginAction::SetEnabled { .. }
        | PluginAction::CreateCustom { .. }
        | PluginAction::ImportDeclarative { .. }
        | PluginAction::RemoveCustom { .. } => {
            let _guard = store.0.lock().map_err(|_| Error::Io)?;
            let snapshot = mutate_snapshot(&path, action)?;
            Ok(PluginReply::Snapshot { snapshot })
        }
        PluginAction::ImportFromFile => {
            #[cfg(windows)]
            {
                let selected = crate::file_picker::select_files(
                    window,
                    "导入声明式插件 JSON",
                    "JSON 插件文件\0*.json\0",
                    false,
                )
                .await?;
                let Some(file_path) = selected.into_iter().next() else {
                    let _guard = store.0.lock().map_err(|_| Error::Io)?;
                    return Ok(PluginReply::Snapshot {
                        snapshot: read_snapshot(&path)?,
                    });
                };
                if !crate::file_picker::is_local_path(&file_path) {
                    return Err(Error::BadInput);
                }
                let f = std::fs::File::open(&file_path)?;
                let mut raw = Vec::new();
                f.take(16 * 1024 + 1).read_to_end(&mut raw)?;
                if raw.len() > 16 * 1024 {
                    return Err(Error::BadInput);
                }
                let json_text = String::from_utf8(raw).map_err(|_| Error::BadInput)?;
                let _guard = store.0.lock().map_err(|_| Error::Io)?;
                let snapshot =
                    mutate_snapshot(&path, PluginAction::ImportDeclarative { json_text })?;
                Ok(PluginReply::Snapshot { snapshot })
            }
            #[cfg(not(windows))]
            {
                let _guard = store.0.lock().map_err(|_| Error::Io)?;
                Ok(PluginReply::Snapshot {
                    snapshot: read_snapshot(&path)?,
                })
            }
        }
        PluginAction::RunWebReader { url } => {
            let enabled = {
                let _guard = store.0.lock().map_err(|_| Error::Io)?;
                read_snapshot(&path)?
                    .builtin_enabled
                    .get(BUILTIN_WEB_READER)
                    .copied()
                    .unwrap_or(false)
            };
            if !enabled {
                return Err(Error::BadInput);
            }
            let fetched = service.web_fetch(url).await?;
            Ok(PluginReply::WebPage {
                title: fetched.title,
                url: fetched.url,
                text: fetched.text,
                truncated: fetched.truncated,
                byte_len: fetched.byte_len,
            })
        }
        PluginAction::RunTableInspect {
            csv_text,
            project_id,
            relative_path,
        } => {
            let enabled = {
                let _guard = store.0.lock().map_err(|_| Error::Io)?;
                read_snapshot(&path)?
                    .builtin_enabled
                    .get(BUILTIN_TABLE_CLEAN)
                    .copied()
                    .unwrap_or(false)
            };
            if !enabled {
                return Err(Error::BadInput);
            }
            let file_path = match (project_id.as_deref(), relative_path.as_deref()) {
                (Some(pid), Some(rel)) => Some(
                    projects::resolve_project_file(&app, pid, rel)?
                        .to_string_lossy()
                        .into_owned(),
                ),
                (None, None) => None,
                _ => return Err(Error::BadInput),
            };
            let table = service.table_inspect(file_path, csv_text).await?;
            Ok(PluginReply::TableSummary {
                format: table.kind,
                sheet: table.sheet,
                row_count: table.row_count,
                summary_text: table.summary_text,
                truncated: table.truncated,
            })
        }
        PluginAction::RunCitationFormat { raw_text, style } => {
            let enabled = {
                let _guard = store.0.lock().map_err(|_| Error::Io)?;
                read_snapshot(&path)?
                    .builtin_enabled
                    .get(BUILTIN_CITATION)
                    .copied()
                    .unwrap_or(false)
            };
            if !enabled {
                return Err(Error::BadInput);
            }
            let result = format_citation_local(&raw_text, &style)?;
            Ok(PluginReply::Citation { result })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plugins_persist_builtin_toggles_and_strict_declarative_import() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join(FILE_NAME);

        let snap = mutate_snapshot(
            &file,
            PluginAction::SetEnabled {
                id: BUILTIN_TABLE_CLEAN.into(),
                enabled: true,
            },
        )
        .unwrap();
        assert_eq!(snap.builtin_enabled.get(BUILTIN_TABLE_CLEAN), Some(&true));

        // Reject unknown / executable fields in declarative JSON
        let bad = r#"{"name":"Bad","description":"x","system_instruction":"ok","exec":"calc.exe"}"#;
        assert_eq!(
            mutate_snapshot(
                &file,
                PluginAction::ImportDeclarative {
                    json_text: bad.into()
                }
            )
            .err(),
            Some(Error::BadInput)
        );

        let good = r#"{"name":"PR Checklist","description":"Structured PR check","category":"Dev","system_instruction":"Review diffs for safety.","prompt_template":"Check:"}"#;
        let snap = mutate_snapshot(
            &file,
            PluginAction::ImportDeclarative {
                json_text: good.into(),
            },
        )
        .unwrap();
        assert_eq!(snap.custom.len(), 1);
        let id = snap.custom[0].id.clone();

        let snap = mutate_snapshot(&file, PluginAction::RemoveCustom { id }).unwrap();
        assert!(snap.custom.is_empty());
    }

    #[test]
    fn citation_formatter_outputs_all_styles_and_flags_missing_fields() {
        let raw = "Author: Wang Wei\nTitle: Local Agent Guards\nYear: 2026\nDOI: 10.1000/test";
        let bib = format_citation_local(raw, "bibtex").unwrap();
        assert!(bib.formatted.contains("@misc{wang2026,"));
        assert!(bib.missing_fields.contains(&"journal".to_owned()));

        let apa = format_citation_local(&format!("{raw}\nJournal: Systems Today"), "apa").unwrap();
        assert!(apa.missing_fields.is_empty());
        assert!(apa.formatted.contains("*Systems Today*"));

        let gbt = format_citation_local(
            &format!("{raw}\nJournal: Systems Today\nPages: 1-9"),
            "gbt7714",
        )
        .unwrap();
        assert!(gbt.formatted.contains("Local Agent Guards[J]."));
        assert!(gbt.formatted.contains("2026: 1-9."));
    }
}
