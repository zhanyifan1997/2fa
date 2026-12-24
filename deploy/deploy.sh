#!/usr/bin/env bash
set -euo pipefail

# ChronoKey (时钥) 2FA 一键部署脚本
# 功能：安装依赖、构建产物、配置 .env、注册 systemd 服务并挂载 Nginx 反向代理

SERVICE_NAME="chronokey-2fa"
DOMAIN="${DOMAIN:-}"
PORT="3000"
NGINX_DIR="${NGINX_CONF_DIR:-}"
ENABLE_HTTPS=0
CERTBOT_EMAIL=""
FORCE_NGINX=0

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

info()  { printf '\033[1;34m[INFO]\033[0m %s\n' "$*"; }
ok()    { printf '\033[1;32m[OK]\033[0m %s\n' "$*"; }
warn()  { printf '\033[1;33m[WARN]\033[0m %s\n' "$*"; }
err()   { printf '\033[1;31m[ERROR]\033[0m %s\n' "$*" >&2; }

usage() {
  cat <<EOF
用法:
  sudo bash deploy/deploy.sh <域名> [选项]
  sudo bash deploy/deploy.sh -d <域名> [选项]

选项:
  -d, --domain <域名>    绑定的域名（必填，也支持位置参数或 DOMAIN 环境变量）
  --port <端口>          后端本地监听端口（默认: 3000）
  --nginx-dir <目录>     自定义 Nginx 站点配置目录（默认自动识别）
  --https                自动调用 certbot --nginx 申请 HTTPS 证书并开启跳转
  --email <邮箱>         配合 --https 使用的 Let's Encrypt 联系邮箱
  --force-nginx          若已有 443 SSL 配置，强制重写 Nginx 配置文件
  -h, --help             显示帮助

环境变量:
  DOMAIN                 等同于 --domain
  DATABASE_URL           可选。传入 postgres://... 则自动切换为 PostgreSQL（默认 SQLite）
  NGINX_CONF_DIR         等同于 --nginx-dir

示例:
  sudo bash deploy/deploy.sh 2fa.example.com
  sudo bash deploy/deploy.sh -d 2fa.example.com --https --email you@example.com
  sudo DATABASE_URL="postgres://user:pass@127.0.0.1:5432/chronokey" bash deploy/deploy.sh -d 2fa.example.com
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    -d|--domain)
      DOMAIN="${2:?--domain 需要参数}"; shift 2 ;;
    --port)
      PORT="${2:?--port 需要参数}"; shift 2 ;;
    --nginx-dir)
      NGINX_DIR="${2:?--nginx-dir 需要参数}"; shift 2 ;;
    --https)
      ENABLE_HTTPS=1; shift ;;
    --email)
      CERTBOT_EMAIL="${2:?--email 需要参数}"; shift 2 ;;
    --force-nginx)
      FORCE_NGINX=1; shift ;;
    -h|--help)
      usage; exit 0 ;;
    -*)
      err "未知参数: $1"
      usage
      exit 1 ;;
    *)
      if [[ -z "$DOMAIN" ]]; then
        DOMAIN="$1"
        shift
      else
        err "多余的位置参数: $1"
        usage
        exit 1
      fi
      ;;
  esac
done

if [[ -z "$DOMAIN" ]]; then
  err "请传入域名参数（例如: sudo bash deploy/deploy.sh 2fa.example.com 或 -d 2fa.example.com）"
  usage
  exit 1
fi

if ! [[ "$DOMAIN" =~ ^[a-zA-Z0-9.-]+$ ]]; then
  err "域名格式无效: $DOMAIN（请仅传入主机名，不要包含 http://、路径或空格）"
  exit 1
fi

if ! [[ "$PORT" =~ ^[0-9]+$ ]] || (( PORT < 1 || PORT > 65535 )); then
  err "端口无效: $PORT"
  exit 1
fi

if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
  err "请使用 root 或 sudo 运行此脚本，例如: sudo bash deploy/deploy.sh"
  exit 1
fi

