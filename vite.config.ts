import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
// `npm run build:single` makes one self-contained HTML file (handy for quick phone tests).
export default defineConfig(({ mode }) => ({ plugins: mode === "single" ? [viteSingleFile()] : [] }));
