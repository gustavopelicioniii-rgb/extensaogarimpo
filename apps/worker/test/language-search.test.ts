import { expect, it, vi } from "vitest";
import type { Llm } from "../src/ai/llm";
import { searchTitleLanguages } from "../src/jobs/language-search";
import type { YtVideo } from "../src/youtube/types";

it("pesquisa cinco idiomas, exclui o original e preserva falhas parciais", async () => {
  const completeJson = vi.fn().mockResolvedValue({ data: { en:"A story", ru:"История", fr:"Une histoire", de:"Eine Geschichte", it:"Una storia" } });
  const searchVideos = vi.fn(async ({relevanceLanguage}: {relevanceLanguage?: string | null}) => {
    if (relevanceLanguage === "ru") throw new Error("Falha");
    return relevanceLanguage === "fr" ? ["original", "related", "match", "wrong"].map(videoId => ({videoId, channelId:"ch"})) : [];
  });
  const makeVideo = (id: string, title: string, defaultAudioLanguage?: string): YtVideo => ({
    id, snippet:{title, defaultAudioLanguage, channelId:"ch", publishedAt:""},
  });
  const videosByIds = vi.fn().mockResolvedValue([
    makeVideo("related", "Une autre histoire"),
    makeVideo("match", "Une histoire !", "fr-FR"),
    makeVideo("wrong", "Une histoire", "en"),
  ]);
  const rows = await searchTitleLanguages({model:"test", completeJson} satisfies Llm, {searchVideos, videosByIds}, "original", "Uma história");
  expect(completeJson).toHaveBeenCalledOnce();
  expect(rows.map(row => row.language)).toEqual(["en", "ru", "fr", "de", "it"]);
  expect(searchVideos).toHaveBeenCalledTimes(5);
  expect(videosByIds).toHaveBeenCalledWith(["related","match","wrong"]);
  expect(rows[1]?.error).toBeTruthy();
  expect(rows[2]?.candidates.map(({id,exactTitle}) => [id,exactTitle])).toEqual([["match",true],["related",false]]);
  expect(rows[0]).toMatchObject({error:null,candidates:[]});
});
