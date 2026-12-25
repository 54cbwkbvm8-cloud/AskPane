"""SSRF-hardened GitHub Marketplace reader compatible with Claude & Codex plugins/skills."""
from __future__ import annotations

import json
import re
from urllib.parse import urlsplit

from . import deepseek_provider
from .web_reader import WebFetchError, resolve_public_web_ipv4

_SEG_RE = re.compile(r"^[A-Za-z0-9_.-]{1,100}$")
_BRANCH_RE = re.compile(r"^[A-Za-z0-9._/-]{1,80}$")
_SAFE_REL_RE = re.compile(r"^[A-Za-z0-9._/@ -]{1,240}$")
_ALLOWED_HOSTS = frozenset(("api.github.com", "raw.githubusercontent.com"))
_ALLOWED_DECL_EXTS = (".md", ".json", ".toml")
MAX_API_BYTES = 512 * 1024
MAX_FILE_BYTES = 64 * 1024
MAX_ITEMS = 60


class MarketplaceError(RuntimeError):
    def __init__(self, code: str, message: str = "") -> None:
        super().__init__(message or code)
        self.code = code


def parse_github_repo(raw: object) -> tuple[str, str]:
    """Parse 'owner/repo' or 'https://github.com/owner/repo' into (owner, repo)."""
    if not isinstance(raw, str):
        raise MarketplaceError("bad_input", "repo must be a string")
    text = raw.strip()
    if not text or len(text) > 256 or any(ord(ch) < 32 or ch.isspace() for ch in text):
        raise MarketplaceError("bad_input", "invalid repository identifier")
    if text.startswith("https://") or text.startswith("http://"):
        parts = urlsplit(text)
        if parts.scheme.lower() != "https" or (parts.hostname or "").lower() != "github.com":
            raise MarketplaceError("unsafe_url", "only https://github.com/owner/repo is allowed")
        if parts.username or parts.password or parts.query or parts.fragment or (parts.port not in (None, 443)):
            raise MarketplaceError("unsafe_url", "invalid GitHub repository URL")
        segs = [s for s in parts.path.split("/") if s]
        if len(segs) < 2:
            raise MarketplaceError("bad_input", "GitHub URL must contain owner/repo")
        owner, repo = segs[0], segs[1]
    else:
        segs = [s for s in text.split("/") if s]
        if len(segs) != 2:
            raise MarketplaceError("bad_input", "use owner/repo or https://github.com/owner/repo")
        owner, repo = segs[0], segs[1]
    if repo.endswith(".git"):
        repo = repo[:-4]
    if (
        owner in (".", "..")
        or repo in (".", "..")
        or not _SEG_RE.fullmatch(owner)
        or not _SEG_RE.fullmatch(repo)
    ):
        raise MarketplaceError("bad_input", "invalid owner or repository name")
    return owner, repo


def _clean_branch(branch: object) -> str:
    if not isinstance(branch, str):
        return "main"
    val = branch.strip()
    if not val or ".." in val or val.startswith("/") or not _BRANCH_RE.fullmatch(val):
        raise MarketplaceError("bad_input", "invalid branch name")
    return val


def _clean_rel_path(path: object) -> str:
    if not isinstance(path, str):
        raise MarketplaceError("bad_input", "invalid path")
    clean = re.sub(r"^(?:\./)+", "", path.strip().replace("\\", "/")).rstrip("/")
    if not clean or ".." in clean.split("/") or clean.startswith("/") or not _SAFE_REL_RE.fullmatch(clean):
        raise MarketplaceError("bad_input", "unsafe relative path")
    return clean


def _slugify(raw: str) -> str:
    slug = re.sub(r"[^a-z0-9-]+", "-", raw.strip().lower()).strip("-")
    return (slug[:48] or "item")


