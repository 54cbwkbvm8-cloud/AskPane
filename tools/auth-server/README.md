# AskPane Authentication Server（本地原型与自托管参考实现）

零第三方依赖的 Python 3.11+ 标准库 + SQLite 认证服务端，默认用于本机 `http://127.0.0.1:18420` 完整体验，接口设计可直接部署至公网 HTTPS 服务器（Nginx / Caddy 反代 TLS），日后迁移生产环境时 AskPane 客户端无需重写。

## 安全机制

- **密码与恢复口令**：绝不明文存储，采用每用户独立 16 字节随机盐 + `hashlib.scrypt`（平台无 `scrypt` 时回退 `PBKDF2-HMAC-SHA256` 260,000 轮）+ `hmac.compare_digest` 恒定时间校验。
- **会话令牌**：服务端仅保存 `SHA-256(token)` 与 30 天过期时间；退出登录与重置密码后立即吊销旧会话。
- **找回密码**：需同时核验 10 分钟有效的一次性重置校验码与注册时设置的安全恢复口令；`--mode production` 下不直接回显验证码（可接入邮件/短信网关）。

## REST API 规范

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/v1/health` | 健康检查与运行模式 |
| `POST` | `/api/v1/auth/register` | 注册账号（`account`, `nickname`, `password`, `recovery_phrase`） |
| `POST` | `/api/v1/auth/login` | 密码登录，返回 Bearer `token` 与 `user` |
| `POST` | `/api/v1/auth/forgot-password` | 发起找回密码并签发一次性重置码 |
| `POST` | `/api/v1/auth/reset-password` | 核验重置码与安全恢复口令并重置密码 |
| `GET` | `/api/v1/auth/me` | 校验当前 Bearer Token 并返回用户画像 |
| `POST` | `/api/v1/auth/logout` | 吊销当前会话令牌 |
| `PATCH` / `POST` | `/api/v1/profile` | 更新昵称、职位、语气、深度与首次引导完成状态 |

## 启动示例

```bash
# 本机体验模式（默认监听 127.0.0.1:18420）
python3 tools/auth-server/server.py

# 生产部署（建议置于公网 HTTPS 反向代理后方）
python3 tools/auth-server/server.py --host 127.0.0.1 --port 18420 --db /var/lib/askpane/auth.sqlite3 --mode production
```
