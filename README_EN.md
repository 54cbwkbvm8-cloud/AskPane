<p align="center">
  <img src="docs/images/askpane/hero.webp" alt="AskPane — Native AI Desktop Assistant for Windows" width="100%">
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
  A native Windows desktop AI assistant with multi-provider models, low-token local memory, extensible workspaces, and human-approved agents.
</p>

<p align="center">
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.2.0-rc.1"><img src="https://img.shields.io/badge/RC-1.2.0--rc.1-7387ff?style=flat-square" alt="RC 1.2.0-rc.1"></a>
  <a href="#quick-start"><img src="https://img.shields.io/badge/platform-Windows%20x64-838da8?style=flat-square" alt="Windows x64"></a>
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/stargazers"><img src="https://img.shields.io/github/stars/54cbwkbvm8-cloud/AskPane?style=flat-square&amp;color=e8b86d" alt="GitHub Stars"></a>
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases"><img src="https://img.shields.io/github/downloads/54cbwkbvm8-cloud/AskPane/total?style=flat-square&amp;color=5d9b8c" alt="GitHub Downloads"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-838da8?style=flat-square" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/Tauri%202-Rust-838da8?style=flat-square" alt="Tauri 2 + Rust">
  <img src="https://img.shields.io/badge/React-TypeScript-838da8?style=flat-square" alt="React + TypeScript">
  <img src="https://img.shields.io/badge/.NET%2010-Silent%20Pet-838da8?style=flat-square" alt=".NET 10 Silent Pet">
</p>

<p align="center">
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.2.0-rc.1/AskPane-1.2.0-rc.1-Windows-x64-setup.exe"><strong>Download Pre-release ↗</strong></a> &nbsp; · &nbsp;
  <a href="#quick-start">Quick Start</a> &nbsp; · &nbsp;
  <a href="#features">Features</a> &nbsp; · &nbsp;
  <a href="CHANGELOG.md">Changelog</a> &nbsp; · &nbsp;
  <a href="docs/CLOUD_WORKSPACE_PROTOCOL.md">Cloud Protocol</a> &nbsp; · &nbsp;
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/issues">Issues</a> &nbsp; · &nbsp;
  <a href="README.md">简体中文</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/askpane/v1.2/main-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/images/askpane/v1.2/chat-en.png">
    <img src="docs/images/askpane/v1.2/chat-en.png" alt="AskPane 1.2.0-rc.1 native Windows 11 200% DPI workspace" width="100%">
  </picture>
  <br><sub>Windows 11 200% DPI native interface (synthetic demo conversation): adapts to GitHub light/dark theme; switch work modes, multi-provider models, and 4-level thinking effort directly from the composer.</sub>
</p>

AskPane is a native Windows desktop AI assistant built with **Tauri 2, Rust, React, a Python AI sidecar, and a silent .NET 10 companion**. While coding, reading papers, or writing documents, a single global shortcut brings AskPane alongside your current task for streaming Q&A, screenshot OCR verification, offline voice dictation, and controlled file inspection.

In `v1.2.0-rc.1`, AskPane ships full backend support for **multi-provider streaming models**, **bounded cross-chat local memory**, four persistent workspace modules (**Projects, Plugins, Schedules, and Extensions with stdio MCP**), a **Local Computer approval agent**, and a **BYO Cloud Computer HTTPS sandbox protocol**. Every credential is encrypted per provider/endpoint via Windows DPAPI, and every local mutating action requires explicit diff inspection and human approval.

<a id="features"></a>

## Features

| Area | What AskPane 1.2.0-rc.1 Does |
| --- | --- |
| **Multi-Provider Models** | DeepSeek, OpenAI, Anthropic, Google Gemini, and custom public HTTPS endpoints with per-provider DPAPI slots and 4-level thinking effort |
| **Unified Chat & Memory** | Natural Chat mode plus local cross-chat memory with zero extra LLM write calls, top-6 relevance recall, and a hard `≤ 800 B` injection budget |
| **Four Workspace Modules** | Projects (scoped folders + custom instructions), Plugins (4 built-in tools + declarative JSON), Schedules (Tokio scheduler + circuit breaker), Extensions (stdio MCP + scoped local tools) |
| **Local Computer Agent** | Up to 8-step tool loop: read-only steps run automatically; file writes (with unified diff), deletions, allowlisted commands, and external MCP writes require explicit human approval |
| **Cloud Computer Sandbox** | Open BYO HTTPS protocol v1 with a zero-dependency self-hosted reference server, endpoint-bound DPAPI token, live SSE logs, and artifact download |
| **Native Desktop Craft** | Global shortcuts, local screenshot OCR verification, offline SenseVoice dictation, silent `.NET 10` desktop pet (15 original `.nwp` packs), live Chinese/English switching, and 200% HiDPI polish |

