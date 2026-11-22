// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useApi } from "../src/lib";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function Probe({ recoverOnReturn }: { recoverOnReturn: boolean }) {
  const { data, error, loading, reload } = useApi<{ totalChannels: number }>(
    "/api/finder/overview",
    { recoverOnReturn },
  );
  return createElement("div", null, loading ? "Carregando" : error ?? data?.totalChannels,
    createElement("button", { onClick: reload }, "Tentar novamente"));
}

const missing = () => Response.json({ error: "Rota não encontrada" }, { status: 404 });
const recovered = () => Response.json({ totalChannels: 177 });

it("recupera um 404 ao retornar à aba e evita duas consultas quando chegam eventos juntos", async () => {
  const request = vi.fn().mockResolvedValueOnce(missing()).mockResolvedValueOnce(recovered());
  vi.stubGlobal("fetch", request);
  await act(async () => root.render(createElement(Probe, { recoverOnReturn: true })));
  expect(container.textContent).toContain("Rota não encontrada");
  expect(container.textContent).not.toContain("Carregando");
  expect(request).toHaveBeenCalledWith("/api/finder/overview", expect.objectContaining({ cache: "no-store" }));

  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
  });
  expect(request).toHaveBeenCalledTimes(2);
  expect(container.textContent).toContain("177");

  await act(async () => window.dispatchEvent(new Event("focus")));
  expect(request).toHaveBeenCalledTimes(2);
});

it("preserva o comportamento das outras consultas e permite repetir por ação do usuário", async () => {
  const request = vi.fn().mockResolvedValueOnce(missing()).mockResolvedValueOnce(recovered());
  vi.stubGlobal("fetch", request);
  await act(async () => root.render(createElement(Probe, { recoverOnReturn: false })));
  await act(async () => window.dispatchEvent(new Event("focus")));
  expect(request).toHaveBeenCalledTimes(1);
  await act(async () => container.querySelector("button")!.click());
  expect(request).toHaveBeenCalledTimes(2);
  expect(container.textContent).toContain("177");
});
