<p align="center">
  <img src="docs/images/askpane/hero.webp" alt="AskPane — Native Windows Desktop AI Assistant" width="100%">
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/askpane/app-256.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/images/askpane/askpane-light.png">
    <img src="docs/images/askpane/askpane-light.png" alt="AskPane Logo" width="56">
  </picture>
</p>

<p align="center">
  <strong>Ask without leaving your flow.</strong><br>
  A native Windows desktop AI assistant with multi-provider models, Claude &amp; Codex compatible skills/plugins/MCP, 4-tier agent permissions, and uniform whole-window opacity.<br>
  Summon anywhere with a single global shortcut — built for 200% HiDPI clarity.
</p>

<p align="center">
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.2.0-rc.2"><img src="https://img.shields.io/badge/RC-1.2.0--rc.2-7387ff?style=flat-square" alt="RC 1.2.0-rc.2"></a>
  <a href="#quick-start"><img src="https://img.shields.io/badge/platform-Windows%20x64-838da8?style=flat-square" alt="Windows x64"></a>
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/stargazers"><img src="https://img.shields.io/github/stars/54cbwkbvm8-cloud/AskPane?style=flat-square&amp;color=e8b86d" alt="GitHub Stars"></a>
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases"><img src="https://img.shields.io/github/downloads/54cbwkbvm8-cloud/AskPane/total?style=flat-square&amp;color=5d9b8c" alt="GitHub Downloads"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-838da8?style=flat-square" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/Tauri%202-Rust-838da8?style=flat-square" alt="Tauri 2 + Rust">
  <img src="https://img.shields.io/badge/React-TypeScript-838da8?style=flat-square" alt="React + TypeScript">
  <img src="https://img.shields.io/badge/.NET%2010-Silent%20Pet-838da8?style=flat-square" alt=".NET 10 Silent Pet">
</p>

<p align="center">
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.2.0-rc.2/AskPane-1.2.0-rc.2-Windows-x64-setup.exe"><strong>Download Pre-release ↗</strong></a> &nbsp; · &nbsp;
  <a href="#quick-start">Quick Start</a> &nbsp; · &nbsp;
  <a href="#features">Features</a> &nbsp; · &nbsp;
  <a href="CHANGELOG.md">Changelog</a> &nbsp; · &nbsp;
  <a href="docs/AUTH_SERVER_README.md">Auth Server</a> &nbsp; · &nbsp;
  <a href="docs/CLOUD_WORKSPACE_PROTOCOL.md">Cloud Protocol</a> &nbsp; · &nbsp;
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/issues">Issues</a> &nbsp; · &nbsp;
  <a href="README.md">简体中文</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/askpane/v1.2-rc2/main-en-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/images/askpane/v1.2-rc2/main-zh-light.png">
    <img src="docs/images/askpane/v1.2-rc2/main-en-dark.png" alt="AskPane 1.2.0-rc.2 native Windows 11 200% DPI interface" width="100%">
  </picture>
  <br><sub>Windows 11 200% DPI native interface (synthetic demo conversation): adapts to GitHub light/dark theme — dark mode renders pure English UI with multi-level project tree, aligned message actions, and bottom 3-selector bar.</sub>
</p>

AskPane is a native Windows desktop AI assistant built with **Tauri 2, Rust, React, a Python sidecar, and a silent .NET 10 companion**. It brings multi-provider streaming models, low-token cross-chat local memory, screenshot OCR verification, offline voice dictation, and scoped local/cloud agents together in one crisp 200% HiDPI window.

In `v1.2.0-rc.2`, AskPane delivers four major upgrades: a **cold-start cursive splash animation, Account/API dual login (with a zero-dependency managed local SQLite auth server), and 2-step lightweight onboarding**; a **Claude & Codex compatible Plugins / Skills (`SKILL.md`) / GitHub Marketplace / MCP review ecosystem with on-demand `@` invocation**; **4-tier Claude/Codex-inspired work mode permissions**; and **20%–100% whole-window uniform opacity, a multi-level sidebar project tree, pixel-aligned message actions, and a zero-token smart welcome screen**.

