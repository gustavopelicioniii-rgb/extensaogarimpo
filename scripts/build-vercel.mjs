import { build } from "esbuild";
import { resolve } from "node:path";

await build({
  entryPoints: ["apps/worker/src/server/vercel-entry.ts"],
  outfile: "api/garimpo.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  alias: { "@minerador/core": resolve("packages/core/src/index.ts") },
});
