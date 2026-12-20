import { expect, it } from "vitest";
import { EXT_FEATURES, EXT_MENU } from "../src/index";

it("o menu da extensão cobre cada recurso do YouTube uma única vez", () => {
  const inMenu = EXT_MENU.flatMap((g) => g.items.flatMap((i) => [...i.ids]));
  expect([...inMenu].sort()).toEqual(EXT_FEATURES.filter((f) => f.status === "youtube").map((f) => f.id).sort());
});