<table>
  <tr>
    <td width="50%" valign="top"><strong>🧠 Multi-Provider Streaming · New</strong><br>DeepSeek, OpenAI, Anthropic, Google Gemini, and custom public HTTPS endpoints with independent Windows DPAPI slots; Google keys are sent exclusively via <code>x-goog-api-key</code> headers.</td>
    <td width="50%" valign="top"><strong>🎛️ 4-Level Thinking Effort · New</strong><br>Off / Low / Medium / High synced between composer and Settings; DeepSeek maps to enabled/disabled while OpenAI, Anthropic, and Google apply the chosen effort level.</td>
  </tr>
  <tr>
    <td valign="top"><strong>💾 Low-Token Local Memory</strong><br>Save preferences explicitly via “Remember: …” or message actions into local <code>memory-v1.json</code> with zero extra LLM calls; recalls up to 6 entries capped at <code>≤ 800 B</code> (~300–400 tokens) and blocks suspected secrets.</td>
    <td valign="top"><strong>📁 Projects &amp; Instructions · New</strong><br>Bind local folders via Windows native folder picker (blocking system dirs, UNC paths, and symlinks) and inject project instructions (≤ 1,500 B) alongside memory into project chats.</td>
  </tr>
  <tr>
    <td valign="top"><strong>🧩 Built-In Plugins · New</strong><br>SSRF-hardened Web Page Reader, Local Code Review, CSV/XLSX Table Cleaning, and deterministic BibTeX/APA/GB Citation Formatting, plus declarative JSON template import (no executable scripts).</td>
    <td valign="top"><strong>⏰ Schedules &amp; Cost Guard · New</strong><br>Tokio scheduler inside the Rust host with clean shutdown and zero leftover processes; defaults to zero-cost Local Reminders while AI Scheduled Tasks enforce explicit billing consent, 90s timeout, and a 3-failure circuit breaker.</td>
  </tr>
  <tr>
    <td valign="top"><strong>🔌 Extensions &amp; stdio MCP · New</strong><br>Live native readiness for OCR, offline voice, and silent pet; standard JSON-RPC 2.0 over stdio MCP client (Windows Job Object isolated), scoped filesystem tools, read-only Git tools, and <code>tool-audit-v1.json</code> logs.</td>
    <td valign="top"><strong>🛡️ Local Computer Agent · New</strong><br>Read-only inspection steps run smoothly in collapsible cards; file writes (showing exact target path + unified diff), deletions, allowlisted commands (30s timeout), and MCP write tools block until you click Approve.</td>
  </tr>
  <tr>
    <td valign="top"><strong>☁️ Cloud Computer BYO · New</strong><br>No fake free hosted cloud — ships the open <a href="docs/CLOUD_WORKSPACE_PROTOCOL.md">Cloud Workspace HTTPS Protocol v1</a> and a zero-dependency <a href="tools/cloud-workspace-server">reference server</a> with DPAPI tokens, live SSE logs, cancel, and artifact downloads.</td>
    <td valign="top"><strong>📸 Screenshot OCR &amp; Offline Voice</strong><br>Verify locally extracted OCR text before sending (image upload requires separate confirmation); optional SenseVoice offline transcription and transparent attachment parsing previews.</td>
  </tr>
  <tr>
    <td valign="top"><strong>🐸 Silent .NET 10 Desktop Pet</strong><br>Owner-authorized original <code>.NET 10</code> companion with 15 verified <code>.nwp</code> animation packs, right-click quick prompts, and speech-bubble sync — strictly 0 audio files in public builds.</td>
    <td valign="top"><strong>🎨 Adaptive Icons &amp; Bilingual UI</strong><br>10-size light <code>app.ico</code> (16–256 px) with runtime light/dark window &amp; tray icon switching; live Simplified Chinese / English toggle with 12 English settings categories verified clip-free at 200% DPI.</td>
  </tr>
</table>

## See It in Action

### Multi-Provider Models & 4-Level Thinking Effort

Manage each provider's API key and connection test independently under **Settings → AI Models**, then switch configured models and thinking effort live from the composer bar. Clicking an unconfigured provider guides you straight to its Settings tab without overwriting active credentials.

