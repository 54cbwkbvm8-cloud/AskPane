# AskPane · 隐私与数据 / Privacy and data

本说明适用于 Windows x64 `1.2.0-rc.2`。请勿在公开 Issue 贴出密钥、令牌、完整日志、私人附件或聊天记录。

- **双模式登录与本地认证服务**：
  - **账号登录**：默认托管本机零外部依赖 SQLite 认证服务（`http://127.0.0.1:18420`，源码见 [`tools/auth-server/`](../tools/auth-server/)，规范见 [AUTH_SERVER_README.md](AUTH_SERVER_README.md)），密码与恢复口令采用独立 16 字节随机盐 + `scrypt`（或 `PBKDF2-HMAC-SHA256` 260,000 轮）哈希保存，服务端仅存会话令牌的 `SHA-256` 摘要；客户端会话令牌由 Windows **DPAPI** 加密保存，应用退出时随 Windows Job Object 回收托管进程（0 残留）。亦可切换至自托管公网 HTTPS 生产认证服务。
  - **API 登录**：无需注册远程账号，仅需填写本机显示昵称（及可选 API Key）即可进入使用。
- **多厂商在线请求**：发送时，问题、用户画像（职位/语气/深度）、选定的项目指令、通过 `@` 主动唤起的插件/技能上下文、确认分享的文件/图片及启用后的记忆片段会发往你当前选择并配置的服务商（DeepSeek、OpenAI、Anthropic、Google Gemini 或自定义公网 HTTPS 兼容服务）。测试连接会发送简短请求。各服务商的费用、留存政策及服务条款由对应第三方决定。所有在线链路默认强制 HTTPS、TLS 校验、`trust_env=False` 与禁重定向；Google API Key 严格仅通过 `x-goog-api-key` 请求头传输，不拼入 URL query。
- **截图与附件**：OCR 在本机执行。发送识别文字与上传原图是相互独立的操作。发送附件前会展示解析范围，请确认不包含敏感信息或无权分享的内容。
- **离线语音**：按需下载或导入 SenseVoiceSmall 模型。录音在设备本机转写，编辑后发送的文字按普通在线请求处理；下载模型时会连接所选模型托管站点。
- **历史与工作区本地数据**：聊天历史默认关闭；开启后明文 SQLite 数据库位于 `%LOCALAPPDATA%\NaiwaModern`。项目（`projects-v1.json`）、插件（`plugins-v1.json`）、自定义技能（`skills/<slug>/SKILL.md`）、市场配置、定时任务与记录（`schedules-v1.json`）、MCP 配置（`mcp-servers-v1.json`）及受控工具审计日志（`tool-audit-v1.json`）均保存在 `%LOCALAPPDATA%\NaiwaModern`。关闭历史记录不会删除已有数据，请使用应用内清空功能；普通删除不保证存储介质物理擦除。
- **跨对话本机记忆**：显式保存到本机 `memory-v1.json`（上限 50 条、单条 ≤ 120 字符），零额外大模型调用写入，自动拦截疑似密钥/密码且不自动存储附件或 OCR 原文；启用后按相关性召回最多 6 条且严格封顶 `≤ 800 UTF-8 字节`（约 300–400 tokens）随系统提示发送，关闭后注入为 `0`。
- **插件、技能、GitHub 市场与 MCP 安全底线**：
  - **网页摘要阅读器**：仅在你显式确认 URL 后发起公网 HTTPS 抓取（固定公网 IPv4、禁内网/回环/保留 IP、禁重定向、体积与超时上限），清理 `<script>`/`<style>` 后由你确认再带入对话。
  - **Claude / Codex 兼容导入与 GitHub 插件市场**：市场仅通过公网 HTTPS + 固定 IPv4 访问 `api.github.com` / `raw.githubusercontent.com`（禁重定向与体积上限），仅安装声明式 JSON / `SKILL.md` / Markdown 指令，绝不静默执行外部脚本或 Hook；通过 `@` 主动唤起时才在当轮注入上下文，未唤起消耗 `0` 额外 Token。
  - **外部 MCP 导入审核**：从 Claude `.mcp.json` 或 Codex `config.toml` 导入的 MCP Server 强制进入 `待审核` 状态，禁用 Shell 包装器，须经人工审核放行后才可启动，且全部纳入 Windows Job Object 隔离。
