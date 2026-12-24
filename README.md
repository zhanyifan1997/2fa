# ChronoKey (时钥) — 跨端 2FA 验证码与多用户密钥管理应用

基于 RFC 6238 (TOTP) / RFC 4226 (HOTP) 标准实现的跨端双因素验证码（2FA）管理工具，同时适配手机 Web/PWA 与桌面浏览器。

## 核心功能

1. **一次性 2FA 验证码获取（免登录、不落库）**
   - 支持粘贴 Base32 密钥、`otpauth://` 标准链接、`otpauth-migration://` 链接，或直接调用摄像头扫码 / 上传二维码图片。
   - 实时计算验证码（平滑倒计时环、下一组验证码预览、点击即复制），离线浏览器端亦可计算。
2. **多用户 2FA 密钥管理**
   - 支持多账号注册、登录、修改密码与严格数据隔离（`user_id` 归属校验）。
   - 支持搜索、分组筛选、置顶收藏、二维码分享/导出展示、HOTP 计数器自增及完整增删改查。
   - 数据库中的 2FA 密钥采用 **AES-256-GCM** 静态加密存储；用户密码使用 `scrypt` 独立盐哈希。
3. **导入与导出中心**
   - **导入**：支持 ChronoKey 加密备份（`.2favault.json`）、明文 JSON、`otpauth://` URI 文本、以及 Google Authenticator 批量迁移码（`otpauth-migration://`）。提供预览与重复处理策略（跳过 / 覆盖 / 保留两份）。
   - **导出**：支持 PBKDF2-SHA256（210,000 次迭代）+ AES-256-GCM 加密备份、明文 JSON 与 `otpauth://` URI 文本。
4. **App / 手机 Web 适配**
   - 移动端采用顶部紧凑栏 + 底部 4 Tab 安全区导航栏，触控区域 >= 44px。
   - 完整 PWA 支持（`manifest.webmanifest` + Service Worker 壳缓存），iOS / Android 可“添加到主屏幕”获得全屏 App 体验。
   - 剪贴板复制内置 HTTP 降级逻辑，兼容手机局域网直接访问。

## 快速开始

### 1. 安装依赖

```bash
npm install
```

### 2. 开发模式

```bash
npm run dev
```

- 前端：`http://localhost:5173`（支持手机同局域网访问）
- 后端：`http://localhost:3001`（自动代理 `/api`）

### 3. 生产构建与启动

```bash
npm run build
npm start
```

默认监听 `http://0.0.0.0:3000`，同时输出本机与局域网 IP 访问地址，手机连同一 Wi-Fi 打开即可使用。

### 4. 服务器一键部署（systemd + Nginx 反向代理）

在服务器克隆仓库后传入域名执行（支持位置参数、`-d`/`--domain` 或 `DOMAIN` 环境变量）：

```bash
cd 2fa
sudo bash deploy/deploy.sh 2fa.example.com
```

脚本会自动完成依赖安装、前后端构建、生成 `.env`（保留已有密钥不覆盖）、注册并启动 `chronokey-2fa` systemd 服务、健康检查，以及自动识别 Nginx 配置目录并挂载对应域名的反向代理。

- 同时申请 Let's Encrypt HTTPS 证书并开启强制跳转（需提前将域名 A 记录解析到服务器）：

```bash
sudo bash deploy/deploy.sh -d 2fa.example.com --https --email your@email.com
```

- 其他可选参数：`--port <端口>`、`--nginx-dir <目录>`（适配宝塔/OpenResty 等非标准路径）、`--force-nginx`。
- 使用 PostgreSQL：`sudo DATABASE_URL="postgres://user:pass@127.0.0.1:5432/chronokey" bash deploy/deploy.sh -d 2fa.example.com`。
- 后续更新：`git pull && sudo bash deploy/deploy.sh 2fa.example.com`。

## 数据库配置（SQLite / PostgreSQL）

参考 [`.env.example`](./.env.example)：

- **SQLite（默认，零配置）**：基于 Node.js 24 内置 `node:sqlite`，默认数据文件为 `./data/2fa.db`（WAL 模式）。
- **PostgreSQL**：设置环境变量 `DATABASE_URL` 即可自动切换并建表：

```bash
DATABASE_URL=postgres://postgres:password@localhost:5432/chronokey npm start
```

### 其他环境变量

| 变量名 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 服务端口 |
| `DATA_DIR` | `./data` | SQLite 与自动生成密钥存放目录 |
| `SQLITE_PATH` | `./data/2fa.db` | SQLite 文件路径 |
| `ENCRYPTION_KEY` | 自动生成并持久化 | 32 字节 AES-256-GCM 主密钥（64位 hex 或 base64） |
| `JWT_SECRET` | 自动生成并持久化 | 会话 JWT 签名密钥 |
| `COOKIE_SECURE` | `false` | 全站 HTTPS 部署时设为 `true` |

## 校验与测试

```bash
npm test         # RFC 4226 / RFC 6238 算法向量测试 + API 集成测试
npm run typecheck # 前后端 TypeScript 类型检查
npm run build    # 构建 dist/client 与 dist/server/index.mjs
```
