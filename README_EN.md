<h1 align="center"><img src="docs/images/askpane/app-256.png" width="40" alt=""> AskPane</h1>
<p align="center"><strong>Ask without leaving your flow.</strong><br>A Windows desktop AI assistant for asking questions, reading the screen, and managing conversations alongside your work.</p>
<p align="center">
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.1.0-rc.4">Download latest ↗</a> ·
  <a href="#quick-start">Quick Start</a> · <a href="#features">Features</a> ·
  <a href="CHANGELOG.md">Changelog</a> · <a href="https://github.com/54cbwkbvm8-cloud/AskPane/issues">Report an issue</a> · <a href="README.md">简体中文</a>
</p>
<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/askpane/rc4/main-dark.png"><img src="docs/images/askpane/rc4/main-light.png" width="94%" alt="AskPane light mode, sidebar, and three selectors"></picture><br>
  <sub>RC.4 native UI on Windows 11 ARM64 (x64 emulation), at 200% DPI.</sub>
</p>

> **v1.1.0-rc.4 pre-release**: unsigned, for Windows x64. Multi-provider switching, computer execution, and persistent backends for the four workspace modules remain previews, not shipped capabilities.

<a id="features"></a>
## Features

- **⌨️ Desktop chat and screenshots**: global shortcuts, always-on-top window, editable screenshot OCR, read-only attachment preview, streaming chat, and optional local history.
- **◫ Three composer selectors**: work mode, provider-grouped model catalog, and off/low/medium/high thinking effort (persistent `thinking_effort`); requests still use the configured DeepSeek or compatible HTTPS service.
- **▤ Four navigation modules**: separate preview pages for Projects, Plugins, Schedules, and Extensions; chat titles disappear when switching modules.
- **🌐 Bilingual UI**: choose system, Simplified Chinese, or English without restarting; all 11 English settings categories fit in the verified UI.
- **◈ Local memory**: explicit remember, forget, confirmation, and management; local `memory-v1.json` stores up to 50 entries of 120 characters each. Recall is capped at six entries and 800 UTF-8 bytes per injection; the test measured 85 bytes, and zero when disabled.
- **🐸 Original silent desktop companion**: .NET 10, 15 NWP animation packs, and zero audio files; start, stop, toggle visibility, and ask via a bubble synchronized with the main window. See the third-party notice for distribution scope.
- **◐ Themes and icons**: live window, tray, and default avatar adapt to light/dark theme; ten static light icon sizes (16–256 px).
- **🎙️ Local dictation**: optionally download or import SenseVoice; review the transcription before sending. Model weights are not included.

<p align="center"><img src="docs/images/askpane/rc4/main-dark.png" width="80%" alt="Dark main window"><br><sub>Dark theme and adaptive branding.</sub></p>

### Composer selectors

<table><tr>
<td width="33%"><b>Work mode</b><br><a href="docs/images/askpane/rc4/work-modes.png"><img src="docs/images/askpane/rc4/work-modes.png" width="100%" alt="Work mode"></a></td>
<td width="33%"><b>Model groups</b><br><a href="docs/images/askpane/rc4/model-groups.png"><img src="docs/images/askpane/rc4/model-groups.png" width="100%" alt="Model groups"></a></td>
<td width="33%"><b>Thinking effort</b><br><a href="docs/images/askpane/rc4/thinking-effort.png"><img src="docs/images/askpane/rc4/thinking-effort.png" width="100%" alt="Thinking effort"></a></td>
</tr></table>
<sub>Open each image at full size. Models outside the current configured service are isolated previews, not live integrations.</sub>

### Language and memory

<table><tr>
<td width="33%"><b>English settings</b><br><a href="docs/images/askpane/rc4/language-en.png"><img src="docs/images/askpane/rc4/language-en.png" width="100%" alt="English settings"></a></td>
<td width="33%"><b>Memory management</b><br><a href="docs/images/askpane/rc4/memory-settings.png"><img src="docs/images/askpane/rc4/memory-settings.png" width="100%" alt="Memory settings"></a></td>
<td width="33%"><b>Cross-chat recall</b><br><a href="docs/images/askpane/rc4/memory-cross-session.png"><img src="docs/images/askpane/rc4/memory-cross-session.png" width="100%" alt="Cross-chat memory verification"></a></td>
</tr></table>
<sub>The cross-chat screenshot shows a controlled local loopback test, not a paid cloud-model response.</sub>

<a id="quick-start"></a>
## Quick Start

| Platform | Installer |
|:--|:--|
| Windows · x64 | [AskPane-1.1.0-rc.4-Windows-x64-setup.exe](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.1.0-rc.4/AskPane-1.1.0-rc.4-Windows-x64-setup.exe) · [SHA256SUMS.txt](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.1.0-rc.4/SHA256SUMS.txt) |

1. Download and verify SHA-256 from the official repository release. The unsigned installer may trigger SmartScreen. Only if you verify the source and hash, understand the risks, and your organization's policy allows it, choose More info → Run anyway; keep system protections enabled.
2. Install and launch AskPane. WebView2 and the VC++ x64 runtime are required. Exit the old version and back up local data before upgrading; in-place upgrades from RC.1/RC.2/RC.3 were verified in isolation.
3. Configure your own endpoint, model and key under Settings → AI Models. A connection test may incur charges. Use the global shortcuts shown in Settings, review OCR before sending, or use local OCR/dictation.

## More information

<details>
<summary><b>Local data and privacy</b></summary>

History is off by default; SQLite conversation text is not encrypted when enabled. Credentials use DPAPI for the current Windows account and are not logged. Memory is stored locally, saved explicitly, checks for suspected secrets, and does not automatically copy full attachments or OCR text. Relevant memory becomes part of the system prompt sent to your configured service when enabled; injection is zero when disabled. Online questions and approved attachment content go to the provider. See [Privacy](docs/ASKPANE_PRIVACY.md).

</details>
<details>
<summary><b>Preview boundaries and known limitations</b></summary>

Models outside the configured provider are catalog previews. Local/cloud computer options display preview information and send requests through chat; no commands or remote connections are executed. Projects, Plugins, Schedules, and Extensions are frontend previews without persistent backends. Physical AMD64 hardware, scaling other than 200%, mixed multi-monitor DPI, real microphones, paid cloud APIs, and Authenticode signing remain unverified or unavailable. Review OCR for omissions.

</details>
<details>
<summary><b>FAQ</b></summary>

- Startup: check [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) and [VC++ x64](https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist). Keep protections enabled.
- Sending: verify the configured service, model and credentials. Preview models do not replace the active backend.
- Upgrade/uninstall: exit the tray and companion first, back up important data, and choose whether to retain data when prompted.
- Dictation: download or import a compatible model. Real microphone hardware was not retested in this round.

</details>
<details>
<summary><b>License and credits</b></summary>

Project source is [MIT](LICENSE); branding, original companion artwork, and third-party dependencies have their own applicable terms. Retain attribution and notices; see [Third-party notices](THIRD_PARTY_NOTICES.md) and [public distribution notice](naiwa/desktop/naiwa/distribution/NOTICE.md). Thanks to contributors to Tauri, Rust, React, Python, .NET and the original companion project.

</details>

[Changelog](CHANGELOG.md) · [Development progress](docs/PROGRESS.md) · [Releases](https://github.com/54cbwkbvm8-cloud/AskPane/releases) · [Issues](https://github.com/54cbwkbvm8-cloud/AskPane/issues)
