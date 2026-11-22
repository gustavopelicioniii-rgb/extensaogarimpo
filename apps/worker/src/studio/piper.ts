/**
 * Voz grátis no computador com o Piper (piper-tts, GPL-3.0, usado como programa à parte).
 * Na primeira vez: cria um Python isolado em <estúdio>/tts/venv (~170 MB) e baixa a voz (~63 MB).
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LOCAL_VOICES, type LocalVoiceId } from "@minerador/core";
import { StudioError, saveStream } from "./files";
import { normalizeWav } from "./tts";

export const PIPER_VERSION = "1.8.0";
const VOICES_BASE = "https://huggingface.co/rhasspy/piper-voices/resolve/main";

const BATCH_SCRIPT = `import json, sys, wave
from piper import PiperVoice, SynthesisConfig
job = json.loads(sys.stdin.buffer.read().decode("utf-8"))
voice = PiperVoice.load(job["model"])
config = SynthesisConfig(length_scale=job.get("length_scale"))
for i, item in enumerate(job["items"]):
    with wave.open(item["out"], "wb") as f:
        voice.synthesize_wav(item["text"], f, syn_config=config)
    print("OK %d" % i, flush=True)
`;

export interface LocalTts {
  /** Python encontrado (dá para instalar) e motor já instalado. */
  status(): { python: boolean; ready: boolean };
  /** Gera um WAV por item; devolve a duração de cada um. */
  speak(items: { text: string; out: string }[], voice: LocalVoiceId, speed: number, log: (msg: string) => void, progress?: (done: number) => void): Promise<number[]>;
}

type Run = (cmd: string, args: string[], opts?: { input?: string; onLine?: (line: string) => void; timeoutMs?: number }) => Promise<{ code: number; out: string; err: string }>;

const run: Run = (cmd, args, opts = {}) =>
  new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { windowsHide: true, env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" } });
    let out = "";
    let err = "";
    let pending = "";
    const timer = setTimeout(() => child.kill(), opts.timeoutMs ?? 30 * 60_000);
    child.stdout.on("data", (d: Buffer) => {
      const text = d.toString("utf8");
      out += text;
      pending += text;
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() ?? "";
      lines.forEach((l) => opts.onLine?.(l));
    });
    child.stderr.on("data", (d: Buffer) => (err = (err + d.toString("utf8")).slice(-4000)));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, out, err });
    });
    if (opts.input !== undefined) child.stdin.end(opts.input, "utf8");
    else child.stdin.end();
  });

/** Primeiro Python 3.9+ do sistema (python, py -3, python3). */
export function findPython(): { cmd: string; args: string[] } | null {
  const candidates: [string, string[]][] = process.platform === "win32" ? [["python", []], ["py", ["-3"]]] : [["python3", []], ["python", []]];
  for (const [cmd, args] of candidates) {
    const r = spawnSync(cmd, [...args, "--version"], { encoding: "utf8", windowsHide: true, timeout: 15_000 });
    const m = `${r.stdout ?? ""}${r.stderr ?? ""}`.match(/Python 3\.(\d+)/);
    if (r.status === 0 && m && Number(m[1]) >= 9) return { cmd, args };
  }
  return null;
}

