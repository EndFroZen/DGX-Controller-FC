#!/usr/bin/env bash
# Installs the agent as a systemd service. Run as root from the copied agent folder,
# which must hold a .env (see .env.example) and may hold a `node` binary to use:
#   sudo bash install.sh
set -euo pipefail
SRC="$(cd "$(dirname "$0")" && pwd)"
DEST=/opt/dgx-agent

[ "$(id -u)" = 0 ] || { echo "run with sudo" >&2; exit 1; }
[ -f "$SRC/.env" ] || { echo "missing $SRC/.env" >&2; exit 1; }

mkdir -p "$DEST"
install -m 644 "$SRC/metrics.mjs" "$SRC/dgx-agent.mjs" "$DEST/"
# Settings go in a root-only file that systemd reads, so the token isn't world-readable.
install -m 600 -o root -g root "$SRC/.env" /etc/dgx-agent.env
rm -f "$DEST/.env"
if [ -x "$SRC/node" ]; then
  install -m 755 "$SRC/node" "$DEST/node"
  NODE="$DEST/node"
else
  NODE="$(command -v node)" || { echo "node not found; put a node binary next to install.sh" >&2; exit 1; }
fi

cat > /etc/systemd/system/dgx-agent.service <<EOF
[Unit]
Description=DGX monitor agent
After=network-online.target
Wants=network-online.target

[Service]
EnvironmentFile=/etc/dgx-agent.env
ExecStart=$NODE $DEST/dgx-agent.mjs
Restart=always
RestartSec=10
DynamicUser=yes

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now dgx-agent
sleep 3
systemctl --no-pager --lines=5 status dgx-agent
