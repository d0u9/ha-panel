import { defineConfig } from "vite";

export default defineConfig({
  // Home Assistant loads one ES module per panel, so bundle everything into dist/my-home.js.
  build: {
    lib: { entry: "src/main.ts", formats: ["es"], fileName: () => "my-home.js" },
  },
  // The test Home Assistant (dev/) loads src/main.ts from this server across the network.
  server: { host: true, port: 5173, strictPort: true, cors: true },
});