# 1. 推导运行用户（优先仓库属主，其次 SUDO_USER，最后 root）
REPO_OWNER="$(stat -c '%U' "$APP_DIR" 2>/dev/null || stat -f '%Su' "$APP_DIR" 2>/dev/null || echo 'root')"
if [[ -n "$REPO_OWNER" && "$REPO_OWNER" != "UNKNOWN" && "$REPO_OWNER" != "root" ]] && id "$REPO_OWNER" >/dev/null 2>&1; then
  RUN_USER="$REPO_OWNER"
elif [[ -n "${SUDO_USER:-}" && "$SUDO_USER" != "root" ]] && id "$SUDO_USER" >/dev/null 2>&1; then
  RUN_USER="$SUDO_USER"
else
  RUN_USER="root"
fi
RUN_GROUP="$(id -gn "$RUN_USER")"
RUN_HOME="$(getent passwd "$RUN_USER" 2>/dev/null | cut -d: -f6 || eval echo "~$RUN_USER")"

info "项目目录: $APP_DIR"
info "运行用户: $RUN_USER:$RUN_GROUP"
info "目标域名: $DOMAIN -> http://127.0.0.1:$PORT"

# 2. 定位 node / npm 绝对路径（兼容 sudo 丢失 nvm PATH 的情况）
find_node_bin() {
  local candidate
  for candidate in \
    "$(command -v node 2>/dev/null || true)" \
    "/usr/local/bin/node" \
    "/usr/bin/node" \
    "${NVM_BIN:-}/node"
  do
    if [[ -n "$candidate" && -x "$candidate" ]]; then
      echo "$candidate"
      return 0
    fi
  done

  local nvm_dir
  for nvm_dir in "${RUN_HOME}/.nvm/versions/node" "/root/.nvm/versions/node"; do
    if [[ -d "$nvm_dir" ]]; then
      candidate="$(find "$nvm_dir" -maxdepth 3 -type f -name node -executable 2>/dev/null | sort -V | tail -n 1 || true)"
      if [[ -n "$candidate" && -x "$candidate" ]]; then
        echo "$candidate"
        return 0
      fi
    fi
  done
  return 1
}

NODE_BIN="$(find_node_bin || true)"
if [[ -z "$NODE_BIN" ]]; then
  err "未找到 Node.js，请先安装 Node.js 24（推荐）:"
  err "  curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash - && sudo apt-get install -y nodejs"
  exit 1
fi
NODE_DIR="$(dirname "$NODE_BIN")"
NPM_BIN="${NODE_DIR}/npm"
if [[ ! -x "$NPM_BIN" ]]; then
  NPM_BIN="$(command -v npm 2>/dev/null || true)"
fi
if [[ -z "$NPM_BIN" || ! -x "$NPM_BIN" ]]; then
  err "未找到 npm（已找到 node: $NODE_BIN）"
  exit 1
fi

NODE_VER="$("$NODE_BIN" -v)"
info "Node.js: $NODE_BIN ($NODE_VER)"

# 校验 SQLite 内置模块支持（未配置 DATABASE_URL 时必须支持 node:sqlite）
ENV_FILE="$APP_DIR/.env"
EFFECTIVE_DATABASE_URL="${DATABASE_URL:-}"
if [[ -z "$EFFECTIVE_DATABASE_URL" && -f "$ENV_FILE" ]]; then
  EFFECTIVE_DATABASE_URL="$(grep -E '^DATABASE_URL=' "$ENV_FILE" | tail -n 1 | cut -d= -f2- | sed 's/^"//;s/"$//' || true)"
fi

if [[ -z "$EFFECTIVE_DATABASE_URL" ]]; then
  if ! "$NODE_BIN" -e "require('node:sqlite')" >/dev/null 2>&1; then
    err "当前 Node.js ($NODE_VER) 不支持内置 node:sqlite（需要 >= 22.13，推荐 Node 24）。"
    err "解决方案 1（推荐，升级 Node 24）:"
    err "  curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash - && sudo apt-get install -y nodejs"
    err "解决方案 2（使用 PostgreSQL）:"
    err "  sudo DATABASE_URL='postgres://user:pass@127.0.0.1:5432/chronokey' bash deploy/deploy.sh"
    exit 1
  fi
fi

