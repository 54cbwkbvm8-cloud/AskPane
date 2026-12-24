# AskPane Cloud Workspace Reference Server

本目录提供 **AskPane Cloud Workspace HTTPS Protocol v1** 的轻量化自托管参考实现（纯 Python 3.10+ 标准库，无第三方依赖）。

## 快速本地启动（开发 / 回环验收）

```bash
python3 server.py --host 127.0.0.1 --port 8787 --token "replace-with-strong-token"
```

## 生产自托管建议

1. 在隔离的 Docker 容器或独立 Linux VM 中运行 `server.py`（限制容器 CPU、内存与网络出口）。
2. 在前端使用 Caddy 或 Nginx 终结公网 HTTPS（443 端口），关闭自动重定向，并配置高强度随机 `ASKPANE_CLOUD_TOKEN`。
3. 在 AskPane「设置 → 云端电脑」中填写你的 `https://your-sandbox.example.org` 地址与令牌（令牌由 Windows DPAPI 加密绑定存储）。
4. 完整接口契约见 [`docs/CLOUD_WORKSPACE_PROTOCOL.md`](../../docs/CLOUD_WORKSPACE_PROTOCOL.md)。
