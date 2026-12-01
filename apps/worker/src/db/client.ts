import { closeSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

/** Interface mínima comum ao `pg` (Supabase/Postgres) e ao PGlite (Postgres embutido). */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  /** Executa SQL com vários comandos, sem parâmetros (migrations). */
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
  readonly kind: "postgres" | "pglite";
}

export interface DbConfig {
  databaseUrl?: string;
  pgliteDir?: string;
}

// int8 (bigint) volta como string no `pg`; views/inscritos cabem com folga em Number.
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number(v));

export async function openDb(config: DbConfig): Promise<Db> {
  if (config.databaseUrl) return openPostgres(config.databaseUrl);
  return openPglite(config.pgliteDir ?? ".data/pglite");
}

/**
 * Falha de conexão (não de SQL): o Supabase derruba conexões paradas e a rede oscila. Nesses casos a
 * consulta é refeita uma vez numa conexão nova. Cada chamada é uma transação própria (`pool.query`),
 * e as escritas do Garimpo são upserts ou somas de cota, então refazer não corrompe dados.
 */
export function isConnectionError(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  if (!e) return false;
  if (e.code && ["ECONNRESET", "EPIPE", "ETIMEDOUT", "ECONNREFUSED", "EAI_AGAIN", "ENOTFOUND", "57P01", "08006", "08003", "08001"].includes(e.code)) return true;
  return /ECONNRESET|socket hang up|Connection terminated|connection timeout|terminating connection/i.test(e.message ?? "");
}

function openPostgres(url: string): Db {
  // keepAlive + descarte das conexões paradas antes que o pooler do Supabase as feche do lado dele.
  const pool = new pg.Pool({ connectionString: url, max: 4, keepAlive: true, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 20_000 });
  // Sem este ouvinte, uma conexão parada que cai derruba o processo inteiro.
  pool.on("error", (error) => console.warn(`Conexão com o banco caiu e será refeita: ${error.message}`));
  return {
    kind: "postgres",
    async query<T>(sql: string, params?: unknown[]) {
      try {
        const res = await pool.query(sql, params);
        return { rows: res.rows as T[] };
      } catch (error) {
        if (!isConnectionError(error)) throw error;
        await new Promise((resolve) => setTimeout(resolve, 500));
        const res = await pool.query(sql, params);
        return { rows: res.rows as T[] };
      }
    },
    async exec(sql: string) {
      await pool.query(sql);
    },
    async close() {
      await pool.end();
    },
  };
}

function wrapPglite(db: PGlite): Db {
  return {
    kind: "pglite",
    async query<T>(sql: string, params?: unknown[]) {
      const res = await db.query<T>(sql, params);
      return { rows: res.rows.map(normalizeRow) as T[] };
    },
    async exec(sql: string) {
      await db.exec(sql);
    },
    async close() {
      await db.close();
    },
  };
}

/** PGlite pode devolver int8 como BigInt; padroniza para Number como no `pg`. */
function normalizeRow<T>(row: T): T {
  if (row && typeof row === "object") {
    for (const [k, v] of Object.entries(row)) {
      if (typeof v === "bigint") (row as Record<string, unknown>)[k] = Number(v);
    }
  }
  return row;
}

export class DbLockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DbLockedError";
  }
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: o processo existe, mas é de outro usuário.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * O PGlite não aceita dois processos no mesmo diretório (corromperia o banco).
 * Uma trava `<dir>.lock` com o PID do dono impede isso; trava de processo morto é descartada.
 */
export function acquireLock(lockPath: string): () => void {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(lockPath, "wx");
      writeFileSync(fd, String(process.pid));
      closeSync(fd);
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        try {
          if (readFileSync(lockPath, "utf8").trim() === String(process.pid)) unlinkSync(lockPath);
        } catch {
          // já removida
        }
      };
      process.once("exit", release);
      return release;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const pid = Number(readFileSync(lockPath, "utf8").trim());
      if (Number.isInteger(pid) && pid > 0 && pid !== process.pid && processAlive(pid)) {
        throw new DbLockedError(
          `O banco embutido já está aberto por outro processo (PID ${pid}) — provavelmente o painel (\`serve\`). ` +
            "Pare o painel, use as ações do próprio painel, ou configure DATABASE_URL (Postgres/Supabase) para usar os dois juntos.",
        );
      }
      unlinkSync(lockPath); // trava órfã
    }
  }
  throw new DbLockedError(`Não foi possível criar a trava ${lockPath}.`);
}

async function openPglite(dir: string): Promise<Db> {
  mkdirSync(dir, { recursive: true });
  const release = acquireLock(`${dir.replace(/[\\/]+$/, "")}.lock`);
  try {
    const db = wrapPglite(await PGlite.create(dir));
    return {
      ...db,
      kind: "pglite",
      async close() {
        try {
          await db.close();
        } finally {
          release();
        }
      },
    };
  } catch (error) {
    release();
    throw error;
  }
}

/** Banco em memória (testes). */
export async function openMemoryDb(): Promise<Db> {
  return wrapPglite(await PGlite.create());
}
