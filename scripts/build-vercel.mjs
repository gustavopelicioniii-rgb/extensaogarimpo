import { build } from "esbuild";
import { resolve } from "node:path";

await build({
  entryPoints: ["apps/worker/src/server/vercel-entry.ts"],
  outfile: "api/garimpo.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  packages: "external",
  banner: { js: "// Gerado por scripts/build-vercel.mjs (npm run build:vercel). Versionado para o deploy automático da Vercel achar a função; não edite à mão." },
  alias: { "@minerador/core": resolve("packages/core/src/index.ts") },
});
