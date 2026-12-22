<div align="center">
  <img src="docs/assets/promo/hero-banner.png" alt="AskPane · Windows desktop AI workspace" width="100%">
  <h1>AskPane</h1>
  <p><strong>Ask without leaving your flow.</strong><br>A native Windows AI workspace · Lightweight, controllable, crafted for HiDPI</p>
  <p>
    <a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.1.0-rc.4"><img src="https://img.shields.io/badge/release-v1.1.0--rc.4%20Pre--release-7387ff?style=flat-square" alt="release v1.1.0-rc.4 Pre-release"></a>
    <a href="#quick-start"><img src="https://img.shields.io/badge/platform-Windows%20x64-838da8?style=flat-square" alt="platform Windows x64"></a>
    <a href="#quality"><img src="https://img.shields.io/badge/Tests-168%2F168-5d9b8c?style=flat-square" alt="Tests 168/168"></a>
    <a href="#memory"><img src="https://img.shields.io/badge/Memory-%E2%89%A4%20800%20B-7387ff?style=flat-square" alt="Memory ≤ 800 B"></a>
    <a href="#interface"><img src="https://img.shields.io/badge/language-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87%20%2F%20English-838da8?style=flat-square" alt="language 简体中文 / English"></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-838da8?style=flat-square" alt="license MIT"></a>
  </p>
  <p>
    <a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.1.0-rc.4"><strong>Download ↗</strong></a> &nbsp;·&nbsp;
    <a href="#quick-start">Quick Start</a> &nbsp;·&nbsp;
    <a href="#features">Core Features</a> &nbsp;·&nbsp;
    <a href="#interface">Interface</a> &nbsp;·&nbsp;
    <a href="#memory">How Memory Works</a> &nbsp;·&nbsp;
    <a href="CHANGELOG.md">Changelog</a> &nbsp;·&nbsp;
    <a href="README.md">简体中文</a>
  </p>
</div>


<a id="interface"></a>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/askpane/rc4/main-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/images/askpane/rc4/main-light.png">
    <img src="docs/images/askpane/rc4/main-light.png" alt="AskPane native main window" width="100%">
  </picture><br>
  <sub>Native interface follows the light/dark theme preference · Windows 11 ARM64 (x64 emulation) · 200% DPI</sub>
</p>


A global shortcut brings AskPane alongside your documents, code, and research. Screenshot recognition, file preview, streaming answers, and local memory stay in one controllable window.

<a id="features"></a>

## Core Features

### 01 · Unified Control Bar

<p align="center">
  <img src="docs/assets/promo/feature-workspace.png" alt="Work mode · Model groups · Thinking control" width="100%"><br>
  <sub>Concept illustration · Work mode, model groups and 4-level thinking</sub>
</p>


Switch work mode, model groups and four thinking levels from the composer. Thinking preferences persist as `thinking_effort`; Projects, Plugins, Schedules and Extensions have separate navigation.

<table>
  <tr>
    <td width="33%" valign="top" align="center"><strong>Work Mode</strong><br><a href="docs/images/askpane/rc4/work-modes.png"><img src="docs/images/askpane/rc4/work-modes.png" alt="Native work-mode menu" width="100%"></a><br><sub>Unified chat; computer modes are previews</sub></td>
    <td width="33%" valign="top" align="center"><strong>Model Groups</strong><br><a href="docs/images/askpane/rc4/model-groups.png"><img src="docs/images/askpane/rc4/model-groups.png" alt="Native model groups" width="100%"></a><br><sub>Configured service and previews are separated</sub></td>
    <td width="33%" valign="top" align="center"><strong>4-Level Thinking</strong><br><a href="docs/images/askpane/rc4/thinking-effort.png"><img src="docs/images/askpane/rc4/thinking-effort.png" alt="Native thinking control" width="100%"></a><br><sub>Off / Low / Medium / High, persisted</sub></td>
  </tr>
</table>


> Other providers are isolated catalog previews. Requests still use the configured DeepSeek or compatible HTTPS service; unconnected models are not called.

<a id="memory"></a>

### 02 · Local Memory Across Chats

<p align="center">
  <img src="docs/assets/promo/feature-memory.png" alt="Chat A → local memory → Chat B" width="100%"><br>
  <sub>Concept illustration · Explicit save, independent switch, relevance-based recall</sub>
</p>


