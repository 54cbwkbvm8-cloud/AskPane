<p align="center">
  <img src="docs/images/askpane/hero.webp" alt="AskPane — Windows 原生桌面 AI 助手" width="100%">
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/askpane/app-256.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/images/askpane/askpane-light.png">
    <img src="docs/images/askpane/askpane-light.png" alt="AskPane Logo" width="56">
  </picture>
</p>

<p align="center">
  <strong>随时提问，专注不断。</strong><br>
  面向 Windows 的原生桌面 AI 助手：多厂商多模型、Claude &amp; Codex 兼容插件与技能生态、四档权限受控代理与整窗透明高分屏打磨。<br>
  一按全局快捷键唤出，写代码、读论文与整理文档时零打断协作。
</p>

<p align="center">
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.2.0-rc.2"><img src="https://img.shields.io/badge/RC-1.2.0--rc.2-7387ff?style=flat-square" alt="RC 1.2.0-rc.2"></a>
  <a href="#快速上手"><img src="https://img.shields.io/badge/platform-Windows%20x64-838da8?style=flat-square" alt="Windows x64"></a>
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/stargazers"><img src="https://img.shields.io/github/stars/54cbwkbvm8-cloud/AskPane?style=flat-square&amp;color=e8b86d" alt="GitHub Stars"></a>
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases"><img src="https://img.shields.io/github/downloads/54cbwkbvm8-cloud/AskPane/total?style=flat-square&amp;color=5d9b8c" alt="GitHub Downloads"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-838da8?style=flat-square" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/Tauri%202-Rust-838da8?style=flat-square" alt="Tauri 2 + Rust">
  <img src="https://img.shields.io/badge/React-TypeScript-838da8?style=flat-square" alt="React + TypeScript">
  <img src="https://img.shields.io/badge/.NET%2010-Silent%20Pet-838da8?style=flat-square" alt=".NET 10 Silent Pet">
</p>

<p align="center">
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.2.0-rc.2/AskPane-1.2.0-rc.2-Windows-x64-setup.exe"><strong>下载测试版 ↗</strong></a> &nbsp; · &nbsp;
  <a href="#快速上手">快速上手</a> &nbsp; · &nbsp;
  <a href="#核心特性">核心特性</a> &nbsp; · &nbsp;
  <a href="CHANGELOG.md">更新日志</a> &nbsp; · &nbsp;
  <a href="docs/AUTH_SERVER_README.md">认证服务</a> &nbsp; · &nbsp;
  <a href="docs/CLOUD_WORKSPACE_PROTOCOL.md">云端协议</a> &nbsp; · &nbsp;
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/issues">反馈问题</a> &nbsp; · &nbsp;
  <a href="README_EN.md">English</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/askpane/v1.2-rc2/main-en-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/images/askpane/v1.2-rc2/main-zh-light.png">
    <img src="docs/images/askpane/v1.2-rc2/main-zh-light.png" alt="AskPane 1.2.0-rc.2 Windows 11 200% DPI 原生主界面" width="100%">
  </picture>
  <br><sub>Windows 11 200% 缩放原生界面（合成示例对话）：跟随 GitHub 浅／深色主题切换展示，侧栏多级项目树、无常驻插件栏、消息操作栏严格对齐与底栏三联选择器。</sub>
</p>

AskPane 是基于 **Tauri 2 + Rust + React + Python 侧车 + .NET 10** 构建的 Windows 原生桌面 AI 助手。它在轻量可控的前提下，将多厂商流式大模型、本机低 Token 记忆、截图 OCR 校对、离线语音与受控本地/云端代理整合进同一套 200% HiDPI 精细打磨的原生窗口中。

在 `v1.2.0-rc.2` 中，AskPane 围绕日常体验与开放生态完成了四批次系统升级：**冷启动仿 iOS 手写动画、账号/API 双模式登录（附零外部依赖本地 SQLite 认证服务）与 2 步轻引导**；**兼容 Claude & Codex 的插件 / 技能（`SKILL.md`）/ GitHub 插件市场 / MCP 导入审核与输入框 `@` 按需唤起**；**参考 Claude / Codex 的工作模式 4 档二级权限控制**；以及**20%–100% 整窗统一透明、侧栏多级项目树、消息操作栏同列对齐与零 Token 智能欢迎页**。

<a id="核心特性"></a>

## 核心特性