<a id="features"></a>

## Features

| Area | What AskPane 1.2.0-rc.2 Does |
| --- | --- |
| **Splash, Auth & Onboarding** | iOS-inspired cursive splash animation; Account Login (managed local SQLite auth server, switchable to public HTTPS) & API Login; 2-step preference setup and interactive table walkthrough |
| **Multi-Provider & Thinking** | DeepSeek, OpenAI, Anthropic, Google Gemini, and custom public HTTPS endpoints with independent Windows DPAPI slots and 4-level thinking effort |
| **Claude / Codex Ecosystem** | 3-tab `Plugins \| Skills \| Marketplace` hub; custom `SKILL.md`, Claude `.claude-plugin`/`.mcp.json`, Codex `config.toml` import review, GitHub marketplace, and `@` on-demand invocation |
| **4-Tier Agent Permissions** | Local & Cloud Computer support `Plan / Read-Only`, `Ask Every Time (Default)`, `Auto Edit`, and `Full Allow` — with workspace allowlists, `.env` blocks, Job Objects & audit logs enforced across every tier |
| **Low-Token Local Memory** | Explicit “Remember: …” or one-click save to local `memory-v1.json` with zero extra LLM calls; recalls top 6 relevant entries hard-capped at `≤ 800 B` and blocks suspected secrets |
| **Opacity & Native Craft** | Uniform `20%–100%` whole-window opacity, sidebar multi-level project folders, `25px/13px` aligned message actions, screenshot OCR, SenseVoice offline dictation, silent `.NET 10` pet & live bilingual UI |

<table>
  <tr>
    <td width="50%" valign="top"><strong>✨ Cursive Splash &amp; 2-Step Onboarding · New</strong><br>Cold start reveals the rounded icon and strokes <code>AskPane</code> smoothly (skippable, respects Reduced Motion); first login pairs a 2-step profile wizard with a zero-API interactive table walkthrough.</td>
    <td width="50%" valign="top"><strong>🔐 Account / API Dual Login · New</strong><br>Account Login ships a managed zero-dependency SQLite auth server (bottom-left Forgot Password, bottom-right Register, salted <code>scrypt</code>, DPAPI tokens, switchable to public HTTPS); API Login enters with just a nickname.</td>
  </tr>
  <tr>
    <td valign="top"><strong>🧩 Claude / Codex Skills &amp; Marketplace · New</strong><br>Manage built-in/custom plugins, standard <code>skills/&lt;slug&gt;/SKILL.md</code>, and GitHub marketplaces in three tabs; import Claude &amp; Codex packs declaratively without silently executing external scripts.</td>
    <td valign="top"><strong>@ On-Demand Composer Invocation · New</strong><br>Replaces the permanent plugin bar with an upward <code>@</code> popover that mounts enabled plugins, marketplace packs, and skills as removable chips for the active turn only (0 extra tokens when idle).</td>
  </tr>
  <tr>
    <td valign="top"><strong>🛡️ 4-Tier Work Mode Permissions · New</strong><br>Submenu under Local &amp; Cloud Computer offers <code>Plan / Read-Only</code>, <code>Ask Every Time</code>, <code>Auto Edit</code>, and explicit-consent <code>Full Allow</code>, backed by a Rust policy engine with unbypassable safety guardrails.</td>
    <td valign="top"><strong>🪟 Whole-Window Opacity &amp; Project Tree · Upgraded</strong><br>Uniform <code>20%–100%</code> root-level transparency with zero opaque patches; collapsible multi-level sidebar project folders with inline <code>+</code> chat creation and right-aligned Settings icon on the user row.</td>
  </tr>
  <tr>
    <td valign="top"><strong>👋 Smart Welcome &amp; Aligned Actions · Upgraded</strong><br>Time-of-day greetings with your nickname and zero-token local recommendations from a 48-prompt bilingual library; user &amp; AskPane actions share a <code>25px/13px</code> baseline aligned flush with the <code>"A"</code> in AskPane.</td>
    <td valign="top"><strong>🧠 5 Providers &amp; 4-Level Thinking</strong><br>DeepSeek, OpenAI, Anthropic, Google Gemini (strictly via <code>x-goog-api-key</code> header), and public HTTPS endpoints — each in its own DPAPI slot with live Off / Low / Medium / High thinking sync.</td>
  </tr>
  <tr>
    <td valign="top"><strong>💾 Low-Token Cross-Chat Memory</strong><br>Zero extra LLM write calls into local <code>memory-v1.json</code> (up to 50 entries); recalls up to 6 relevant snippets hard-capped at <code>≤ 800 B</code> (~300–400 tokens), dropping to 0 when disabled.</td>
    <td valign="top"><strong>⏰ Tokio Schedules &amp; MCP Review</strong><br>Zero-leftover Tokio scheduler defaults to zero-cost local reminders (AI jobs require explicit billing consent &amp; 3-failure breaker); imported Claude/Codex MCP servers always start in <code>Pending Review</code>.</td>
  </tr>
  <tr>
    <td valign="top"><strong>☁️ Cloud Computer BYO Sandbox</strong><br>No fake free hosted cloud — documents the open <a href="docs/CLOUD_WORKSPACE_PROTOCOL.md">HTTPS Protocol v1</a> and ships a zero-dependency <a href="tools/cloud-workspace-server">reference server</a> with DPAPI tokens, live SSE logs, and artifact downloads.</td>
    <td valign="top"><strong>🐸 Silent Pet, OCR &amp; Offline Voice</strong><br>Includes the owner-authorized silent <code>.NET 10</code> desktop pet (15 <code>.nwp</code> packs, 0 audio), local screenshot OCR review, on-demand SenseVoice offline dictation, and 10-size adaptive icons.</td>
  </tr>
