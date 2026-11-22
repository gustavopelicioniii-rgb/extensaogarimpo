import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { snapshotWebDist } from "../src/server/web-dist";

it("mantém a página e os arquivos do build ativo depois de um novo build no disco", () => {
  const dist = mkdtempSync(join(tmpdir(), "garimpo-dist-teste-"));
  mkdirSync(join(dist, "assets"));
  writeFileSync(join(dist, "index.html"), '<script src="/assets/antes.js"></script>');
  writeFileSync(join(dist, "assets", "antes.js"), "antes");
  const active = snapshotWebDist(dist);
  try {
    rmSync(join(dist, "assets", "antes.js"));
    writeFileSync(join(dist, "assets", "depois.js"), "depois");
    writeFileSync(join(dist, "index.html"), '<script src="/assets/depois.js"></script>');
    const updated = snapshotWebDist(dist);
    try {
      expect(readFileSync(join(active.path!, "index.html"), "utf8")).toContain("/assets/antes.js");
      expect(readFileSync(join(active.path!, "assets", "antes.js"), "utf8")).toBe("antes");
      expect(existsSync(join(active.path!, "assets", "depois.js"))).toBe(false);
      expect(readFileSync(join(updated.path!, "index.html"), "utf8")).toContain("/assets/depois.js");
      expect(readFileSync(join(updated.path!, "assets", "depois.js"), "utf8")).toBe("depois");
    } finally {
      updated.dispose();
    }
  } finally {
    active.dispose();
    rmSync(dist, { recursive: true, force: true });
  }
  expect(existsSync(active.path!)).toBe(false);
});

it("permite iniciar a API sem um build do painel", () => {
  const dist = mkdtempSync(join(tmpdir(), "garimpo-dist-vazio-"));
  try {
    const result = snapshotWebDist(dist);
    expect(result.path).toBeUndefined();
    expect(result.dispose).not.toThrow();
  } finally {
    rmdirSync(dist);
  }
});
