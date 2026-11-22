import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { numFlag, parseArgs, VALUE_FLAGS } from "../src/cli/util";

const SRC = join(__dirname, "../src");

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sources(join(dir, e.name)) : e.name.endsWith(".ts") ? [readFileSync(join(dir, e.name), "utf8")] : [],
  );
}

describe("flags da CLI", () => {
  it("toda flag lida com numFlag/strFlag recebe o valor seguinte", () => {
    const used = new Set(sources(SRC).flatMap((s) => [...s.matchAll(/(?:numFlag|strFlag)\(args, "([a-z-]+)"/g)].map((m) => m[1]!)));
    expect(used.size).toBeGreaterThan(10);
    expect([...used].filter((f) => !VALUE_FLAGS.has(f))).toEqual([]);
  });

  it("não descarta o número digitado depois da flag", () => {
    const args = parseArgs(["rescue", "--min-views", "20000", "--min-videos", "1", "--dry-run"]);
    expect(args.positional).toEqual(["rescue"]);
    expect(numFlag(args, "min-views", 30_000)).toBe(20_000);
    expect(numFlag(args, "min-videos", 2)).toBe(1);
    expect(args.flags.get("dry-run")).toBe(true);
  });
});
