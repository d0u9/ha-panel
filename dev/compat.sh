#!/bin/sh
# Try the built integration from dist/code in throwaway Home Assistant containers: a new installation
# from the example contract, and an upgrade from the previous release that must keep edits made in Home
# Assistant. Run it with mise run compat. The first argument is the image tag to test, such as stable or
# 2026.12.2; the second the release to upgrade from, by default the latest tag.
set -eu
root=$(CDPATH= cd "$(dirname "$0")/.." && pwd)
. "$root/scripts/output.sh"
[ "$#" -ge 1 ] && [ "$#" -le 2 ] || fail "Usage: $0 <home-assistant-image-tag> [<previous-release>]" 2
image="ghcr.io/home-assistant/home-assistant:$1"
previous=${2:-$(git -C "$root" describe --tags --abbrev=0 2>/dev/null || true)}
work=$(mktemp -d "$root/.mise/tmp/compat.XXXXXX")
name="ha-panel-compat-$$"

# HA writes as root inside the container, so it also deletes what it wrote.
remove() {
  docker exec "$name" sh -c 'rm -rf /config/* /config/.[!.]*' >/dev/null 2>&1 || true
  docker rm -f "$name" >/dev/null 2>&1 || true
}
cleanup() {
  remove
  rm -rf "$work"
}
trap cleanup EXIT INT TERM

# A new, empty /config with the seed files, as the configuration repository's preflight leaves it.
new_home() {
  # Docker would make the mount point itself, as root, and nobody else could delete it afterwards.
  mkdir -p "$work/config/custom_components/ha_panel"
  cp "$root/dev/compat.yaml" "$work/config/configuration.yaml"
  printf '[]\n' > "$work/config/automations.yaml"
  printf '{}\n' > "$work/config/scripts.yaml"
  printf '[]\n' > "$work/config/scenes.yaml"
}

# Run Home Assistant on the present /config with the integration in $1.
start() {
  docker rm -f "$name" >/dev/null 2>&1 || true
  docker run -d --name "$name" -v "$work/config:/config:z" -v "$work/contract:/opt/ha_panel:ro,z" \
    -v "$1:/config/custom_components/ha_panel:ro,z" "$image" >/dev/null
  for _ in $(seq 1 150); do
    if docker logs "$name" 2>&1 | grep -q "Home Assistant initialized"; then
      version=$(docker exec "$name" python3 -c "from homeassistant.const import __version__; print(__version__)")
      return
    fi
    sleep 2
  done
  fail "Home Assistant did not finish starting"
}

expect() {
  docker exec -i "$name" python3 - "$1" < "$root/dev/compat_client.py" || fail "$2 on Home Assistant $version"
  if docker logs "$name" 2>&1 | grep -E "ERROR.*(ha_panel|Setup failed for custom integration)"; then
    fail "ha_panel logged an error on Home Assistant $version"
  fi
}

docker pull --quiet "$image" >/dev/null
# The sections that need neither a device nor a broker, nor restart Home Assistant.
mkdir -p "$work/contract/desired"
cp "$root/contracts/example/credentials.json" "$work/contract/"
for section in accounts areas labels automations scripts scenes; do
  cp -R "$root/contracts/example/desired/$section" "$work/contract/desired/"
done

new_home
start "$root/dist/code"
expect installed "A new installation is not complete"
result "ha_panel set up a new installation on Home Assistant $version"
remove
rm -rf "$work/config"

# Formats change in place: a release that takes another one refuses this contract, and there is nothing to upgrade from.
if [ -z "$previous" ] || ! git -C "$root" cat-file -e "$previous:contracts/example/desired/areas/areas.json" 2>/dev/null; then
  result "No upgrade tried: the previous release (${previous:-none}) takes no contract of this format"
  exit 0
fi
# The built module is not in git; the backend only needs one to serve.
mkdir "$work/previous"
git -C "$root" archive "$previous" integration/ha_panel | tar x -C "$work/previous" --strip-components 2
cp "$root/dist/code/ha-panel.js" "$root/dist/code/manifest.json" "$work/previous/"
new_home
start "$work/previous"
expect installed "The previous release did not install"
expect edit "Edits could not be made"
docker stop -t 60 "$name" >/dev/null
start "$root/dist/code"
expect kept "An upgrade lost an edit"
if docker logs "$name" 2>&1 | grep "Item changed"; then
  fail "An upgrade applied an unchanged contract again on Home Assistant $version"
fi
result "ha_panel kept every edit in an upgrade from $previous on Home Assistant $version"