<p align="center">
  <img src="docs/images/askpane/v1.2/settings-providers.png" alt="Settings → AI Models with DeepSeek, OpenAI, Anthropic, Google, and Compatible tabs" width="100%">
  <br><sub>Windows 11 200% DPI native screen (Chinese UI shown): independent per-provider DPAPI slots, curated official model presets, and 4-level thinking effort.</sub>
</p>

<table>
  <tr>
    <td width="50%" valign="top"><strong>Grouped Model Switcher</strong><br>Configured providers display ready badges for instant switching across DeepSeek, OpenAI, Anthropic, Google Gemini, and compatible HTTPS endpoints.<br><img src="docs/images/askpane/v1.2/model-picker.png" alt="Composer grouped multi-provider model picker" width="100%"></td>
    <td width="50%" valign="top"><strong>4-Level Thinking Selector</strong><br>Off, Low, Medium, and High stay synchronized with Settings as <code>thinking_effort</code> and map directly to each provider's wire format.<br><img src="docs/images/askpane/v1.2/thinking-effort.png" alt="Composer 4-level thinking effort menu" width="100%"></td>
  </tr>
</table>

### Unified Chat & Low-Token Cross-Chat Memory

Say “Remember: …” in chat or click save on any message to persist durable preferences in local `memory-v1.json` (up to 50 entries, 120 chars each) with zero extra model calls. Relevant memories (up to 6 entries, hard-capped at `≤ 800 UTF-8 bytes`) are injected only when enabled; suspected secrets are blocked automatically.

<p align="center">
  <img src="docs/assets/promo/feature-memory.png" alt="Concept poster: Chat A → Local Memory (≤ 800 B) → Chat B" width="100%">
  <br><sub>Concept illustration (not a live screenshot): explicit save, master switch, and bounded relevance recall.</sub>
</p>

<table>
  <tr>
    <td width="50%" valign="top"><strong>Local Memory Management (200% DPI Native)</strong><br>Search, filter, pin, edit, delete, or toggle cross-chat injection at any time.<br><img src="docs/images/askpane/rc4/memory-settings.png" alt="Memory settings native screen" width="100%"></td>
    <td width="50%" valign="top"><strong>Unified Workspace Architecture (Concept Poster)</strong><br>Work modes, grouped models, thinking control, and four sidebar modules in one flow.<br><img src="docs/assets/promo/feature-workspace.png" alt="Concept poster for unified composer and workspace modules" width="100%"></td>
  </tr>
</table>

### Four Workspace Modules: Projects, Plugins, Schedules & Extensions

All four sidebar modules now run on persistent local backends with explicit security boundaries.

<table>
  <tr>
    <td width="50%" valign="top"><strong>Projects</strong><br>Persist project descriptions, native authorized folders, and custom instructions (≤ 1,500 B), and start scoped project chats.<br><img src="docs/images/askpane/v1.2/projects.png" alt="Projects module at 200% DPI" width="100%"></td>
    <td width="50%" valign="top"><strong>Plugins</strong><br>Built-in SSRF-safe Web Page Reader, Code Review, Table Cleaning, and Citation Formatter plus declarative JSON templates.<br><img src="docs/images/askpane/v1.2/plugins.png" alt="Plugins module at 200% DPI" width="100%"></td>
  </tr>
  <tr>
    <td valign="top"><strong>Schedules</strong><br>Periodic local reminders (zero API cost) or explicitly authorized AI jobs with instant test runs and 50-entry run history.<br><img src="docs/images/askpane/v1.2/schedules.png" alt="Schedules module at 200% DPI" width="100%"></td>
    <td valign="top"><strong>Extensions &amp; stdio MCP</strong><br>Live native readiness, scoped filesystem &amp; read-only Git tools, allowlisted directories, and standard stdio MCP servers.<br><img src="docs/images/askpane/v1.2/extensions.png" alt="Extensions and MCP module at 200% DPI" width="100%"></td>
  </tr>
</table>

### Local Computer: Inspect the Diff Before Any Write

Switch the composer to **Local Computer** to enable an up to 8-step structured tool loop within allowlisted or project folders. Read-only listing, search, and Git status run smoothly in collapsible step cards, while **every file write (with unified diff), deletion, allowlisted command, or external MCP write** blocks until you click **Approve** and logs to `tool-audit-v1.json`.

<p align="center">
  <img src="docs/images/askpane/v1.2/local-approval.png" alt="Local Computer mode showing completed read-only step and blocking diff approval card before fs_write_file" width="100%">
  <br><sub>Windows 11 200% DPI native screen: after read-only <code>fs_list_dir</code> succeeds, <code>fs_write_file</code> blocks with an exact path and unified diff awaiting human approval.</sub>
