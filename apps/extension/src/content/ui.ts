/**
 * Monta DOM sem innerHTML: títulos, tags e nomes de canal vêm do YouTube e são tratados como
 * texto, nunca como HTML.
 */
type Child = Node | string | number | null | undefined | false;

interface Props {
  class?: string;
  id?: string;
  title?: string;
  href?: string;
  target?: string;
  type?: string;
  value?: string;
  disabled?: boolean;
  onclick?: (e: MouseEvent) => void;
  onchange?: (e: Event) => void;
  style?: string;
  ariaLabel?: string;
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props.class) el.className = props.class;
  if (props.id) el.id = props.id;
  if (props.title) el.title = props.title;
  if (props.style) el.setAttribute("style", props.style);
  if (props.ariaLabel) el.setAttribute("aria-label", props.ariaLabel);
  if (props.href && el instanceof HTMLAnchorElement) {
    el.href = props.href;
    if (props.target) {
      el.target = props.target;
      el.rel = "noopener noreferrer";
    }
  }
  if (props.type) el.setAttribute("type", props.type);
  if (props.value !== undefined && "value" in el) (el as HTMLInputElement).value = props.value;
  if (props.disabled && "disabled" in el) (el as HTMLButtonElement).disabled = true;
  if (props.onclick) el.addEventListener("click", props.onclick as EventListener);
  if (props.onchange) el.addEventListener("change", props.onchange);
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === "number" ? String(c) : c);
  }
  return el;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Janela modal nativa: prende o foco, fecha com Esc ou clique fora e devolve o foco a quem abriu. */
export function openModal(modal: HTMLDialogElement) {
  const launch = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  modal.addEventListener("click", (e) => { if (e.target === modal) modal.close(); });
  modal.addEventListener("close", () => {
    modal.remove();
    if (launch?.isConnected) launch.focus({ preventScroll: true });
  });
  // Atalhos do YouTube (espaço, setas, "f"…) não devem reagir ao que se digita aqui.
  modal.addEventListener("keydown", (e) => e.stopPropagation());
  document.body.append(modal);
  modal.showModal();
}

/* ------------------------------------------------------------ carregamento */

/** Bloco cinza com brilho no lugar de um valor que ainda vai chegar. */
export function skeleton(width = "3em", cls = "") {
  const el = h("span", { class: `grm-sk${cls ? ` ${cls}` : ""}`, style: `width:${width}` });
  el.setAttribute("aria-hidden", "true");
  return el;
}

/** Indicador girando, para ações que levam tempo. */
export function spinner() {
  const el = h("span", { class: "grm-spin" });
  el.setAttribute("aria-hidden", "true");
  return el;
}

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** O número sobe até o valor final quando chega (sem animação para quem pediu movimento reduzido). */
export function countUp(el: HTMLElement, to: number, format: (n: number) => string, ms = 450) {
  const final = format(to);
  if (!Number.isFinite(to) || to <= 0 || reducedMotion() || typeof requestAnimationFrame !== "function") {
    el.textContent = final;
    return;
  }
  const start = performance.now();
  el.textContent = format(0);
  const step = (now: number) => {
    const k = Math.min(1, (now - start) / ms);
    // Fora da página (cartão trocado), pula direto para o valor final.
    if (k >= 1 || !el.isConnected) {
      el.textContent = final;
      return;
    }
    el.textContent = format(to * (1 - (1 - k) ** 3));
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/**
 * Botão ocupado: indicador girando, rótulo e uma barra correndo embaixo.
 * Devolve o rótulo (para mostrar o tempo decorrido) e a função que devolve o botão como era.
 */
export function busyButton(btn: HTMLButtonElement, label: string) {
  const before = [...btn.childNodes];
  const text = h("span", {}, label);
  // Mantém a largura: o botão não encolhe nem empurra os vizinhos enquanto trabalha.
  const minWidth = btn.style.minWidth;
  if (btn.offsetWidth) btn.style.minWidth = `${btn.offsetWidth}px`;
  btn.disabled = true;
  btn.classList.add("grm-working");
  btn.setAttribute("aria-busy", "true");
  btn.replaceChildren(spinner(), text);
  return {
    text,
    done() {
      btn.style.minWidth = minWidth;
      btn.classList.remove("grm-working");
      btn.removeAttribute("aria-busy");
      btn.replaceChildren(...before);
      btn.disabled = false;
    },
  };
}

/** Aviso curto no canto da tela. */
export function toast(message: string) {
  document.querySelector(".grm-toast")?.remove();
  const el = h("div", { class: "grm-toast" }, message);
  el.setAttribute("role", "status");
  // Uma janela modal cobre o resto da página: o aviso precisa ficar dentro dela.
  const dialogs = document.querySelectorAll<HTMLDialogElement>("dialog[open][class*='grm-']");
  (dialogs[dialogs.length - 1] ?? document.body).append(el);
  setTimeout(() => el.remove(), 2600);
}
