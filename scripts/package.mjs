import { cpSync } from "node:fs";

cpSync("integration/ha_panel", "dist/code", { recursive: true });
cpSync("dev/ha/ha_panel.yaml", "dist/ha_panel.yaml");
