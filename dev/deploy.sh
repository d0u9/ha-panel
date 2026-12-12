#!/bin/sh
# Deploy the throwaway test Home Assistant to an SSH host.
# Usage: dev/deploy.sh <ssh-host>
# The panel is loaded from the Vite dev server on this machine (npm run dev).
set -eu
host=$1
dir=/path/to/ha-panel-test
if [ -z "${HA_PANEL_MODULE_URL:-}" ]; then
  ip=$(ssh -G "$host" | awk '$1 == "hostname" {print $2}')
  iface=$(route -n get "$ip" | awk '$1 == "interface:" {print $2}')
  HA_PANEL_MODULE_URL="http://$(ipconfig getifaddr "$iface"):5173/src/main.ts"
fi
rsync -a "$(dirname "$0")/ha/" "$host:$dir/"
ssh "$host" "cd $dir && printf 'HA_PANEL_MODULE_URL=%s\n' '$HA_PANEL_MODULE_URL' > .env && docker compose up -d --force-recreate"
