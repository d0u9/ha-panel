import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import packageInfo from "./package.json" with { type: "json" };

export default defineConfig(({ command }) => ({
  plugins: [react(), tailwindcss()],
  // Vite library builds leave process.env references by default. The panel runs in a browser.
  define: {
    __MY_HOME_VERSION__: JSON.stringify(process.env.HA_PANEL_VERSION || packageInfo.version),
    ...(command === "build" && { "process.env.NODE_ENV": JSON.stringify("production") }),
  },
  // Home Assistant loads one ES module per panel, so bundle everything into dist/my-home.js.
  build: {
    minify: true,
    lib: { entry: "src/main.tsx", formats: ["es"], fileName: () => "my-home.js" },
  },
  // The test Home Assistant (dev/) loads src/main.ts from this server across the network.
  server: { host: true, port: 5173, strictPort: true, cors: true },
}));
