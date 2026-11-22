import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** O servidor local mantém o build que estava disponível quando iniciou. */
export function snapshotWebDist(source: string) {
  const index = join(source, "index.html");
  if (!existsSync(index)) return { path: undefined, dispose: () => {} };

  const initialIndex = readFileSync(index);
  const path = mkdtempSync(join(tmpdir(), "garimpo-painel-"));
  const dispose = () => rmSync(path, { recursive: true, force: true });
  try {
    cpSync(source, path, { recursive: true });
    if (!readFileSync(join(path, "index.html")).equals(initialIndex) || !readFileSync(index).equals(initialIndex)) {
      throw new Error("O build do painel mudou enquanto o servidor iniciava.");
    }
  } catch (cause) {
    dispose();
    throw new Error("Não foi possível carregar o build do painel local. Termine o build e inicie o servidor novamente.", { cause });
  }
  return { path, dispose };
}