</table>

## See It in Action

> All native screenshots below were captured on **Windows 11 at 200% DPI**. Conversations and workspace paths (`C:\AskPaneDemo\workspace`) are **synthetic demo scenarios** containing zero personal data or test-harness artifacts.

### Cold-Start Cursive Splash, Dual Login & 2-Step Onboarding

Cold starts smoothly sketch `AskPane` (skipped when reopening from the tray); sign in via Account Login (managed local SQLite auth server or your own public HTTPS server) or API Login, then optionally complete the 2-step profile & interactive table walkthrough.

<table>
  <tr>
    <td width="50%" valign="top"><strong>Cold-Start Cursive Splash</strong><br>Rounded logo reveal followed by smooth iOS-style vector handwriting and Skip control.<br><img src="docs/images/askpane/v1.2-rc2/splash-cursive.png" alt="AskPane cursive splash animation" width="100%"></td>
    <td width="50%" valign="top"><strong>Account / API Dual Login</strong><br>Forgot Password (bottom-left), Register (bottom-right), and managed local auth status.<br><img src="docs/images/askpane/v1.2-rc2/login-account.png" alt="AskPane Account Login view" width="100%"></td>
  </tr>
  <tr>
    <td valign="top"><strong>Onboarding Step 1 · Personalization</strong><br>Pick role, tone, and response depth to shape prompts and welcome suggestions.<br><img src="docs/images/askpane/v1.2-rc2/onboarding-step1.png" alt="Onboarding step 1 preferences" width="100%"></td>
    <td valign="top"><strong>Onboarding Step 2 · Interactive Table</strong><br>Experience table creation and live edits locally with zero paid API calls.<br><img src="docs/images/askpane/v1.2-rc2/onboarding-step2-table.png" alt="Onboarding step 2 interactive table tutorial" width="100%"></td>
  </tr>
</table>

### Whole-Window Uniform Opacity, Project Tree & Refined Chrome

Root-level `20%–100%` opacity lets the desktop wallpaper show evenly through the entire interface without opaque white cards or border artifacts. The home view pairs time-aware greetings with collapsible sidebar project folders and evenly padded AI provider cards.

