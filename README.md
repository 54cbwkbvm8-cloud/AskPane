<div align="center">
  <img src="docs/assets/promo/hero-banner.png" alt="AskPane · Windows 桌面 AI 工作台" width="100%">
  <h1>AskPane</h1>
  <p><strong>随时提问，专注不断。</strong><br>原生 Windows 桌面 AI 工作台 · 轻量可控 · 高分屏精细打磨</p>
  <p>
    <a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.1.0-rc.4"><img src="https://img.shields.io/badge/release-v1.1.0--rc.4%20Pre--release-7387ff?style=flat-square" alt="release v1.1.0-rc.4 Pre-release"></a>
    <a href="#quick-start"><img src="https://img.shields.io/badge/platform-Windows%20x64-838da8?style=flat-square" alt="platform Windows x64"></a>
    <a href="#quality"><img src="https://img.shields.io/badge/Tests-168%2F168-5d9b8c?style=flat-square" alt="Tests 168/168"></a>
    <a href="#memory"><img src="https://img.shields.io/badge/Memory-%E2%89%A4%20800%20B-7387ff?style=flat-square" alt="Memory ≤ 800 B"></a>
    <a href="#interface"><img src="https://img.shields.io/badge/language-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87%20%2F%20English-838da8?style=flat-square" alt="language 简体中文 / English"></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-838da8?style=flat-square" alt="license MIT"></a>
  </p>
  <p>
    <a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.1.0-rc.4"><strong>下载最新版 ↗</strong></a> &nbsp;·&nbsp;
    <a href="#quick-start">快速上手</a> &nbsp;·&nbsp;
    <a href="#features">核心特性</a> &nbsp;·&nbsp;
    <a href="#interface">界面预览</a> &nbsp;·&nbsp;
    <a href="#memory">记忆原理</a> &nbsp;·&nbsp;
    <a href="CHANGELOG.md">更新日志</a> &nbsp;·&nbsp;
    <a href="README_EN.md">English</a>
  </p>
</div>


<a id="interface"></a>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/askpane/rc4/main-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/images/askpane/rc4/main-light.png">
    <img src="docs/images/askpane/rc4/main-light.png" alt="AskPane 主界面实拍" width="100%">
  </picture><br>
  <sub>跟随 GitHub 的浅／深色主题偏好展示实机界面 · Windows 11 ARM64（x64 仿真）· 200% DPI</sub>
</p>


按下全局快捷键，AskPane 就出现在读文档、写代码和浏览资料的工作流旁。截图识别、文件预览、流式回答与本地记忆，都在一个可控的窗口里。

<a id="features"></a>

## 核心特性

### 01 · 一栏掌控，高效工作流

<p align="center">
  <img src="docs/assets/promo/feature-workspace.png" alt="模式切换 · 模型分组 · 思考调节" width="100%"><br>
  <sub>概念海报 · 工作模式、模型分组与四档思考</sub>
</p>


把原本分散的选项集中在输入栏。工作模式、模型目录与四档思考随手切换，思考设置以 `thinking_effort` 持久化；项目、插件、定时和扩展入口各自独立。

<table>
  <tr>
    <td width="33%" valign="top" align="center"><strong>工作模式</strong><br><a href="docs/images/askpane/rc4/work-modes.png"><img src="docs/images/askpane/rc4/work-modes.png" alt="工作模式实机菜单" width="100%"></a><br><sub>统一聊天；电脑模式为预览</sub></td>
    <td width="33%" valign="top" align="center"><strong>模型分组</strong><br><a href="docs/images/askpane/rc4/model-groups.png"><img src="docs/images/askpane/rc4/model-groups.png" alt="模型分组实机菜单" width="100%"></a><br><sub>当前服务与预览目录明确分隔</sub></td>
    <td width="33%" valign="top" align="center"><strong>四档思考</strong><br><a href="docs/images/askpane/rc4/thinking-effort.png"><img src="docs/images/askpane/rc4/thinking-effort.png" alt="四档思考实机菜单" width="100%"></a><br><sub>关 / 低 / 中 / 高，设置落盘</sub></td>
  </tr>
</table>


> 其他厂商的模型目录为隔离预览；实际请求仍使用当前配置的 DeepSeek 或兼容 HTTPS 服务，未接入的模型不会被调用。

<a id="memory"></a>

### 02 · 跨对话本地记忆，轻量可控

<p align="center">
  <img src="docs/assets/promo/feature-memory.png" alt="对话 A → 本机记忆 → 对话 B" width="100%"><br>
  <sub>概念海报 · 显式保存、独立开关、相关性召回</sub>
