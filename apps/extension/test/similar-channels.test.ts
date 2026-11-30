// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { openSimilarChannels, clearSimilarChannels } from "../src/content/similar-channels";
import { state } from "../src/content/state";

afterEach(() => {
  clearSimilarChannels();
  state.dead = false;
  vi.unstubAllGlobals();
});

describe("ampliação da busca de canais", () => {
  it("mostra o resultado de 75% somente após a ação, sem nova consulta", async () => {
    const sendMessage = vi.fn().mockResolvedValue({ ok: true, status: 200, data: {
      reference: { sampledVideos: 4 }, channels: [], checkedChannels: 6, status: "complete",
      alternatives: [
        { channelId: "alternative", title: "Canal a estudar", similarity: 75, matchedVideos: 3, sampledVideos: 5, sharedTerms: ["motores"], subscribers: null, thumbnailUrl: null },
      ],
    } });
    vi.stubGlobal("chrome", { runtime: { sendMessage } });
    openSimilarChannels("reference", "Referência");
    const dialog = document.querySelector("dialog")!;
    await vi.waitFor(() => expect(dialog.textContent).toContain("Nenhum canal passou de 80%"));
    expect(dialog.querySelector("li")).toBeNull();
    const broaden = [...dialog.querySelectorAll("button")].find(b => b.textContent === "Ampliar para 70%")!;
    expect(broaden.hidden).toBe(false);
    broaden.click();
    expect(dialog.querySelector("li")?.textContent).toContain("75%");
    expect(dialog.textContent).toContain("1 alternativa entre 70% e 80%");
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });

  it("distingue rota ausente de canal não encontrado", async () => {
    const sendMessage = vi.fn().mockResolvedValueOnce({ ok: false, status: 404, error: "Rota não encontrada" })
      .mockResolvedValueOnce({ ok: false, status: 404, error: "O YouTube não encontrou esse canal." });
    vi.stubGlobal("chrome", { runtime: { sendMessage } });
    openSimilarChannels("reference", "Referência");
    const dialog = document.querySelector("dialog")!;
    await vi.waitFor(() => expect(dialog.textContent).toContain("Atualize ou reinicie o servidor"));
    dialog.querySelector<HTMLButtonElement>("footer button:last-child")!.click();
    await vi.waitFor(() => expect(dialog.textContent).toContain("O YouTube não encontrou esse canal."));
  });
});
