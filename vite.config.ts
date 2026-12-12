import { defineConfig } from "vite";

// Home Assistant loads one ES module per panel, so bundle everything into dist/ha-panel.js.
export default defineConfig({
  build: {
    lib: { entry: "src/main.ts", formats: ["es"], fileName: () => "ha-panel.js" },
  },
});
