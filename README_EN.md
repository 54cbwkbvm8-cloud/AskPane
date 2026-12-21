<p align="center">
  <img src="docs/images/askpane/hero.webp" alt="AskPane — AI Assistant for Windows" width="100%">
</p>
<h1 align="center"><img src="docs/images/askpane/app-256.png" width="36" alt=""> AskPane</h1>
<p align="center">
  <strong>Ask without leaving your flow.</strong><br>
  Bring an AI assistant alongside your work with a keyboard shortcut. Ask about a document, a code snippet or a problem on screen.
</p>
<p align="center">
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.1.0-rc.1"><img alt="Windows x64" src="https://img.shields.io/badge/Windows-x64-1477cc?style=flat-square"></a>
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.1.0-rc.1"><img alt="Pre-release" src="https://img.shields.io/badge/RC-1.1.0--rc.1-303d55?style=flat-square"></a>
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/54cbwkbvm8-cloud/AskPane?style=flat-square"></a>
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/54cbwkbvm8-cloud/AskPane/total?style=flat-square"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/Code-MIT-329663?style=flat-square"></a>
  <a href="naiwa/desktop/naiwa/src-tauri"><img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-18232f?style=flat-square"></a>
  <a href="naiwa/desktop/naiwa/src-tauri/Cargo.toml"><img alt="Rust" src="https://img.shields.io/badge/Rust-2021-95442c?style=flat-square"></a>
  <a href="naiwa/desktop/naiwa/src"><img alt="React" src="https://img.shields.io/badge/React-UI-136e94?style=flat-square"></a>
</p>
<p align="center"><a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.1.0-rc.1/AskPane-1.1.0-rc.1-Windows-x64-setup.exe"><b>Download for Windows (RC) ↗</b></a> &nbsp;·&nbsp; <a href="#start"><b>Get started</b></a> &nbsp;·&nbsp; <a href="#features"><b>Features</b></a> &nbsp;·&nbsp; <a href="CHANGELOG.md"><b>Changelog</b></a> &nbsp;·&nbsp; <a href="https://github.com/54cbwkbvm8-cloud/AskPane/issues"><b>Report an issue</b></a> &nbsp;·&nbsp; <a href="README.md"><b>简体中文</b></a></p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/askpane/dark.png">
    <img src="docs/images/askpane/chat.png" width="94%" alt="Binary search explained in AskPane">
  </picture><br>
  <sub>AskPane on Windows 11 at 200% scaling. The example conversation was restored from a local test profile.</sub>
</p>

Press **Ctrl + Alt + A** to select a passage, correct the recognized text and ask “Why does this work?” Pin AskPane next to the source and keep reading as the answer streams in.

**About this build** · Formerly 奶蛙的荣光, AskPane is available as an unsigned Windows x64 release candidate. Online chat requires your own API key and may incur provider fees. This build excludes the pet program, artwork and sounds. Pet interactions are unavailable.

<a id="features"></a>

## Features

| Task | In AskPane |
|:--|:--|
| **⌨️ Ask anywhere** | Switch between assistant and study modes. Customize shortcuts and resolve conflicts in Settings. |
| **✂️ Ask about a screenshot** | Capture a region or the current screen. Edit local OCR text or explicitly send an image to a supported model. |
| **📎 Read documents** | Preview the extracted text, including omissions and truncation, before sharing it with the provider. |
| **🎙️ Dictate offline** | Download or import SenseVoice, then transcribe speech locally and edit the result before sending. |
| **💬 Follow up** | Stop a response, edit a prompt or regenerate an answer. Opt in to searchable local history. |
| **⚙️ Choose a service** | Use DeepSeek or a compatible HTTPS text endpoint. Thinking controls depend on the model. |

<table>
<tr>
<td width="50%" valign="top"><b>📌 Keep it nearby</b><br><br>Pin the window, adjust opacity or switch to compact mode.</td>
<td width="50%" valign="top"><b>◐ Make it yours</b><br><br>Choose light, dark or system colors. Adjust text size, avatars and background.</td>
</tr>
</table>

<img src="docs/images/askpane/floating-pane.webp" width="100%" alt="Stay in flow. Ask anywhere.">

The banner above is a promotional illustration.

<a id="gallery"></a>

## A closer look

Screens from a Windows 11 ARM64 VM running the x64 app. The OCR example uses a synthetic screen and a local test service. Review symbols and formulas before sending.