# 3. 准备 .env（保留已有密钥，不覆盖）
set_env_var() {
  local key="$1"
  local value="$2"
  local file="$3"
  local escaped
  escaped="$(printf '%s' "$value" | sed -e 's/[&|\\]/\\&/g')"
  if grep -qE "^${key}=" "$file"; then
    sed -i.bak -E "s|^${key}=.*|${key}=${escaped}|" "$file"
    rm -f "${file}.bak"
  else
    printf '%s=%s\n' "$key" "$value" >> "$file"
  fi
}

mkdir -p "$APP_DIR/data"
if [[ ! -f "$ENV_FILE" ]]; then
  info "创建 $ENV_FILE ..."
  ENC_KEY="$("$NODE_BIN" -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
  JWT_KEY="$("$NODE_BIN" -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
  COOKIE_VAL="false"
  [[ "$ENABLE_HTTPS" -eq 1 ]] && COOKIE_VAL="true"
  cat > "$ENV_FILE" <<EOF
NODE_ENV=production
PORT=${PORT}
DATA_DIR=${APP_DIR}/data
SQLITE_PATH=${APP_DIR}/data/2fa.db
ENCRYPTION_KEY=${ENC_KEY}
JWT_SECRET=${JWT_KEY}
COOKIE_SECURE=${COOKIE_VAL}
EOF
  [[ -n "${DATABASE_URL:-}" ]] && set_env_var "DATABASE_URL" "$DATABASE_URL" "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  ok "已生成 .env 及随机加密密钥"
else
  info "检测到已有 $ENV_FILE，保留现有密钥并同步端口/参数..."
  set_env_var "PORT" "$PORT" "$ENV_FILE"
  set_env_var "DATA_DIR" "${APP_DIR}/data" "$ENV_FILE"
  set_env_var "SQLITE_PATH" "${APP_DIR}/data/2fa.db" "$ENV_FILE"
  if [[ -n "${DATABASE_URL:-}" ]]; then
    set_env_var "DATABASE_URL" "$DATABASE_URL" "$ENV_FILE"
  fi
  if [[ "$ENABLE_HTTPS" -eq 1 ]]; then
    set_env_var "COOKIE_SECURE" "true" "$ENV_FILE"
  fi
  chmod 600 "$ENV_FILE"
fi

chown -R "$RUN_USER:$RUN_GROUP" "$APP_DIR/data"
chown "$RUN_USER:$RUN_GROUP" "$ENV_FILE"

# 4. 安装依赖并构建
run_as_app_user() {
  if [[ "$RUN_USER" == "root" ]]; then
    env PATH="${NODE_DIR}:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" "$@"
  elif command -v runuser >/dev/null 2>&1; then
    runuser -u "$RUN_USER" -- env HOME="$RUN_HOME" PATH="${NODE_DIR}:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" "$@"
  else
    su -s /bin/bash "$RUN_USER" -c "cd '$APP_DIR' && env HOME='$RUN_HOME' PATH='${NODE_DIR}:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' $(printf '%q ' "$@")"
  fi
}

info "安装依赖并构建前后端..."
cd "$APP_DIR"
if [[ -f "$APP_DIR/package-lock.json" ]]; then
  run_as_app_user "$NPM_BIN" ci --no-audit --no-fund || {
    warn "npm ci 失败，回退至 npm install..."
    run_as_app_user "$NPM_BIN" install --no-audit --no-fund
  }
else
  run_as_app_user "$NPM_BIN" install --no-audit --no-fund
fi
run_as_app_user "$NPM_BIN" run build
ok "构建完成 (dist/client + dist/server/index.mjs)"

# 5. 注册并启动 systemd 服务
if ! command -v systemctl >/dev/null 2>&1; then
  err "未检测到 systemctl，无法自动注册 systemd 服务。"
  exit 1
fi

UNIT_FILE="/etc/systemd/system/${SERVICE_NAME}.service"
info "写入 systemd 服务: $UNIT_FILE"
cat > "$UNIT_FILE" <<EOF
[Unit]
Description=ChronoKey (时钥) 2FA Web & API Service
After=network.target

