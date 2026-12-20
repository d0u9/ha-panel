#!/bin/sh
# Deploy the test HA package. Both host and directory must be supplied.
set -eu
if [ "$#" -ne 2 ]; then
  echo "Usage: $0 <ssh-host> <deployment-directory>" >&2
  exit 2
fi
host=$1
dir=$2
case "$dir" in
  /*) ;;
  *) echo "Deployment directory must be absolute." >&2; exit 2 ;;
esac
case "$dir" in
  *[!a-zA-Z0-9_./-]*) echo "Invalid deployment directory." >&2; exit 2 ;;
esac
case "$host" in
  ""|-*|*[!a-zA-Z0-9_.@-]*) echo "Invalid SSH host." >&2; exit 2 ;;
esac
ssh "$host" "test -d '$dir'"
root=$(CDPATH= cd "$(dirname "$0")/.." && pwd)
(cd "$root" && npm run build)
rsync -a "$root/dev/ha/compose.yaml" "$root/dev/ha/configuration.yaml" "$host:$dir/"
tar -C "$root/dist" -cf - code ha_panel.yaml -C "$root/dev/ha" custom_components | ssh "$host" "
  cd '$dir' &&
  docker compose run --rm --no-deps -T --entrypoint sh ha -eu -c '
    mkdir -p /config/ha_panel /config/custom_components /config/packages
    link=/config/custom_components/ha_panel
    if [ -L \"\$link\" ]; then
      [ \"\$(readlink \"\$link\")\" = ../ha_panel/code ]
    elif [ -e \"\$link\" ]; then
      exit 1
    fi
    stage=\$(mktemp -d /config/ha_panel/.code.XXXXXX)
    trap \"rm -rf \\\"\$stage\\\"\" EXIT
    tar -xf - -C \"\$stage\"
    if [ -e /config/ha_panel/code ]; then
      mv /config/ha_panel/code \"\$stage/previous\"
    fi
    if ! mv \"\$stage/code\" /config/ha_panel/code; then
      if [ -d \"\$stage/previous\" ]; then mv \"\$stage/previous\" /config/ha_panel/code; fi
      exit 1
    fi
    if [ ! -L \"\$link\" ]; then
      ln -s ../ha_panel/code \"\$link\"
    fi
    demo=/config/custom_components/ha_panel_demo
    if [ -L \"\$demo\" ]; then exit 1; fi
    if [ -e \"\$demo\" ]; then
      mv \"\$demo\" \"\$stage/previous-demo\"
    fi
    if ! mv \"\$stage/custom_components/ha_panel_demo\" \"\$demo\"; then
      if [ -d \"\$stage/previous-demo\" ]; then mv \"\$stage/previous-demo\" \"\$demo\"; fi
      exit 1
    fi
    if [ ! -e /config/packages/ha_panel.yaml ]; then
      cp \"\$stage/ha_panel.yaml\" /config/packages/ha_panel.yaml
    fi
  ' &&
  docker compose up -d --force-recreate
"
