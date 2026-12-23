#!/bin/sh
# Start a throwaway Home Assistant container with the built integration from
# dist/code and fail when ha_panel does not set up. Run it with mise run compat.
# The argument is the image tag to test, such as stable or 2026.12.2.
set -eu
root=$(CDPATH= cd "$(dirname "$0")/.." && pwd)
. "$root/scripts/output.sh"
[ "$#" -eq 1 ] || fail "Usage: $0 <home-assistant-image-tag>" 2
config=$(mktemp -d "$root/.mise/tmp/compat.XXXXXX")
name="ha-panel-compat-$$"
# HA writes as root inside the container, so it also deletes what it wrote.
cleanup() {
  docker exec "$name" sh -c 'rm -rf /config/* /config/.[!.]*' >/dev/null 2>&1 || true
  docker rm -f "$name" >/dev/null 2>&1 || true
  rm -rf "$config"
}
trap cleanup EXIT INT TERM
mkdir -p "$config/custom_components"
cp -R "$root/dist/code" "$config/custom_components/ha_panel"
# bootstrap logs "Home Assistant initialized" at info, below HA's default level.
printf 'logger:\n  default: warning\n  logs:\n    homeassistant.bootstrap: info\nfrontend:\nha_panel:\n  title: Example\n  users: {}\n' > "$config/configuration.yaml"
docker run -d --pull always --name "$name" -v "$config:/config" "ghcr.io/home-assistant/home-assistant:$1" >/dev/null
for _ in $(seq 1 150); do
  if docker logs "$name" 2>&1 | grep -q "Home Assistant initialized"; then
    version=$(docker exec "$name" python3 -c "from homeassistant.const import __version__; print(__version__)")
    if docker logs "$name" 2>&1 | grep -E "ERROR.*(ha_panel|Setup failed for custom integration)"; then
      fail "ha_panel failed on Home Assistant $version"
    fi
    result "ha_panel set up on Home Assistant $version"
    exit 0
  fi
  sleep 2
done
fail "Home Assistant did not finish starting"