[Service]
Type=simple
User=${RUN_USER}
Group=${RUN_GROUP}
WorkingDirectory=${APP_DIR}
EnvironmentFile=-${ENV_FILE}
Environment=NODE_ENV=production
ExecStart=${NODE_BIN} ${APP_DIR}/dist/server/index.mjs
Restart=always
RestartSec=3
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable "${SERVICE_NAME}" >/dev/null
systemctl restart "${SERVICE_NAME}"

info "等待服务健康检查 http://127.0.0.1:${PORT}/api/health ..."
HEALTH_OK=0
for _ in $(seq 1 20); do
  if command -v curl >/dev/null 2>&1; then
    if curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
      HEALTH_OK=1
      break
    fi
  elif "$NODE_BIN" -e "fetch('http://127.0.0.1:${PORT}/api/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))" >/dev/null 2>&1; then
    HEALTH_OK=1
    break
  fi
  sleep 0.5
done

if [[ "$HEALTH_OK" -ne 1 ]]; then
  err "服务健康检查未通过，请查看日志: journalctl -u ${SERVICE_NAME} -n 50 --no-pager"
  exit 1
fi
ok "后端服务运行正常"

# 6. 自动识别并写入 Nginx 反向代理配置
if ! command -v nginx >/dev/null 2>&1; then
  err "未检测到 nginx 命令，请先安装 Nginx 或确认 PATH。"
  exit 1
fi

NGINX_MODE="single"
NGINX_AVAILABLE=""
NGINX_ENABLED=""

if [[ -n "$NGINX_DIR" ]]; then
  mkdir -p "$NGINX_DIR"
  NGINX_AVAILABLE="$NGINX_DIR/${DOMAIN}.conf"
  NGINX_MODE="single"
elif [[ -d /etc/nginx/sites-available && -d /etc/nginx/sites-enabled ]]; then
  NGINX_AVAILABLE="/etc/nginx/sites-available/${DOMAIN}.conf"
  NGINX_ENABLED="/etc/nginx/sites-enabled/${DOMAIN}.conf"
  NGINX_MODE="debian"
elif [[ -d /etc/nginx/conf.d ]]; then
  NGINX_AVAILABLE="/etc/nginx/conf.d/${DOMAIN}.conf"
  NGINX_MODE="single"
elif [[ -d /www/server/panel/vhost/nginx ]]; then
  NGINX_AVAILABLE="/www/server/panel/vhost/nginx/${DOMAIN}.conf"
  NGINX_MODE="single"
else
  err "未能自动识别 Nginx 站点配置目录，请使用 --nginx-dir <目录> 指定。"
  exit 1
fi

WRITE_NGINX=1
if [[ -f "$NGINX_AVAILABLE" && "$FORCE_NGINX" -ne 1 ]] && grep -qE 'listen\s+.*443' "$NGINX_AVAILABLE"; then
  warn "检测到 ${NGINX_AVAILABLE} 已包含 443 HTTPS 配置，跳过覆盖以保留证书（如需强制重写请加 --force-nginx）。"
  WRITE_NGINX=0
fi

if [[ "$WRITE_NGINX" -eq 1 ]]; then
  LISTEN_IPV6_LINE=""
  if "$NODE_BIN" -e "const n=require('net');const s=n.createServer();s.once('error',()=>process.exit(1));s.listen({port:0,host:'::',ipv6Only:true},()=>{s.close(()=>process.exit(0))});" >/dev/null 2>&1; then
    LISTEN_IPV6_LINE=$'\n    listen [::]:80;'
    info "检测到服务器支持 IPv6，将同时监听 [::]:80"
  else
    info "未检测到可用 IPv6 监听，仅配置 IPv4 listen 80"
  fi

  info "写入 Nginx 反代配置: $NGINX_AVAILABLE"
  cat > "$NGINX_AVAILABLE" <<EOF
server {
    listen 80;${LISTEN_IPV6_LINE}
    server_name ${DOMAIN};

    client_max_body_size 5m;

    location = /sw.js {
        proxy_pass http://127.0.0.1:${PORT};
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        add_header Cache-Control "no-cache, no-store, must-revalidate" always;
    }

    location / {
        proxy_pass http://127.0.0.1:${PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 60s;
    }
}
EOF
  if [[ "$NGINX_MODE" == "debian" ]]; then
    ln -sf "$NGINX_AVAILABLE" "$NGINX_ENABLED"
  fi
