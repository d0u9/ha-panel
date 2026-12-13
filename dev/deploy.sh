#!/bin/sh
# Deploy the throwaway test Home Assistant to an SSH host.
# Usage: dev/deploy.sh <ssh-host> [data-dir]
# [data-dir] is a local panel data folder, served as /local/my-home-dev/.
# The panel is loaded from the Vite dev server on this machine (npm run dev).
set -eu
host=$1
data=${2:-}
dir=/path/to/ha-panel-test
if [ -z "${HA_PANEL_MODULE_URL:-}" ]; then
  ip=$(ssh -G "$host" | awk '$1 == "hostname" {print $2}')
  iface=$(route -n get "$ip" | awk '$1 == "interface:" {print $2}')
  HA_PANEL_MODULE_URL="http://$(ipconfig getifaddr "$iface"):5173/src/main.ts"
fi
rsync -a "$(dirname "$0")/ha/" "$host:$dir/"
if [ -n "$data" ]; then rsync -a --delete "$data/" "$host:$dir/data/"; fi
ssh "$host" "cd $dir && printf 'HA_PANEL_MODULE_URL=%s\n' '$HA_PANEL_MODULE_URL' > .env && docker compose up -d --force-recreate"