| 维度 | AskPane 1.2.0-rc.2 能力 |
| --- | --- |
| **启动、登录与轻引导** | 圆角 Logo + 仿 iOS 手写启动动画；账号登录（内置零依赖 SQLite 认证服务，支持切公网 HTTPS）与 API 登录双模式；2 步个性化设定与交互式表格教程 |
| **多厂商多模型与思考** | DeepSeek、OpenAI、Anthropic、Google Gemini 与自定义公网 HTTPS 兼容服务；各厂商独立 Windows DPAPI 加密 Key 槽与四档思考强度实时切换 |
| **Claude / Codex 兼容生态** | `插件 \| 技能（Skills）\| 插件市场` 三栏管理；支持 `SKILL.md`、Claude `.claude-plugin` / `.mcp.json`、Codex `config.toml` 导入审核与 GitHub 市场；输入框 `@` 按需唤起 |
| **四档权限受控代理** | 本地电脑 / 云端电脑支持 `仅规划只读`、`每次询问（默认）`、`自动编辑`、`完全允许` 四档二级权限；全档位强制保留白名单防穿越、`.env` 黑名单、Job Object 与审计 |
| **低 Token 跨对话记忆** | 显式「记住：…」或消息一键存入本机 `memory-v1.json`，零额外 AI 写入调用；按相关性召回 Top-6 且严格封顶 `≤ 800 B`，自动拦截疑似密钥 |
| **整窗透明与原生打磨** | `20%–100%` 整窗统一透明、侧栏多级项目树、消息操作栏 `25px/13px` 严格对齐、截图 OCR 校对、离线 SenseVoice 语音、`.NET 10` 静音桌宠与中英文实时切换 |

<table>
  <tr>
    <td width="50%" valign="top"><strong>✨ 手写启动与 2 步轻引导 · 新增</strong><br>冷启动弹性浮现 Logo 并流畅描边书写 <code>AskPane</code>（支持跳过与减少动画）；首次登录 2 步完成职位/语气/深度定制与零 API 交互式表格动效教学。</td>
    <td width="50%" valign="top"><strong>🔐 账号 / API 双模式登录 · 新增</strong><br>账号登录内置零依赖 SQLite 认证服务（左下忘记密码 / 右下注册，加盐 <code>scrypt</code>，DPAPI 令牌，支持切公网 HTTPS）；API 登录填昵称即可进入。</td>
  </tr>
  <tr>
    <td valign="top"><strong>🧩 Claude / Codex 技能与市场 · 新增</strong><br>三栏统一管理内置/自定义插件、标准 <code>skills/&lt;slug&gt;/SKILL.md</code> 与 GitHub 市场；兼容导入 Claude / Codex 插件与 MCP 配置，绝不静默执行外部脚本。</td>
    <td valign="top"><strong>@ 输入框按需唤起 · 新增</strong><br>移除常驻插件栏，输入框键入 <code>@</code> 向上唤起已启用插件、市场包与自定义技能，以可移除芯片按需注入当轮提示词，未唤起消耗 0 额外 Token。</td>
  </tr>
  <tr>
    <td valign="top"><strong>🛡️ 工作模式四档权限控制 · 新增</strong><br>底栏工作模式支持 <code>仅规划/只读</code>、<code>每次询问</code>、<code>自动编辑</code>、<code>完全允许</code> 二级权限；高风险模式需显式弹窗确认，底层白名单与审计硬护栏不可绕过。</td>
    <td valign="top"><strong>🪟 整窗统一透明与项目树 · 升级</strong><br><code>20%–100%</code> 整窗根层均匀透出桌面无白块割裂；侧栏支持多级项目文件夹展开/收起与文件夹内直接新建对话，设置按钮移至底部用户行最右侧。</td>
  </tr>
  <tr>
    <td valign="top"><strong>👋 智能欢迎页与消息对齐 · 升级</strong><br>随本地时段与昵称亲切问候，结合画像、记忆与 48 条双语词库纯本机零 Token 不重复推荐；消息操作栏统一 <code>25px/13px</code> 基线且与 <code>"A"</code> 严格同列对齐。</td>
    <td valign="top"><strong>🧠 五大厂商与四档思考</strong><br>DeepSeek、OpenAI、Anthropic、Google Gemini（仅走 <code>x-goog-api-key</code> 请求头）与自定义公网 HTTPS 服务；各厂商独立 DPAPI 槽，关/低/中/高思考实时同步。</td>
  </tr>
  <tr>
    <td valign="top"><strong>💾 低 Token 跨对话记忆</strong><br>零额外大模型调用写入本机 <code>memory-v1.json</code>（上限 50 条），新对话按相关性召回 Top-6 且严格封顶 <code>≤ 800 B</code>（约 300–400 tokens），关闭开关即归零。</td>
    <td valign="top"><strong>⏰ 定时调度与外部 MCP 审核</strong><br>Rust 宿主 Tokio 调度器默认 0 费本地提醒（AI 任务须显式计费授权与 3 次失败熔断）；外部导入 Claude/Codex MCP 强制进入 <code>待审核</code> 状态并挂入 Job Object。</td>
  </tr>
  <tr>
    <td valign="top"><strong>☁️ 云端电脑 BYO 远端沙箱</strong><br>不伪造免费托管云主机；提供开放 <a href="docs/CLOUD_WORKSPACE_PROTOCOL.md">HTTPS 协议 v1</a> 与零外部依赖自托管 <a href="tools/cloud-workspace-server">参考服务端</a>，支持 DPAPI 令牌、实时 SSE 日志与产物下载。</td>
    <td valign="top"><strong>🐸 静音桌宠、OCR 与离线语音</strong><br>随附经原创授权的 <code>.NET 10</code> 静音桌宠（15 套 <code>.nwp</code>、0 音频）、Windows 本机截图 OCR 校对、按需导入 SenseVoice 离线听写与 10 尺寸自适应浅深色图标。</td>
  </tr>
