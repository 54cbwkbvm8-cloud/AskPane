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
  面向 Windows 的原生桌面 AI 助手：多厂商多模型、跨对话低 Token 记忆、可扩展工作区与受控代理，一按快捷键即达。
</p>

<p align="center">
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.2.0-rc.1"><img src="https://img.shields.io/badge/RC-1.2.0--rc.1-7387ff?style=flat-square" alt="RC 1.2.0-rc.1"></a>
  <a href="#快速上手"><img src="https://img.shields.io/badge/platform-Windows%20x64-838da8?style=flat-square" alt="Windows x64"></a>
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/stargazers"><img src="https://img.shields.io/github/stars/54cbwkbvm8-cloud/AskPane?style=flat-square&amp;color=e8b86d" alt="GitHub Stars"></a>
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases"><img src="https://img.shields.io/github/downloads/54cbwkbvm8-cloud/AskPane/total?style=flat-square&amp;color=5d9b8c" alt="GitHub Downloads"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-838da8?style=flat-square" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/Tauri%202-Rust-838da8?style=flat-square" alt="Tauri 2 + Rust">
  <img src="https://img.shields.io/badge/React-TypeScript-838da8?style=flat-square" alt="React + TypeScript">
  <img src="https://img.shields.io/badge/.NET%2010-Silent%20Pet-838da8?style=flat-square" alt=".NET 10 Silent Pet">
</p>

<p align="center">
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.2.0-rc.1/AskPane-1.2.0-rc.1-Windows-x64-setup.exe"><strong>下载最新测试版 ↗</strong></a> &nbsp; · &nbsp;
  <a href="#快速上手">快速上手</a> &nbsp; · &nbsp;
  <a href="#功能一览">功能一览</a> &nbsp; · &nbsp;
  <a href="CHANGELOG.md">更新日志</a> &nbsp; · &nbsp;
  <a href="docs/CLOUD_WORKSPACE_PROTOCOL.md">云端协议</a> &nbsp; · &nbsp;
  <a href="https://github.com/54cbwkbvm8-cloud/AskPane/issues">反馈问题</a> &nbsp; · &nbsp;
  <a href="README_EN.md">English</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/askpane/v1.2/main-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="docs/images/askpane/v1.2/main-light.png">
    <img src="docs/images/askpane/v1.2/main-light.png" alt="AskPane 1.2.0-rc.1 Windows 11 200% DPI 原生主界面" width="100%">
  </picture>
  <br><sub>Windows 11 200% 缩放原生界面（合成示例对话）：跟随 GitHub 浅／深色主题展示，底栏直切工作模式、多厂商模型与四档思考强度。</sub>
</p>

AskPane 是基于 **Tauri 2 + Rust + React + Python 侧车 + .NET 10** 构建的 Windows 原生桌面 AI 助手。写代码、读论文或整理文档时，按下全局快捷键即可在不离开当前窗口的情况下发起对话、截图 OCR 校对、离线语音听写或解析本地附件。

在 `v1.2.0-rc.1` 中，AskPane 完整落地了**多厂商多模型流式接入**、**跨对话低 Token 本机记忆**、**项目 / 插件 / 定时 / 扩展（含标准 stdio MCP）**四大持久化工作区，以及**本地电脑人工审批代理**与**云端电脑 BYO 开放沙箱协议**。所有凭据由 Windows DPAPI 按厂商与端点独立加密，所有本地写操作均须经 Diff 预览与人工批准后才执行。

## 功能一览

| 模块 | AskPane 1.2.0-rc.1 能做什么 |
| --- | --- |
| **多厂商多模型** | DeepSeek、OpenAI、Anthropic、Google Gemini 与自定义公网 HTTPS 兼容服务，独立 DPAPI Key 槽与四档思考强度 |
| **统一聊天与记忆** | 自然流畅的「聊天模式」，本机跨对话记忆零额外 AI 写入调用，按相关性召回 Top-6 且硬上限 `≤ 800 B` |
| **四大工作区模块** | 项目（授权目录 + 专属指令）、插件（4 项内置效率工具 + 声明式 JSON）、定时（Tokio 后台调度 + 熔断）、扩展（stdio MCP + 受控本地工具） |
| **本地电脑代理** | 最多 8 步结构化工具循环：只读检索自动执行，写文件（Diff）/ 删除 / 白名单命令 / MCP 写操作一律强制人工审批 |
| **云端电脑沙箱** | 开放文档化的 BYO HTTPS 沙箱协议 v1，附零外部依赖自托管参考服务端，支持实时 SSE 日志与产物下载 |
| **原生桌面效率** | 全局快捷键、截图与本机离线 OCR 校对、离线 SenseVoice 语音听写、原创静音 `.NET 10` 桌宠、中英文实时切换与 200% HiDPI 打磨 |

