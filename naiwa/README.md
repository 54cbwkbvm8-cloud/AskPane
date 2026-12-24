# AskPane · Windows source

[中文首页](../README.md) · [English](../README_EN.md) · [更新记录](../CHANGELOG.md) · [反馈](https://github.com/54cbwkbvm8-cloud/AskPane/issues)

公开版以 [desktop/naiwa](desktop/naiwa) 为入口。目录中的 naiwa 是兼容路径。根目录旧版 Python/Qt 工程、原型和阶段报告留作历史对照，请勿用它们构建当前发行版。

| 模块 | 职责 |
| --- | --- |
| [React](desktop/naiwa/src) | 统一聊天、多厂商设置、项目/插件/定时/扩展、本地审批与云端日志界面 |
| [Tauri / Rust](desktop/naiwa/src-tauri) | 窗口、快捷键、截图 OCR、SQLite、记忆、工作区持久化、stdio MCP、受控代理、进程与权限管理 |
| [Python](app/src/ai_quiz_overlay/services) | DeepSeek/OpenAI/Anthropic/Google/兼容服务流式适配器、网页阅读器、附件/表格/引用工具、离线语音与 DPAPI 凭据管理 |
| [云端工作区协议](../docs/CLOUD_WORKSPACE_PROTOCOL.md) · [参考服务端](../tools/cloud-workspace-server) | BYO 远端沙箱 HTTPS 协议 v1 与零外部依赖自托管实现 |
| [协议](docs/AI_SERVICE_PROTOCOL.md) · [本机历史](docs/CHAT_DATA.md) | 内部侧车接口、取消和数据边界 |
| [发行许可](desktop/naiwa/distribution/NOTICE.md) | 随包许可、源码和排除项 |

## 在 Windows x64 构建

使用全新工作目录，安装 MSVC C++ 工作负载和 Windows SDK、WebView2、Rust MSVC、Node 24、.NET 10 SDK 与 CPython 3.11 x64，并严格使用项目锁文件。下列命令展示了现代版构建骨架（完整 `1.2.0-rc.1` 安装包还需组装经校验的 `.NET 10` 静音桌宠运行时、15 个原创 `.nwp` 动画包及包含 `rc1..rc4-installed.tsv` 的升级守卫）。不要设置历史私有预览环境变量。

```powershell
py -3.11-64 -m venv .venv
$python = (Resolve-Path .venv\Scripts\python.exe).Path
& $python -m pip install --require-hashes -r app\requirements-build-hashes.txt
Set-Location desktop\naiwa
npm ci
npm run check
npm run lint
npm test
npm run tauri -- build --target x86_64-pc-windows-msvc --no-bundle -- --locked
$build = Join-Path $PWD 'src-tauri\gen\workers'
.\tools\stage-ai.ps1 -Python $python -Output $build -WithAttachments
$target = 'src-tauri\target\x86_64-pc-windows-msvc\release'
$stage = Join-Path $PWD 'src-tauri\release-runtime'
& $python tools\assemble-runtime.py "$target\AskPane.exe" "$build\production\naiwa-ai" - $stage --public-notices distribution
.\tools\upgrade\build-guard.ps1 -Manifest "$stage.manifest.json" -Output "$PWD\src-tauri\gen\upgrade\NaiwaGuard.exe"
npm run tauri -- bundle --target x86_64-pc-windows-msvc --bundles nsis --config src-tauri/installer.conf.json
```

在目标目录的 bundle/nsis 下找到安装程序。若自定义了 CARGO_TARGET_DIR，请同步调整路径。先核对版本、资源清单和第三方声明，在隔离账户中验证安装后再分发。以上命令不签名、不上传。开发服务器用于前端示例，无法测试 Windows 原生操作。

## 贡献

先搜索已有 Issue。提交改动时请说明复现方式、数据影响和相关测试。不要提交任何账号凭据、个人配置、工作区数据库、私有脚本、安装程序、机器日志或未知授权素材。`1.2.0-rc.1` 公开版仅包含授权的 15 个静音 `.nwp` 原始动画包及桌宠源码，不纳入未核实音频、安装二进制或私人测试日志。历史文档中的旧名称、测试环境和旧下载方式不代表当前发布配置。