</table>

<a id="界面预览"></a>

## 界面与实机预览

> 以下实机界面均在 **Windows 11 200% DPI** 环境下采集；凡含对话内容与工作区路径的画面均为**合成示例对话**与脱敏演示路径（`C:\AskPaneDemo\workspace`），不含任何个人数据或测试回环残留。

### 冷启动手写动画、双模式登录与 2 步轻引导

冷启动以仿 iOS `"hello"` 节奏描边书写 `AskPane`（托盘唤出不重复）；随后可按需选择「账号登录」（本地 SQLite 托管认证，或切换自托管公网 HTTPS 服务）或「API 登录」，首次进入 2 步完成偏好定制与零费用表格动效体验。

<table>
  <tr>
    <td width="50%" valign="top"><strong>冷启动手写描边动画</strong><br>圆角 Logo 弹性浮现后连贯书写 <code>AskPane</code>，右下角支持跳过。<br><img src="docs/images/askpane/v1.2-rc2/splash-cursive.png" alt="AskPane 冷启动仿 iOS 手写动画" width="100%"></td>
    <td width="50%" valign="top"><strong>账号 / API 双模式登录</strong><br>左下忘记密码、右下注册，支持托管本地认证服务与切换地址。<br><img src="docs/images/askpane/v1.2-rc2/login-account.png" alt="AskPane 账号登录界面" width="100%"></td>
  </tr>
  <tr>
    <td valign="top"><strong>首次引导第 1 步 · 个性化设定</strong><br>选择职位/身份、回答语气与详细程度，实时注入对话与首页推荐。<br><img src="docs/images/askpane/v1.2-rc2/onboarding-step1.png" alt="首次引导第 1 步个性化设定" width="100%"></td>
    <td valign="top"><strong>首次引导第 2 步 · 交互式表格教学</strong><br>零付费 API 点击即可感受流式创建与编辑表格的交互节奏。<br><img src="docs/images/askpane/v1.2-rc2/onboarding-step2-table.png" alt="首次引导第 2 步交互式表格教程" width="100%"></td>
  </tr>
</table>

### 整窗统一透明、多级项目树与精修桌面布局

整窗根层统一应用 `20%–100%` 透明度，窗口每一处与桌面壁纸均匀融合、无局部白块与黑边；主界面去除底部横线与常驻插件栏，提供多级项目文件夹与零 Token 智能问候推荐，同时修复「AI 模型」供应商卡片边距。

<p align="center">
  <img src="docs/images/askpane/v1.2-rc2/whole-window-opacity-60.webp" alt="AskPane 60% 整窗统一透明度在干净 Windows 11 蓝绸壁纸上的实拍效果" width="100%">
  <br><sub>Windows 11 200% 缩放实拍：窗口不透明度设为 60% 时，整个软件界面按同一比例均匀透出蓝绸桌面壁纸，圆角清晰无白块割裂。</sub>
</p>

