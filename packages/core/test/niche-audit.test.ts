import { describe, expect, it } from "vitest";
import { auditChannelLabel } from "../src";

const base = { title: "Canal", niche: "História e civilizações", subniche: "Roma antiga", contentFormat: "documentário narrado", videoTitles: ["Como Roma caiu"] };

describe("auditoria de rótulos", () => {
  it("não aponta nada num rótulo coerente", () => {
    expect(auditChannelLabel(base)).toEqual([]);
  });

  it("aponta campos faltando e nicho fora do catálogo", () => {
    expect(auditChannelLabel({ ...base, niche: null, subniche: "", contentFormat: null })).toEqual(["sem_nicho", "sem_subnicho", "sem_formato"]);
    expect(auditChannelLabel({ ...base, niche: "Filmes" })).toContain("nicho_fora_do_catalogo");
  });

  it("aponta nicho que não bate com subnicho e títulos", () => {
    const r = auditChannelLabel({ ...base, niche: "Música", subniche: "Roma antiga", videoTitles: ["A história de Roma"] });
    expect(r).toContain("nicho_nao_bate");
  });

  it("não reclama quando o subnicho ou os títulos confirmam o nicho", () => {
    expect(auditChannelLabel({ ...base, niche: "Música", subniche: "Jazz ambiente", videoTitles: ["Roma"] })).toEqual([]);
  });
});
