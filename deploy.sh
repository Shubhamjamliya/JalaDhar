#!/usr/bin/env bash
# ==============================================================================
# JalaDhar Production Deployment Script
# Target: root@srv1357272 / /home/jaladhaara-api2/htdocs/api.jaladhaaraapp.in/JalaDhar
# ==============================================================================

set -euo pipefail

# ANSI color codes
GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

log_info() {
  echo -e "${BLUE}[INFO] $(date +'%Y-%m-%d %H:%M:%S') - $1${NC}"
}

log_success() {
  echo -e "${GREEN}[SUCCESS] $(date +'%Y-%m-%d %H:%M:%S') - $1${NC}"
}

log_warn() {
  echo -e "${YELLOW}[WARN] $(date +'%Y-%m-%d %H:%M:%S') - $1${NC}"
}

log_error() {
  echo -e "${RED}[ERROR] $(date +'%Y-%m-%d %H:%M:%S') - $1${NC}"
}

# Resolve project root directory
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

log_info "Starting deployment in: $SCRIPT_DIR"

# ------------------------------------------------------------------------------
# 1. Pull Latest Code from Git
# ------------------------------------------------------------------------------
log_info "Fetching latest code from Git..."
if git rev-parse --is-inside-work-tree > /dev/null 2>&1; then
  CURRENT_BRANCH="$(git rev-parse --abbrev-ref HEAD)"
  log_info "Current branch: $CURRENT_BRANCH"
  git fetch origin "$CURRENT_BRANCH"
  SCRIPT_BEFORE="$(git rev-parse HEAD:deploy.sh)"
  # The server only deploys, so make it match GitHub exactly. This also survives
  # force pushes and lockfiles that npm install rewrote here.
  git reset --hard "origin/$CURRENT_BRANCH"
  log_success "Git repository updated."
  # If the pull changed this script, restart so the new version does the whole deploy
  if [ "$SCRIPT_BEFORE" != "$(git rev-parse HEAD:deploy.sh)" ]; then
    log_info "deploy.sh was updated. Restarting with the new version..."
    exec bash "$SCRIPT_DIR/deploy.sh" "$@"
  fi
else
  log_warn "Not a git repository or git not found, skipping git pull."
fi

# ------------------------------------------------------------------------------
# 2. Deploy Backend
# ------------------------------------------------------------------------------
if [ -d "$SCRIPT_DIR/Backend" ]; then
  log_info "--- Deploying Backend ---"
  cd "$SCRIPT_DIR/Backend"

  log_info "Installing backend production dependencies..."
  npm install --omit=dev --no-audit --no-fund

  # Restart the live API. It runs under the site user's PM2 daemon, not root's.
  # Starting a second copy as root would crash-loop on "port already in use".
  APP_USER="jaladhaara-api2"
  PM2_APP_NAME="jaladhaara-api"
  run_as_app() { su - "$APP_USER" -c "$1" </dev/null; }

  if ! run_as_app "pm2 describe $PM2_APP_NAME" > /dev/null 2>&1; then
    log_error "PM2 app '$PM2_APP_NAME' not found for user '$APP_USER'. Backend was NOT restarted."
    exit 1
  fi
  log_info "Reloading PM2 application '$PM2_APP_NAME' as '$APP_USER'..."
  run_as_app "pm2 reload $PM2_APP_NAME && pm2 save"

  log_info "Waiting for the API health check..."
  HEALTHY=0
  for _ in $(seq 1 30); do
    sleep 2
    if curl -fsS -m 5 http://127.0.0.1:5000/health > /dev/null 2>&1; then
      HEALTHY=1
      break
    fi
  done
  if [ "$HEALTHY" -ne 1 ]; then
    log_error "API did not become healthy. Check: su - $APP_USER -c 'pm2 logs $PM2_APP_NAME'"
    exit 1
  fi
  log_success "Backend restarted and healthy."
fi

# ------------------------------------------------------------------------------
# 3. Build Frontend (on by default; skip with DEPLOY_FRONTEND=0 ./deploy.sh)
# Note: this builds on this server only. Vercel builds its own copy when code is
# pushed to GitHub.
# ------------------------------------------------------------------------------
if [ "${DEPLOY_FRONTEND:-1}" = "1" ] && [ -d "$SCRIPT_DIR/Frontend" ]; then
  log_info "--- Deploying Frontend ---"
  cd "$SCRIPT_DIR/Frontend"

  # Increase Node memory limit and suppress AbortSignal/EventTarget warnings during build
  export NODE_OPTIONS="--max-old-space-size=2048 --no-warnings"

  log_info "Installing frontend dependencies..."
  npm install --legacy-peer-deps --no-audit --no-fund

  log_info "Building frontend for production (Vite)..."
  npm run build

  log_success "Frontend build completed successfully."
fi

# ------------------------------------------------------------------------------
# 4. Optional: Reload Web Server (Nginx / OpenLiteSpeed / Apache)
# ------------------------------------------------------------------------------
cd "$SCRIPT_DIR"

if command -v systemctl > /dev/null 2>&1; then
  if systemctl is-active --quiet nginx 2>/dev/null; then
    log_info "Reloading Nginx web server..."
    systemctl reload nginx || true
    log_success "Nginx reloaded."
  fi
fi

log_success "Deployment finished successfully!"