</p>


一句「记住：…」即可发起显式保存，也可在消息操作栏确认保存或到记忆设置页管理。记忆保存在本机 `memory-v1.json`，最多 50 条，每条最多 120 字符；疑似密钥会被拦截，不自动保存附件全文或 OCR 原文。

<table>
  <tr>
    <td width="33%" align="center"><h3>≤ 800 B</h3><sub>单次注入硬上限（UTF-8）</sub></td>
    <td width="33%" align="center"><h3>85 B</h3><sub>受控跨对话实测</sub></td>
    <td width="33%" align="center"><h3>0 B</h3><sub>关闭开关后注入</sub></td>
  </tr>
</table>


<table>
  <tr>
    <td width="50%" valign="top" align="center"><strong>本地记忆设置</strong><br><a href="docs/images/askpane/rc4/memory-settings.png"><img src="docs/images/askpane/rc4/memory-settings.png" alt="本地记忆设置实机图" width="100%"></a><br><sub>增删改、置顶、搜索与总开关</sub></td>
    <td width="50%" valign="top" align="center"><strong>跨对话召回</strong><br><a href="docs/images/askpane/rc4/memory-cross-session.png"><img src="docs/images/askpane/rc4/memory-cross-session.png" alt="跨对话记忆测试实机图" width="100%"></a><br><sub>受控本机回环验收，不是付费云端回答</sub></td>
  </tr>
</table>


启用后只将相关记忆（最多 6 条）加入你主动发送的请求；没有额外 AI 写入调用。关闭后注入为零。在线请求会将这部分内容发送到已配置的服务，详见 [隐私说明](docs/ASKPANE_PRIVACY.md)。

### 03 · 双主题，双语原生

<p align="center">
  <img src="docs/assets/promo/feature-ui-craft.png" alt="双主题 · 双语原生 · 200% HiDPI" width="100%"><br>
  <sub>概念海报 · 系统主题、语言切换与自适应图标</sub>
</p>


跟随系统、简体中文与 English 即时切换，无需重启。Windows 11 的 200% DPI 实机中，11 个英文设置分类零截断，默认新会话标题无中文残留。窗口和托盘图标随主题变化，静态浅色图标包含 16–256 px 十个尺寸。

<table>
  <tr>
    <td width="50%" valign="top" align="center"><strong>English 设置 · 200% DPI</strong><br><a href="docs/images/askpane/rc4/language-en.png"><img src="docs/images/askpane/rc4/language-en.png" alt="英文设置零截断" width="100%"></a><br><sub>实时语言切换，11 个分类实测</sub></td>
    <td width="50%" valign="top" align="center"><strong>静态 / 运行态图标</strong><br><a href="docs/images/askpane/rc4/icon-comparison.png"><img src="docs/images/askpane/rc4/icon-comparison.png" alt="十尺寸及浅深图标实提对照" width="100%"></a><br><sub>安装、卸载与运行态像素核验</sub></td>
  </tr>
</table>


## 桌面工作台 · 能力边界

| 能力 | 状态 | 范围 |
|:--|:--|:--|
| 快捷键、截图 OCR、会话与文件预览 | ✅ 已有实机记录 | 早期 RC 已验；本机识别，发送前确认 |
| 模式、模型目录、四档思考、本机记忆 | ✅ RC.4 实机验收 | 记忆硬上限 800 B；实际服务配置不被预览覆盖 |
| 双主题、双语、200% DPI 图标 | ✅ RC.4 实机验收 | 11 个英文设置分类通过 |
| 多厂商模型、本地／云端电脑选项、四个工作区页面 | 🧪 前端预览隔离 | 仅展示与安全回退聊天，不执行命令或连接其他后端 |
| 多服务商真实切换、电脑执行引擎、模块持久化 | 🗺️ 后续规划 | 当前尚未接入 |
| 可选本地语音、静音 .NET 10 桌宠 | 次要规格 | 语音模型另行导入；15 个 NWP、0 音频，真实麦克风本轮未验证 |

<a id="quick-start"></a>

## 快速上手

| 平台 | 安装包 | 体积 |
|:--|:--|--:|
| Windows · x64 | [AskPane-1.1.0-rc.4-Windows-x64-setup.exe](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.1.0-rc.4/AskPane-1.1.0-rc.4-Windows-x64-setup.exe) | 219.11 MiB |

