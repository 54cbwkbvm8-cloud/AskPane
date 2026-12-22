# AskPane · 隐私与数据 / Privacy and data

本说明适用于 Windows x64 1.1.0-rc.4。请勿在公开 Issue 贴出密钥、完整日志、私人附件或聊天记录。

- **在线请求**。发送时，问题、选定的上下文、提示词及确认分享的内容会发往配置的服务商。测试连接会发送简短请求。第三方的费用、保留政策及适用条款由其决定。
- **截图和文件**。OCR 在本机执行。发送识别文字与上传图片是两种操作。确认发送前请核对内容，包括截断和跳过的部分。请勿提交包含敏感信息或无权分享的文件。模型回复可能引用输入。
- **语音**。按需下载或导入语音模型。录音在设备上转写，编辑后发送的文字按在线请求处理。下载模型会连接相应托管站点。
- **历史与设置**。历史默认关闭。开启后明文 SQLite 数据库位于 %LOCALAPPDATA%\NaiwaModern。关闭保存不会删除已有记录，请另行清空。普通删除不保证从介质永久擦除。外观、头像、背景等个人设置可以保存在设备上。
- **跨对话记忆**。显式保存到本机 memory-v1.json；相关片段最多 800 UTF-8 字节，启用时随系统提示发送，关闭后不注入；不自动保存附件全文或 OCR 大段原文。
- **凭据**。%APPDATA%\AIQuizOverlay 下的服务配置与凭据沿用兼容路径。保存的密钥由 Windows DPAPI 保护。这不保护整个历史库，也不能防御同一用户下的恶意软件。更换服务时请先核实地址。
- **退出和升级**。隐藏到托盘不会退出进程。升级前退出旧版，保留数据备份。卸载前如要清理数据，请在应用内分别删除密钥和历史，注意与旧版共享目录。

## English

The Windows RC sends submitted prompts, selected context, instructions and confirmed content to your chosen AI service. A connection test also sends a request. Provider terms, retention and fees apply. Check shared content for sensitive information. Responses may quote it.

OCR and speech transcription run locally. Sharing an image is separate from sending text. Model downloads contact the selected host. History is off by default. If enabled, local SQLite history is **not encrypted**. Disabling history does not erase it. Windows DPAPI protects saved keys for the current account, not the entire profile. Use the app’s separate history and key deletion controls. Deletion is not a guarantee of secure erasure. Exit via the tray and back up compatible profiles before upgrading. Never post private data in Issues.

Memory is stored locally in memory-v1.json. When enabled, relevant snippets are sent with the system prompt (at most 800 UTF-8 bytes); disabling it injects zero bytes. Attachments and OCR text are not automatically stored in memory.