Use “Remember: …” to explicitly save a memory, confirm it from a message, or manage it in Settings. Local `memory-v1.json` holds up to 50 entries of 120 characters each; suspected secrets are blocked, and full attachments or OCR text are never automatically saved.

<table>
  <tr>
    <td width="33%" align="center"><h3>≤ 800 B</h3><sub>Hard injection budget (UTF-8)</sub></td>
    <td width="33%" align="center"><h3>85 B</h3><sub>Measured in loopback test</sub></td>
    <td width="33%" align="center"><h3>0 B</h3><sub>Injection when disabled</sub></td>
  </tr>
</table>


<table>
  <tr>
    <td width="50%" valign="top" align="center"><strong>Memory Settings</strong><br><a href="docs/images/askpane/rc4/memory-settings.png"><img src="docs/images/askpane/rc4/memory-settings.png" alt="Local memory settings" width="100%"></a><br><sub>Search, edit, pin, switch</sub></td>
    <td width="50%" valign="top" align="center"><strong>Cross-chat Recall</strong><br><a href="docs/images/askpane/rc4/memory-cross-session.png"><img src="docs/images/askpane/rc4/memory-cross-session.png" alt="Cross-chat memory test" width="100%"></a><br><sub>Controlled loopback test, not a paid cloud response</sub></td>
  </tr>
</table>


When enabled, up to six relevant memories accompany the request you actively send. Saving does not make an extra AI call; disabling gives zero injection. Online requests send this context to your configured service. See [Privacy](docs/ASKPANE_PRIVACY.md).

### 03 · Dual Themes, Native Bilingual UI

<p align="center">
  <img src="docs/assets/promo/feature-ui-craft.png" alt="Dual themes · Bilingual UI · 200% HiDPI" width="100%"><br>
  <sub>Concept illustration · System theme, language switching, adaptive icons</sub>
</p>


Switch between System, Simplified Chinese and English instantly without restarting. On Windows 11 at 200% DPI, all 11 English settings categories fit without clipping and new-chat titles have no leftover Chinese defaults. Window and tray icons adapt to theme; the static light icon has ten sizes from 16 to 256 px.

<table>
  <tr>
    <td width="50%" valign="top" align="center"><strong>English Settings · 200% DPI</strong><br><a href="docs/images/askpane/rc4/language-en.png"><img src="docs/images/askpane/rc4/language-en.png" alt="English settings without clipping" width="100%"></a><br><sub>Live switching, 11 settings categories verified</sub></td>
    <td width="50%" valign="top" align="center"><strong>Static / Live Icons</strong><br><a href="docs/images/askpane/rc4/icon-comparison.png"><img src="docs/images/askpane/rc4/icon-comparison.png" alt="Ten sizes and light/dark icon comparisons" width="100%"></a><br><sub>Installer, uninstaller and live pixel checks</sub></td>
  </tr>
</table>


## Desktop Workspace · Capability Boundaries

| Capability | Status | Scope |
|:--|:--|:--|
| Shortcuts, screenshot OCR, chats and file preview | ✅ Existing native evidence | Previously verified RC; local recognition and confirmation before sharing |
| Work mode, model catalog, thinking control, local memory | ✅ RC.4 native acceptance | Hard memory budget of 800 B; previews never overwrite service settings |
| Dual themes, bilingual UI, 200% DPI icons | ✅ RC.4 native acceptance | 11 English settings categories verified |
| Other providers, local/cloud computer options, four workspace pages | 🧪 Isolated frontend previews | Display and safe chat fallback only; no commands or unconnected backends |
| Live provider switching, computer execution, persistent workspace backends | 🗺️ Planned | Not integrated |
| Optional local dictation, silent .NET 10 companion | Secondary specifications | Import voice model separately; 15 NWP, zero audio; real microphone unverified |

<a id="quick-start"></a>

## Quick Start

| Platform | Installer | Size |
|:--|:--|--:|
| Windows · x64 | [AskPane-1.1.0-rc.4-Windows-x64-setup.exe](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.1.0-rc.4/AskPane-1.1.0-rc.4-Windows-x64-setup.exe) | 219.11 MiB |

1. **Download and verify**: Get the installer from Releases and check SHA-256.
2. **Install and configure**: Exit the previous build, back up important data, and install with WebView2 and the VC++ x64 runtime. Save service credentials in Settings → AI Models; connection tests may cost money.
3. **Start asking**: Bring up the workspace using its global shortcut. Press <kbd>Enter</kbd> to send or <kbd>Shift</kbd> + <kbd>Enter</kbd> for a newline. Review shortcuts in Settings and OCR before sending.

