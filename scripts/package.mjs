import { cpSync, readFileSync, writeFileSync } from "node:fs";

cpSync("integration/ha_panel", "dist/code", { recursive: true });
cpSync("dev/ha/ha_panel.yaml", "dist/ha_panel.yaml");

// The released manifest carries the same version as the module.
const version =
  process.env.HA_PANEL_VERSION || JSON.parse(readFileSync("package.json", "utf8")).version;
const manifest = JSON.parse(readFileSync("dist/code/manifest.json", "utf8"));
writeFileSync("dist/code/manifest.json", `${JSON.stringify({ ...manifest, version }, null, 2)}\n`);
