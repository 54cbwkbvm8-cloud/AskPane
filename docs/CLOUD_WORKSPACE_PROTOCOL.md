# AskPane Cloud Workspace HTTPS Protocol (v1)

AskPane 的「云端电脑（Cloud Computer）」采用透明的 **BYO（Bring Your Own）远端沙箱架构**，不内置或伪造免费托管云主机。用户可自行在 Docker / Linux 服务器部署轻量化兼容服务端（仓库 [`tools/cloud-workspace-server/`](../tools/cloud-workspace-server/) 提供零外部依赖参考实现），通过标准 HTTPS + Bearer 令牌与 AskPane 安全对接。

## 安全与传输要求

- 客户端生产环境**强制公网 HTTPS（默认 443 端口）**，启用 TLS 证书校验、`trust_env=False`、单次 DNS 解析公网 IPv4 固定、严禁 HTTP 重定向（3xx 直接拒绝）与内网/保留 IP 访问。
- 访问令牌由客户端使用 **Windows DPAPI** 与规范化端点绑定加密存储在本地，绝不写入日志或前端状态。
- 仅在受控隔离测试夹具中允许本机回环地址用于自动化验收。

## 端点规范

除 `/health` 外，其余接口均需请求头：`Authorization: Bearer <token>`。

| 方法与路径 | 说明 | 请求体 / 响应 |
| --- | --- | --- |
| `GET /health` | 健康检查与环境信息 | `200 OK`: `{"status":"ok","protocol_version":1,"runtime":"...","os":"...","max_task_seconds":60}` |
| `POST /v1/sessions` | 创建隔离沙箱会话 | `201/200`: `{"session_id":"sess-...","created_at":...}` |
| `POST /v1/sessions/{sid}/files` | 向沙箱写入文本文件（≤ 256 KiB） | 请求：`{"name":"script.py","content":"..."}`；响应：`{"name":"...","size_bytes":...}` |
| `POST /v1/sessions/{sid}/tasks` | 在沙箱内提交执行命令 | 请求：`{"command":"python3","args":["script.py"],"timeout_seconds":30}`；响应：`{"task_id":"task-...","status":"running"}` |
| `GET /v1/tasks/{tid}/events` | SSE 实时拉取执行日志与终态 | `Content-Type: text/event-stream`<br>`event: log` `{"stream":"stdout"|"stderr","text":"..."}`<br>`event: done` `{"status":"succeeded"|"failed"|"cancelled"|"timed_out","exit_code":0,"duration_ms":12}` |
| `POST /v1/tasks/{tid}/cancel` | 中途取消运行中的任务 | `200 OK`: `{"task_id":"...","status":"cancelled"}` |
| `GET /v1/sessions/{sid}/artifacts` | 列举沙箱内可下载产物文件 | `200 OK`: `{"artifacts":[{"name":"out.txt","size_bytes":42}]}` |
| `GET /v1/sessions/{sid}/artifacts/{name}` | 下载指定产物文件（≤ 10 MiB） | `200 OK`: `application/octet-stream` 原始字节（仅允许安全文件名，严禁路径穿越） |
