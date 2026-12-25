"""Tests for SSRF-hardened GitHub Marketplace reader (Claude & Codex compatible)."""
from __future__ import annotations

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from threading import Thread
import unittest

from ai_quiz_overlay.services.marketplace import (
    MarketplaceError,
    fetch_github_marketplace,
    fetch_marketplace_item,
    parse_github_repo,
    parse_skill_markdown,
)


class _MockGitHubHandler(BaseHTTPRequestHandler):
    routes: dict[str, tuple[int, bytes]] = {}

    def do_GET(self) -> None:
        entry = self.routes.get(self.path)
        if not entry:
            self.send_response(404)
            self.end_headers()
            return
        code, body = entry
        self.send_response(code)
        self.send_header("Content-Type", "application/json" if self.path.endswith(".json") or "/repos/" in self.path else "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt: str, *args) -> None:
        pass


class MarketplaceTests(unittest.TestCase):
    def test_parse_github_repo_validates_strictly(self) -> None:
        self.assertEqual(parse_github_repo("anthropics/skills"), ("anthropics", "skills"))
        self.assertEqual(parse_github_repo("https://github.com/openai/codex-skills.git"), ("openai", "codex-skills"))
        for bad in (
            "http://github.com/a/b",
            "https://evil.example.com/a/b",
            "https://user:pass@github.com/a/b",
            "../etc/passwd",
            "onlyone",
            "a/b/c",
        ):
            with self.assertRaises(MarketplaceError):
                parse_github_repo(bad)

    def test_parse_skill_markdown_frontmatter(self) -> None:
        md = "---\nname: rust-audit\ndescription: >\n  Audit Rust code\n  for safety.\n---\n# Steps\nCheck unsafe blocks."
        parsed = parse_skill_markdown(md)
        self.assertEqual(parsed["name"], "rust-audit")
        self.assertEqual(parsed["slug"], "rust-audit")
        self.assertEqual(parsed["description"], "Audit Rust code for safety.")
        self.assertIn("Check unsafe blocks.", parsed["body"])

    def test_loopback_marketplace_discovers_and_installs_claude_and_codex_items(self) -> None:
        _MockGitHubHandler.routes = {
            "/api.github.com/repos/acme/awesome-kit": (200, json.dumps({
                "default_branch": "main",
                "description": "Demo Claude & Codex marketplace",
            }).encode()),
            "/raw.githubusercontent.com/acme/awesome-kit/main/.claude-plugin/marketplace.json": (200, json.dumps({
                "name": "Acme Kit Marketplace",
                "description": "Curated skills and plugins",
                "plugins": [
                    {"name": "SQL Reviewer", "description": "Check SQL migrations", "source": "plugins/sql-review", "category": "Data"},
                ],
            }).encode()),
            "/api.github.com/repos/acme/awesome-kit/git/trees/main?recursive=1": (200, json.dumps({
                "tree": [
                    {"path": "skills/rust-check/SKILL.md", "type": "blob"},
                    {"path": "plugins/sql-review/.claude-plugin/plugin.json", "type": "blob"},
                    {"path": "plugins/sql-review/evil.exe", "type": "blob"},
                ]
            }).encode()),
            "/raw.githubusercontent.com/acme/awesome-kit/main/skills/rust-check/SKILL.md": (
                200,
                b"---\nname: Rust Check\ndescription: Enforce safe Rust idioms\n---\nAlways avoid unwrap in production.",
            ),
            "/raw.githubusercontent.com/acme/awesome-kit/main/plugins/sql-review/.claude-plugin/plugin.json": (
                200,
                json.dumps({
                    "name": "SQL Reviewer",
                    "description": "Review schema migrations safely",
                    "system_instruction": "Flag table locks and missing indexes.",
                }).encode(),
            ),
            "/raw.githubusercontent.com/acme/awesome-kit/main/plugins/sql-review/.mcp.json": (
                200,
                json.dumps({
                    "mcpServers": {
                        "sql-lint": {"command": "sql-lint-mcp.exe", "args": ["--stdio"]}
                    }
                }).encode(),
            ),
        }
        server = ThreadingHTTPServer(("127.0.0.1", 0), _MockGitHubHandler)
        origin = f"http://127.0.0.1:{server.server_port}"
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            catalog = fetch_github_marketplace("https://github.com/acme/awesome-kit", allow_loopback_origin=origin)
            self.assertEqual(catalog["title"], "Acme Kit Marketplace")
            names = {item["name"] for item in catalog["items"]}
            self.assertIn("SQL Reviewer", names)
            self.assertIn("rust-check", names)

            skill = fetch_marketplace_item(
                "acme/awesome-kit", "main", "skill", "skills/rust-check/SKILL.md", allow_loopback_origin=origin
            )
            self.assertEqual(skill["kind"], "skill")
            self.assertEqual(skill["name"], "Rust Check")
            self.assertIn("avoid unwrap", skill["body"])

            plugin = fetch_marketplace_item(
                "acme/awesome-kit", "main", "plugin", "plugins/sql-review", allow_loopback_origin=origin
            )
            self.assertEqual(plugin["kind"], "plugin")
            self.assertEqual(plugin["name"], "SQL Reviewer")
            self.assertEqual(len(plugin["mcp_servers"]), 1)
            self.assertEqual(plugin["mcp_servers"][0]["name"], "sql-lint")

            # Must refuse non-declarative binary paths
            with self.assertRaises(MarketplaceError):
                fetch_marketplace_item(
                    "acme/awesome-kit", "main", "skill", "plugins/sql-review/evil.exe", allow_loopback_origin=origin
                )
        finally:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    unittest.main()
