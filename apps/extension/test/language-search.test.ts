// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";
import { languageSearch } from "../src/content/language-search";
import { closePopover } from "../src/content/inline";
import { api } from "../src/content/state";

vi.mock("../src/content/state", () => ({api:vi.fn()}));

afterEach(() => {
  closePopover();
  document.body.replaceChildren();
});

it("abre a busca no botão, conta respostas e permite revelar os resultados", async () => {
  vi.mocked(api).mockResolvedValue({ok:true,status:200,data:{rows:[
    {language:"en",query:"A story",candidates:[],error:null},
    {language:"fr",query:"Une histoire",candidates:[],error:"Cota atingida"},
  ]}});
  const trigger = languageSearch("abcdefghijk", "Uma história");
  document.body.append(trigger);
  trigger.click();
  expect(document.querySelector("[role=dialog]")?.textContent).toContain("Traduzindo");
  await vi.waitFor(() => expect(trigger.textContent).toContain("1/5"));
  const results = document.querySelector<HTMLOListElement>(".grm-language-results")!;
  expect(results.hidden).toBe(true);
  document.querySelector<HTMLButtonElement>(".grm-malandro-pop .grm-primary")!.click();
  expect(results.hidden).toBe(false);
  expect(results.textContent).toContain("Cota atingida");
  document.querySelector<HTMLButtonElement>(".grm-malandro-close")!.click();
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(document.querySelector("[role=dialog]")).toBeNull();
});
