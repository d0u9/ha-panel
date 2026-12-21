#!/bin/sh
# Pack the built dist/ into the release archive and its SHA-256 file. The CI
# release and the local quick release both use it, so both are one format.
set -eu
cd "$(dirname "$0")/.."
# The archive root is the integration directory, ready to mount as
# custom_components/ha_panel.
tar -czf dist/ha-panel.tar.gz -C dist/code .
(cd dist && shasum -a 256 ha-panel.tar.gz > ha-panel.tar.gz.sha256)