</p>

### Cloud Computer: Transparent BYO Remote Sandbox Protocol

AskPane does not bundle or fake free hosted cloud execution. Instead, it documents the open [AskPane Cloud Workspace HTTPS Protocol v1](docs/CLOUD_WORKSPACE_PROTOCOL.md) and ships a zero-dependency Python reference server in [`tools/cloud-workspace-server/`](tools/cloud-workspace-server/). Deploy it on your own Docker/Linux host behind public HTTPS, configure an endpoint-bound DPAPI token under **Settings → Cloud Computer**, and stream live SSE execution logs directly in chat.

<p align="center">
  <img src="docs/images/askpane/v1.2/settings-cloud.png" alt="Settings → Cloud Computer with endpoint configuration, DPAPI token, and health check" width="100%">
  <br><sub>Windows 11 200% DPI native screen: BYO sandbox configuration and health check (captured during isolated loopback acceptance; production enforces public HTTPS, pinned IPv4, and no redirects).</sub>
</p>

### Native Bilingual UI, Adaptive Icons & Silent .NET 10 Pet

Switch between **System**, **简体中文**, and **English** under **Settings → General** with zero restart. All 12 English settings categories render without clipping at 200% DPI. Static icons ship as a 10-size light rounded-square `app.ico` (`16–256 px`), while runtime window and tray icons adapt live to light/dark themes. The bundled silent `.NET 10` companion includes 15 owner-authorized `.nwp` animation packs and strictly zero audio files.

<table>
  <tr>
    <td width="50%" valign="top"><strong>English Workspace (200% DPI Synthetic Demo)</strong><br>Full English sidebar, plugin chips, model selector, and thinking effort bar.<br><img src="docs/images/askpane/v1.2/chat-en.png" alt="AskPane English 200% DPI workspace" width="100%"></td>
    <td width="50%" valign="top"><strong>English Settings (12 Categories Clip-Free)</strong><br>Instant language switching and native Windows window policies.<br><img src="docs/images/askpane/v1.2/settings-en.png" alt="AskPane English 200% DPI settings" width="100%"></td>
  </tr>
  <tr>
    <td valign="top"><strong>Static 10-Size ICO &amp; Live Light/Dark Icons</strong><br>Pixel-verified across executable, installer, uninstaller, taskbar, and system tray.<br><img src="docs/images/askpane/rc4/icon-comparison.png" alt="Static and live adaptive icon comparison" width="100%"></td>
    <td valign="top"><strong>Dual Themes &amp; HiDPI Craft (Concept Poster)</strong><br>Designed for crisp 200% DPI rendering in both light and dark Windows themes.<br><img src="docs/assets/promo/feature-ui-craft.png" alt="Concept poster for dual themes, bilingual UI, and 200% HiDPI" width="100%"></td>
  </tr>
</table>

<a id="quick-start"></a>

## Quick Start

**1. Download and verify**: Get the pre-release assets from [v1.2.0-rc.1 Pre-release](https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.2.0-rc.1) (the latest stable release remains [`v1.0.0`](https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.0.0)).

| File | Size | Description |
| --- | ---: | --- |
| [`AskPane-1.2.0-rc.1-Windows-x64-setup.exe`](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.2.0-rc.1/AskPane-1.2.0-rc.1-Windows-x64-setup.exe) | 219.67 MiB | Unsigned Windows x64 NSIS installer (includes silent `.NET 10` pet & 15 `.nwp` packs) |
| [`SHA256SUMS.txt`](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.2.0-rc.1/SHA256SUMS.txt) | — | SHA-256 checksums for all release assets |
| [`AskPane-1.2.0-rc.1-THIRD-PARTY-LICENSES.zip`](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.2.0-rc.1/AskPane-1.2.0-rc.1-THIRD-PARTY-LICENSES.zip) | — | Third-party notices, Microsoft `.NET` terms, and open-source licenses |

Verify the installer hash in PowerShell:

```powershell
Get-FileHash .\AskPane-1.2.0-rc.1-Windows-x64-setup.exe -Algorithm SHA256
# Expected: 55d5e0924e441f4874b86e278a977aa68856294a40dee9a25f5ff7f9a0601ed1
```

