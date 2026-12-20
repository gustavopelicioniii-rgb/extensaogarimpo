/**
 * Peças do Garimpo encaixadas no próprio layout do YouTube (barra superior, cabeçalho do canal,
 * coluna do vídeo). O YouTube redesenha essas áreas sem recarregar a página, então cada peça
 * guarda onde deve ficar e é recolocada se sumir.
 */
import { state, sleep } from "./state";
import { recordAnchor } from "../shared/health";
import { pageKind } from "../shared/parse";

interface Target {
  parent: Element;
  before?: Node | null;
}
interface Mounted {
  node: HTMLElement;
  find: () => Target | null;
  token: number;
}

const mounted: Mounted[] = [];

function place(m: Mounted): boolean {
  const t = m.find();
  if (!t) return false;
  const before = t.before && t.before.parentNode === t.parent ? t.before : null;
  m.node.classList.remove("grm-float");
  if (m.node.parentNode !== t.parent || (before && m.node.nextSibling !== before)) t.parent.insertBefore(m.node, before);
  return true;
}

/** Coloca a peça na página. Retorna false se o ponto de encaixe ainda não existe. `track` falso: não entra no diagnóstico. */
export function mount(node: HTMLElement, find: () => Target | null, track = true): boolean {
  if (node.id) document.querySelectorAll(`#${node.id}`).forEach((old) => old !== node && old.remove());
  const i = mounted.findIndex((m) => m.node.id && m.node.id === node.id);
  if (i >= 0) mounted.splice(i, 1);
  node.dataset.grmInline = "1";
  const m = { node, find, token: state.navToken };
  mounted.push(m);
  const ok = place(m);
  // Dá tempo ao YouTube de montar a página; depois registra se o ponto de encaixe existe.
  if (node.id && track) {
    const token = state.navToken;
    const page = pageKind(location.href);
    if (ok) void recordAnchor(node.id, true, page).catch(() => undefined);
    else setTimeout(() => {
      if (token === state.navToken && !state.dead) void recordAnchor(node.id, find() !== null, page).catch(() => undefined);
    }, 8000);
  }
  return ok;
}

/** Recoloca as peças da página atual que o YouTube tirou do lugar ou que ficaram flutuando à espera dele. */
export function remount() {
  for (const m of mounted) if ((m.node.dataset.grmGlobal || m.token === state.navToken) && (!m.node.isConnected || m.node.classList.contains("grm-float")) && place(m) && m.node.id) void recordAnchor(m.node.id, true, pageKind(location.href)).catch(() => undefined);
}

/** Tira as peças da página anterior (as globais, como o botão da barra, ficam). */
export function clearInline() {
  for (let i = mounted.length - 1; i >= 0; i--) {
    const m = mounted[i]!;
    if (m.node.dataset.grmGlobal) continue;
    m.node.remove();
    mounted.splice(i, 1);
  }
  closePopover();
}

/** Espera um elemento aparecer (o YouTube monta o cabeçalho depois da navegação). */
export async function waitFor(selector: string, token: number, ms = 8000): Promise<Element | null> {
  for (let t = 0; t < ms; t += 250) {
    if (token !== state.navToken) return null;
    const el = document.querySelector(selector);
    if (el) return el;
    await sleep(250);
  }
  return null;
}

/* ------------------------------------------------------------ menus suspensos */

let open: { pop: HTMLElement; anchor: HTMLElement; cleanup: () => void } | null = null;

export function closePopover() {
  if (!open) return;
  open.cleanup();
  open.pop.remove();
  open.anchor.setAttribute("aria-expanded", "false");
  open = null;
}

/** Abre um menu preso ao botão; clicar fora, Esc ou rolar a página fecha. */
export function popover(anchor: HTMLElement, content: HTMLElement, align: "left" | "right" = "left") {
  if (open?.anchor === anchor) {
    closePopover();
    return;
  }
  closePopover();
  content.classList.add("grm-pop");
  content.setAttribute("role", "dialog");
  document.body.append(content);
  const r = anchor.getBoundingClientRect();
  const width = content.offsetWidth;
  const left = align === "right" ? r.right - width : r.left;
  content.style.top = `${Math.round(r.bottom + 8)}px`;
  content.style.left = `${Math.round(Math.max(8, Math.min(left, innerWidth - width - 8)))}px`;
  anchor.setAttribute("aria-expanded", "true");
  const onDown = (e: MouseEvent) => {
    const t = e.target as Node;
    if (!content.contains(t) && !anchor.contains(t)) closePopover();
  };
  const onKey = (e: KeyboardEvent) => e.key === "Escape" && closePopover();
  const onScroll = () => closePopover();
  setTimeout(() => document.addEventListener("mousedown", onDown, true));
  document.addEventListener("keydown", onKey, true);
  window.addEventListener("scroll", onScroll, { passive: true });
  open = {
    pop: content,
    anchor,
    cleanup: () => {
      document.removeEventListener("mousedown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll);
    },
  };
}