<p align="center">
  <img src="docs/images/askpane/v1.2-rc2/whole-window-opacity-60.webp" alt="AskPane at 60% whole-window uniform opacity over a clean Windows 11 desktop wallpaper" width="100%">
  <br><sub>Windows 11 200% DPI live capture: at 60% opacity, the entire window blends uniformly over the Windows 11 wallpaper with crisp corners and zero opaque patches.</sub>
</p>

<table>
  <tr>
    <td width="50%" valign="top"><strong>Smart Welcome &amp; Sidebar Project Tree</strong><br>Time-aware greetings, 48-prompt local suggestions, collapsible project folders, and right-aligned Settings icon.<br><img src="docs/images/askpane/v1.2-rc2/main-home-zh-light.png" alt="Smart welcome and sidebar project tree (Chinese UI shown)" width="100%"></td>
    <td width="50%" valign="top"><strong>AI Models Settings (Per-Provider DPAPI)</strong><br>Refined provider card padding across DeepSeek, OpenAI, Anthropic, Google, and Compatible tabs.<br><img src="docs/images/askpane/v1.2-rc2/settings-ai-models.png" alt="AI Models settings page (Chinese UI shown)" width="100%"></td>
  </tr>
</table>

### Claude & Codex Compatible Plugins, Skills (`SKILL.md`), GitHub Marketplace & `@` Mentions

Type `@` in the composer to summon built-in plugins, marketplace packs, and custom `SKILL.md` skills on demand for the current turn only. Manage all three pillars side by side under **Plugins**.

<p align="center">
  <img src="docs/images/askpane/v1.2-rc2/at-mention-popover.png" alt="Typing @ in the composer opens the upward popover listing built-in plugins, marketplace packs, and custom skills" width="100%">
  <br><sub>Windows 11 200% DPI live capture: <code>@</code> invocation surfaces built-in plugins, marketplace installs, and custom <code>SKILL.md</code> skills with keyboard navigation.</sub>
</p>

<table>
  <tr>
    <td width="50%" valign="top"><strong>3-Tab Hub · GitHub Marketplace</strong><br>Add any <code>owner/repo</code> or GitHub URL to discover and one-click install declarative packages.<br><img src="docs/images/askpane/v1.2-rc2/plugins-3tabs-market.png" alt="GitHub Plugin Marketplace tab" width="100%"></td>
    <td width="50%" valign="top"><strong>3-Tab Hub · Skills (<code>SKILL.md</code>)</strong><br>Create standard <code>skills/&lt;slug&gt;/SKILL.md</code> files or import Claude &amp; Codex skill folders.<br><img src="docs/images/askpane/v1.2-rc2/plugins-skills-tab.png" alt="Skills management tab" width="100%"></td>
  </tr>
</table>

### 4-Tier Work Mode Permissions & Local Computer Diff Approval

Choose between 4 permission tiers right from the composer work-mode submenu. Under the default **Ask Every Time** mode, mutating actions block with an exact target path and unified diff awaiting human approval.

<p align="center">
  <img src="docs/images/askpane/v1.2-rc2/work-mode-permissions.png" alt="Composer work mode submenu displaying the 4 Local Computer permission tiers" width="100%">
  <br><sub>Windows 11 200% DPI native interface (synthetic demo conversation): 4-tier submenu for Plan/Read-Only, Ask Every Time (Default), Auto Edit, and Full Allow.</sub>
</p>

<p align="center">
  <img src="docs/images/askpane/v1.2-rc2/local-approval-clean.png" alt="Local Computer Ask mode diff approval card targeting C:\AskPaneDemo\workspace\release-checklist.md" width="100%">
  <br><sub>Windows 11 200% DPI native interface (sanitized workspace <code>C:\AskPaneDemo\workspace</code>): <code>fs_write_file</code> blocks with exact path and unified diff before touching disk.</sub>
</p>

### Multi-Provider Switching, Local Memory & Adaptive Icons