<table>
  <tr>
    <td width="50%" valign="top"><strong>智能欢迎页与侧栏多级项目树</strong><br>按时段与昵称问候、48 条词库零 Token 不重复推荐、侧栏多级项目文件夹与底部右侧设置图标。<br><img src="docs/images/askpane/v1.2-rc2/main-home-zh-light.png" alt="AskPane 中文浅色欢迎页与多级项目树" width="100%"></td>
    <td width="50%" valign="top"><strong>AI 模型设置页（多厂商独立 DPAPI 槽）</strong><br>修复供应商选项卡内边距，DeepSeek / OpenAI / Anthropic / Google / 兼容服务清晰分组。<br><img src="docs/images/askpane/v1.2-rc2/settings-ai-models.png" alt="AskPane AI 模型设置页" width="100%"></td>
  </tr>
</table>

### Claude & Codex 兼容插件、技能（`SKILL.md`）、GitHub 市场与 `@` 唤起

在输入框输入 `@` 即可向上呼出统一联想菜单，实时筛选并挂载内置插件、市场安装插件与自定义 `SKILL.md` 技能，仅在当轮注入系统提示词；侧栏「插件」页三栏统一管理插件、技能与 GitHub 插件市场，并兼容导入 Claude / Codex 生态包。

<p align="center">
  <img src="docs/images/askpane/v1.2-rc2/at-mention-popover.png" alt="输入框键入 @ 向上唤起内置插件、市场插件与自定义技能" width="100%">
  <br><sub>Windows 11 200% 缩放实机界面：输入框输入 <code>@</code> 统一唤起内置插件、GitHub 市场插件与自定义 <code>SKILL.md</code> 技能，支持键盘与鼠标选择。</sub>
</p>

<table>
  <tr>
    <td width="50%" valign="top"><strong>三栏生态 · GitHub 插件市场</strong><br>输入 <code>owner/repo</code> 或 GitHub 链接即可发现并一键安装声明式插件与技能包。<br><img src="docs/images/askpane/v1.2-rc2/plugins-3tabs-market.png" alt="插件 / 技能 / 插件市场三栏界面" width="100%"></td>
    <td width="50%" valign="top"><strong>三栏生态 · 技能（Skills）管理</strong><br>支持自定义创建并写入标准 <code>skills/&lt;slug&gt;/SKILL.md</code>，亦支持导入 Claude / Codex 技能。<br><img src="docs/images/askpane/v1.2-rc2/plugins-skills-tab.png" alt="技能（Skills）管理选项卡" width="100%"></td>
  </tr>
</table>

### 工作模式 4 档二级权限与本地电脑人工审批

底栏工作模式在「本地电脑」「云端电脑」下提供 4 档二级权限菜单；默认处于 `每次询问`，写入文件前强制阻塞并展示精确目标路径与统一 Diff，必须人工点击「批准执行」才落盘并写入审计日志。

<p align="center">
  <img src="docs/images/askpane/v1.2-rc2/work-mode-permissions.png" alt="底栏工作模式展开本地电脑四档二级权限子菜单" width="100%">
  <br><sub>Windows 11 200% 缩放原生界面（合成示例对话）：底栏工作模式支持「仅规划 / 只读」「每次询问（默认）」「自动编辑」「完全允许」四档权限即时切换。</sub>
</p>

<p align="center">
  <img src="docs/images/askpane/v1.2-rc2/local-approval-clean.png" alt="本地电脑每次询问模式下写入 C:\AskPaneDemo\workspace\release-checklist.md 前的统一 Diff 人工审批卡片" width="100%">
  <br><sub>Windows 11 200% 缩放原生界面（脱敏演示工作区 <code>C:\AskPaneDemo\workspace</code>）：<code>fs_write_file</code> 落盘前阻塞呈现精确目标路径与统一 Diff，等待人工批准。</sub>
</p>

### 多厂商切换、跨对话记忆与自适应图标

<table>
  <tr>
    <td width="50%" valign="top"><strong>底栏多厂商模型分组切换</strong><br>已配置 Key 的厂商实时标示「已配置」并直接切换发送。<br><img src="docs/images/askpane/v1.2/model-picker.png" alt="底栏多厂商模型下拉面板" width="100%"></td>
    <td width="50%" valign="top"><strong>四档思考强度实时同步</strong><br>关闭 / 低 / 中 / 高与设置页双向同步，按厂商协议生效。<br><img src="docs/images/askpane/v1.2/thinking-effort.png" alt="底栏四档思考强度下拉面板" width="100%"></td>
  </tr>
  <tr>
    <td valign="top"><strong>本机跨对话记忆管理页</strong><br>搜索、置顶、分类与一键清空，单次召回严格封顶 <code>≤ 800 B</code>。<br><img src="docs/images/askpane/rc4/memory-settings.png" alt="设置 → 记忆管理界面" width="100%"></td>
    <td valign="top"><strong>10 尺寸静态 ICO 与运行态浅/深色图标</strong><br>安装包、主程序、卸载程序与任务栏/托盘像素实提核验。<br><img src="docs/images/askpane/rc4/icon-comparison.png" alt="静/动态浅深色图标实测对照" width="100%"></td>
  </tr>