def parse_skill_markdown(text: str, fallback_name: str = "skill") -> dict[str, str]:
    """Parse standard SKILL.md YAML frontmatter (name, description) + Markdown body."""
    raw = text.lstrip("\ufeff").replace("\r\n", "\n")
    name = fallback_name
    description = ""
    body = raw.strip()
    if raw.startswith("---\n"):
        end = raw.find("\n---\n", 4)
        if end == -1 and raw.endswith("\n---"):
            end = len(raw) - 4
        if end != -1:
            fm = raw[4:end]
            body = raw[end + 5:].strip() if end + 5 <= len(raw) else ""
            lines = fm.splitlines()
            i = 0
            while i < len(lines):
                line = lines[i]
                if ":" in line and not line.startswith((" ", "\t")):
                    key, val = line.split(":", 1)
                    k = key.strip().lower()
                    v = val.strip()
                    if v in (">", "|", ">-", "|-"):
                        block = []
                        i += 1
                        while i < len(lines) and (lines[i].startswith((" ", "\t")) or not lines[i].strip()):
                            block.append(lines[i].strip())
                            i += 1
                        v = " ".join(p for p in block if p)
                        if k == "name" and v:
                            name = v[:80]
                        elif k == "description" and v:
                            description = v[:320]
                        continue
                    v = v.strip().strip('"').strip("'").strip()
                    if k == "name" and v:
                        name = v[:80]
                    elif k == "description" and v:
                        description = v[:320]
                i += 1
    if not description:
        first_line = next((ln.lstrip("# ").strip() for ln in body.splitlines() if ln.strip()), "")
        description = first_line[:200] or f"Skill {name}"
    return {
        "name": name,
        "slug": _slugify(name or fallback_name),
        "description": description,
        "body": body[:16_000],
    }


def _github_get(
    host: str,
    path: str,
    *,
    max_bytes: int = MAX_API_BYTES,
    timeout: float = 15.0,
    allow_loopback_origin: str | None = None,
    client_factory=None,
) -> tuple[int, bytes]:
    if host not in _ALLOWED_HOSTS:
        raise MarketplaceError("unsafe_url", "only GitHub official hosts are allowed")
    if not path.startswith("/") or ".." in path or any(ord(ch) < 32 for ch in path):
        raise MarketplaceError("bad_input", "invalid request path")

    if allow_loopback_origin:
        parsed = urlsplit(allow_loopback_origin)
        if parsed.scheme != "http" or parsed.hostname != "127.0.0.1" or not parsed.port:
            raise MarketplaceError("unsafe_url", "invalid loopback override")
        target_url = f"{allow_loopback_origin}/{host}{path}"
        headers = {"User-Agent": "AskPane-Marketplace/1.2", "Accept": "application/vnd.github+json, text/plain;q=0.9"}
        extensions = None
    else:
        try:
            ipv4 = resolve_public_web_ipv4(host)
        except WebFetchError as exc:
            raise MarketplaceError(exc.code, str(exc)) from exc
        target_url = f"https://{ipv4}{path}"
        headers = {
            "Host": host,
            "User-Agent": "AskPane-Marketplace/1.2",
            "Accept": "application/vnd.github+json, text/plain;q=0.9",
        }
        extensions = {"sni_hostname": host.encode("ascii")}

    factory = client_factory or deepseek_provider.httpx.Client
    try:
        with factory(timeout=timeout, verify=True, trust_env=False, follow_redirects=False) as client:
            kwargs: dict[str, object] = {"headers": headers}
            if extensions is not None:
                kwargs["extensions"] = extensions
            with client.stream("GET", target_url, **kwargs) as resp:
                status = resp.status_code
                if 300 <= status < 400:
                    raise MarketplaceError("redirect_blocked", "HTTP redirects are blocked")
                if status == 404:
                    return 404, b""
                if status >= 400:
                    raise MarketplaceError("http_error", f"GitHub HTTP {status}")
                buf = bytearray()
                for chunk in resp.iter_bytes():
                    if not chunk:
                        continue
                    remaining = max_bytes - len(buf)
                    if remaining <= 0:
                        break
                    buf.extend(chunk[:remaining])
                return status, bytes(buf)
    except MarketplaceError:
        raise
    except Exception as exc:
        raise MarketplaceError("network_error", type(exc).__name__) from exc


def _try_raw_text(
    owner: str,
    repo: str,
    branch: str,
    rel_path: str,
    *,
    allow_loopback_origin: str | None = None,
    client_factory=None,
) -> str | None:
    clean = _clean_rel_path(rel_path)
    if not clean.lower().endswith(_ALLOWED_DECL_EXTS):
        raise MarketplaceError("unsafe_file", "only declarative .md/.json/.toml files may be fetched")
    status, data = _github_get(
        "raw.githubusercontent.com",
        f"/{owner}/{repo}/{branch}/{clean}",
        max_bytes=MAX_FILE_BYTES,
        allow_loopback_origin=allow_loopback_origin,
        client_factory=client_factory,
    )
    if status == 404 or not data:
        return None
    return data.decode("utf-8", errors="replace")


