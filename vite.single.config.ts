import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// `npm run build:single` makes one self-contained HTML file (handy for quick previews).
export default defineConfig({
  plugins: [viteSingleFile()],
  build: { outDir: "dist-single" },
});
