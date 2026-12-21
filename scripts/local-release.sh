#!/bin/sh
# Quick release for testing: build and pack the working tree without a tag.
# The version names the commit, and .dirty marks uncommitted changes.
set -eu
cd "$(dirname "$0")/.."
version="0.0.0-dev+$(git rev-parse --short HEAD)"
[ -z "$(git status --porcelain)" ] || version="$version.dirty"
HA_PANEL_VERSION=$version npm run build >/dev/null
sh scripts/archive.sh
echo "$version dist/ha-panel.tar.gz"