<details>
<summary><strong>SHA-256 verification and in-place upgrades</strong></summary>

Installer: 229,749,519 B (219.11 MiB). Download [SHA256SUMS.txt](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.1.0-rc.4/SHA256SUMS.txt).

In PowerShell:

```powershell
Get-FileHash .\AskPane-1.1.0-rc.4-Windows-x64-setup.exe -Algorithm SHA256
```

`de34629baefc8786327d180171ee74e1e712fb92898f1783cfa350e495f23f68`

Clean install and in-place upgrades from RC.1 / RC.2 / RC.3 passed in isolation, with matching 377-file payload manifests. Exit the app and back up important data before upgrading.

</details>

> ⚠️ **Unsigned pre-release.** Windows SmartScreen may show an unknown publisher warning. Only run a verified download from this repository if you understand the risk and your organization permits it; do not disable system protections.

<details>
<summary><strong>Expand full native gallery · More screens</strong></summary>

<table>
  <tr>
    <td width="50%" valign="top" align="center"><strong>Projects (Preview)</strong><br><a href="docs/images/askpane/rc4/projects-preview.png"><img src="docs/images/askpane/rc4/projects-preview.png" alt="Projects preview" width="100%"></a><br><sub>Frontend preview</sub></td>
    <td width="50%" valign="top" align="center"><strong>Plugins (Preview)</strong><br><a href="docs/images/askpane/rc4/plugins-preview.png"><img src="docs/images/askpane/rc4/plugins-preview.png" alt="Plugins preview" width="100%"></a><br><sub>Frontend preview</sub></td>
  </tr>
</table>
<table>
  <tr>
    <td width="50%" valign="top" align="center"><strong>Schedules (Preview)</strong><br><a href="docs/images/askpane/rc4/schedules-preview.png"><img src="docs/images/askpane/rc4/schedules-preview.png" alt="Schedules preview" width="100%"></a><br><sub>Does not execute jobs</sub></td>
    <td width="50%" valign="top" align="center"><strong>Extensions (Preview)</strong><br><a href="docs/images/askpane/rc4/extensions-preview.png"><img src="docs/images/askpane/rc4/extensions-preview.png" alt="Extensions preview" width="100%"></a><br><sub>Backend not integrated</sub></td>
  </tr>
</table>
<p align="center">
  <img src="docs/images/askpane/rc4/chat-en.png" alt="English main window" width="100%"><br>
  <sub>English · main workspace</sub>
</p>

</details>

<a id="quality"></a>

<details>
<summary><strong>Acceptance and limitations · 168/168 tests</strong></summary>

| Acceptance | Result |
|:--|:--|
| Vitest | 67/67 |
| Python backend | 49/49 |
| Windows AMD64 Rust | 50/50 |
| Companion distribution tests | 2/2 |
| TypeScript / ESLint | 0 errors / 0 warnings |
| Windows 11 ARM64 (x64 emulation), 200% DPI | UI and cross-chat memory loopback PASS |

168 = 67 + 49 + 50 + 2, from RC.4 local acceptance records, not retested for this documentation update. Physical AMD64 hardware, non-200% / mixed-monitor DPI, real microphones, paid cloud APIs, and Authenticode signing remain unverified or unavailable. OCR can omit text.

</details>

<details>
<summary><strong>Local data and privacy</strong></summary>

History is off by default; SQLite conversation text is not encrypted when enabled. Windows DPAPI protects saved credentials for the current account. Questions, approved attachments, relevant context and enabled memories accompany online requests to the configured service. Do not post private information in issues.

[Full privacy details](docs/ASKPANE_PRIVACY.md)

</details>

<details>
<summary><strong>License and credits</strong></summary>

Source is MIT; branding, artwork, and third-party dependencies have separate applicable terms. Retain the original attribution and notices for Tauri, Rust, React, Python, .NET and other projects.

[MIT](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)

</details>

<p align="center"><a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases">Releases</a> · <a href="CHANGELOG.md">Changelog</a> · <a href="docs/PROGRESS.md">Development progress</a> · <a href="https://github.com/54cbwkbvm8-cloud/AskPane/issues">Issues</a> · <a href="README.md">简体中文</a></p>
