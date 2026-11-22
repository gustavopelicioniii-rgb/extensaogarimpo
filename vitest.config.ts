import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/test/**/*.test.ts", "apps/*/test/**/*.test.ts"],
    testTimeout: 30_000,
    // Cada arquivo cria um Postgres embutido e roda todas as migrations; com a suíte em paralelo passa de 10 s.
    hookTimeout: 60_000,
  },
});
