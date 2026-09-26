import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  server: {
    watch: {
      // Browser traces contain HTML; they must not reload the app under test.
      ignored: ["**/artifacts/**", "**/test-results*/**", "**/playwright-report/**", "**/research/**", "**/data/**/raw/**", "**/.cache/**"],
    },
    proxy: {
      "/api": { target: "http://127.0.0.1:4318", changeOrigin: false },
    },
  },
  build: {
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/data/raw/atlas.json")) return "catalog";
          if (id.includes("/data/scores/openai.json")) return "scores-openai";
          if (id.includes("/data/scores/frontier.json"))
            return "scores-frontier";
          if (id.includes("/node_modules/three/")) return "three";
          if (id.includes("/node_modules/")) return "vendor";
        },
      },
    },
  },
});