</table>

<a id="快速上手"></a>

## 快速上手

**1. 下载安装包与校验文件**：前往 [v1.2.0-rc.2 Pre-release 页面](https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.2.0-rc.2) 获取本版产物（最新正式稳定版仍为 [`v1.0.0`](https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.0.0)）。

| 文件 | 大小 | 说明 |
| --- | ---: | --- |
| [`AskPane-1.2.0-rc.2-Windows-x64-setup.exe`](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.2.0-rc.2/AskPane-1.2.0-rc.2-Windows-x64-setup.exe) | 220.55 MiB | Windows x64 未签名 NSIS 安装程序（含静音 `.NET 10` 桌宠与 15 个 `.nwp`） |
| [`SHA256SUMS.txt`](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.2.0-rc.2/SHA256SUMS.txt) | 217 B | 本次发行全部附件的 SHA-256 校验清单 |
| [`AskPane-1.2.0-rc.2-THIRD-PARTY-LICENSES.zip`](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.2.0-rc.2/AskPane-1.2.0-rc.2-THIRD-PARTY-LICENSES.zip) | 493.79 KiB | 第三方声明、Microsoft `.NET` 许可、隐私与协议文档归档 |

在 PowerShell 中核对安装包哈希：

```powershell
Get-FileHash .\AskPane-1.2.0-rc.2-Windows-x64-setup.exe -Algorithm SHA256
# 预期值：7b8f01e54e2b6906d7c1ac77bf3bb7527f2ca037827033f2d2cad3b6b8e43d5f
```

**2. 安装或从旧版原地升级**：升级前请先从系统托盘彻底退出旧版并备份重要数据。支持全新安装及从 `v1.2.0-rc.1`、`v1.1.0-rc.1`–`v1.1.0-rc.4` 原地安全升级，旧版配置（含旧 `emphasis` 字段）、聊天历史、本机记忆与 DPAPI 密钥无损保留。运行需系统具备 Microsoft Edge WebView2 与 Visual C++ x64 运行库。

**3. 首次启动与双模式登录**：手写动画后，可直接使用**账号登录**（默认托管本机 SQLite 认证服务 `127.0.0.1:18420`，注册/登录/忘记密码完整可用；自托管公网部署见 [AUTH_SERVER_README.md](docs/AUTH_SERVER_README.md)），或切至**API 登录**输入昵称即用。随后按需完成 2 步轻引导（亦可随时跳过）。

**4. 配置模型与开始使用**：在「设置 → AI 模型」为 DeepSeek、OpenAI、Anthropic、Google 或自定义兼容服务填入 API Key；按全局快捷键即可随时唤出窗口（<kbd>Enter</kbd> 发送，<kbd>Shift</kbd> + <kbd>Enter</kbd> 换行），输入框键入 `@` 随时唤起插件与技能。自托管云沙箱与源码构建入口分别见 [CLOUD_WORKSPACE_PROTOCOL.md](docs/CLOUD_WORKSPACE_PROTOCOL.md) 与 [naiwa/README.md](naiwa/README.md)。

> ⚠️ **未签名公开测试版提示**：本版为 `Pre-release` 候选版且尚未进行 Windows Authenticode 代码签名，首次运行可能触发 SmartScreen“未知发布者”提示。请仅从本官方仓库下载并核对 `SHA-256`，切勿关闭系统安全防护。

## 数据、权限与隐私边界