<table>
  <tr>
    <td width="50%" valign="top"><strong>Grouped Multi-Provider Switcher</strong><br>Configured providers switch live from the composer bar.<br><img src="docs/images/askpane/v1.2/model-picker.png" alt="Grouped multi-provider model picker" width="100%"></td>
    <td width="50%" valign="top"><strong>4-Level Thinking Effort</strong><br>Off / Low / Medium / High synced live with Settings.<br><img src="docs/images/askpane/v1.2/thinking-effort.png" alt="4-level thinking effort menu" width="100%"></td>
  </tr>
  <tr>
    <td valign="top"><strong>Local Cross-Chat Memory</strong><br>Search, pin, filter, and cap injection at <code>≤ 800 B</code>.<br><img src="docs/images/askpane/rc4/memory-settings.png" alt="Local memory management" width="100%"></td>
    <td valign="top"><strong>10-Size Static ICO &amp; Live Theme Icons</strong><br>Pixel-verified across executable, installer, uninstaller, taskbar, and tray.<br><img src="docs/images/askpane/rc4/icon-comparison.png" alt="Static and live adaptive icon comparison" width="100%"></td>
  </tr>
</table>

<a id="quick-start"></a>

## Quick Start

**1. Download and verify**: Get the pre-release assets from [v1.2.0-rc.2 Pre-release](https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.2.0-rc.2) (the latest stable release remains [`v1.0.0`](https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.0.0)).

| File | Size | Description |
| --- | ---: | --- |
| [`AskPane-1.2.0-rc.2-Windows-x64-setup.exe`](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.2.0-rc.2/AskPane-1.2.0-rc.2-Windows-x64-setup.exe) | 220.55 MiB | Unsigned Windows x64 NSIS installer (includes silent `.NET 10` pet & 15 `.nwp` packs) |
| [`SHA256SUMS.txt`](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.2.0-rc.2/SHA256SUMS.txt) | 217 B | SHA-256 checksums for all release assets |
| [`AskPane-1.2.0-rc.2-THIRD-PARTY-LICENSES.zip`](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.2.0-rc.2/AskPane-1.2.0-rc.2-THIRD-PARTY-LICENSES.zip) | 493.79 KiB | Third-party notices, Microsoft `.NET` terms, privacy & protocol docs |

Verify the installer hash in PowerShell:

```powershell
Get-FileHash .\AskPane-1.2.0-rc.2-Windows-x64-setup.exe -Algorithm SHA256
# Expected: 7b8f01e54e2b6906d7c1ac77bf3bb7527f2ca037827033f2d2cad3b6b8e43d5f
```

**2. Install or upgrade in place**: Exit any previous build from the system tray and back up important data first. Supports clean installs and in-place upgrades from `v1.2.0-rc.1` and `v1.1.0-rc.1`–`v1.1.0-rc.4`, preserving existing settings (including legacy `emphasis` fields), history, memory, and DPAPI keys. Requires Microsoft Edge WebView2 and the Visual C++ x64 runtime.

**3. First launch & dual login**: After the cursive splash, choose **Account Login** (runs the managed local SQLite auth server on `127.0.0.1:18420`, or switch to your own public HTTPS auth server per [AUTH_SERVER_README.md](docs/AUTH_SERVER_README.md)) or **API Login** (just enter a display nickname). Complete or skip the 2-step onboarding anytime.

**4. Configure a provider & start asking**: Add your API key under **Settings → AI Models**, summon AskPane anywhere with your global shortcut (<kbd>Enter</kbd> to send, <kbd>Shift</kbd> + <kbd>Enter</kbd> for newline), and type `@` to invoke plugins and skills on demand. For self-hosted cloud sandboxes and building from source, see [CLOUD_WORKSPACE_PROTOCOL.md](docs/CLOUD_WORKSPACE_PROTOCOL.md) and [naiwa/README.md](naiwa/README.md).

> ⚠️ **Unsigned pre-release notice**: This candidate build is not Authenticode-signed and may trigger Windows SmartScreen. Only run downloads from this repository after verifying `SHA-256`, and never disable Windows security protections.

## Data, Permissions & Privacy Boundaries

