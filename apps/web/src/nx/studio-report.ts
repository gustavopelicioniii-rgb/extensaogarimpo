type Metric = { label: string; value: number };

function csvRecords(text: string): string[][] {
  const delimiter = text.split(/\r?\n/, 1)[0]?.replace(/"[^"]*"/g, "").includes(";") ? ";" : ",";
  const records: string[][] = [];
  let row: string[] = [], value = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') { value += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && ch === delimiter) {
      row.push(value); value = "";
    } else if (!quoted && ch === "\n") {
      row.push(value.trimEnd()); records.push(row); row = []; value = "";
    } else value += ch;
  }
  if (quoted) throw new Error("O CSV está com aspas sem fechar.");
  if (value || row.length) records.push([...row, value.trimEnd()]);
  return records;
}

const tidy = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const day = (s: string) => {
  const d = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  const iso = d ? `${d[3]}-${d[2]}-${d[1]}` : s;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0,10) === iso ? iso : null;
};

export function readStudioReport(text: string) {
  const [header = [], ...rows] = csvRecords(text.replace(/^\uFEFF/, ""));
  const keys = header.map(tidy);
  const viewIndex = keys.findIndex(s => /^(views|visualizacoes|vistas)$/.test(s));
  const dateIndex = keys.findIndex(s => /^(date|data|day|dia|fecha)$/.test(s));
  const titleIndex = keys.findIndex(s => /^(video title|titulo do video|titulo|title)$/.test(s));
  const idIndex = keys.findIndex(s => /^(content|conteudo|video|video id|id do video)$/.test(s));
  if (viewIndex < 0 || (dateIndex < 0 && titleIndex < 0 && idIndex < 0)) {
    throw new Error("Use um CSV do Studio com Visualizações e uma coluna de Data, Conteúdo ou Título do vídeo.");
  }
  const daily = new Map<string, number>(), videos = new Map<string, Metric>();
  const byDay = new Map<string, Map<string, Metric>>();
  function addVideo(group: Map<string, Metric>, key: string, label: string, value: number) {
    group.set(key, { label, value: (group.get(key)?.value ?? 0) + value });
  }
  for (const row of rows) {
    const raw = row[viewIndex]?.trim() ?? "";
    if (!/^(?:\d+|\d{1,3}(?:[.,\s]\d{3})+)$/.test(raw)) continue;
    const views = Number(raw.replace(/[.,\s]/g, ""));
    if (!Number.isSafeInteger(views)) continue;
    const date = day(row[dateIndex]?.trim() ?? "");
    const id = row[idIndex]?.trim() ?? "";
    const title = row[titleIndex]?.trim() || id;
    if (/^(total|totais|totals)$/i.test(id) || /^(total|totais|totals)$/i.test(title)) continue;
    if (date) daily.set(date, (daily.get(date) ?? 0) + views);
    if (title) {
      const key = id || title;
      addVideo(videos, key, title, views);
      if (date) {
        const group = byDay.get(date) ?? new Map<string, Metric>();
        addVideo(group, key, title, views);
        byDay.set(date, group);
      }
    }
  }
  if (!daily.size && !videos.size) throw new Error("Nenhuma linha válida com visualizações foi encontrada no relatório.");
  const rank = (group: Map<string, Metric>) => [...group.values()].sort((a,b) => b.value-a.value);
  return {
    daily: [...daily].sort(([a],[b]) => a.localeCompare(b)).map(([label,value]) => ({label,value})),
    videos: rank(videos),
    byDay: new Map([...byDay].map(([date, group]) => [date, rank(group)])),
  };
}

export function moneyCents(raw: string): number | null {
  const input = raw.trim().replace(",", ".");
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(input)) return null;
  const [whole, decimal = ""] = input.split(".");
  return Number(whole) * 100 + Number(decimal.padEnd(2, "0"));
}