<table>
  <tr>
    <td width="50%" valign="top"><strong>🧠 多厂商多模型 · 新</strong><br>DeepSeek、OpenAI、Anthropic、Google Gemini 与自定义公网 HTTPS 兼容服务；各厂商独立 DPAPI Key 槽，Google 密钥严格仅走 <code>x-goog-api-key</code> 请求头。</td>
    <td width="50%" valign="top"><strong>🎛️ 四档思考强度 · 新</strong><br>关闭 / 低 / 中 / 高四档实时同步底栏与设置页；DeepSeek 按启停映射，OpenAI、Anthropic 与 Google 按所选档位真实生效。</td>
  </tr>
  <tr>
    <td valign="top"><strong>💾 低 Token 跨对话记忆</strong><br>显式「记住：…」或消息一键存入本机 <code>memory-v1.json</code>，零额外大模型写入调用；Top-6 召回硬封顶 <code>≤ 800 B</code>（约 300–400 tokens），自动拦截疑似密钥。</td>
    <td valign="top"><strong>📁 项目与专属指令 · 新</strong><br>通过 Windows 原生文件夹对话框绑定工作目录（拒绝系统目录、UNC 与符号链接），项目专属指令（≤ 1,500 B）与记忆自动组装注入对话。</td>
  </tr>
  <tr>
    <td valign="top"><strong>🧩 插件与内置工具 · 新</strong><br>内置 SSRF 防护网页摘要阅读器、本地代码审阅、CSV/XLSX 表格清洗与 BibTeX/APA/GB 学术引用，支持声明式 JSON 模板导入（拒收可执行脚本）。</td>
    <td valign="top"><strong>⏰ 定时任务与防误扣费 · 新</strong><br>Rust 宿主 Tokio 轻量调度器，退出零残留；默认创建 0 API 费用「本地提醒」，AI 定时执行强制显式勾选计费授权并内建 90s 超时与 3 次失败熔断。</td>
  </tr>
  <tr>
    <td valign="top"><strong>🔌 扩展与 stdio MCP · 新</strong><br>实时展示本机 OCR、语音与桌宠状态；内置标准 JSON-RPC 2.0 over stdio MCP 客户端、受控文件系统工具与只读 Git 工具，记录 <code>tool-audit-v1.json</code> 审计。</td>
    <td valign="top"><strong>🛡️ 本地电脑审批代理 · 新</strong><br>只读检索自动推进并折叠展示；写文件统一 Diff、文件删除、白名单命令（30s 超时 + Job Object）与 MCP 写工具一律阻塞等待人工点击「批准执行」。</td>
  </tr>
  <tr>
    <td valign="top"><strong>☁️ 云端电脑 BYO 沙箱 · 新</strong><br>不伪造免费托管云主机；提供开放 <a href="docs/CLOUD_WORKSPACE_PROTOCOL.md">HTTPS 协议 v1</a> 与零外部依赖自托管 <a href="tools/cloud-workspace-server">参考服务端</a>，支持 DPAPI 令牌、实时 SSE 日志与产物下载。</td>
    <td valign="top"><strong>📸 截图 OCR 与离线语音</strong><br>区域截图与本机离线 OCR 先校对再提问，图片上传单独确认；支持按需导入 SenseVoice 模型进行本机离线听写，附件发送前展示解析范围。</td>
  </tr>
  <tr>
    <td valign="top"><strong>🐸 原创静音 .NET 10 桌宠</strong><br>经项目所有者原创授权的 <code>.NET 10</code> 桌宠与 15 套 <code>.nwp</code> 动画包，支持右键快捷提问与气泡同步；分发包严格保持 0 音频文件。</td>
    <td valign="top"><strong>🎨 双主题与双语原生</strong><br>10 尺寸浅色 <code>app.ico</code> 与运行态窗口/托盘图标浅深联动；简体中文与 English 免重启即时切换，200% DPI 下 12 项设置分类零截断。</td>
  </tr>
