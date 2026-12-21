#!/bin/sh
# Start a throwaway Home Assistant container with the built integration from
# dist/code and fail when ha_panel does not set up. Run after npm run build.
# The argument is the image tag to test, such as stable or 2026.12.2.
set -eu
if [ "$#" -ne 1 ]; then
  echo "Usage: $0 <home-assistant-image-tag>" >&2
  exit 2
fi
root=$(CDPATH= cd "$(dirname "$0")/.." && pwd)
config=$(mktemp -d)
name="ha-panel-compat-$$"
trap 'docker rm -f "$name" >/dev/null 2>&1 || true; rm -rf "$config"' EXIT INT TERM
mkdir -p "$config/custom_components"
cp -R "$root/dist/code" "$config/custom_components/ha_panel"
printf 'frontend:\nha_panel:\n  title: Example\n  users: {}\n' > "$config/configuration.yaml"
docker run -d --name "$name" -v "$config:/config" "ghcr.io/home-assistant/home-assistant:$1" >/dev/null
for _ in $(seq 1 150); do
  if docker logs "$name" 2>&1 | grep -q "Home Assistant initialized"; then
    version=$(docker exec "$name" python3 -c "from homeassistant.const import __version__; print(__version__)")
    if docker logs "$name" 2>&1 | grep -E "ERROR.*(ha_panel|Setup failed for custom integration)"; then
      echo "ha_panel failed on Home Assistant $version" >&2
      exit 1
    fi
    echo "ha_panel set up on Home Assistant $version"
    exit 0
  fi
  sleep 2
done
echo "Home Assistant did not finish starting" >&2
exit 1
