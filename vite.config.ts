import { defineConfig, type Plugin } from "vitest/config";
import { viteSingleFile } from "vite-plugin-singlefile";

const THREE_VERSION = "0.187.0";

/**
 * For the one-file build, Three.js loads from a CDN through an import map instead of being
 * bundled, so the shared file holds only this game's own code.
 */
function threeFromCdn(): Plugin {
  const base = `https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}`;
  return {
    name: "three-from-cdn",
    transformIndexHtml(html) {
      const map = `<script type="importmap">${JSON.stringify({
        imports: { three: `${base}/build/three.module.js`, "three/examples/jsm/": `${base}/examples/jsm/` },
      })}</script>`;
      return html.replace("<head>", `<head>\n    ${map}`);
    },
  };
}

// `npm run build` makes a normal, fully bundled web build in dist/.
// `npm run build:single` makes one self-contained dist/index.html with Three.js from a CDN.
export default defineConfig(({ mode }) => ({
  base: "./",
  plugins: mode === "single" ? [threeFromCdn(), viteSingleFile()] : [],
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 1500,
    minify: mode === "single" ? false : "oxc",
    rollupOptions: mode === "single" ? { external: [/^three(\/.*)?$/] } : {},
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
}));