<table>
<tr>
<td width="50%"><strong>First launch</strong><br><br><a href="docs/images/askpane/welcome.png"><img src="docs/images/askpane/welcome.png" width="100%" alt="First launch"></a></td>
<td width="50%"><strong>Dark mode</strong><br><br><a href="docs/images/askpane/dark.png"><img src="docs/images/askpane/dark.png" width="100%" alt="Dark mode"></a></td>
</tr>
<tr>
<td width="50%"><strong>Review OCR text</strong><br><br><a href="docs/images/askpane/ocr.png"><img src="docs/images/askpane/ocr.png" width="100%" alt="Review OCR text"></a></td>
<td width="50%"><strong>AI services and models</strong><br><br><a href="docs/images/askpane/models.png"><img src="docs/images/askpane/models.png" width="100%" alt="AI services and models"></a></td>
</tr>
<tr>
<td width="50%"><strong>Local dictation</strong><br><br><a href="docs/images/askpane/voice.png"><img src="docs/images/askpane/voice.png" width="100%" alt="Local dictation"></a></td>
<td width="50%"><strong>Avatars and personalization</strong><br><br><a href="docs/images/askpane/personal.png"><img src="docs/images/askpane/personal.png" width="100%" alt="Avatars and personalization"></a></td>
</tr>
<tr>
<td width="50%"><strong>Typography and themes</strong><br><br><a href="docs/images/askpane/appearance.png"><img src="docs/images/askpane/appearance.png" width="100%" alt="Typography and themes"></a></td>
<td width="50%"><strong>About AskPane</strong><br><br><a href="docs/images/askpane/about.png"><img src="docs/images/askpane/about.png" width="100%" alt="About AskPane"></a></td>
</tr>
</table>

[Light poster](docs/images/askpane/light.webp) · [Portrait poster](docs/images/askpane/portrait.webp)

<a id="start"></a>

## Get started

**[⬇ AskPane-1.1.0-rc.1-Windows-x64-setup.exe](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.1.0-rc.1/AskPane-1.1.0-rc.1-Windows-x64-setup.exe)** · [SHA256SUMS.txt](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.1.0-rc.1/SHA256SUMS.txt) · [Release](https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.1.0-rc.1)

1. Verify the installer’s SHA-256 on Windows x64. Install and open **AskPane** from Start. WebView2 and the Microsoft VC++ x64 runtime are required.
2. Open **设置 → AI 模型** (Settings → AI model). Save your endpoint and model, then enter the key for that service. A connection test sends a potentially billable request.
3. Use **Ctrl + Alt + Space** for the assistant, **Ctrl + Alt + Q** for study mode or **Ctrl + Alt + F10** to toggle visibility.
4. Select a region with **Ctrl + Alt + A** or capture the current display with **Ctrl + Alt + S**. Extract and review the text. Press Enter to send or Shift + Enter for a new line.

<a id="faq"></a>

## FAQ

<details>
<summary><b>How do I install it or fix a startup error?</b></summary>

Use the RC installer above and verify its checksum. Check [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) and [VC++ x64](https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist). Keep Windows protections enabled.

</details>

<details>
<summary><b>How do I configure AI?</b></summary>

Enter the model ID and credentials under AI settings. Credentials are bound to the service. Check the new provider’s fees and privacy terms first.

</details>

<details>
<summary><b>How do I change conflicting shortcuts?</b></summary>

Quit the older assistant, then record and save a new combination under 快捷键. If another app owns it, pick a free combination and check the registration status.

</details>

<details>
<summary><b>Does OCR work offline?</b></summary>

Recognition runs locally using installed Windows OCR languages. Check mixed text, formulas and tables carefully. Sending extracted text and sharing an image are separate actions.

</details>

<details>
<summary><b>How do I use dictation?</b></summary>

Under 语音, download or import the matching model, select a microphone and record. Weights are not bundled. Edit the transcript before sending.

</details>

<details>
<summary><b>Where is my chat history?</b></summary>

History is off by default. Enable it to search, rename, delete or clear saved sessions. Turning it off leaves prior records intact. SQLite content under %LOCALAPPDATA%\NaiwaModern is not encrypted.

</details>

<details>
<summary><b>What leaves my PC?</b></summary>

Submitted prompts, conversation context and confirmed attachment content go to the configured provider. Windows DPAPI protects saved keys for the current account. AI settings use %APPDATA%\AIQuizOverlay.

</details>

<details>
<summary><b>How do I upgrade?</b></summary>

Exit the old version, back up your data and install to a separate AskPane folder. Do not overwrite the previous directory or run both versions together. Compatible profiles are reused. Legacy Qt has no modern history database. Manage old startup entries separately.

</details>

<details>
<summary><b>How do I uninstall?</b></summary>

Exit via the tray. In Windows Settings → Apps → Installed apps, uninstall AskPane. Keep any data you need and avoid clearing shared profiles.

</details>

<details>
<summary><b>What are the limitations?</b></summary>

The interface is primarily Simplified Chinese. This unsigned RC omits the pet, optional browser and speech weights. Image input is model-dependent. Online inference requires network access.

</details>

<a id="links"></a>

## Project links

[Changelog](CHANGELOG.md) · [Issues](https://github.com/54cbwkbvm8-cloud/AskPane/issues) · [Build & contribute](naiwa/README.md) · [Privacy](docs/ASKPANE_PRIVACY.md) · [Notices](THIRD_PARTY_NOTICES.md) · [Source license](LICENSE)

Remove keys, private paths and messages from issue reports. The MIT license covers project code. Branding and third-party materials have separate terms.

## Star History

<a href="https://star-history.com/#54cbwkbvm8-cloud/AskPane&amp;Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=54cbwkbvm8-cloud/AskPane&amp;type=Date&amp;theme=dark">
    <img src="https://api.star-history.com/svg?repos=54cbwkbvm8-cloud/AskPane&amp;type=Date" alt="AskPane Star History" width="100%">
  </picture>
</a>
