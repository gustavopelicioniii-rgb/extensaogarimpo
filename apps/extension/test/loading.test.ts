// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { busyButton, countUp, h, skeleton } from "../src/content/ui";
import { collectedAgo } from "../src/content/panels";

afterEach(() => vi.unstubAllGlobals());

describe("carregamento da 0.14", () => {
  it("diz há quanto tempo o canal foi coletado, pelo dia do calendário", () => {
    const now = new Date(2026, 11, 22, 9, 0);
    expect(collectedAgo(new Date(2026, 11, 22, 0, 5).toISOString(), now)).toBe("coletado hoje");
    expect(collectedAgo(new Date(2026, 11, 21, 23, 50).toISOString(), now)).toBe("coletado ontem");
    expect(collectedAgo(new Date(2026, 11, 17, 12, 0).toISOString(), now)).toBe("coletado há 5 dias");
    expect(collectedAgo(null, now)).toBe("sem data de coleta");
    expect(collectedAgo("data ruim", now)).toBe("sem data de coleta");
  });

  it("bloco cinza é escondido de leitores de tela", () => {
    const el = skeleton("4em", "grm-skval");
    expect(el.className).toBe("grm-sk grm-skval");
    expect(el.getAttribute("aria-hidden")).toBe("true");
  });

  it("contagem termina exatamente no valor final", async () => {
    vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => setTimeout(() => fn(performance.now()), 5));
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const el = h("b", {}, "34×");
    document.body.append(el);
    const seen: string[] = [];
    new MutationObserver(() => seen.push(el.textContent ?? "")).observe(el, { childList: true, characterData: true, subtree: true });
    countUp(el, 34, (n) => `${n.toFixed(1)}×`, 40);
    expect(el.textContent).toBe("0.0×");
    await new Promise((r) => setTimeout(r, 150));
    expect(el.textContent).toBe("34.0×");
    expect(seen.length).toBeGreaterThan(1);

    // Cartão trocado no meio da contagem: o número vai direto para o final.
    const gone = h("b", {}, "");
    document.body.append(gone);
    countUp(gone, 900, (n) => String(Math.round(n)), 1000);
    gone.remove();
    await new Promise((r) => setTimeout(r, 30));
    expect(gone.textContent).toBe("900");
  });

  it("com movimento reduzido, mostra o número na hora", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const el = h("b", {}, "");
    countUp(el, 900, (n) => String(Math.round(n)));
    expect(el.textContent).toBe("900");
  });

  it("botão ocupado trava, mostra o indicador e volta como estava", () => {
    const btn = h("button", { class: "grm-btn" }, "Carregar mais vídeos");
    document.body.append(btn);
    const work = busyButton(btn, "Carregando…");
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute("aria-busy")).toBe("true");
    expect(btn.querySelector(".grm-spin")).not.toBeNull();
    expect(btn.textContent).toBe("Carregando…");
    work.text.textContent = "Carregando… 3 s";
    expect(btn.textContent).toBe("Carregando… 3 s");
    work.done();
    expect(btn.disabled).toBe(false);
    expect(btn.hasAttribute("aria-busy")).toBe(false);
    expect(btn.classList.contains("grm-working")).toBe(false);
    expect(btn.textContent).toBe("Carregar mais vídeos");
  });
});
