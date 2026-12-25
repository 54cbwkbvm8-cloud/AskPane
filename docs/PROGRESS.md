# AskPane 开发进度

## v1.2.0-rc.2 · 2026-12-25

**状态：Windows x64 未签名公开预发布（Pre-release）；稳定版仍为 `v1.0.0`，详见 [Releases](https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.2.0-rc.2)。**

- **公开同步方式**：基于公开仓库 `main`（`v1.2.0-rc.1`）增量选择性集成，同步 `1.2.0-rc.2` 全部四批次可公开源码、测试、零依赖本地认证服务端（`tools/auth-server/`）、认证服务文档（[AUTH_SERVER_README.md](AUTH_SERVER_README.md)）与第三方声明，不导入私有开发分支历史、内部交接脚本或本机路径。
- **核心能力跃升（四批次全链路落地）**：
  - **界面精修、整窗统一透明与智能欢迎页**：20%–100% 整窗统一透明度（无局部白块割裂）、移除冗余「控件强度」并无损兼容旧 `emphasis` 配置、修复「AI 模型」供应商卡片内边距、移除侧栏底部分隔线并将「设置」移至用户行最右侧、新增侧栏多级项目文件夹菜单、用户与 AskPane 消息操作栏统一 `25px / 13px` 基线且左缘与 `"A"` 严格同列对齐、移除常驻插件栏改为输入框 `@` 按需唤起、新增分时段亲切问候与 48 条双语词库零 Token 去重智能推荐。
  - **冷启动手写动画、双模式登录与 2 步轻引导**：冷启动展示圆角 Logo + 仿 iOS `"hello"` 风格手写描边动画（支持跳过与「减少动画」降级）；支持「账号登录」（左下忘记密码 / 右下注册，配套零重依赖 SQLite 托管认证服务端，密码采用加盐 `scrypt`/`pbkdf2_hmac`，令牌 DPAPI 加密，退出零残留，支持切换公网 HTTPS 生产地址）与「API 登录」（填昵称即可进入）；首次登录提供 2 步轻引导（职位/语气/深度个性化设定 + 零 API 交互式表格教学动画）。
  - **工作模式 4 档二级权限控制**：底栏「本地电脑」「云端电脑」新增参考 Claude/Codex 的 4 档二级权限——`仅规划 / 只读（read_only）`、`每次询问（ask，默认）`、`自动编辑（auto_edit）`、`完全允许（full_allow，首次切换强提示确认且始终受白名单防穿越、`.env`/密钥黑名单、危险命令拦截、Job Object 与全量审计约束）`。
  - **Claude / Codex 兼容插件、技能（Skills）、GitHub 市场、MCP 导入与 `@` 唤起**：侧栏「插件」升级为 `插件 | 技能（Skills）| 插件市场` 三栏，支持创建自定义插件与标准 `skills/<slug>/SKILL.md`，兼容导入 Claude（`.claude-plugin/plugin.json`、`skills/*/SKILL.md`、`commands/*.md`、`.mcp.json`）与 Codex（插件/技能、`config.toml` `[mcp_servers.*]`），支持通过 `owner/repo` 或 GitHub URL 接入 GitHub 市场并一键安装声明式包；外部 MCP 导入强制进入 `待审核` 状态；输入框输入 `@` 统一按需唤起并注入当轮上下文。
- **自动化测试与实机验收摘要**：
  - 前端：`tsc --noEmit`、`eslint` 0 错误 0 警告，Vitest **88/88**（24 测试文件），`vite build` 通过，`test_pet_distribution.py` **2/2** 通过。
  - Python 后端：Windows Python **136/136**（15 模块，含本地认证服务与 GitHub 市场）全部通过；冻结 `naiwa-ai.exe --auth-server` 独立启动通过。
  - Rust 宿主：Windows AMD64 `cargo fmt --check`、`cargo clippy --all-targets -- -D warnings` 全部通过；`cargo test --release -- --test-threads=1` **69/70** 通过（唯一未过项 `pet::tests::existing_pet_v1_owns_pid_connects_reconnects_and_exits` 仅因非交互式远程会话缺少桌面窗口超时，桌宠二进制与 `1.2.0-rc.1` 逐字节一致）。
  - 安装与升级：隔离全新安装、`1.2.0-rc.1 → 1.2.0-rc.2` 与 `1.1.0-rc.1 → 1.2.0-rc.2` 三路径均通过，`379` 项运行时载荷一致（15 个原创 `.nwp`、0 音频文件、10 尺寸浅色 `app.ico` 完好）。
  - Windows 11 ARM64（x64 仿真）200% DPI 实机回环验收：全流程覆盖冷启动动画、双模式登录与找回密码、2 步引导、60% 整窗透明、侧栏多级项目树、三栏插件/技能/市场、Claude/Codex MCP 导入待审核、`@` 唤起与双注入、消息操作栏对齐、四档权限二级菜单及 `read_only` / `ask` / `auto_edit` 实盘行为、深色英文对照，退出后受管残留进程 `0`。
- **发行产物**：未签名 NSIS 安装程序 `AskPane-1.2.0-rc.2-Windows-x64-setup.exe`（`231,263,123 B` / `220.55 MiB`，SHA-256 `7b8f01e54e2b6906d7c1ac77bf3bb7527f2ca037827033f2d2cad3b6b8e43d5f`），附 `SHA256SUMS.txt` 与第三方许可归档。
- **未验证与已知边界**：物理 AMD64 真机、非 200%／多屏混合 DPI、真实付费外部厂商 API、公网真实 GitHub 仓库实网拉取、公网 HTTPS 生产认证服务部署、第三方真实外部 stdio MCP 可执行程序、真实麦克风输入与 Authenticode 代码签名尚未在隔离环境中验证。

## v1.2.0-rc.1 · 2026-12-24

**状态：历史公开预发布，见 [Releases](https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.2.0-rc.1)。**

- 完整落地多厂商多模型与四档思考强度、项目/插件/定时/扩展（含 stdio MCP）持久化后端、本地电脑人工审批代理与 BYO 云端电脑协议及自托管参考服务端；前端 Vitest 74/74、Python 62/62、AMD64 Rust 64/64、桌宠分发 2/2；三路径安装升级与 200% DPI Flow A/B 实机回环全部通过。

## v1.1.0-rc.4 · 2026-12-22

**状态：历史公开预发布，见 [Releases](https://github.com/54cbwkbvm8-cloud/AskPane/releases/tag/v1.1.0-rc.4)。**

- 引入底栏三联选择器、四档思考强度、实时简体中文 / English 切换、跨对话低 Token 本机记忆（≤ 800 B 硬上限，实测 85 B、关闭后 0 B）、十尺寸静态浅色图标与运行态主题联动，并整合 RC.2 静音 `.NET 10` 桌宠与 RC.3 界面改进。

## RC.3 / RC.2 / RC.1

RC.3（本地候选）整合会话顶栏、底栏菜单、浅深主题标识与升级兼容。RC.2（本地候选）恢复静音桌宠、改进欢迎页、滑块与快捷键布局。两者未单独创建 GitHub Release。RC.1（已公开预发布）是更名后首个公开候选版，不含桌宠。

早期 P0–P7、M0–M5 的历史见 [开发时间线](../naiwa/DEVELOPMENT_HISTORY.md) 与 [更新日志](../CHANGELOG.md)。公开记录不包含内部运行日志、测试机身份或本机文件路径。