1. **下载与核验**：从发行页下载，校验 SHA-256。
2. **安装与配置**：退出旧版，备份重要数据后安装；需 WebView2 和 VC++ x64 运行库。在设置 → AI 模型保存服务和密钥，测试连接可能计费。
3. **开始提问**：使用全局快捷键唤出窗口，按 <kbd>Enter</kbd> 发送、<kbd>Shift</kbd> + <kbd>Enter</kbd> 换行；在设置中查看和调整快捷键。截图 OCR 先校对再提问。

<details>
<summary><strong>SHA-256 校验与原地升级</strong></summary>

安装包：229,749,519 B（219.11 MiB）。下载 [SHA256SUMS.txt](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.1.0-rc.4/SHA256SUMS.txt).

在 PowerShell 执行：

```powershell
Get-FileHash .\AskPane-1.1.0-rc.4-Windows-x64-setup.exe -Algorithm SHA256
```

`de34629baefc8786327d180171ee74e1e712fb92898f1783cfa350e495f23f68`

全新安装及 RC.1 / RC.2 / RC.3 → RC.4 原地升级四条路径隔离验收均通过，377 项载荷清单一致。升级前请先退出程序并备份重要数据。

</details>

> ⚠️ **未签名测试版。** Windows SmartScreen 可能提示未知发布者。仅从官方仓库下载、核对哈希后，在理解风险且组织策略允许时自行选择运行；不要关闭系统防护。

<details>
<summary><strong>展开完整实机画廊 · 其余模块</strong></summary>

<table>
  <tr>
    <td width="50%" valign="top" align="center"><strong>项目（预览）</strong><br><a href="docs/images/askpane/rc4/projects-preview.png"><img src="docs/images/askpane/rc4/projects-preview.png" alt="项目模块" width="100%"></a><br><sub>前端展示</sub></td>
    <td width="50%" valign="top" align="center"><strong>插件（预览）</strong><br><a href="docs/images/askpane/rc4/plugins-preview.png"><img src="docs/images/askpane/rc4/plugins-preview.png" alt="插件模块" width="100%"></a><br><sub>前端展示</sub></td>
  </tr>
</table>
<table>
  <tr>
    <td width="50%" valign="top" align="center"><strong>定时（预览）</strong><br><a href="docs/images/askpane/rc4/schedules-preview.png"><img src="docs/images/askpane/rc4/schedules-preview.png" alt="定时模块" width="100%"></a><br><sub>不执行实际任务</sub></td>
    <td width="50%" valign="top" align="center"><strong>扩展（预览）</strong><br><a href="docs/images/askpane/rc4/extensions-preview.png"><img src="docs/images/askpane/rc4/extensions-preview.png" alt="扩展模块" width="100%"></a><br><sub>后端未接入</sub></td>
  </tr>
</table>
<p align="center">
  <img src="docs/images/askpane/rc4/chat-en.png" alt="English 主界面" width="100%"><br>
  <sub>English · 工作台主界面</sub>
</p>

</details>

<a id="quality"></a>

<details>
<summary><strong>验收与限制 · 168/168 测试</strong></summary>

| 验收项目 | 结果 |
|:--|:--|
| Vitest | 67/67 |
| Python 后端 | 49/49 |
| Windows AMD64 Rust | 50/50 |
| 桌宠分发单测 | 2/2 |
| TypeScript / ESLint | 0 错误 / 0 警告 |
| Windows 11 ARM64（x64 仿真）200% DPI | UI 与跨对话记忆回环 PASS |

168 = 67 + 49 + 50 + 2，为 RC.4 本地验收记录，不是本次文档更新重新测试。物理 AMD64、非 200%／多屏混合 DPI、真实麦克风、真实付费云端 API 与 Authenticode 签名尚未验收或配置。OCR 仍可能漏字。

</details>

<details>
<summary><strong>本地数据与隐私</strong></summary>

历史默认关闭，启用后 SQLite 正文未加密。Windows DPAPI 保护当前账户的保存密钥。确认共享的问题、附件、相关上下文与启用后的记忆会随在线请求发送到配置的服务。请勿在公开反馈中提交私人数据。

[完整隐私说明](docs/ASKPANE_PRIVACY.md)

</details>

<details>
<summary><strong>开源与致谢</strong></summary>

源码采用 MIT，品牌、素材与第三方依赖各有适用条款。保留原作者及 Tauri、Rust、React、Python、.NET 等项目的许可声明。

[MIT](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md)

</details>

<p align="center"><a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases">发行记录</a> · <a href="CHANGELOG.md">更新日志</a> · <a href="docs/PROGRESS.md">开发进度</a> · <a href="https://github.com/54cbwkbvm8-cloud/AskPane/issues">反馈问题</a> · <a href="README_EN.md">English</a></p>
