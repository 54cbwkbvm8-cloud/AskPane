<p align="center">
  <img src="docs/images/askpane/hero.webp" alt="AskPane — AI Assistant for Windows" width="100%">
</p>
<h1 align="center"><img src="docs/images/askpane/app-256.png" width="36" alt=""> AskPane</h1>
<p align="center">
  <strong>随时提问，专注不断。</strong><br>
  按下快捷键，把问题带到眼前。看文档、读代码、解题时，不必来回切换窗口。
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
<p align="center"><a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.1.0-rc.1/AskPane-1.1.0-rc.1-Windows-x64-setup.exe"><b>下载 Windows 候选版 ↗</b></a> &nbsp;·&nbsp; <a href="#start"><b>快速上手</b></a> &nbsp;·&nbsp; <a href="#features"><b>功能一览</b></a> &nbsp;·&nbsp; <a href="CHANGELOG.md"><b>更新日志</b></a> &nbsp;·&nbsp; <a href="https://github.com/54cbwkbvm8-cloud/AskPane/issues"><b>反馈问题</b></a> &nbsp;·&nbsp; <a href="README_EN.md"><b>English</b></a></p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/askpane/dark.png">
    <img src="docs/images/askpane/chat.png" width="94%" alt="AskPane 中的二分查找示例对话">
  </picture><br>
  <sub>Windows 11 原生界面，系统缩放 200%。图中为从本机历史恢复的示例对话。</sub>
</p>

读到一段不懂的内容，按 **Ctrl + Alt + A** 框选，校对识别出的文字，再问一句“这里为什么要这样写？” 你可以把 AskPane 置顶在资料旁，边读边追问。

**关于这个版本** · 原「奶蛙的荣光」现更名为 AskPane。当前为未签名的 Windows x64 候选版。在线问答需要自己的 API Key，服务商可能收费。公开包不含桌宠角色、音效或桌宠程序，桌宠互动不可用。

<a id="features"></a>

## 功能一览

| 想做什么 | 在 AskPane 里 |
|:--|:--|
| **⌨️ 随手提问** | 切换助手与搜题模式。自定义组合键，冲突时可换键重试。 |
| **✂️ 截图提问** | 截取选区或当前屏幕。本地 OCR 结果可以修改，发送图片需要单独确认和适配的模型。 |
| **📎 阅读文件** | 在本机提取文档或代码，查看截断和跳过的部分，确认后再发送。 |
| **🎙️ 本地听写** | 下载或导入 SenseVoice 模型后，在电脑上把语音转成可编辑的文字。 |
| **💬 连续对话** | 停止生成、编辑问题或重新生成。按需开启本机历史，搜索和整理会话。 |
| **⚙️ 配置服务** | 使用 DeepSeek 或兼容的 HTTPS 文本服务。按模型能力设置深度思考。 |

<table>
<tr>
<td width="50%" valign="top"><b>📌 放在手边</b><br><br>置顶、紧凑模式和透明度控制，让窗口留在最顺手的位置。</td>
<td width="50%" valign="top"><b>◐ 读得舒服</b><br><br>切换浅色、深色或跟随系统。调整字号、头像和背景。</td>
</tr>
</table>

<img src="docs/images/askpane/floating-pane.webp" width="100%" alt="Stay in flow. Ask anywhere.">

上图为品牌宣传海报。

<a id="gallery"></a>

## 看看它能做什么

以下为 Windows 11 ARM64 虚拟机运行 x64 应用的窗口实拍。OCR 示例使用合成屏幕和本地验收服务，发送前请校对符号和公式。

<table>
<tr>
<td width="50%"><strong>首次启动</strong><br><br><a href="docs/images/askpane/welcome.png"><img src="docs/images/askpane/welcome.png" width="100%" alt="首次启动"></a></td>
<td width="50%"><strong>深色聊天</strong><br><br><a href="docs/images/askpane/dark.png"><img src="docs/images/askpane/dark.png" width="100%" alt="深色聊天"></a></td>
</tr>
<tr>
<td width="50%"><strong>截图与本机 OCR 校对</strong><br><br><a href="docs/images/askpane/ocr.png"><img src="docs/images/askpane/ocr.png" width="100%" alt="截图与本机 OCR 校对"></a></td>
<td width="50%"><strong>AI 服务与模型</strong><br><br><a href="docs/images/askpane/models.png"><img src="docs/images/askpane/models.png" width="100%" alt="AI 服务与模型"></a></td>
</tr>
<tr>
<td width="50%"><strong>本地听写设置</strong><br><br><a href="docs/images/askpane/voice.png"><img src="docs/images/askpane/voice.png" width="100%" alt="本地听写设置"></a></td>
<td width="50%"><strong>头像与个性化</strong><br><br><a href="docs/images/askpane/personal.png"><img src="docs/images/askpane/personal.png" width="100%" alt="头像与个性化"></a></td>
</tr>
<tr>
<td width="50%"><strong>字号与主题</strong><br><br><a href="docs/images/askpane/appearance.png"><img src="docs/images/askpane/appearance.png" width="100%" alt="字号与主题"></a></td>
<td width="50%"><strong>关于 AskPane</strong><br><br><a href="docs/images/askpane/about.png"><img src="docs/images/askpane/about.png" width="100%" alt="关于 AskPane"></a></td>
</tr>
</table>

