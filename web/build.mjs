import { build } from "esbuild";
import { cp, mkdir, rm } from "node:fs/promises";
const outdir = "web/dist/bundle";
await rm(outdir, { recursive: true, force: true });
await mkdir(outdir, { recursive: true });
await build({
  entryPoints: ["web/beta.ts"],
  outdir,
  bundle: true,
  minify: true,
  splitting: true,
  format: "esm",
  target: "es2022",
  conditions: ["production"],
  external: ["/bundle/fonts/*"],
  define: { "process.env.NODE_ENV": '"production"' },
  loader: { ".woff2": "file", ".woff": "file" },
  legalComments: "linked",
  banner: { js: 'window.EXCALIDRAW_ASSET_PATH="/bundle/";' },
});
await cp(
  "node_modules/@excalidraw/excalidraw/dist/prod/fonts",
  outdir + "/fonts",
  { recursive: true },
);
await cp("node_modules/elkjs/lib/elk-worker.min.js", outdir + "/elk-worker.min.js");
await cp("node_modules/elkjs/LICENSE.md", outdir + "/elkjs-LICENSE.md");
