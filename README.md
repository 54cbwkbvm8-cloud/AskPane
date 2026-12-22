<h1 align="center"><img src="docs/images/askpane/app-256.png" width="40" alt=""> AskPane</h1>
<p align="center"><strong>随时提问，专注不断。</strong><br>Windows 桌面 AI 助手 · 在当前工作中直接提问、识别屏幕与管理对话。</p>
<p align="center">
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.1.0-rc.4">下载最新版 ↗</a> ·
  <a href="#quick-start">快速上手</a> · <a href="#features">功能一览</a> ·
  <a href="CHANGELOG.md">更新日志</a> · <a href="https://github.com/54cbwkbvm8-cloud/AskPane/issues">反馈问题</a> · <a href="README_EN.md">English</a>
</p>
<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/askpane/rc4/main-dark.png"><img src="docs/images/askpane/rc4/main-light.png" width="94%" alt="AskPane 浅色主界面、侧栏与三联选择器"></picture><br>
  <sub>Windows 11 ARM64（x64 应用仿真），200% DPI · RC.4 原生界面实拍。</sub>
</p>

> **v1.1.0-rc.4 测试版**：未签名；支持 Windows x64。多服务商切换、电脑执行及四个工作区模块的持久化后端仍为预览，不是已上线能力。

<a id="features"></a>
## 功能一览

- **⌨️ 桌面聊天与截图**：全局快捷键、可置顶窗口、截图 OCR 校对、附件只读预览、流式对话和可选本机历史。
- **◫ 三联选择器**：工作模式、按厂商分组的模型目录、关闭／低／中／高思考强度（`thinking_effort` 持久化）；实际请求仍由已配置的 DeepSeek 或兼容 HTTPS 服务处理。
- **▤ 四大导航模块**：项目、插件、定时、扩展的独立预览页面；切换时不残留聊天标题。
- **🌐 双语界面**：跟随系统、简体中文或 English，无需重启；实机验证 11 个英文设置分类无截断。
- **◈ 本机记忆**：显式记住、忘记、确认保存及统一管理；本地 `memory-v1.json` 最多 50 条、每条最多 120 字符，相关性召回最多 6 条且注入不超过 800 UTF-8 字节；测试实测 85 字节，关闭总开关后为 0 字节。
- **🐸 静音原创桌宠**：.NET 10 桌宠、15 个 NWP 动画包、0 音频文件；可启停、显隐及快捷提问，气泡与主窗同步。素材分发范围见第三方声明。
- **◐ 主题与图标**：运行态窗口、托盘及默认头像随浅／深主题切换；静态浅色图标共 10 尺寸（16–256 px）。
- **🎙️ 本地语音**：可选下载或导入 SenseVoice；识别文字可校对，模型权重不随安装包分发。

<p align="center"><img src="docs/images/askpane/rc4/main-dark.png" width="80%" alt="深色主界面"><br><sub>深色界面和主题自适应标识。</sub></p>

### 三联底栏

<table><tr>
<td width="33%"><b>工作模式</b><br><a href="docs/images/askpane/rc4/work-modes.png"><img src="docs/images/askpane/rc4/work-modes.png" width="100%" alt="工作模式"></a></td>
<td width="33%"><b>模型分组</b><br><a href="docs/images/askpane/rc4/model-groups.png"><img src="docs/images/askpane/rc4/model-groups.png" width="100%" alt="模型分组"></a></td>
<td width="33%"><b>思考强度</b><br><a href="docs/images/askpane/rc4/thinking-effort.png"><img src="docs/images/askpane/rc4/thinking-effort.png" width="100%" alt="思考强度"></a></td>
</tr></table>
<sub>点击截图可查看完整尺寸。模型清单中的非当前服务是隔离预览，不能据此认为已连接对应模型。</sub>

### 语言与记忆