| 本地电脑权限档位 | 只读检索 / Git 只读 | 授权目录文件写入 | 删除 / 白名单命令 / 外部 MCP 写 | 硬安全护栏（全档位不可绕过） |
| --- | :---: | :---: | :---: | --- |
| **仅规划 / 只读（`read_only`）** | ✅ 自动执行 | 🚫 拦截并记审计 | 🚫 拦截并记审计 | 白名单目录防穿越、拒绝系统目录/UNC/符号链接 |
| **每次询问（`ask`，默认）** | ✅ 自动执行 | 🛡️ Diff 弹窗人工批准 | 🛡️ 弹窗人工批准 | 拒绝 `.env` / 密钥敏感文件读写 |
| **自动编辑（`auto_edit`）** | ✅ 自动执行 | ⚡ 自动执行并留 Diff 审计 | 🛡️ 弹窗人工批准 | 严禁提权、Shell 包装器与 Git 写命令 |
| **完全允许（`full_allow`）** | ✅ 自动执行 | ⚡ 自动执行（首次切换强确认） | ⚡ 白名单内放行（首次切换强确认） | Windows Job Object 隔离、30s 超时、8 步上限、全量审计 |

- **凭据隔离**：各 AI 厂商 Key、账号会话令牌与云端沙箱令牌分别保存在当前 Windows 账户的独立 **DPAPI** 加密槽中；Google 密钥仅通过 `x-goog-api-key` 请求头传输。
- **外部扩展边界**：GitHub 插件市场仅允许公网固定 IPv4 HTTPS 访问 `api.github.com` / `raw.githubusercontent.com` 且仅安装声明式配置与 `SKILL.md`；从 Claude `.mcp.json` 或 Codex `config.toml` 导入的外部 MCP Server 一律先进入 `待审核` 状态，禁用 Shell 包装器。
- 完整数据留存与脱敏说明请参阅 [隐私与数据说明](docs/ASKPANE_PRIVACY.md)。

## 常见问题

<details>
  <summary><strong>账号登录一定要连外网吗？以后能迁到自己的公网服务器吗？</strong></summary>

不需要外网。账号登录默认由 Rust 宿主按需拉起内置零外部依赖 SQLite 认证服务（`http://127.0.0.1:18420`，源码位于 [`tools/auth-server/`](tools/auth-server/)），挂入 Windows Job Object，应用退出后自动回收零残留。密码与恢复口令均采用独立 16 字节随机盐 + `scrypt`（或 `PBKDF2-HMAC-SHA256` 260,000 轮）加盐哈希存储。

如果团队或个人需要多设备公网认证，只需将同一套 [`tools/auth-server/server.py`](tools/auth-server/server.py) 以 `--mode production` 部署到自有 HTTPS 反向代理后方，在登录页点「切换地址」填入公网 HTTPS 域名即可无缝迁移，详见 [AUTH_SERVER_README.md](docs/AUTH_SERVER_README.md)。若不需要账号系统，选择「API 登录」填昵称即可进入。

</details>

<details>
  <summary><strong>如何导入 Claude 或 Codex 的插件、技能（SKILL.md）与 MCP 配置？</strong></summary>

- **插件与技能**：在侧栏进入「插件 → 添加 / 创建」，可直接新建自定义插件或标准 `skills/<slug>/SKILL.md`，也可通过本地目录导入 Claude（`.claude-plugin/plugin.json`、`skills/*/SKILL.md`、`commands/*.md`）或 Codex 插件/技能，或在「插件市场」选项卡输入 `owner/repo` / GitHub 链接拉取并一键安装声明式包。
- **MCP 配置导入**：导入包含 Claude `.mcp.json` 或 Codex `config.toml`（`[mcp_servers.*]`）的配置后，所有外部 MCP Server 会自动进入「扩展」页的 **待审核** 列表，人工核对可执行路径与参数并点击「确认启用」后才会纳入运行。
- **按需调用**：启用后的插件与技能不会常驻占用界面或提示词，只需在聊天输入框输入 `@` 即可按需选中并仅在当前轮次注入。

</details>

<details>
  <summary><strong>支持哪些 AI 服务商？在线请求和费用如何结算？</strong></summary>

AskPane 不内置免费模型额度，也不代理计费。请向对应厂商申请 API Key 并在「设置 → AI 模型」独立保存，请求由本机直连服务商：

- **DeepSeek**：`deepseek-flash`、`deepseek-v4-pro`
- **OpenAI**：`gpt-6.3-astra`、`gpt-6.2-sol`、`gpt-6-luna`
- **Anthropic**：`claude-fable-5-2`、`claude-opus-5-6`、`claude-sonnet-5-6`、`claude-haiku-5-5`
- **Google Gemini**：`gemini-4-carbon`、`gemini-4-neon`、`gemini-4-hydrogen`（仅走 `x-goog-api-key` 请求头）
- **自定义兼容服务**：支持 OpenAI Chat Completions 兼容的公网 HTTPS 端点（TLS 校验、固定公网 IPv4、禁重定向）