| Local Computer Tier | Read-Only / Git Read | Authorized File Writes | Deletes / Commands / MCP Writes | Unbypassable Hard Guardrails (All Tiers) |
| --- | :---: | :---: | :---: | --- |
| **Plan / Read-Only (`read_only`)** | ✅ Auto | 🚫 Blocked & audited | 🚫 Blocked & audited | Workspace allowlist & symlink/UNC/system-dir blocks |
| **Ask Every Time (`ask`, default)** | ✅ Auto | 🛡️ Diff approval card | 🛡️ Approval card | `.env` & secret file read/write blacklist |
| **Auto Edit (`auto_edit`)** | ✅ Auto | ⚡ Auto + Diff audit | 🛡️ Approval card | Privilege escalation, shell wrapper & Git write blocks |
| **Full Allow (`full_allow`)** | ✅ Auto | ⚡ Auto (explicit confirm) | ⚡ Allowlisted (explicit confirm) | Windows Job Object, 30s timeout, 8-step cap & full audit log |

- **Credential isolation**: Provider API keys, account session tokens, and cloud tokens live in independent Windows **DPAPI** slots for the current Windows account; Google keys use the `x-goog-api-key` header exclusively.
- **External extension boundaries**: GitHub Marketplace enforces pinned-IPv4 public HTTPS to `api.github.com` / `raw.githubusercontent.com` and installs only declarative configs and `SKILL.md` files; imported Claude `.mcp.json` / Codex `config.toml` servers always start in **Pending Review** with shell wrappers disabled.
- See [Privacy and Data](docs/ASKPANE_PRIVACY.md) for complete details.

## FAQ

<details>
  <summary><strong>Does Account Login require an external server? Can I self-host in production?</strong></summary>

No internet account is required. Account Login launches a managed, zero-dependency local SQLite auth server (`http://127.0.0.1:18420`, source in [`tools/auth-server/`](tools/auth-server/)) inside a Windows Job Object (zero leftovers on exit). Passwords and recovery phrases use per-user 16-byte random salts with `scrypt` (or 260,000-round `PBKDF2-HMAC-SHA256`).

When you are ready for multi-device public deployment, run [`tools/auth-server/server.py`](tools/auth-server/server.py) in `--mode production` behind a public HTTPS reverse proxy and switch the endpoint URL on the login screen — see [AUTH_SERVER_README.md](docs/AUTH_SERVER_README.md). Prefer no accounts? Use **API Login** with just a nickname.

</details>

<details>
  <summary><strong>How do Claude / Codex plugins, skills (SKILL.md), and MCP imports work?</strong></summary>

- **Plugins & Skills**: Under **Plugins → Add / Create**, create custom plugins or standard `skills/<slug>/SKILL.md` files, import local Claude (`.claude-plugin/plugin.json`, `skills/*/SKILL.md`, `commands/*.md`) or Codex folders, or add a GitHub repo (`owner/repo` or URL) under the **Marketplace** tab for one-click declarative installs.
- **MCP review**: Any server parsed from Claude `.mcp.json` or Codex `config.toml` (`[mcp_servers.*]`) lands in **Extensions → Pending Review** and will not run until you inspect its executable and arguments and click confirm.
- **On-demand `@` invocation**: Enabled plugins and skills consume zero tokens until you type `@` in the composer and attach them to the current turn.

</details>

<details>
  <summary><strong>Which AI providers are supported, and how are API fees handled?</strong></summary>

Bring your own API key — AskPane connects directly from your machine to your chosen provider under their billing and privacy terms:

- **DeepSeek**: `deepseek-flash`, `deepseek-v4-pro`
- **OpenAI**: `gpt-6.3-astra`, `gpt-6.2-sol`, `gpt-6-luna`
- **Anthropic**: `claude-fable-5-2`, `claude-opus-5-6`, `claude-sonnet-5-6`, `claude-haiku-5-5`
- **Google Gemini**: `gemini-4-carbon`, `gemini-4-neon`, `gemini-4-hydrogen` (`x-goog-api-key` header only)
- **Custom Compatible**: OpenAI Chat Completions-compatible public HTTPS endpoints (TLS verified, pinned IPv4, redirects blocked)