def _extract_mcp_servers_from_json(raw_obj: object) -> list[dict[str, object]]:
    if not isinstance(raw_obj, dict):
        return []
    servers_obj = raw_obj.get("mcpServers") if isinstance(raw_obj.get("mcpServers"), dict) else raw_obj
    if not isinstance(servers_obj, dict):
        return []
    out: list[dict[str, object]] = []
    for name, cfg in servers_obj.items():
        if not isinstance(name, str) or not isinstance(cfg, dict):
            continue
        cmd = cfg.get("command")
        if not isinstance(cmd, str) or not cmd.strip():
            continue
        raw_args = cfg.get("args")
        args = [str(a) for a in raw_args[:24]] if isinstance(raw_args, list) else []
        cwd = cfg.get("cwd") if isinstance(cfg.get("cwd"), str) else None
        out.append({"name": name.strip()[:64], "command": cmd.strip()[:260], "args": args, "working_dir": cwd})
    return out[:10]


def fetch_github_marketplace(
    repo_input: object,
    *,
    allow_loopback_origin: str | None = None,
    client_factory=None,
) -> dict[str, object]:
    """Inspect a GitHub repository for Claude/Codex marketplace manifests, skills, and plugins."""
    owner, repo = parse_github_repo(repo_input)
    repo_slug = f"{owner}/{repo}"
    branch = "main"
    title = repo_slug
    description = ""

    status, meta_bytes = _github_get(
        "api.github.com",
        f"/repos/{owner}/{repo}",
        allow_loopback_origin=allow_loopback_origin,
        client_factory=client_factory,
    )
    if status == 200 and meta_bytes:
        try:
            meta = json.loads(meta_bytes.decode("utf-8", errors="replace"))
            if isinstance(meta, dict):
                if isinstance(meta.get("default_branch"), str) and meta["default_branch"].strip():
                    branch = _clean_branch(meta["default_branch"])
                if isinstance(meta.get("description"), str) and meta["description"].strip():
                    description = meta["description"].strip()[:240]
        except ValueError:
            pass

    items: list[dict[str, object]] = []
    seen_ids: set[str] = set()

    def add_item(item: dict[str, object]) -> None:
        item_id = str(item["id"])
        if item_id in seen_ids or len(items) >= MAX_ITEMS:
            return
        seen_ids.add(item_id)
        items.append(item)

    # 1. Claude/Codex marketplace manifest (.claude-plugin/marketplace.json or marketplace.json)
    for manifest_path in (".claude-plugin/marketplace.json", "marketplace.json"):
        raw_manifest = _try_raw_text(
            owner, repo, branch, manifest_path,
            allow_loopback_origin=allow_loopback_origin, client_factory=client_factory,
        )
        if not raw_manifest:
            continue
        try:
            manifest = json.loads(raw_manifest)
        except ValueError:
            continue
        if not isinstance(manifest, dict):
            continue
        if isinstance(manifest.get("name"), str) and manifest["name"].strip():
            title = manifest["name"].strip()[:80]
        if isinstance(manifest.get("description"), str) and manifest["description"].strip():
            description = manifest["description"].strip()[:240]
        for entry in (manifest.get("plugins") or []):
            if not isinstance(entry, dict):
                continue
            name = str(entry.get("name") or "").strip()[:80]
            src = entry.get("source")
            if not name or not isinstance(src, str) or not src.strip():
                continue
            try:
                clean_src = _clean_rel_path(src)
            except MarketplaceError:
                continue
            kind = "skill" if clean_src.endswith("SKILL.md") or entry.get("kind") == "skill" else "plugin"
            slug = _slugify(name)
            add_item({
                "id": f"{kind}:{clean_src}",
                "kind": kind,
                "name": name,
                "slug": slug,
                "description": str(entry.get("description") or "").strip()[:240] or f"{name} ({repo_slug})",
                "category": str(entry.get("category") or ("Skill" if kind == "skill" else "Marketplace"))[:32],
                "source_path": clean_src,
                "format": "claude-marketplace",
            })
        for entry in (manifest.get("skills") or []):
            if not isinstance(entry, dict):
                continue
            name = str(entry.get("name") or "").strip()[:80]
            src = entry.get("source") or entry.get("path")
            if not name or not isinstance(src, str) or not src.strip():
                continue
            try:
                clean_src = _clean_rel_path(src)
            except MarketplaceError:
                continue
            add_item({
                "id": f"skill:{clean_src}",
                "kind": "skill",
                "name": name,
                "slug": _slugify(name),
                "description": str(entry.get("description") or "").strip()[:240] or f"Skill {name}",
                "category": "Skill",
                "source_path": clean_src,
                "format": "skill",
            })
        break

    # 2. Auto-discover skills/*/SKILL.md and plugins/*/(.*plugin/plugin.json|plugin.json) via GitHub tree API
    tree_status, tree_bytes = _github_get(
        "api.github.com",
        f"/repos/{owner}/{repo}/git/trees/{branch}?recursive=1",
        allow_loopback_origin=allow_loopback_origin,
        client_factory=client_factory,
    )
    if tree_status == 200 and tree_bytes:
        try:
            tree_obj = json.loads(tree_bytes.decode("utf-8", errors="replace"))
        except ValueError:
            tree_obj = {}
        entries = tree_obj.get("tree") if isinstance(tree_obj, dict) else []
        if isinstance(entries, list):
            for node in entries:
                if not isinstance(node, dict) or node.get("type") != "blob":
                    continue
                p = node.get("path")
                if not isinstance(p, str):
                    continue
                parts = p.split("/")
                if p.endswith("/SKILL.md") and len(parts) >= 2:
                    folder = parts[-2]
                    slug = _slugify(folder)
                    add_item({
                        "id": f"skill:{p}",
                        "kind": "skill",
                        "name": folder[:80],
                        "slug": slug,
                        "description": f"SKILL.md ({p})",
                        "category": "Skill",
                        "source_path": p,
                        "format": "skill-md",
                    })
                elif p in (".claude-plugin/plugin.json", ".codex-plugin/plugin.json"):
                    fmt = "claude-plugin" if ".claude-plugin" in p else "codex-plugin"
                    add_item({
                        "id": f"plugin:{p}",
                        "kind": "plugin",
                        "name": repo[:80],
                        "slug": _slugify(repo),
                        "description": description or f"{fmt} ({repo_slug})",
                        "category": "Plugin",
                        "source_path": p,
                        "format": fmt,
                    })
                elif (
                    len(parts) >= 3
                    and parts[0] == "plugins"
                    and (
                        (len(parts) == 4 and parts[2] in (".claude-plugin", ".codex-plugin") and parts[3] == "plugin.json")
                        or (len(parts) == 3 and parts[2] == "plugin.json")
                    )
                ):
                    plug_dir = parts[1]
                    fmt = "claude-plugin" if ".claude-plugin" in p else ("codex-plugin" if ".codex-plugin" in p else "plugin")
                    add_item({
                        "id": f"plugin:plugins/{plug_dir}",
                        "kind": "plugin",
                        "name": plug_dir[:80],
                        "slug": _slugify(plug_dir),
                        "description": f"{fmt} ({plug_dir})",
                        "category": "Plugin",
                        "source_path": p,
                        "format": fmt,
                    })

    if not items and status == 404 and tree_status == 404:
        raise MarketplaceError("not_found", "GitHub repository not found or inaccessible")

    return {
        "repo": repo_slug,
        "branch": branch,
        "title": title,
        "description": description or f"https://github.com/{repo_slug}",
        "source_url": f"https://github.com/{repo_slug}",
        "items": items,
    }