export function createPiper(root: string, fetcher: typeof fetch = fetch): LocalTts {
  const venv = join(root, "venv");
  const python = process.platform === "win32" ? join(venv, "Scripts", "python.exe") : join(venv, "bin", "python");
  const marker = join(venv, `piper-${PIPER_VERSION}.ok`);
  let system: ReturnType<typeof findPython> | undefined;
  let installing: Promise<void> | null = null;

  const ready = () => existsSync(marker) && existsSync(python);

  async function install(log: (msg: string) => void) {
    system ??= findPython();
    if (!system) throw new StudioError("A voz grátis precisa do Python 3.9 ou mais novo. Instale em python.org (marque \"Add python.exe to PATH\") e reinicie o Garimpo.", 503);
    mkdirSync(root, { recursive: true });
    log("Instalando a voz grátis (Piper) só na primeira vez: cerca de 170 MB, alguns minutos…");
    if (!existsSync(python)) {
      const r = await run(system.cmd, [...system.args, "-m", "venv", venv], { timeoutMs: 5 * 60_000 });
      if (r.code !== 0) throw new StudioError(`Não consegui criar o ambiente do Python: ${r.err.trim().slice(-300)}`, 502);
    }
    const r = await run(python, ["-m", "pip", "install", "--disable-pip-version-check", "--no-input", `piper-tts==${PIPER_VERSION}`], { timeoutMs: 20 * 60_000 });
    if (r.code !== 0) throw new StudioError(`A instalação do Piper falhou: ${r.err.trim().slice(-300)}`, 502);
    writeFileSync(marker, new Date().toISOString());
    log("Piper instalado.");
  }

  async function voiceFile(id: LocalVoiceId, log: (msg: string) => void): Promise<string> {
    const voice = LOCAL_VOICES.find((v) => v.id === id);
    if (!voice) throw new StudioError("Voz desconhecida.");
    const dir = join(root, "voices");
    mkdirSync(dir, { recursive: true });
    const model = join(dir, `${id}.onnx`);
    for (const [ext, max] of [[".onnx", 200_000_000], [".onnx.json", 2_000_000]] as const) {
      const target = join(dir, `${id}${ext}`);
      if (existsSync(target)) continue;
      if (ext === ".onnx") log(`Baixando a voz ${voice.name} (cerca de 63 MB, só na primeira vez)…`);
      let res: Response;
      try {
        res = await fetcher(`${VOICES_BASE}/${voice.path}/${id}${ext}`, { signal: AbortSignal.timeout(10 * 60_000) });
      } catch {
        throw new StudioError("Não consegui baixar a voz. Confira a internet e tente de novo.", 502);
      }
      if (!res.ok) throw new StudioError(`O site das vozes recusou o download (HTTP ${res.status}).`, 502);
      await saveStream(res.body, target, max);
    }
    return model;
  }

  return {
    status: () => {
      if (ready()) return { python: true, ready: true };
      system ??= findPython();
      return { python: Boolean(system), ready: false };
    },

    async speak(items, voice, speed, log, progress) {
      if (!ready()) {
        installing ??= install(log).finally(() => (installing = null));
        await installing;
      }
      const model = await voiceFile(voice, log);
      const script = join(root, "piper_batch.py");
      if (!existsSync(script) || readFileSync(script, "utf8") !== BATCH_SCRIPT) writeFileSync(script, BATCH_SCRIPT);
      const parts = items.map((item) => ({ text: item.text.replace(/\s+/g, " ").trim(), out: `${item.out}.part.wav` }));
      let done = 0;
      const r = await run(python, [script], {
        input: JSON.stringify({ model, length_scale: Math.round((1 / Math.max(0.5, Math.min(2, speed))) * 100) / 100, items: parts }),
        onLine: (line) => {
          if (!line.startsWith("OK ")) return;
          done += 1;
          progress?.(done);
        },
      });
      if (r.code !== 0 || done !== items.length) {
        parts.forEach((p) => existsSync(p.out) && unlinkSync(p.out));
        throw new StudioError(`O Piper falhou ao gerar a voz: ${r.err.trim().split(/\r?\n/).slice(-3).join(" ").slice(0, 300) || "sem detalhes"}`, 502);
      }
      // Reescreve cada WAV com cabeçalho canônico e mede a duração exata.
      return items.map((item, i) => {
        const { wav, info } = normalizeWav(readFileSync(parts[i]!.out));
        writeFileSync(item.out, wav);
        unlinkSync(parts[i]!.out);
        return Math.round(info.durationSec * 1000) / 1000;
      });
    },
  };
}