</details>

<details>
  <summary><strong>Does cross-chat memory spend extra tokens or capture secrets?</strong></summary>

Entries are saved only on explicit user action (“Remember: …”, message save button, or **Settings → Memory**) into local `memory-v1.json` (up to 50 entries × 120 chars) with zero extra LLM calls. Suspected keys/passwords are blocked on frontend and backend; enabled recall injects up to 6 entries hard-capped at `≤ 800 UTF-8 bytes`, or `0` bytes when disabled.

</details>

<details>
  <summary><strong>Why is the desktop pet silent, and where are voice weights &amp; cloud hosts?</strong></summary>

- **Silent `.NET 10` pet**: Ships 15 owner-authorized original `.nwp` animation packs confirmed on 2026-12-22; three unverified legacy audio files are excluded (0 audio files).
- **Offline voice weights**: SenseVoiceSmall weights are downloaded or imported on demand under **Settings → Voice** with pinned SHA-256 verification.
- **Cloud Computer (BYO)**: No free hosted server is bundled; self-host [`tools/cloud-workspace-server/server.py`](tools/cloud-workspace-server/server.py) per [CLOUD_WORKSPACE_PROTOCOL.md](docs/CLOUD_WORKSPACE_PROTOCOL.md).

</details>

<details>
  <summary><strong>Where are settings, auth data, skills, history, and credentials stored?</strong></summary>

