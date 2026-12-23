import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import packageInfo from "./package.json" with { type: "json" };

export default defineConfig(({ command }) => ({
  plugins: [react(), tailwindcss()],
  // The design-system guard and contrast tests inspect stylesheets as source.
  test: { dir: "tests", css: { include: [/\.css(?:\?|$)/] } },
  // Vite library builds leave process.env references by default. The panel runs in a browser.
  define: {
    __HA_PANEL_VERSION__: JSON.stringify(process.env.HA_PANEL_VERSION || packageInfo.version),
    ...(command === "build" && { "process.env.NODE_ENV": JSON.stringify("production") }),
  },
  // Home Assistant loads one ES module per panel, so bundle everything into dist/ha-panel.js.
  build: {
    minify: true,
    outDir: "dist/code",
    lib: { entry: "src/main.tsx", formats: ["es"], fileName: () => "ha-panel.js" },
  },
  // Local preview only. Both deployed environments load the library build.
  server: { host: "127.0.0.1", port: 5173, strictPort: true, watch: { ignored: ["**/.mise/**"] } },
}));