fi

info "校验并重载 Nginx ..."
nginx -t
if systemctl list-unit-files nginx.service >/dev/null 2>&1 && systemctl is-active --quiet nginx; then
  systemctl reload nginx
else
  nginx -s reload
fi

info "自检 Nginx 本地回环路由 (Host: ${DOMAIN}) ..."
sleep 0.5
ROUTE_OK=0
if command -v curl >/dev/null 2>&1; then
  if curl -fsS -H "Host: ${DOMAIN}" "http://127.0.0.1/api/health" >/dev/null 2>&1; then
    ROUTE_OK=1
  fi
elif "$NODE_BIN" -e "const http=require('http');const req=http.request({hostname:'127.0.0.1',port:80,path:'/api/health',headers:{Host:'${DOMAIN}'}},r=>{process.exit(r.statusCode>=200&&r.statusCode<300?0:1)});req.on('error',()=>process.exit(1));req.end();" >/dev/null 2>&1; then
  ROUTE_OK=1
fi

if [[ "$ROUTE_OK" -ne 1 ]]; then
  err "Nginx 尚未正确将 ${DOMAIN} 转发至 http://127.0.0.1:${PORT}/api/health"
  err "请检查: nginx -t && systemctl status nginx && curl -i -H 'Host: ${DOMAIN}' http://127.0.0.1/api/health"
  exit 1
fi
ok "Nginx 反向代理已生效: http://${DOMAIN} -> http://127.0.0.1:${PORT}"

# 7. 可选：申请 HTTPS 证书（Let's Encrypt）
HTTPS_DONE=0
if [[ "$ENABLE_HTTPS" -eq 1 ]]; then
  if ! command -v certbot >/dev/null 2>&1; then
    warn "未检测到 certbot，跳过自动签发 SSL 证书。"
    warn "可先安装后执行: sudo certbot --nginx -d ${DOMAIN} --redirect"
  else
    info "调用 certbot 申请 ${DOMAIN} 的 HTTPS 证书..."
    CERTBOT_ARGS=(--nginx -d "$DOMAIN" --redirect --non-interactive --agree-tos)
    if [[ -n "$CERTBOT_EMAIL" ]]; then
      CERTBOT_ARGS+=(--email "$CERTBOT_EMAIL")
    else
      CERTBOT_ARGS+=(--register-unsafely-without-email)
    fi
    if certbot "${CERTBOT_ARGS[@]}"; then
      HTTPS_DONE=1
      set_env_var "COOKIE_SECURE" "true" "$ENV_FILE"
      chown "$RUN_USER:$RUN_GROUP" "$ENV_FILE"
      systemctl restart "${SERVICE_NAME}"
      ok "HTTPS 证书签发成功并已开启 COOKIE_SECURE=true"
    else
      warn "certbot 签发失败（请确认 DNS 已解析到本机且 80 端口公网可达）。"
      set_env_var "COOKIE_SECURE" "false" "$ENV_FILE"
      chown "$RUN_USER:$RUN_GROUP" "$ENV_FILE"
      systemctl restart "${SERVICE_NAME}"
    fi
  fi
fi

echo ""
echo "============================================================"
echo "  ChronoKey (时钥) 部署完成"
echo "============================================================"
if [[ "$HTTPS_DONE" -eq 1 ]]; then
  echo "  访问地址 : https://${DOMAIN}"
else
  echo "  访问地址 : http://${DOMAIN}"
  echo "  开启HTTPS: sudo bash deploy/deploy.sh -d ${DOMAIN} --https --email your@email.com"
fi
echo "  本地后端 : http://127.0.0.1:${PORT}/api/health"
echo "  Nginx配置: ${NGINX_AVAILABLE}"
echo "  环境变量 : ${ENV_FILE}"
echo "  查看状态 : sudo systemctl status ${SERVICE_NAME}"
echo "  查看日志 : sudo journalctl -u ${SERVICE_NAME} -f"
echo "  更新部署 : git pull && sudo bash deploy/deploy.sh ${DOMAIN}"
echo "============================================================"