**2. Install or upgrade in place**: Exit any previous version from the system tray and back up important data before installing. Clean installs and in-place upgrades from `1.1.0-rc.1`–`1.1.0-rc.4` preserve existing settings, history, and DPAPI keys. Requires Microsoft Edge WebView2 and the Visual C++ x64 runtime.

**3. Configure a provider key**: Open **Settings → AI Models** and save your own API key for DeepSeek, OpenAI, Anthropic, Google Gemini, or a compatible public HTTPS endpoint. Local screenshot OCR and offline voice transcription do not require an API key.

**4. Start asking**: Press your global shortcut (configurable under **Settings → Shortcuts**) to summon AskPane anywhere. Use <kbd>Enter</kbd> to send and <kbd>Shift</kbd> + <kbd>Enter</kbd> for a newline.

> ⚠️ **Unsigned pre-release notice**: This candidate build is not Authenticode-signed and may trigger Windows SmartScreen. Only run downloads from this repository after verifying `SHA-256`, and never disable Windows security protections.

## FAQ

<details>
  <summary><strong>Which AI providers are supported, and how are API fees handled?</strong></summary>

AskPane does not bundle free hosted inference. Bring your own API key for any supported provider — requests connect directly from your machine under each provider's own billing and privacy terms:

- **DeepSeek**: `deepseek-flash`, `deepseek-v4-pro`
- **OpenAI**: `gpt-6.3-astra`, `gpt-6.2-sol`, `gpt-6-luna`
- **Anthropic**: `claude-fable-5-2`, `claude-opus-5-6`, `claude-sonnet-5-6`, `claude-haiku-5-5`
- **Google Gemini**: `gemini-4-carbon`, `gemini-4-neon`, `gemini-4-hydrogen` (key sent strictly via `x-goog-api-key` header, never in URL queries)
- **Custom Compatible**: OpenAI Chat Completions-compatible public HTTPS endpoints (TLS verified, pinned public IPv4, redirects blocked)

Connection tests send a short probe request and may incur minimal provider charges.

</details>

<details>
  <summary><strong>How do Local Computer and Cloud Computer protect my machine?</strong></summary>

- **Local Computer**: Scoped filesystem tools only access bound project directories or explicitly allowlisted directories (blocking system directories, AppData core paths, UNC paths, symlinks, and `.env`/secret files); Git integration is strictly read-only (`status`, `diff`, `log`, `branch`). Every file write (with unified diff preview), deletion, allowlisted command (30s timeout + Windows Job Object), and external MCP write blocks until you explicitly approve it and records an entry in `tool-audit-v1.json`.
- **Cloud Computer**: AskPane does **not** include a free hosted cloud server. Self-host the zero-dependency reference server ([`tools/cloud-workspace-server/server.py`](tools/cloud-workspace-server/server.py)) on your own isolated Docker/Linux host behind public HTTPS per [CLOUD_WORKSPACE_PROTOCOL.md](docs/CLOUD_WORKSPACE_PROTOCOL.md).

</details>

<details>
  <summary><strong>Does cross-chat memory spend extra tokens or capture secrets?</strong></summary>

- **Zero extra LLM write calls**: Entries are saved only when you explicitly invoke “Remember: …”, confirm saving a message, or add one in **Settings → Memory** (stored locally in `memory-v1.json`, up to 50 entries × 120 chars). Full attachments and OCR dumps are never auto-saved.
- **Hard budget & secret guard**: Suspected API keys, tokens, and passwords are blocked on both frontend and backend. When enabled, up to 6 relevant snippets capped at `≤ 800 UTF-8 bytes` (~300–400 tokens) accompany your prompt; disabling memory injects `0` bytes. See [Privacy and Data](docs/ASKPANE_PRIVACY.md).

</details>

<details>
  <summary><strong>Why is the desktop pet silent, and where are voice weights &amp; the browser add-on?</strong></summary>

- **Silent `.NET 10` pet**: Includes 15 owner-authorized original `.nwp` animation packs confirmed on 2026-12-22; three unverified legacy audio files are excluded from both public source and installers (0 audio files).
- **Offline voice weights**: SenseVoiceSmall weights are not bundled due to size and upstream licensing; download or import them on demand under **Settings → Voice** with pinned SHA-256 verification.
- **Optional web browser component**: Remains outside the main installer.

</details>

<details>
  <summary><strong>Where are settings, chat history, memory, and credentials stored?</strong></summary>