</table>

## 看看它能做什么

### 多厂商多模型与四档思考强度

在「设置 → AI 模型」中按厂商选项卡独立保存和测试连接，底栏按厂商分组即时切换已就绪的模型与思考强度；未配置 Key 的厂商点击后一键引导至对应设置页，不会静默回退或覆盖其他服务配置。

<p align="center">
  <img src="docs/images/askpane/v1.2/settings-providers.png" alt="设置 → AI 模型：DeepSeek、OpenAI、Anthropic、Google 与兼容服务选项卡及四档思考强度" width="100%">
  <br><sub>Windows 11 200% 缩放实机界面：分厂商独立 DPAPI 凭据管理、推荐模型与四档思考强度配置。</sub>
</p>

<table>
  <tr>
    <td width="50%" valign="top"><strong>底栏多厂商模型选择器</strong><br>已配置 Key 的厂商直接标示「已配置」并实时切换发送；支持 DeepSeek、OpenAI、Anthropic、Google Gemini 与自定义兼容模型。<br><img src="docs/images/askpane/v1.2/model-picker.png" alt="底栏多厂商模型下拉面板" width="100%"></td>
    <td width="50%" valign="top"><strong>四档思考强度选择器</strong><br>关闭、低、中、高四档与设置页双向同步并持久化为 <code>thinking_effort</code>，发送时按各厂商协议真实生效。<br><img src="docs/images/askpane/v1.2/thinking-effort.png" alt="底栏四档思考强度下拉面板" width="100%"></td>
  </tr>
</table>

### 统一聊天与跨对话低 Token 记忆

在对话中输入「记住：…」，或点击任意消息下方的存入按钮，即可把长期偏好保存到本机 `memory-v1.json`（上限 50 条、单条 ≤ 120 字符），写入过程不产生任何额外大模型调用。新对话提问时按相关性召回最多 6 条且严格封顶 `≤ 800 UTF-8 字节`，自动拦截疑似密钥/密码，关闭开关后注入归零。

<p align="center">
  <img src="docs/assets/promo/feature-memory.png" alt="概念宣传海报：对话 A → 本机记忆库（≤ 800 B）→ 新对话 B" width="100%">
  <br><sub>概念宣传海报（非实机截图）：显式保存、总开关控制与低 Token 相关性召回机制。</sub>
</p>

<table>
  <tr>
    <td width="50%" valign="top"><strong>本机记忆管理页（200% DPI 实机界面）</strong><br>支持分类筛选、搜索、置顶、编辑、删除与一键清空，完全本地可控。<br><img src="docs/images/askpane/rc4/memory-settings.png" alt="设置 → 记忆管理实机界面" width="100%"></td>
    <td width="50%" valign="top"><strong>统一控制栏架构（概念宣传海报）</strong><br>工作模式、多厂商模型与四档思考汇聚输入栏，四大工作区独立导航。<br><img src="docs/assets/promo/feature-workspace.png" alt="概念宣传海报：工作模式、模型分组、四档思考与四大模块" width="100%"></td>
  </tr>
</table>

### 四大工作区：项目、插件、定时与扩展（含 stdio MCP）

原预览入口现已全部接入持久化后端：项目负责目录边界与专属指令，插件提供 4 项高频工具与声明式 JSON 模板，定时支持 0 费本地提醒与授权 AI 任务，扩展实时聚合本机能力、受控文件系统/只读 Git 工具与标准 stdio MCP 客户端。

