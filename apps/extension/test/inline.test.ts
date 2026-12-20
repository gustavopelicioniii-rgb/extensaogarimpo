// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { clearInline, closePopover, mount, popover, remount } from "../src/content/inline";
import { ensureLauncher, renderFilterButton } from "../src/content/launcher";
import { state } from "../src/content/state";

/** Pontos de encaixe do YouTube conferidos no site real em 19/11/2026. */
const PAGE = `
  <ytd-masthead><div id="container"><div id="center"><div class="search"></div></div><div id="end"><div id="buttons"><span id="criar">Criar</span></div></div></div></ytd-masthead>
  <ytd-tabbed-page-header><div id="page-header"><yt-page-header-renderer><yt-flexible-actions-view-model><div class="sub">Inscrever-se</div></yt-flexible-actions-view-model></yt-page-header-renderer></div></ytd-tabbed-page-header>`;

describe("peças embutidas no YouTube", () => {
  beforeEach(() => {
    clearInline();
    document.body.innerHTML = PAGE;
    state.settings.filters = true;
  });

  it("põe o botão do Garimpo antes de Criar e o recoloca quando o YouTube refaz a barra", () => {
    ensureLauncher();
    const buttons = document.querySelector("#buttons")!;
    expect(buttons.firstElementChild?.id).toBe("grm-nav");
    ensureLauncher();
    expect(document.querySelectorAll("#grm-nav")).toHaveLength(1);
    buttons.replaceChildren(document.createElement("span"));
    remount();
    expect(buttons.firstElementChild?.id).toBe("grm-nav");
  });

  it("o cartão que flutuou volta para a coluna quando ela aparece", () => {
    const card = document.createElement("section");
    card.id = "grm-video";
    expect(mount(card, () => { const col = document.querySelector("#coluna"); return col ? { parent: col } : null; })).toBe(false);
    card.classList.add("grm-float");
    document.body.append(card);
    remount();
    expect(card.parentElement).toBe(document.body);
    const col = document.createElement("div");
    col.id = "coluna";
    document.body.append(col);
    remount();
    expect(card.parentElement).toBe(col);
    expect(card.classList.contains("grm-float")).toBe(false);
  });

  it("mostra Filtros ao lado da busca com a quantidade de vídeos e some sem vídeos", () => {
    renderFilterButton(12);
    const btn = document.querySelector("#center #grm-filter-btn");
    expect(btn?.querySelector(".grm-count")?.textContent).toBe("12");
    renderFilterButton(0);
    expect(document.getElementById("grm-filter-btn")).toBeNull();
  });

  it("encaixa peças da página e as tira na navegação, mantendo as globais", () => {
    ensureLauncher();
    const pill = document.createElement("div");
    pill.id = "grm-ch-actions";
    mount(pill, () => {
      const row = document.querySelector("yt-flexible-actions-view-model");
      return row ? { parent: row, before: null } : null;
    });
    expect(document.querySelector("yt-flexible-actions-view-model")?.lastElementChild).toBe(pill);
    pill.remove();
    remount();
    expect(pill.isConnected).toBe(true);
    clearInline();
    expect(pill.isConnected).toBe(false);
    expect(document.getElementById("grm-nav")).not.toBeNull();
  });

  it("abre um menu por vez e fecha com Esc", () => {
    const a = document.createElement("button");
    document.body.append(a);
    popover(a, document.createElement("div"));
    expect(document.querySelectorAll(".grm-pop")).toHaveLength(1);
    expect(a.getAttribute("aria-expanded")).toBe("true");
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(document.querySelector(".grm-pop")).toBeNull();
    popover(a, document.createElement("div"));
    popover(a, document.createElement("div"));
    expect(document.querySelector(".grm-pop")).toBeNull();
    closePopover();
  });
});