[浅色海报](docs/images/askpane/light.webp) · [竖版海报](docs/images/askpane/portrait.webp)

<a id="start"></a>

## 快速上手

**[⬇ AskPane-1.1.0-rc.1-Windows-x64-setup.exe](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.1.0-rc.1/AskPane-1.1.0-rc.1-Windows-x64-setup.exe)** · [SHA256SUMS.txt](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.1.0-rc.1/SHA256SUMS.txt) · [Release](https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.1.0-rc.1)

1. 在 Windows x64 上核对下载文件的 SHA-256，安装并从开始菜单打开 **AskPane**。需要 WebView2 及 Microsoft VC++ x64 运行库。
2. 打开 **设置 → AI 模型**，选择服务、保存地址及模型，再为该地址设置 Key。连接测试会发送一条可能计费的请求。
3. 按 **Ctrl + Alt + Space** 唤出助手，或用 **Ctrl + Alt + Q** 进入搜题模式。按 **Ctrl + Alt + F10** 显示或隐藏窗口。
4. 按 **Ctrl + Alt + A** 框选或 **Ctrl + Alt + S** 截取当前屏幕，提取并校对文字。确认问题后按 Enter 发送，Shift + Enter 换行。

<a id="faq"></a>

## 常见问题

<details>
<summary><b>如何安装？打不开怎么办？</b></summary>

使用上方 RC 安装包，核对校验值。缺少组件请安装 [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) 或 [VC++ x64](https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist)。请保留系统安全防护。

</details>

<details>
<summary><b>在哪里配置 AI？</b></summary>

在「AI 模型」设置中输入模型名和凭据。更换服务地址后需单独配置该服务的密钥。请先核实第三方服务的收费和隐私条款。

</details>

<details>
<summary><b>如何换快捷键或解决冲突？</b></summary>

退出旧版助手，在「快捷键」中重新录入并保存。若组合键被占用，请换用空闲组合并检查实际注册状态。

</details>

<details>
<summary><b>OCR 离线吗？</b></summary>

使用 Windows 本地文字识别，需要相应的系统语言包。混排、公式和表格可能识别有误，请先校对。文字提问与发送原图是两个选项。

</details>

<details>
<summary><b>怎样使用语音？</b></summary>

在「语音」下载或导入匹配的模型文件，选择麦克风后开始录音。模型不随安装包分发。识别后可以修改文字。

</details>

<details>
<summary><b>聊天记录保存在哪里？</b></summary>

默认关闭。启用后可搜索、重命名、删除或清空。关闭保存会保留已有记录。数据库位于 %LOCALAPPDATA%\NaiwaModern，SQLite 正文未加密。

</details>

<details>
<summary><b>哪些数据会发送出去？</b></summary>

提交的问题、相关上下文与确认的附件内容会发往配置的服务。密钥由当前账户的 Windows DPAPI 保护，AI 设置位于 %APPDATA%\AIQuizOverlay。

</details>

<details>
<summary><b>如何从旧版升级？</b></summary>

先退出旧版，备份数据，再装入独立的 AskPane 目录。不要覆盖旧目录或同时运行两个版本。新版沿用兼容数据目录。原版 Qt 没有新版会话数据库，旧启动项需单独管理。

</details>

<details>
<summary><b>如何卸载？</b></summary>

从托盘退出，再打开 Windows 设置 → 应用 → 已安装的应用，卸载 AskPane。保留需要的数据，卸载前不要清空共享目录。

</details>

<details>
<summary><b>有哪些限制？</b></summary>

界面主要为简体中文。此 RC 未签名、无桌宠、未附带独立浏览器或语音模型。视觉输入取决于模型。在线推理需要联网。

</details>

<a id="links"></a>

## 更多信息

[更新日志](CHANGELOG.md) · [反馈问题](https://github.com/54cbwkbvm8-cloud/AskPane/issues) · [构建与贡献](naiwa/README.md) · [隐私说明](docs/ASKPANE_PRIVACY.md) · [第三方声明](THIRD_PARTY_NOTICES.md) · [源码许可](LICENSE)

反馈前请删去密钥、私人文件路径和聊天内容。MIT 适用于项目源码，品牌及第三方资源另有权利说明。

## Star History

<a href="https://star-history.com/#54cbwkbvm8-cloud/AskPane&amp;Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=54cbwkbvm8-cloud/AskPane&amp;type=Date&amp;theme=dark">
    <img src="https://api.star-history.com/svg?repos=54cbwkbvm8-cloud/AskPane&amp;type=Date" alt="AskPane Star History" width="100%">
  </picture>
</a>