<table>
  <tr>
    <td width="50%" valign="top"><strong>项目（Projects）</strong><br>持久化项目简介、原生绑定目录与专属指令（≤ 1,500 B），一键新建关联项目上下文的会话。<br><img src="docs/images/askpane/v1.2/projects.png" alt="项目模块 200% DPI 实机界面" width="100%"></td>
    <td width="50%" valign="top"><strong>插件（Plugins）</strong><br>网页摘要阅读器（SSRF 防护）、本地代码审阅、表格清洗与学术引用 4 项内置插件即开即用。<br><img src="docs/images/askpane/v1.2/plugins.png" alt="插件模块 200% DPI 实机界面" width="100%"></td>
  </tr>
  <tr>
    <td valign="top"><strong>定时（Schedules）</strong><br>支持工作日/周期/间隔提醒与「立即试运行」，保留最近 50 条运行记录，退出零残留进程。<br><img src="docs/images/askpane/v1.2/schedules.png" alt="定时模块 200% DPI 实机界面" width="100%"></td>
    <td valign="top"><strong>扩展与 MCP（Extensions）</strong><br>内置受控文件系统与只读 Git 工具，支持添加标准 stdio MCP 服务与管理白名单目录。<br><img src="docs/images/askpane/v1.2/extensions.png" alt="扩展与 MCP 模块 200% DPI 实机界面" width="100%"></td>
  </tr>
</table>

### 本地电脑：先看 Diff，再人工批准执行

在底栏切换至「本地电脑」后，模型可在受控白名单或项目绑定目录内开展最多 8 步结构化工具调用。只读目录列举、搜索与 Git 状态查询自动执行并折叠展示；一旦涉及**写入文件、删除文件、执行白名单命令或外部 MCP 写工具**，AskPane 会立即阻塞并呈现精确目标路径与统一 Diff，必须由你点击「批准执行」后才落盘并记录到 `tool-audit-v1.json`。

<p align="center">
  <img src="docs/images/askpane/v1.2/local-approval.png" alt="本地电脑模式：只读步骤自动完成，写文件前弹出带统一 Diff 的人工批准卡片" width="100%">
  <br><sub>Windows 11 200% 缩放实机界面：<code>fs_list_dir</code> 只读完成后，<code>fs_write_file</code> 在落盘前阻塞等待人工审阅 Diff 与确认。</sub>
</p>

### 云端电脑：透明开放的 BYO 自托管沙箱协议

AskPane 不内置或伪造免费云端执行环境，而是公开 [AskPane Cloud Workspace HTTPS 协议 v1](docs/CLOUD_WORKSPACE_PROTOCOL.md)，并在仓库 [`tools/cloud-workspace-server/`](tools/cloud-workspace-server/) 随附零外部依赖的 Python 参考服务端。你可以将其部署在自有 Docker / Linux 主机并配合反向代理启用公网 HTTPS，随后在「设置 → 云端电脑」绑定 DPAPI 令牌并测试 `/health`，在聊天页直接提交命令、查看实时 SSE 日志并确认下载产物。

<p align="center">
  <img src="docs/images/askpane/v1.2/settings-cloud.png" alt="设置 → 云端电脑：端点配置、DPAPI 加密令牌与远程健康检查" width="100%">
  <br><sub>Windows 11 200% 缩放实机界面：设置页配置 BYO 沙箱与健康检查（图示为本地隔离回环验收态；生产环境强制公网 HTTPS、固定公网 IPv4 且禁止重定向）。</sub>
</p>

### 双语原生、自适应图标与静音 `.NET 10` 桌宠

在「设置 → 通用」中可免重启切换「跟随系统 / 简体中文 / English」，Windows 11 200% 缩放下 12 项英文设置分类零截断。默认静态图标全面升级为 10 尺寸浅色圆角方形 `app.ico`（`16–256 px`），运行态窗口大/小图标与系统托盘图标同步随浅/深色主题动态切换。随包附带的原创 `.NET 10` 桌宠完整包含 15 套经核验的 `.nwp` 动画包，支持显隐、右键快捷提问与气泡联动，严格采用静音模式（0 音频文件）。

<table>
  <tr>
    <td width="50%" valign="top"><strong>English 主界面（200% DPI 合成示例对话）</strong><br>侧栏、插件快捷入口、底栏模型与思考强度全量实时切换为英文。<br><img src="docs/images/askpane/v1.2/chat-en.png" alt="AskPane English 200% DPI 主界面" width="100%"></td>
    <td width="50%" valign="top"><strong>English 设置页（12 项分类零截断）</strong><br>支持无重启实时切换界面语言与窗口行为配置。<br><img src="docs/images/askpane/v1.2/settings-en.png" alt="AskPane English 200% DPI 设置页" width="100%"></td>
  </tr>
  <tr>
    <td valign="top"><strong>静态 10 尺寸 ICO 与运行态浅/深图标对照</strong><br>构建态、安装程序、卸载程序与运行态任务栏/托盘像素实提核验。<br><img src="docs/images/askpane/rc4/icon-comparison.png" alt="AskPane 静/动态浅深色图标实测对照" width="100%"></td>
    <td valign="top"><strong>双主题与高分屏视觉语言（概念宣传海报）</strong><br>为 200% HiDPI 与浅/深色系统主题一致打磨。<br><img src="docs/assets/promo/feature-ui-craft.png" alt="概念宣传海报：双主题、双语原生与 200% HiDPI" width="100%"></td>
  </tr>