| Data | Location | Notes |
| --- | --- | --- |
| Appearance, auth profile, memory, workspaces &amp; skills | `%LOCALAPPDATA%\NaiwaModern\` | `appearance-v1.json`, `auth-profile-v1.json`, `auth-server.sqlite3`, `memory-v1.json`, `projects-v1.json`, `plugins-v1.json`, `skills/*/SKILL.md`, `schedules-v1.json`, `mcp-servers-v1.json`, `tool-audit-v1.json`, and optional unencrypted SQLite chat history |
| Provider keys, account sessions &amp; cloud tokens | `%APPDATA%\AIQuizOverlay\` | Compatible directory; protected per provider/endpoint via Windows DPAPI |
| Offline voice model (optional) | `%APPDATA%\AIQuizOverlay\models\sensevoice-small-int8` | Downloaded/imported on demand with fixed revision &amp; SHA-256 check |

Exit AskPane from the system tray before upgrading or uninstalling; clear keys, memory, and history inside the app first for a clean removal.

</details>

<details>
  <summary><strong>Verification matrix &amp; known limitations for v1.2.0-rc.2</strong></summary>

| Check | Result |
| --- | --- |
| Mac frontend checks &amp; unit tests | `tsc --noEmit` &amp; `eslint` 0 errors / 0 warnings; Vitest **88 / 88** (24 files); `vite build` &amp; `test_pet_distribution.py` **2 / 2** PASS |
| Windows Python sidecar, auth &amp; marketplace tests | **136 / 136** (15 modules incl. `test_auth_server` &amp; `test_marketplace`) PASS; frozen `naiwa-ai.exe --auth-server` verified |
| Windows AMD64 Rust checks &amp; unit tests | `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings` PASS; `cargo test --release -- --test-threads=1` **69 / 70** PASS (`pet::tests::existing_pet_v1_owns_pid_connects_reconnects_and_exits` timed out only because the non-interactive remote session lacked a desktop window; pet binary is byte-identical to `1.2.0-rc.1`) |
| Isolated install &amp; 3-path upgrades | Clean install, `1.2.0-rc.1 → 1.2.0-rc.2`, and `1.1.0-rc.1 → 1.2.0-rc.2` all EXIT `0` (`379` matching payload files &amp; byte-identical `AskPane.exe`) |
| Windows 11 ARM64 (x64 emulation) 200% DPI loopback E2E | Covered splash, dual login &amp; password reset, 2-step onboarding, 60% opacity, project tree, 3-tab hub, MCP pending review, `@` dual injection, aligned actions, 4-tier permissions (`read_only`/`ask`/`auto_edit`), dark English UI, and `0` leftover processes |

**Unverified / known limitations**: Physical AMD64 hardware, non-200%/mixed-DPI setups, live paid third-party AI APIs, live public GitHub repository fetches, public HTTPS production auth server deployment, third-party external stdio MCP binaries, live microphones, and Windows Authenticode signing were not tested in this isolated pass.

</details>

<details>
  <summary><strong>Architecture &amp; local development checks</strong></summary>

- Frontend (React + TypeScript + Vite): [`naiwa/desktop/naiwa/src/`](naiwa/desktop/naiwa/src)
- Desktop host (Tauri 2 + Rust): [`naiwa/desktop/naiwa/src-tauri/`](naiwa/desktop/naiwa/src-tauri)
- Python sidecar, auth &amp; marketplace: [`naiwa/app/src/ai_quiz_overlay/services/`](naiwa/app/src/ai_quiz_overlay/services)
- Silent `.NET 10` companion: [`naiwa/desktop/pet/`](naiwa/desktop/pet)
- Local auth server &amp; spec: [`tools/auth-server/`](tools/auth-server) · [`docs/AUTH_SERVER_README.md`](docs/AUTH_SERVER_README.md)
- Cloud Workspace reference server &amp; spec: [`tools/cloud-workspace-server/`](tools/cloud-workspace-server) · [`docs/CLOUD_WORKSPACE_PROTOCOL.md`](docs/CLOUD_WORKSPACE_PROTOCOL.md)

```bash
# Frontend checks & unit tests
cd naiwa/desktop/naiwa
npm ci
npm run check
npm run lint
npm test

# Python sidecar, auth & marketplace tests
cd ../../app
pytest

# Windows AMD64 Rust checks & tests
cd ../desktop/naiwa/src-tauri
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test --target x86_64-pc-windows-msvc -- --test-threads=1
```

See [naiwa/README.md](naiwa/README.md) for Windows x64 build instructions. Please sanitize logs before opening [GitHub Issues](https://github.com/54cbwkbvm8-cloud/AskPane/issues).

</details>

## Star History

If AskPane helps your daily workflow, consider giving it a [Star](https://github.com/54cbwkbvm8-cloud/AskPane).

<p align="center">
  <a href="https://www.star-history.com/#54cbwkbvm8-cloud/AskPane&amp;Date">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=54cbwkbvm8-cloud/AskPane&amp;type=Date&amp;theme=dark">
      <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=54cbwkbvm8-cloud/AskPane&amp;type=Date">
      <img src="https://api.star-history.com/svg?repos=54cbwkbvm8-cloud/AskPane&amp;type=Date" alt="AskPane Star History" width="100%">
    </picture>
  </a>
  <br><sub>Chart provided by <a href="https://www.star-history.com">Star History</a>; requires external SVG service.</sub>
</p>

---

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/askpane/app-256.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/images/askpane/askpane-light.png">
    <img src="docs/images/askpane/askpane-light.png" alt="AskPane" width="44">
  </picture><br>
  <strong>AskPane</strong> · Ask without leaving your flow.<br>
  <sub><a href="LICENSE">MIT License</a> · <a href="THIRD_PARTY_NOTICES.md">Third-Party Notices</a> · <a href="docs/ASKPANE_PRIVACY.md">Privacy &amp; Data</a> · <a href="docs/AUTH_SERVER_README.md">Auth Server</a> · <a href="docs/CLOUD_WORKSPACE_PROTOCOL.md">Cloud Protocol</a> · <a href="docs/PROGRESS.md">Progress</a> · <a href="CHANGELOG.md">Changelog</a> · <a href="README.md">简体中文</a></sub>
</p>

AskPane source code is licensed under the [MIT License](LICENSE). Bundled runtimes, open-source dependencies, and owner-authorized brand/pet artwork are governed by their respective notices ([THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [NOTICE.md](naiwa/desktop/naiwa/distribution/NOTICE.md)). AskPane is not affiliated with DeepSeek, OpenAI, Anthropic, Google, Microsoft, or any third-party platform and grants no rights in third-party trademarks or services.
