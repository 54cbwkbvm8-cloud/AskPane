# AskPane · 隐私与数据 / Privacy and data

本说明适用于 Windows x64 `1.2.0-rc.1`。请勿在公开 Issue 贴出密钥、令牌、完整日志、私人附件或聊天记录。

- **多厂商在线请求**：发送时，问题、选定的项目指令、插件上下文、确认分享的文件/图片及启用后的记忆片段会发往你当前选择并配置的服务商（DeepSeek、OpenAI、Anthropic、Google Gemini 或自定义公网 HTTPS 兼容服务）。测试连接会发送简短请求。各服务商的费用、留存政策及服务条款由对应第三方决定。所有在线链路默认强制 HTTPS、TLS 校验、`trust_env=False` 与禁重定向；Google API Key 严格仅通过 `x-goog-api-key` 请求头传输，不拼入 URL query。
- **截图与附件**：OCR 在本机执行。发送识别文字与上传原图是相互独立的操作。发送附件前会展示解析范围，请确认不包含敏感信息或无权分享的内容。
- **离线语音**：按需下载或导入 SenseVoiceSmall 模型。录音在设备本机转写，编辑后发送的文字按普通在线请求处理；下载模型时会连接所选模型托管站点。
- **历史与工作区本地数据**：聊天历史默认关闭；开启后明文 SQLite 数据库位于 `%LOCALAPPDATA%\NaiwaModern`。项目（`projects-v1.json`）、插件（`plugins-v1.json`）、定时任务与记录（`schedules-v1.json`）、MCP 配置（`mcp-servers-v1.json`）及受控工具审计日志（`tool-audit-v1.json`，上限 100 条）均保存在 `%LOCALAPPDATA%\NaiwaModern`。关闭历史记录不会删除已有数据，请使用应用内清空功能；普通删除不保证存储介质物理擦除。
- **跨对话本机记忆**：显式保存到本机 `memory-v1.json`（上限 50 条、单条 ≤ 120 字符），零额外大模型调用写入，自动拦截疑似密钥/密码且不自动存储附件或 OCR 原文；启用后按相关性召回最多 6 条且严格封顶 `≤ 800 UTF-8 字节`（约 300–400 tokens）随系统提示发送，关闭后注入为 `0`。
- **插件、定时与受控代理**：
  - **网页摘要阅读器**：仅在你显式确认 URL 后发起公网 HTTPS 抓取（固定公网 IPv4、禁内网/回环/保留 IP、禁重定向、体积与超时上限），清理 `<script>`/`<style>` 后由你确认再带入对话。
  - **定时任务**：默认创建 0 API 费用的「本地提醒」；「AI 定时执行」强制在创建/启用时显式勾选计费授权，内建并发锁、90 秒超时与连续失败 3 次自动暂停熔断。
  - **本地电脑与 MCP 工具**：内置受控文件系统工具仅限项目绑定目录或显式加入的白名单目录（拒绝系统目录、AppData 核心目录、UNC 路径、符号链接与 `.env`/密钥文件）；所有写文件（带 Diff 预览）、删文件、白名单受控命令及外部 MCP 写操作均须点击「批准执行」后才执行，并记录审计日志。
  - **云端电脑（BYO 远端沙箱）**：不内置托管云主机；需用户自行配置公网 HTTPS 兼容服务端（见 [云端工作区协议](CLOUD_WORKSPACE_PROTOCOL.md)），访问令牌按端点经 Windows DPAPI 绑定加密保存。
- **凭据保护**：`%APPDATA%\AIQuizOverlay` 沿用兼容路径；各 AI 服务商 Key 与云端访问令牌按服务商/目标地址分别使用当前 Windows 账户的 **DPAPI** 加密存储。DPAPI 不保护未加密的聊天历史库，也不能防御同一系统账户下的恶意软件。
- **退出、升级与卸载**：隐藏到托盘不会退出后台进程。升级前请从托盘彻底退出旧版并备份重要数据。卸载前如需清理敏感数据，请在应用内分别删除密钥、记忆与历史记录。

## English

This notice applies to AskPane `1.2.0-rc.1` (Windows x64). Never post API keys, tokens, full logs, private attachments, or personal conversations in public GitHub issues.

- **Multi-provider online requests**: Prompts, active project instructions, confirmed plugin contexts, approved attachments/images, and enabled memory snippets are sent only to the provider you configure and select (DeepSeek, OpenAI, Anthropic, Google Gemini, or a public HTTPS compatible endpoint). Connection tests send a short probe request. Provider pricing, retention, and terms apply. All production requests enforce public HTTPS, TLS verification, `trust_env=False`, and no redirects; Google keys are sent exclusively via the `x-goog-api-key` header and never in URL query strings.
- **OCR, attachments & offline speech**: OCR and SenseVoice transcription run locally on your device. Uploading an image is separate from sending extracted text. Voice model downloads contact the selected model host only when initiated by you.
- **Local history & workspace data**: Chat history is off by default; when enabled, SQLite history in `%LOCALAPPDATA%\NaiwaModern` is **not encrypted**. Projects (`projects-v1.json`), Plugins (`plugins-v1.json`), Schedules (`schedules-v1.json`), stdio MCP configs (`mcp-servers-v1.json`), and tool audit logs (`tool-audit-v1.json`, capped at 100 entries) are stored locally under `%LOCALAPPDATA%\NaiwaModern`.
- **Cross-chat local memory**: Stored locally in `memory-v1.json` (up to 50 entries, 120 chars each) with zero extra LLM calls on write. Suspected secrets are blocked, and attachments/OCR dumps are never auto-saved. When enabled, up to 6 relevant snippets capped at **≤ 800 UTF-8 bytes** accompany the system prompt; disabling memory injects zero bytes.
- **Plugins, Schedules, Local & Cloud Computer**: Web Reader fetches public HTTPS pages only after explicit confirmation with SSRF protections (pinned public IPv4, no redirects/private IPs, size/timeout caps). Schedules default to zero-cost local reminders; AI scheduled tasks require explicit billing consent and include concurrency locks, a 90s timeout, and a 3-failure circuit breaker. Local Computer restricts filesystem tools to project/allowlisted directories (blocking system dirs, UNC paths, symlinks, and `.env`/secret files) and enforces explicit human approval (with diff preview) for every file write, deletion, allowlisted command, or external MCP write. Cloud Computer follows the open BYO HTTPS sandbox protocol ([CLOUD_WORKSPACE_PROTOCOL.md](CLOUD_WORKSPACE_PROTOCOL.md)) with endpoint-bound DPAPI tokens.
- **Credentials**: Each provider key and cloud token is stored in its own Windows DPAPI-protected slot for the current Windows account (compatible path under `%APPDATA%\AIQuizOverlay`). DPAPI does not encrypt SQLite chat history or defend against malware running under the same Windows account. Exit via the tray and back up your profile before upgrading or uninstalling.