<table><tr>
<td width="33%"><b>English 设置</b><br><a href="docs/images/askpane/rc4/language-en.png"><img src="docs/images/askpane/rc4/language-en.png" width="100%" alt="英文设置"></a></td>
<td width="33%"><b>记忆管理</b><br><a href="docs/images/askpane/rc4/memory-settings.png"><img src="docs/images/askpane/rc4/memory-settings.png" width="100%" alt="记忆设置"></a></td>
<td width="33%"><b>跨对话召回</b><br><a href="docs/images/askpane/rc4/memory-cross-session.png"><img src="docs/images/askpane/rc4/memory-cross-session.png" width="100%" alt="跨对话记忆验证"></a></td>
</tr></table>
<sub>跨对话截图为受控本机回环验收，不是付费云端模型回答。</sub>

<a id="quick-start"></a>
## 快速上手

| 平台 | 安装包 |
|:--|:--|
| Windows · x64 | [AskPane-1.1.0-rc.4-Windows-x64-setup.exe](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.1.0-rc.4/AskPane-1.1.0-rc.4-Windows-x64-setup.exe) · [SHA256SUMS.txt](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.1.0-rc.4/SHA256SUMS.txt) |

1. 下载并核对 SHA-256。从官方仓库发行页下载；未签名可能触发 SmartScreen。只有确认来源和校验值一致、了解风险且组织策略允许时，才自行选择「更多信息 → 仍要运行」，不要关闭系统防护。
2. 安装并启动 AskPane；需 WebView2 和 VC++ x64 运行库。退出旧版并备份本机数据后可原地升级，RC.1/RC.2/RC.3 → RC.4 已在隔离环境验证。
3. 在「设置 → AI 模型」填写自己的服务地址、模型和 Key，按需测试连接（可能计费）。使用设置中的全局快捷键唤出窗口或截图，校对后再发送；也可使用本机 OCR／语音。

## 其他说明

<details>
<summary><b>本地数据与隐私</b></summary>

历史默认关闭；启用后 SQLite 正文未加密。密钥通过当前 Windows 账户 DPAPI 保存，不记录密钥。记忆保存在本机，显式保存并拦截疑似凭据，不自动写入附件或 OCR 大段内容。启用时相关记忆会随系统提示发送至当前配置的服务，关闭后注入为零。在线问题与确认的附件内容会发送给服务商。参见 [隐私说明](docs/ASKPANE_PRIVACY.md)。

</details>
<details>
<summary><b>当前预览模块边界与已知限制</b></summary>

非当前服务商模型仅为目录预览；本地／云端电脑选项只展示状态与说明，实际发送仍走聊天模式，不执行命令或连接远程主机。项目、插件、定时、扩展为前端预览，尚无持久化后端。物理 AMD64 硬件、非 200% 或多屏混合 DPI、真实麦克风、真实付费云端 API、Authenticode 签名尚未验收。OCR 可能漏字，请校对。

</details>
<details>
<summary><b>常见问题</b></summary>

- 无法启动：检查 [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) 和 [VC++ x64](https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist)；勿关闭安全保护。
- 无法发送：检查当前服务、模型和凭据；预览模型不会替换实际后端。
- 升级与卸载：退出托盘与桌宠后操作，先备份重要数据，按卸载提示选择是否保留。
- 语音：需自行下载或导入兼容模型，真实麦克风尚未在本轮复验。

</details>
<details>
<summary><b>开源协议与致谢</b></summary>

项目源码遵循 [MIT](LICENSE)；原创品牌、桌宠素材以及第三方依赖各有适用条款。保留原作者署名与第三方许可，详见 [第三方声明](THIRD_PARTY_NOTICES.md) 与 [公开发行声明](naiwa/desktop/naiwa/distribution/NOTICE.md)。感谢 Tauri、Rust、React、Python、.NET 及原始桌宠项目的贡献者。

</details>

[更新日志](CHANGELOG.md) · [开发进度](docs/PROGRESS.md) · [发行记录](https://github.com/54cbwkbvm8-cloud/AskPane/releases) · [反馈问题](https://github.com/54cbwkbvm8-cloud/AskPane/issues)