- **工作模式四档权限与受控代理**：
  - **本地电脑四档权限**：支持 `仅规划 / 只读（read_only）`、`每次询问（ask，默认）`、`自动编辑（auto_edit）`、`完全允许（full_allow，首次切换强提示确认）`。无论处于何档，均强制受限于项目/白名单目录边界（拒绝系统目录、AppData 核心目录、UNC 路径、符号链接与 `.env`/密钥文件）、危险命令与 Git 写操作拦截、Windows Job Object 隔离及全量审计日志。
  - **定时任务**：默认创建 0 API 费用的「本地提醒」；「AI 定时执行」强制在创建/启用时显式勾选计费授权，内建并发锁、90 秒超时与连续失败 3 次自动暂停熔断。
  - **云端电脑（BYO 远端沙箱）**：不内置托管云主机；需用户自行配置公网 HTTPS 兼容服务端（见 [云端工作区协议](CLOUD_WORKSPACE_PROTOCOL.md)），访问令牌按端点经 Windows DPAPI 绑定加密保存。
- **凭据保护**：`%APPDATA%\AIQuizOverlay` 沿用兼容路径；各 AI 服务商 Key、账号会话令牌与云端访问令牌按服务商/目标地址分别使用当前 Windows 账户的 **DPAPI** 加密存储。DPAPI 不保护未加密的聊天历史库，也不能防御同一系统账户下的恶意软件。
- **退出、升级与卸载**：隐藏到托盘不会退出后台进程。升级前请从托盘彻底退出旧版并备份重要数据。卸载前如需清理敏感数据，请在应用内分别删除密钥、记忆与历史记录。

## English

This notice applies to AskPane `1.2.0-rc.2` (Windows x64). Never post API keys, tokens, full logs, private attachments, or personal conversations in public GitHub issues.

- **Dual login & local auth server**: Account Login uses a managed, zero-dependency local SQLite auth server (`http://127.0.0.1:18420`, source in [`tools/auth-server/`](../tools/auth-server/), spec in [AUTH_SERVER_README.md](AUTH_SERVER_README.md)) with salted `scrypt`/`PBKDF2-HMAC-SHA256` password hashing and `SHA-256`-hashed session tokens; client tokens are encrypted with Windows DPAPI, and the managed process runs inside a Windows Job Object (zero leftovers on exit). You can also switch to a self-hosted public HTTPS auth endpoint, or use **API Login** with just a local display nickname.
- **Multi-provider online requests**: Prompts, onboarding preferences (role/tone/depth), active project instructions, `@`-invoked plugin/skill contexts, approved attachments/images, and enabled memory snippets are sent only to the provider you configure and select (DeepSeek, OpenAI, Anthropic, Google Gemini, or a public HTTPS compatible endpoint). All production requests enforce public HTTPS, TLS verification, `trust_env=False`, and no redirects; Google keys are sent exclusively via the `x-goog-api-key` header and never in URL query strings.
- **OCR, attachments & offline speech**: OCR and SenseVoice transcription run locally on your device. Uploading an image is separate from sending extracted text. Voice model downloads contact the selected model host only when initiated by you.
- **Local history & workspace data**: Chat history is off by default; when enabled, SQLite history in `%LOCALAPPDATA%\NaiwaModern` is **not encrypted**. Projects (`projects-v1.json`), Plugins (`plugins-v1.json`), Skills (`skills/<slug>/SKILL.md`), Schedules (`schedules-v1.json`), stdio MCP configs (`mcp-servers-v1.json`), and tool audit logs (`tool-audit-v1.json`) are stored locally under `%LOCALAPPDATA%\NaiwaModern`.
- **Cross-chat local memory**: Stored locally in `memory-v1.json` (up to 50 entries, 120 chars each) with zero extra LLM calls on write. Suspected secrets are blocked, and attachments/OCR dumps are never auto-saved. When enabled, up to 6 relevant snippets capped at **≤ 800 UTF-8 bytes** accompany the system prompt; disabling memory injects zero bytes.
- **Skills, GitHub marketplace, MCP review & 4-tier agent permissions**: Marketplace imports enforce public HTTPS with pinned IPv4 to `api.github.com` / `raw.githubusercontent.com`, allow only declarative JSON / `SKILL.md` / Markdown files, and never silently execute external scripts or hooks. Imported Claude `.mcp.json` / Codex `config.toml` servers always start in **Pending Review** with shell wrappers blocked. Local Computer supports 4 permission levels (`read_only`, `ask` default, `auto_edit`, `full_allow` with explicit risk confirmation), while always preserving workspace allowlists, symlink/`.env`/secret blocks, dangerous command guards, Windows Job Objects, and full audit logging. Cloud Computer follows the open BYO HTTPS sandbox protocol ([CLOUD_WORKSPACE_PROTOCOL.md](CLOUD_WORKSPACE_PROTOCOL.md)) with endpoint-bound DPAPI tokens.
- **Credentials**: Provider keys, account tokens, and cloud tokens are stored in independent Windows DPAPI slots for the current Windows account (compatible path under `%APPDATA%\AIQuizOverlay`). DPAPI does not encrypt SQLite chat history or defend against malware running under the same Windows account. Exit via the tray and back up your profile before upgrading or uninstalling.
