import { readFile } from "node:fs/promises";
import type { Plugin } from "esbuild";
import { defineConfig } from "tsup";

// esbuild preserves a source-level shebang in the bundled output, which would
// collide with our `banner.js` below and produce a file with two `#!` lines.
// Strip any leading shebang from src/cli.ts at load time so only our banner
// survives.
const stripSourceShebang: Plugin = {
  name: "strip-source-shebang",
  setup(build) {
    build.onLoad({ filter: /src\/cli\.ts$/ }, async (args) => {
      const raw = await readFile(args.path, "utf8");
      return { contents: raw.replace(/^#![^\n]*\n/, ""), loader: "ts" };
    });
  },
};

export default defineConfig({
  entry: ["src/cli.ts"],
  format: ["esm"],
  target: "node20",
  banner: { js: "#!/usr/bin/env node" },
  noExternal: ["@commune/utils"],
  clean: true,
  sourcemap: false,
  dts: false,
  splitting: false,
  minify: false,
  esbuildPlugins: [stripSourceShebang],
});
