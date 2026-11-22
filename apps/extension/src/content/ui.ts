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

/** Aviso curto no canto da tela. */
export function toast(message: string) {
  document.querySelector(".grm-toast")?.remove();
  const el = h("div", { class: "grm-toast" }, message);
  document.body.append(el);
  setTimeout(() => el.remove(), 2600);
}
