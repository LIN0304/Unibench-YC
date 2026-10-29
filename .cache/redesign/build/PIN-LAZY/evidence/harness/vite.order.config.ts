// Scratch only (never committed): prints the entry chunk's CSS modules in
// cascade order, so two builds' orders can be compared.
import { defineConfig, mergeConfig } from "vite";
import { writeFileSync } from "node:fs";
import base from "./vite.config";
export default mergeConfig(base, defineConfig({
  plugins: [{
    name: "css-order",
    generateBundle(_options, bundle) {
      const out: Record<string, string[]> = {};
      for (const chunk of Object.values(bundle))
        if (chunk.type === "chunk")
          out[chunk.name + (chunk.isEntry ? " (entry)" : "")] = Object.keys(chunk.modules).filter((id) => /\.css($|\?)/.test(id)).map((id) => id.replace(process.cwd() + "/", ""));
      writeFileSync("css-order.json", JSON.stringify(out, null, 1));
    },
  }],
}));