def fetch_marketplace_item(
    repo_input: object,
    branch: object,
    kind: object,
    source_path: object,
    *,
    allow_loopback_origin: str | None = None,
    client_factory=None,
) -> dict[str, object]:
    """Fetch declarative SKILL.md or Claude/Codex plugin JSON files (never executables/hooks)."""
    owner, repo = parse_github_repo(repo_input)
    clean_branch = _clean_branch(branch)
    clean_path = _clean_rel_path(source_path)
    kind_str = str(kind or "plugin").strip().lower()

    if kind_str == "skill":
        skill_path = clean_path if clean_path.endswith("SKILL.md") else f"{clean_path}/SKILL.md"
        raw = _try_raw_text(
            owner, repo, clean_branch, skill_path,
            allow_loopback_origin=allow_loopback_origin, client_factory=client_factory,
        )
        if not raw:
            raise MarketplaceError("not_found", "SKILL.md not found in repository")
        fallback = skill_path.split("/")[-2] if "/" in skill_path else repo
        parsed = parse_skill_markdown(raw, fallback_name=fallback)
        return {
            "kind": "skill",
            "name": parsed["name"],
            "slug": parsed["slug"],
            "description": parsed["description"],
            "body": parsed["body"],
            "source": f"github:{owner}/{repo}/{skill_path}",
            "mcp_servers": [],
        }

    # Plugin: locate declarative plugin.json (supports direct json path or plugin folder)
    base_dir = ""
    candidates: list[str] = []
    if clean_path.endswith(".json"):
        candidates.append(clean_path)
        if clean_path.endswith("/.claude-plugin/plugin.json") or clean_path.endswith("/.codex-plugin/plugin.json"):
            base_dir = clean_path.rsplit("/", 2)[0]
        elif clean_path in (".claude-plugin/plugin.json", ".codex-plugin/plugin.json"):
            base_dir = ""
        else:
            base_dir = clean_path.rsplit("/", 1)[0] if "/" in clean_path else ""
    else:
        base_dir = clean_path
        candidates = [
            f"{clean_path}/.claude-plugin/plugin.json",
            f"{clean_path}/.codex-plugin/plugin.json",
            f"{clean_path}/plugin.json",
        ]

    manifest_raw = None
    for cand in candidates:
        manifest_raw = _try_raw_text(
            owner, repo, clean_branch, cand,
            allow_loopback_origin=allow_loopback_origin, client_factory=client_factory,
        )
        if manifest_raw:
            break

    # Fallback: folder might actually just contain SKILL.md
    if not manifest_raw and base_dir:
        skill_raw = _try_raw_text(
            owner, repo, clean_branch, f"{base_dir}/SKILL.md",
            allow_loopback_origin=allow_loopback_origin, client_factory=client_factory,
        )
        if skill_raw:
            parsed = parse_skill_markdown(skill_raw, fallback_name=base_dir.split("/")[-1])
            return {
                "kind": "skill",
                "name": parsed["name"],
                "slug": parsed["slug"],
                "description": parsed["description"],
                "body": parsed["body"],
                "source": f"github:{owner}/{repo}/{base_dir}/SKILL.md",
                "mcp_servers": [],
            }

    if not manifest_raw:
        raise MarketplaceError("not_found", "declarative plugin manifest not found")

    try:
        manifest = json.loads(manifest_raw)
    except ValueError as exc:
        raise MarketplaceError("bad_input", "plugin manifest is not valid JSON") from exc
    if not isinstance(manifest, dict):
        raise MarketplaceError("bad_input", "plugin manifest must be a JSON object")

    name = str(manifest.get("name") or (base_dir.split("/")[-1] if base_dir else repo)).strip()[:64]
    description = str(manifest.get("description") or f"Plugin from {owner}/{repo}").strip()[:200]
    category = str(manifest.get("category") or "Marketplace").strip()[:32]
    alias = _slugify(str(manifest.get("alias") or name))[:32]
    sys_instr = str(manifest.get("system_instruction") or manifest.get("instructions") or "").strip()
    prompt_tpl = str(manifest.get("prompt_template") or "").strip()

    # Read optional declared .mcp.json (never executed automatically; marked pending_review in Rust)
    mcp_servers = _extract_mcp_servers_from_json(manifest)
    mcp_path = f"{base_dir}/.mcp.json" if base_dir else ".mcp.json"
    mcp_raw = _try_raw_text(
        owner, repo, clean_branch, mcp_path,
        allow_loopback_origin=allow_loopback_origin, client_factory=client_factory,
    )
    if mcp_raw:
        try:
            mcp_servers.extend(_extract_mcp_servers_from_json(json.loads(mcp_raw)))
        except ValueError:
            pass

    # Optional declarative SKILL.md inside plugin directory
    bundled_skills: list[dict[str, str]] = []
    skill_paths: list[str] = []
    if isinstance(manifest.get("skills"), list):
        for sp in manifest["skills"][:8]:
            if isinstance(sp, str) and sp.strip():
                rel_sp = re.sub(r"^(?:\./)+", "", sp.strip().replace("\\", "/"))
                joined = f"{base_dir}/{rel_sp}" if base_dir else rel_sp
                skill_paths.append(joined if joined.endswith("SKILL.md") else f"{joined.rstrip('/')}/SKILL.md")
    if base_dir:
        skill_paths.append(f"{base_dir}/SKILL.md")
    for sp in skill_paths[:6]:
        try:
            s_raw = _try_raw_text(
                owner, repo, clean_branch, sp,
                allow_loopback_origin=allow_loopback_origin, client_factory=client_factory,
            )
        except MarketplaceError:
            continue
        if s_raw:
            parsed = parse_skill_markdown(s_raw, fallback_name=name)
            bundled_skills.append(parsed)
            if not sys_instr:
                sys_instr = parsed["body"][:1800]

    if not sys_instr:
        sys_instr = f"你正在使用插件「{name}」：{description}。请严格围绕该能力提供结构化、可验证的帮助。"

    return {
        "kind": "plugin",
        "name": name,
        "alias": alias,
        "slug": _slugify(name),
        "description": description,
        "category": category,
        "system_instruction": sys_instr[:1950],
        "prompt_template": prompt_tpl[:1950],
        "source": f"github:{owner}/{repo}/{clean_path}",
        "skills": bundled_skills,
        "mcp_servers": mcp_servers[:10],
    }
