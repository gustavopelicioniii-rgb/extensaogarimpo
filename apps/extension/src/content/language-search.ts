import type { LanguageSearchRow } from "@minerador/core";
import { icon } from "./icons";
import { closePopover, popover } from "./inline";
import { api } from "./state";
import { h, spinner } from "./ui";

const names: Record<string, string> = { en:"Inglês", ru:"Russo", fr:"Francês", de:"Alemão", it:"Italiano" };

function resultRow(row: LanguageSearchRow) {
  const match = row.candidates.some(video => video.exactTitle);
  const summary = row.error ?? (match ? "Título correspondente encontrado"
    : row.candidates.length ? "Sem título correspondente · confira os candidatos"
    : "Sem candidatos na amostra · possível oportunidade");
  const query = new URLSearchParams({ search_query: row.query, hl: row.language });
  return h("li", {},
    h("strong", {}, names[row.language] ?? row.language),
    h("p", {}, row.query),
    h("p", {class:"grm-note"}, summary),
    row.candidates.length ? h("ul", {}, ...row.candidates.map(video => h("li", {},
      h("a", {href:`https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`, target:"_blank"}, video.title),
      h("small", {class:"grm-note"}, [video.channel, video.exactTitle ? "Título igual" : null,
        video.audioLanguage ? `Áudio informado: ${video.audioLanguage}` : "Áudio não informado"].filter(Boolean).join(" · ")),
    ))) : null,
    h("a", {class:"grm-btn", href:`https://www.youtube.com/results?${query}`, target:"_blank"}, "Ver busca no YouTube"),
  );
}

export function languageSearch(videoId: string, title: string) {
  const total = Object.keys(names).length;
  const count = h("span", {class:"grm-malandro-count"}, `0/${total}`);
  const meterText = h("strong", {}, "0");
  const meter = h("div", {class:"grm-malandro-meter"}, meterText, h("span", {}, `de ${total} idiomas`));
  meter.setAttribute("aria-hidden", "true");
  // Um selo por idioma: gira enquanto a pesquisa roda e acende quando a resposta chega.
  const langChips = Object.fromEntries(Object.entries(names).map(([code, name]) => [code, h("span", {class:"grm-earn-status"}, name)]));
  const langs = h("div", {class:"grm-malandro-langs"}, ...Object.values(langChips));
  const status = h("p", {class:"grm-note grm-malandro-status"});
  status.setAttribute("role", "status");
  const results = h("ol", {class:"grm-language-results"});
  results.hidden = true;
  let running = false;
  let finished = false;

  const toggle = h("button", {class:"grm-btn grm-primary grm-block", type:"button", disabled:true, onclick:() => {
    results.hidden = !results.hidden;
    toggle.setAttribute("aria-expanded", String(!results.hidden));
    toggle.textContent = results.hidden ? "Ver vídeos por idioma" : "Ocultar vídeos";
  }}, "Ver vídeos por idioma");
  toggle.setAttribute("aria-expanded", "false");

  const close = h("button", {class:"grm-malandro-close", type:"button", ariaLabel:"Fechar Método Malandro", onclick:() => {
    closePopover();
    trigger.focus();
  }}, "×");
  const panel = h("section", {class:"grm-malandro-pop", ariaLabel:"Método Malandro"},
    h("header", {}, h("div", {}, h("strong", {}, "Método Malandro"),
      h("p", {class:"grm-note"}, "Compare o mesmo tema em outros idiomas.")), close),
    meter, langs, status, toggle, results,
  );

  const trigger = h("button", {id:"grm-malandro", class:"grm-malandro-launch", type:"button", title:"Método Malandro",
    onclick:() => {
      popover(trigger, panel, "right");
      if (!panel.isConnected) return;
      const bounds = trigger.getBoundingClientRect();
      const below = window.innerHeight - bounds.bottom - 16;
      const above = bounds.top - 16;
      panel.style.maxHeight = `${Math.max(96, Math.floor(Math.max(above, below)))}px`;
      if (below < panel.offsetHeight && above > below) {
        panel.style.top = "auto";
        panel.style.bottom = `${Math.round(window.innerHeight - bounds.top + 8)}px`;
      } else panel.style.bottom = "";
      close.focus({preventScroll:true});
      if (!running && !finished) void run();
    }},
    icon("search", 17), h("span", {}, "Método Malandro"), count);
  trigger.setAttribute("aria-haspopup", "dialog");
  trigger.setAttribute("aria-expanded", "false");

  async function run() {
    running = true;
    meter.classList.add("is-searching");
    status.textContent = "Traduzindo o título e pesquisando no YouTube…";
    for (const [code, chip] of Object.entries(langChips)) {
      chip.className = "grm-earn-status grm-checking";
      chip.replaceChildren(spinner(), names[code]!);
    }
    const settle = (code: string, ok: boolean | null, i: number) => setTimeout(() => {
      const chip = langChips[code];
      if (!chip) return;
      chip.className = `grm-earn-status grm-pop-in${ok ? " ok" : ok === false ? " off" : ""}`;
      chip.replaceChildren(names[code]!);
    }, i * 90);
    try {
      const response = await api<{rows: LanguageSearchRow[]}>("POST", "/api/ext/video/language-search", {videoId, title});
      if (!response.ok) {
        Object.keys(langChips).forEach((code, i) => settle(code, null, i));
        status.textContent = response.status === 404 ? "Atualize o servidor do Garimpo para usar esta pesquisa." : response.error;
        return;
      }
      const rows = response.data.rows;
      Object.keys(langChips).forEach((code, i) => {
        const row = rows.find((r) => r.language === code);
        settle(code, row ? !row.error : null, i);
      });
      const completed = rows.filter(row => !row.error).length;
      count.textContent = `${completed}/${total}`;
      meterText.textContent = String(completed);
      meter.style.setProperty("--grm-scan-progress", `${completed / total * 360}deg`);
      results.replaceChildren(...rows.map(resultRow));
      toggle.disabled = !rows.length;
      finished = completed > 0;
      status.textContent = completed === total
        ? "Pesquisa concluída. Confira os títulos e o áudio dos candidatos."
        : `${completed} de ${total} idiomas consultados. Veja os detalhes das buscas.`;
    } finally {
      running = false;
      meter.classList.remove("is-searching");
    }
  }
  return trigger;
}
