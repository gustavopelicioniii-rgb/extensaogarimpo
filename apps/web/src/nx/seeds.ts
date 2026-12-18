/** Canais escolhidos para "Achar parecidos" (até 5), guardados no navegador entre as páginas. */
import { useEffect, useState } from "react";

export const MAX_SEEDS = 5;
export interface Seed {
  id: string;
  title: string;
  avatarUrl: string | null;
}

const KEY = "garimpo.lookalike-seeds";
const EVENT = "garimpo-seeds";

export function readSeeds(): Seed[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(raw) ? raw.filter((s): s is Seed => typeof s?.id === "string" && typeof s?.title === "string").slice(0, MAX_SEEDS) : [];
  } catch {
    return [];
  }
}

export function writeSeeds(seeds: Seed[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(seeds.slice(0, MAX_SEEDS)));
  } catch {
    /* navegador sem armazenamento: a seleção vale só nesta página */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function useSeeds() {
  const [seeds, setSeeds] = useState<Seed[]>(readSeeds);
  useEffect(() => {
    const on = () => setSeeds(readSeeds());
    window.addEventListener(EVENT, on);
    window.addEventListener("storage", on);
    return () => {
      window.removeEventListener(EVENT, on);
      window.removeEventListener("storage", on);
    };
  }, []);
  const has = (id: string) => seeds.some((s) => s.id === id);
  return {
    seeds,
    has,
    full: seeds.length >= MAX_SEEDS,
    toggle(seed: Seed) {
      const cur = readSeeds();
      writeSeeds(cur.some((s) => s.id === seed.id) ? cur.filter((s) => s.id !== seed.id) : [...cur, seed].slice(0, MAX_SEEDS));
    },
    set(next: Seed[]) {
      writeSeeds(next);
    },
    clear() {
      writeSeeds([]);
    },
  };
}

export const LANGUAGES: [string, string][] = [
  ["", "Qualquer idioma"],
  ["nao-pt", "Fora do português"],
  ["en", "Inglês"],
  ["es", "Espanhol"],
  ["de", "Alemão"],
  ["fr", "Francês"],
  ["it", "Italiano"],
  ["ru", "Russo"],
  ["hi", "Hindi"],
  ["ja", "Japonês"],
  ["ko", "Coreano"],
  ["ar", "Árabe"],
  ["te", "Télugo"],
  ["bn", "Bengali"],
  ["vi", "Vietnamita"],
  ["pt", "Português"],
];
