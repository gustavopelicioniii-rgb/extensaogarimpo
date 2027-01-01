import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import type { Db } from "../src/db/client";
import { migrate } from "../src/db/migrate";

const readOnlyDb = (names: string[]) => {
  const error = Object.assign(new Error("cannot execute in a read-only transaction"), { code: "25006" });
  return {
    exec: async () => { throw error; },
    query: async () => ({ rows: names.map((name) => ({ name })) }),
  } as unknown as Db;
};

test("banco em somente leitura abre quando não há migração pendente e falha quando há", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const dir = mkdtempSync(join(tmpdir(), "garimpo-migrate-"));
  writeFileSync(join(dir, "0001.sql"), "select 1;");
  expect(await migrate(readOnlyDb(["0001.sql"]), dir)).toEqual([]);
  await expect(migrate(readOnlyDb([]), dir)).rejects.toThrow("Falha na migration 0001.sql");
  expect(warn).toHaveBeenCalled();
  warn.mockRestore();
});