</details>

<details>
  <summary><strong>跨对话记忆会额外消耗 Token 或误存敏感密钥吗？</strong></summary>

- **写入零额外大模型调用**：仅在你显式输入「记住：…」/「Remember: …」、点击消息存入确认或在「设置 → 记忆」手动添加时保存至本机 `memory-v1.json`（上限 50 条、单条 ≤ 120 字符），不自动存储附件或 OCR 全文。
- **预算硬上限与防泄露**：前后端双重拦截疑似 API Key、密码与令牌；新对话按相关性最多召回 6 条且严格封顶 `≤ 800 UTF-8 字节`（约 300–400 tokens）；关闭总开关即 `0` 注入。

</details>

<details>
  <summary><strong>桌宠为什么是静音的？语音模型与云端沙箱主机在哪里？</strong></summary>

- **静音 `.NET 10` 桌宠**：随附经项目所有者于 2026-12-22 确认原创授权的 `.NET 10` 桌宠与 15 个经核验的 `.nwp` 动画包；3 个未核实来源的旧音频文件已从公开仓库与安装包彻底排除（0 音频文件）。
- **离线语音模型**：SenseVoiceSmall 权重因体积与上游条款不随安装包分发，可在「设置 → 语音」按需下载或手动导入并经 SHA-256 校验后离线转写。
- **云端电脑（BYO）**：不提供内置免费云主机；可按 [CLOUD_WORKSPACE_PROTOCOL.md](docs/CLOUD_WORKSPACE_PROTOCOL.md) 自行部署仓库附带的 [`tools/cloud-workspace-server/server.py`](tools/cloud-workspace-server/server.py)。

</details>

<details>
  <summary><strong>配置、账号数据、技能、历史和密钥保存在哪里？</strong></summary>

