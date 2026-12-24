# AskPane 开发进度

## v1.2.0-rc.1 · 2026-12-24

**状态：Windows x64 未签名公开预发布（Pre-release）；稳定版仍为 `v1.0.0`，详见 [Releases](https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.2.0-rc.1)。**

- **公开同步方式**：基于公开仓库 `main` 增量选择性集成，同步 `1.2.0-rc.1` 四个功能阶段的完整可公开源码、测试、自托管云端工作区参考服务端、协议文档与第三方声明，不导入私有开发分支历史或内部环境脚本。
- **核心能力全面落地（原 RC.4 7 项预览能力全部接入真实后端）**：
  - **多厂商多模型 & 四档思考强度**：接入 DeepSeek、OpenAI、Anthropic、Google Gemini（仅走 `x-goog-api-key` 请求头）与自定义公网 HTTPS 兼容服务；各厂商独立 Windows DPAPI 加密 Key 槽，四档思考强度（关闭 / 低 / 中 / 高）实时同步并按各厂商协议映射。
  - **工作区持久化模块**：项目（原生目录选择与安全校验、专属指令注入、会话归属）、插件（4 项内置工具含 SSRF 防护网页摘要阅读器、本地代码审阅、表格清洗、学术引用 + 声明式 JSON 导入）、定时（Tokio 后台调度、0 费本地提醒默认、显式计费授权 AI 任务与熔断保护）、扩展（本机 OCR/语音/桌宠实时状态、标准 stdio MCP 客户端、受控文件系统与只读 Git 工具 + 审计日志）。
  - **本地电脑 & 云端电脑双模式**：本地电脑提供 8 步结构化工具调用循环，所有文件写入（Diff 预览）、删除、白名单命令与外部 MCP 写操作强制人工审批；云端电脑开放 BYO HTTPS 沙箱协议（见 [CLOUD_WORKSPACE_PROTOCOL.md](CLOUD_WORKSPACE_PROTOCOL.md)）并随仓库提供零外部依赖自托管参考服务端（`tools/cloud-workspace-server/`）。
- **自动化测试与实机验收摘要**：
  - 前端：`tsc --noEmit`、`eslint` 0 错误 0 警告，Vitest **74/74**（20 测试文件），`vite build` 通过，`test_pet_distribution.py` **2/2** 通过。
  - 后端与宿主：Windows Python 侧车 **62/62** 通过；Windows AMD64 Rust `cargo fmt --check`、`cargo clippy --all-targets -- -D warnings` 与 **64/64** 测试（含实机 `.NET 10` 静音桌宠命名管道）全部通过。
  - 安装与升级：隔离全新安装、`1.1.0-rc.4 → 1.2.0-rc.1` 与 `1.1.0-rc.1 → 1.2.0-rc.1` 三路径均通过，377 项运行时载荷一致（15 个原创 `.nwp`、0 音频文件、10 尺寸浅色 `app.ico` 核验通过）。
  - Windows 11 ARM64（x64 仿真）200% DPI 实机回环验收：Flow A（4 厂商链路与思考强度、项目指令、网页摘要、定时试运行）与 Flow B（扩展状态、本地电脑只读 + 审批 Diff 写入与双条审计、云端自托管服务端 SSE 日志、英文/深色对照）均 **PASS**，退出后受管残留进程 `0`。
- **发行产物**：未签名 NSIS 安装程序 `AskPane-1.2.0-rc.1-Windows-x64-setup.exe`（`230,340,182 B` / `219.67 MiB`，SHA-256 `55d5e0924e441f4874b86e278a977aa68856294a40dee9a25f5ff7f9a0601ed1`），附 `SHA256SUMS.txt` 与第三方许可归档。
- **未验证与已知边界**：物理 AMD64 真机、非 200%／多屏混合 DPI、真实付费外部厂商 API、第三方真实外部 stdio MCP 可执行程序、公网 HTTPS Docker 云主机实机部署、真实麦克风输入与 Authenticode 代码签名尚未在隔离环境中验证。

## v1.1.0-rc.4 · 2026-12-22

**状态：历史公开预发布，见 [Releases](https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.1.0-rc.4)。**

- 引入底栏三联选择器、四档思考强度、实时简体中文 / English 切换、跨对话低 Token 本机记忆（≤ 800 B 硬上限，实测 85 B、关闭后 0 B）、十尺寸静态浅色图标与运行态主题联动，并整合 RC.2 静音 `.NET 10` 桌宠与 RC.3 界面改进。
- 前端 Vitest 67/67、Python 49/49、AMD64 Rust 50/50、桌宠分发 2/2；全新及 RC.1/RC.2/RC.3 原地升级与 200% DPI 实机回环均通过。

## RC.3 / RC.2 / RC.1

RC.3（本地候选）整合会话顶栏、底栏菜单、浅深主题标识与升级兼容。RC.2（本地候选）恢复静音桌宠、改进欢迎页、滑块与快捷键布局。两者未单独创建 GitHub Release。RC.1（已公开预发布）是更名后首个公开候选版，不含桌宠。

早期 P0–P7、M0–M5 的历史见 [开发时间线](../naiwa/DEVELOPMENT_HISTORY.md) 与 [更新日志](../CHANGELOG.md)。公开记录不包含内部运行日志、测试机身份或本机文件路径。
