#!/bin/sh
# Deploy the throwaway test Home Assistant to an SSH host.
# Usage: dev/deploy.sh <ssh-host> [data-dir]
# [data-dir] is a local panel data folder, served as /local/my-home-dev/.
# Build and deploy the same static module as production.
set -eu
if [ "$#" -lt 1 ] || [ "$#" -gt 2 ]; then
  echo "Usage: $0 <ssh-host> [data-dir]" >&2
  exit 2
fi
host=$1
data=${2:-}
dir=/path/to/ha-panel-test
root=$(CDPATH= cd "$(dirname "$0")/.." && pwd)
if [ -n "$data" ] && [ ! -d "$data" ]; then
  echo "Panel data directory does not exist: $data" >&2
  exit 2
fi
(cd "$root" && npm run build)
module="$root/dist/my-home.js"
version=$(shasum -a 256 "$module")
version=${version%% *}
rsync -a "$root/dev/ha/" "$host:$dir/"
if [ -n "$data" ]; then rsync -a --delete "$data/" "$host:$dir/data/"; fi
rsync -a --checksum "$module" "$host:$dir/my-home.js"
ssh "$host" "cd $dir && printf 'HA_PANEL_MODULE_URL=%s\n' '/local/my-home.js?v=$version' > .env && docker compose up -d --force-recreate"