| Data | Location | Notes |
| --- | --- | --- |
| Appearance, memory, workspaces &amp; audit logs | `%LOCALAPPDATA%\NaiwaModern\` | `appearance-v1.json`, `memory-v1.json`, `projects-v1.json`, `plugins-v1.json`, `schedules-v1.json`, `mcp-servers-v1.json`, `tool-audit-v1.json`, and optional unencrypted SQLite chat history |
| Provider keys &amp; cloud tokens | `%APPDATA%\AIQuizOverlay\` | Compatible directory; each key/token is bound to its provider/endpoint and protected via Windows DPAPI |
| Offline voice model (optional) | `%APPDATA%\AIQuizOverlay\models\sensevoice-small-int8` | Downloaded/imported on demand with fixed revision &amp; SHA-256 verification |

Exit AskPane from the system tray before upgrading or uninstalling; clear keys, memory, and history inside the app first if you want a clean removal.

</details>

<details>
  <summary><strong>Verification summary &amp; known boundaries for v1.2.0-rc.1</strong></summary>

| Check | Result |
| --- | --- |
| TypeScript (`tsc --noEmit`) / ESLint | 0 errors, 0 warnings |
| Frontend Vitest suite | **74 / 74** passed (20 test files) |
| Windows Python sidecar &amp; cloud reference server | **62 / 62** passed |
| Windows AMD64 Rust (`fmt` / `clippy -D warnings` / tests) | **64 / 64** passed (including live `.NET 10` silent pet named-pipe tests) |
| Pet distribution audit (`test_pet_distribution.py`) | **2 / 2** passed (15 `.nwp`, 0 audio files) |
| Isolated install &amp; upgrade paths | Clean install, `1.1.0-rc.4 → 1.2.0-rc.1`, and `1.1.0-rc.1 → 1.2.0-rc.1` all passed (377 matching payload files) |
| Windows 11 ARM64 (x64 emulation) 200% DPI loopback E2E | Flow A &amp; Flow B **PASS**; `0` leftover managed processes after exit |

**Unverified / known limitations**: Physical AMD64 hardware, non-200% or mixed-DPI multi-monitor setups, live paid third-party cloud APIs, external third-party stdio MCP binaries, public HTTPS Docker cloud host deployment, live hardware microphones, and Windows Authenticode signing were not tested in this isolated release candidate pass. Always review OCR output before sending.

</details>

<details>
  <summary><strong>Source layout &amp; local development checks</strong></summary>

The modern desktop app lives under `naiwa/` (kept for compatibility), and the self-hosted cloud reference server lives under `tools/cloud-workspace-server/`:

- Frontend (React + TypeScript + Vite): [`naiwa/desktop/naiwa/src/`](naiwa/desktop/naiwa/src)
- Desktop host (Tauri 2 + Rust): [`naiwa/desktop/naiwa/src-tauri/`](naiwa/desktop/naiwa/src-tauri)
- Python AI sidecar &amp; adapters: [`naiwa/app/src/ai_quiz_overlay/services/`](naiwa/app/src/ai_quiz_overlay/services)
- Silent `.NET 10` desktop companion: [`naiwa/desktop/pet/`](naiwa/desktop/pet)
- Cloud Workspace reference server &amp; spec: [`tools/cloud-workspace-server/`](tools/cloud-workspace-server) · [`docs/CLOUD_WORKSPACE_PROTOCOL.md`](docs/CLOUD_WORKSPACE_PROTOCOL.md)

```bash
# Frontend checks & unit tests
cd naiwa/desktop/naiwa
npm ci
npm run check
npm run lint
npm test

# Python sidecar & cloud server tests
cd ../../app
pytest

# Windows AMD64 Rust host checks & tests
cd ../desktop/naiwa/src-tauri
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test --target x86_64-pc-windows-msvc
```

See [naiwa/README.md](naiwa/README.md) for full Windows x64 build instructions.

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
  <sub><a href="LICENSE">MIT License</a> · <a href="THIRD_PARTY_NOTICES.md">Third-Party Notices</a> · <a href="docs/ASKPANE_PRIVACY.md">Privacy &amp; Data</a> · <a href="docs/PROGRESS.md">Progress</a> · <a href="CHANGELOG.md">Changelog</a> · <a href="README.md">简体中文</a></sub>
</p>

AskPane source code is licensed under the [MIT License](LICENSE). Bundled runtimes, open-source dependencies, and owner-authorized brand/pet artwork are governed by their respective notices ([THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [NOTICE.md](naiwa/desktop/naiwa/distribution/NOTICE.md)). AskPane is not affiliated with DeepSeek, OpenAI, Anthropic, Google, or Microsoft and grants no rights in third-party trademarks or services.