</table>

## 快速上手

**1. 下载安装包与校验文件**：前往 [v1.2.0-rc.1 Pre-release 页面](https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.2.0-rc.1) 获取本版产物（最新正式稳定版仍为 [`v1.0.0`](https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.0.0)）。

| 文件 | 大小 | 说明 |
| --- | ---: | --- |
| [`AskPane-1.2.0-rc.1-Windows-x64-setup.exe`](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.2.0-rc.1/AskPane-1.2.0-rc.1-Windows-x64-setup.exe) | 219.67 MiB | Windows x64 未签名 NSIS 安装程序（含静音 `.NET 10` 桌宠与 15 个 `.nwp`） |
| [`SHA256SUMS.txt`](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.2.0-rc.1/SHA256SUMS.txt) | — | 本次发行全部附件的 SHA-256 校验清单 |
| [`AskPane-1.2.0-rc.1-THIRD-PARTY-LICENSES.zip`](https://github.com/54cbwkbvm8-cloud/AskPane/releases/download/v1.2.0-rc.1/AskPane-1.2.0-rc.1-THIRD-PARTY-LICENSES.zip) | — | 第三方声明、Microsoft `.NET` 许可与开源组件许可归档 |

在 PowerShell 中核对安装包哈希：

```powershell
Get-FileHash .\AskPane-1.2.0-rc.1-Windows-x64-setup.exe -Algorithm SHA256
# 预期值：55d5e0924e441f4874b86e278a977aa68856294a40dee9a25f5ff7f9a0601ed1
```

**2. 安装或原地升级**：升级前请先从系统托盘彻底退出旧版并备份重要数据。支持全新安装，以及从 `1.1.0-rc.1`–`1.1.0-rc.4` 原地安全升级，旧版配置、历史与 DPAPI 密钥无损保留。运行需系统具备 Microsoft Edge WebView2 与 Visual C++ x64 运行库。

**3. 配置模型凭据**：打开「设置 → AI 模型」，在 DeepSeek、OpenAI、Anthropic、Google 或兼容服务任一选项卡填入你自己的 API Key 并保存（仅保存在当前 Windows 账户的 DPAPI 加密槽内）。本机截图 OCR 与离线语音转写无需 API Key。

**4. 开始提问与探索工作区**：使用全局快捷键随时唤出窗口（可在「设置 → 快捷键」查看与自定义）；按 <kbd>Enter</kbd> 发送、<kbd>Shift</kbd> + <kbd>Enter</kbd> 换行。需要操作本地目录或连接自托管云沙箱时，可在底栏切换至「本地电脑」或「云端电脑」。

> ⚠️ **未签名公开测试版提示**：本版为 `Pre-release` 候选版且尚未进行 Windows Authenticode 代码签名，首次运行可能触发 SmartScreen“未知发布者”提示。请仅从本官方仓库下载并核对 `SHA-256`，在充分了解风险且组织策略允许时自行运行；切勿关闭系统安全防护。

## 常见问题

<details>
  <summary><strong>支持哪些 AI 服务商？在线请求和费用如何结算？</strong></summary>

AskPane 不内置免费模型额度，也不代理计费。你需要自行向对应服务商申请 API Key 并在「设置 → AI 模型」中填入，所有请求由本机直连你配置的服务商，费用、速率限制与隐私政策以各厂商官网为准：

- **DeepSeek**：`deepseek-flash`、`deepseek-v4-pro`
- **OpenAI**：`gpt-6.3-astra`、`gpt-6.2-sol`、`gpt-6-luna`
- **Anthropic**：`claude-fable-5-2`、`claude-opus-5-6`、`claude-sonnet-5-6`、`claude-haiku-5-5`
- **Google Gemini**：`gemini-4-carbon`、`gemini-4-neon`、`gemini-4-hydrogen`（密钥仅走 `x-goog-api-key` 请求头，不拼入 URL query）
- **自定义兼容服务**：支持符合 OpenAI Chat Completions 协议的公网 HTTPS 地址（强制 TLS 校验、固定公网 IPv4、禁重定向）

点击「测试连接」也会向对应服务商发送一条短请求，可能产生极少量费用。

</details>

<details>
  <summary><strong>本地电脑模式和云端电脑模式安全吗？云端有免费主机吗？</strong></summary>

- **本地电脑模式**：内置受控文件系统工具严格限定在你绑定的项目目录或显式添加的白名单目录内，自动拒绝系统目录、AppData 核心目录、UNC 网络路径、符号链接及 `.env`/密钥文件；内置 Git 工具仅支持只读命令（`status` / `diff` / `log` / `branch`）。所有文件写入（带统一 Diff 预览）、文件删除、白名单命令（30s 超时 + Windows Job Object 隔离）与外部 MCP 写工具都会阻塞并等待你手动点击「批准执行」，全部调用记录在 `tool-audit-v1.json`。
- **云端电脑模式**：AskPane **不提供内置或免费托管云主机**，采用透明的 BYO（自备主机）模式。你可以按 [云端工作区协议 v1](docs/CLOUD_WORKSPACE_PROTOCOL.md) 自行在隔离 Docker / Linux 服务器部署仓库附带的 [`tools/cloud-workspace-server/server.py`](tools/cloud-workspace-server/server.py)，通过公网 HTTPS + Bearer 令牌安全对接。

</details>

<details>
  <summary><strong>跨对话记忆会额外烧 Token 或把敏感内容存起来吗？</strong></summary>

- **写入零额外大模型调用**：仅在你显式输入「记住：…」/「Remember: …」、点击消息存入确认或在「设置 → 记忆」手动添加时保存至本机 `memory-v1.json`（上限 50 条、单条 ≤ 120 字符），绝不后台静默总结附件或 OCR 全文。
- **严格预算与防泄露**：前后端双重拦截疑似 API Key、密码与令牌；新对话提问时按相关性最多召回 6 条且严格封顶 `≤ 800 UTF-8 字节`（约 300–400 tokens）。关闭记忆总开关后注入量为 `0`。详见 [隐私与数据说明](docs/ASKPANE_PRIVACY.md)。

</details>

<details>
  <summary><strong>桌宠为什么是静音的？语音模型和独立官网浏览器在哪里？</strong></summary>

- **静音 `.NET 10` 桌宠**：经项目所有者于 2026-12-22 确认原创授权，本版随附 `.NET 10` 桌宠及 15 个逐项核验的 `.nwp` 动画包；原有 3 个未核实来源的音频文件已从公开源码与发行包中彻底排除，因此公开版桌宠默认保持静音模式（0 音频文件）。
- **离线语音模型**：SenseVoiceSmall 模型权重体积较大且适用独立上游条款，不随安装包分发；可在「设置 → 语音」按需下载或手动导入并经 SHA-256 校验后离线使用。
- **独立官网浏览器组件**：仍作为历史可选扩展，不随主安装包分发。

</details>

<details>
  <summary><strong>配置、聊天历史、记忆和凭据保存在哪里？如何备份与卸载？</strong></summary>

| 数据类型 | 存储位置 | 说明 |
| --- | --- | --- |
| 外观、记忆、工作区与审计 | `%LOCALAPPDATA%\NaiwaModern\` | 含 `appearance-v1.json`、`memory-v1.json`、`projects-v1.json`、`plugins-v1.json`、`schedules-v1.json`、`mcp-servers-v1.json`、`tool-audit-v1.json` 及开启后的明文 SQLite 历史库 |
| AI 凭据与云端访问令牌 | `%APPDATA%\AIQuizOverlay\` | 沿用兼容目录，各厂商 Key 与云端令牌按目标绑定经 Windows DPAPI 加密存储 |
| 离线语音模型（按需下载） | `%APPDATA%\AIQuizOverlay\models\sensevoice-small-int8` | 固定 revision 与 SHA-256 校验，不随安装包分发 |

升级或卸载前请先从系统托盘退出 AskPane；如需彻底清理本机数据，可在应用内分别清除 API 凭据、记忆与聊天历史后再运行卸载程序。

</details>

<details>
  <summary><strong>v1.2.0-rc.1 的验收范围与已知限制是什么？</strong></summary>

| 检查维度 | 实测结果 |
| --- | --- |
| TypeScript (`tsc --noEmit`) / ESLint | 0 错误、0 警告 |
| 前端 Vitest 单元测试 | **74 / 74** 通过（20 个测试文件） |
| Windows Python 侧车与云端参考服务端测试 | **62 / 62** 通过 |
| Windows AMD64 Rust（`fmt` / `clippy -D warnings` / tests） | **64 / 64** 通过（含 `.NET 10` 静音桌宠命名管道） |
| 桌宠分发校验（`test_pet_distribution.py`） | **2 / 2** 通过（15 个 `.nwp`、0 音频文件） |
| 隔离安装与原地升级 | 全新安装、`1.1.0-rc.4 → 1.2.0-rc.1`、`1.1.0-rc.1 → 1.2.0-rc.1` 全部通过（377 项载荷一致） |
| Windows 11 ARM64（x64 仿真）200% DPI 实机回环 | Flow A & Flow B 全部 **PASS**，退出后受管残留进程 `0` |

**诚实列明未测与已知边界**：物理 AMD64 真机、非 200% 或多屏混合 DPI、真实付费外部厂商线上 API、外部第三方真实 stdio MCP 可执行程序、公网 HTTPS Docker 云主机实机部署、真实麦克风硬件输入以及 Windows Authenticode 代码签名均尚未在本次隔离环境中验证；OCR 识别在复杂版面下仍建议人工校对后再发送。

</details>

<details>
  <summary><strong>源码目录结构与本地开发检查</strong></summary>

现代桌面版源码位于 `naiwa/`（保留兼容性目录名），自托管云端沙箱参考服务端位于 `tools/cloud-workspace-server/`：

- 前端界面（React + TypeScript + Vite）：[`naiwa/desktop/naiwa/src/`](naiwa/desktop/naiwa/src)
- 桌面宿主（Tauri 2 + Rust）：[`naiwa/desktop/naiwa/src-tauri/`](naiwa/desktop/naiwa/src-tauri)
- AI 侧车与多厂商适配器（Python）：[`naiwa/app/src/ai_quiz_overlay/services/`](naiwa/app/src/ai_quiz_overlay/services)
- 原创静音桌宠工程（.NET 10）：[`naiwa/desktop/pet/`](naiwa/desktop/pet)
- 云端沙箱参考服务端与协议：[`tools/cloud-workspace-server/`](tools/cloud-workspace-server) · [`docs/CLOUD_WORKSPACE_PROTOCOL.md`](docs/CLOUD_WORKSPACE_PROTOCOL.md)

```bash
# 前端类型检查、Lint 与单元测试
cd naiwa/desktop/naiwa
npm ci
npm run check
npm run lint
npm test

# Python 侧车与云端参考服务端测试
cd ../../app
pytest

# Windows AMD64 Rust 宿主检查与测试
cd ../desktop/naiwa/src-tauri
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test --target x86_64-pc-windows-msvc
```

完整 Windows x64 构建步骤请参阅 [naiwa/README.md](naiwa/README.md)。

</details>

## Star History

如果 AskPane 对你的日常效率有所帮助，欢迎点一颗 [Star](https://github.com/54cbwkbvm8-cloud/AskPane) 支持项目演进。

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
  <sub><a href="LICENSE">MIT License</a> · <a href="THIRD_PARTY_NOTICES.md">第三方声明</a> · <a href="docs/ASKPANE_PRIVACY.md">隐私与数据</a> · <a href="docs/PROGRESS.md">开发进度</a> · <a href="CHANGELOG.md">更新日志</a> · <a href="README_EN.md">English</a></sub>
</p>

AskPane 源代码以 [MIT 许可证](LICENSE) 发布；第三方运行时、开源依赖与原创品牌/桌宠素材适用各自随附声明（详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 [NOTICE.md](naiwa/desktop/naiwa/distribution/NOTICE.md)）。本项目与 DeepSeek、OpenAI、Anthropic、Google 或 Microsoft 无官方隶属关系，不授予任何第三方商标或服务权利。