| 数据类型 | 存储位置 | 说明 |
| --- | --- | --- |
| 外观、账号画像、记忆、工作区与技能 | `%LOCALAPPDATA%\NaiwaModern\` | 含 `appearance-v1.json`、`auth-profile-v1.json`、`auth-server.sqlite3`、`memory-v1.json`、`projects-v1.json`、`plugins-v1.json`、`skills/*/SKILL.md`、`schedules-v1.json`、`mcp-servers-v1.json`、`tool-audit-v1.json` 及开启后的明文 SQLite 历史库 |
| AI 凭据、账号会话与云端令牌 | `%APPDATA%\AIQuizOverlay\` | 沿用兼容目录，按厂商/端点分别由 Windows DPAPI 加密保护 |
| 离线语音模型（按需下载） | `%APPDATA%\AIQuizOverlay\models\sensevoice-small-int8` | 固定 revision 与 SHA-256 校验，不随安装包分发 |

升级或卸载前请先从系统托盘彻底退出 AskPane；如需彻底清理个人数据，建议在应用内先分别清除密钥、记忆与聊天历史。

</details>

<details>
  <summary><strong>v1.2.0-rc.2 的验收矩阵与已知边界是什么？</strong></summary>

| 检查维度 | 实测结果 |
| --- | --- |
| Mac 前端静态检查与单测 | `tsc --noEmit`、`eslint` 0 错误 0 警告；Vitest **88 / 88**（24 测试文件）；`vite build` 与 `test_pet_distribution.py` **2 / 2** PASS |
| Windows Python 侧车与认证/市场单测 | **136 / 136**（15 模块，含 `test_auth_server` / `test_marketplace`）PASS；冻结 `naiwa-ai.exe --auth-server` 启动通过 |
| Windows AMD64 Rust 检查与单测 | `cargo fmt --check`、`cargo clippy --all-targets -- -D warnings` PASS；`cargo test --release -- --test-threads=1` **69 / 70** PASS（`pet::tests::existing_pet_v1_owns_pid_connects_reconnects_and_exits` 仅因非交互式远程会话缺少桌面窗口超时，桌宠二进制与 `1.2.0-rc.1` 逐字节一致） |
| 隔离安装与三路径原地升级 | 全新安装、`1.2.0-rc.1 → 1.2.0-rc.2`、`1.1.0-rc.1 → 1.2.0-rc.2` 均 EXIT `0`，`379` 项载荷与安装态 `AskPane.exe` 逐字节一致 |
| Windows 11 ARM64（x64 仿真）200% DPI 实机回环 | 覆盖冷启动动画、双模式登录/改密、2 步引导、60% 整窗透明、项目树、三栏生态、MCP 待审核、`@` 唤起双注入、消息对齐、四档权限与 `read_only`/`ask`/`auto_edit` 实盘及英文深色对照，受管残留进程 `0` |

**诚实列明未测与已知边界**：物理 AMD64 真机、非 200%/多屏混合 DPI、真实外部付费大模型 API、公网真实 GitHub 仓库联网拉取、公网 HTTPS 生产认证服务部署、第三方真实 stdio MCP 可执行程序、真实麦克风硬件输入与 Windows Authenticode 代码签名均尚未在隔离环境中验证。

</details>

<details>
  <summary><strong>项目架构与本地开发检查</strong></summary>

- 前端界面（React + TypeScript + Vite）：[`naiwa/desktop/naiwa/src/`](naiwa/desktop/naiwa/src)
- 桌面宿主（Tauri 2 + Rust）：[`naiwa/desktop/naiwa/src-tauri/`](naiwa/desktop/naiwa/src-tauri)
- Python AI 侧车、认证与市场模块：[`naiwa/app/src/ai_quiz_overlay/services/`](naiwa/app/src/ai_quiz_overlay/services)
- 原创静音桌宠工程（.NET 10）：[`naiwa/desktop/pet/`](naiwa/desktop/pet)
- 本地认证服务端与文档：[`tools/auth-server/`](tools/auth-server) · [`docs/AUTH_SERVER_README.md`](docs/AUTH_SERVER_README.md)
- 云端沙箱参考服务端与协议：[`tools/cloud-workspace-server/`](tools/cloud-workspace-server) · [`docs/CLOUD_WORKSPACE_PROTOCOL.md`](docs/CLOUD_WORKSPACE_PROTOCOL.md)

```bash
# 前端类型检查、Lint 与单元测试
cd naiwa/desktop/naiwa
npm ci
npm run check
npm run lint
npm test

# Python 侧车、认证服务与 GitHub 市场测试
cd ../../app
pytest

# Windows AMD64 Rust 宿主检查与测试
cd ../desktop/naiwa/src-tauri
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test --target x86_64-pc-windows-msvc -- --test-threads=1
```

完整 Windows x64 构建步骤请参阅 [naiwa/README.md](naiwa/README.md)。欢迎通过 [GitHub Issues](https://github.com/54cbwkbvm8-cloud/AskPane/issues) 反馈问题或提交改进建议，提交日志前请务必脱敏。

</details>

## Star History

如果 AskPane 对你的日常工作流有所帮助，欢迎点一颗 [Star](https://github.com/54cbwkbvm8-cloud/AskPane) 支持项目持续演进。

<p align="center">
  <a href="https://www.star-history.com/#54cbwkbvm8-cloud/AskPane&amp;Date">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=54cbwkbvm8-cloud/AskPane&amp;type=Date&amp;theme=dark">
      <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=54cbwkbvm8-cloud/AskPane&amp;type=Date">
      <img src="https://api.star-history.com/svg?repos=54cbwkbvm8-cloud/AskPane&amp;type=Date" alt="AskPane Star History" width="100%">
    </picture>
  </a>
  <br><sub>曲线由 <a href="https://www.star-history.com">Star History</a> 生成，依赖外部图表服务加载。</sub>
</p>

---

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/askpane/app-256.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/images/askpane/askpane-light.png">
    <img src="docs/images/askpane/askpane-light.png" alt="AskPane" width="44">
  </picture><br>
  <strong>AskPane</strong> · 随时提问，专注不断。<br>
  <sub><a href="LICENSE">MIT License</a> · <a href="THIRD_PARTY_NOTICES.md">第三方声明</a> · <a href="docs/ASKPANE_PRIVACY.md">隐私与数据</a> · <a href="docs/AUTH_SERVER_README.md">认证服务</a> · <a href="docs/CLOUD_WORKSPACE_PROTOCOL.md">云端协议</a> · <a href="docs/PROGRESS.md">开发进度</a> · <a href="CHANGELOG.md">更新日志</a> · <a href="README_EN.md">English</a></sub>
</p>

AskPane 源代码以 [MIT 许可证](LICENSE) 发布；第三方运行时、开源依赖与原创品牌/桌宠素材适用各自随附声明（详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 [NOTICE.md](naiwa/desktop/naiwa/distribution/NOTICE.md)）。本项目与 DeepSeek、OpenAI、Anthropic、Google、Microsoft 或任何第三方平台无官方隶属关系，不授予任何第三方商标或服务权利。
