import { describe, expect, it, vi } from "vitest";
import { searchOpenArchive } from "../src/studio/open-archives";

const commons = "https://upload.wikimedia.org/wikipedia/commons";
const thumb = "https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Tram.ogv/500px-Tram.jpg";
const cc = "https://creativecommons.org";
const base = { source: "commons", type: "video", query: "bonde", page: 1, format: "16:9", language: "pt-BR" } as const;
const ogv = {
  url: commons + "/a/ab/Tram.ogv", mime: "video/ogg", thumburl: thumb, width: 1920, height: 1080, duration: 17.25,
  extmetadata: {
    Artist: { value: '<a href="https://example.com/">Mús &amp; Lima</a>' },
    License: { value: "cc-by-sa-4.0" }, LicenseShortName: { value: "CC BY-SA 4.0" },
    LicenseUrl: { value: cc + "/licenses/by-sa/4.0" }, Copyrighted: { value: "True" },
  },
};
const derivative = (height: number, width: number) => ({
  type: 'video/webm; codecs="vp9, opus"', width, height,
  src: commons + "/transcoded/a/ab/Tram.ogv/Tram.ogv." + height + "p.vp9.webm",
});
const page = (videoinfo: unknown, pageid = 55) => ({ pageid, title: "File:Tram.ogv", videoinfo: [videoinfo] });
const commonsResponse = (pages: unknown[], more = false) => Response.json({
  query: { pages }, ...(more ? { continue: { gsroffset: 36 } } : {}),
});

const archiveSearch = (docs: unknown[], numFound = docs.length) => Response.json({ response: { docs, numFound } });
const archiveFile = { name: "clips/Tram ride.mp4", format: "h.264", width: "640", height: "480", length: "23.5" };
const archiveBase = { source: "archive", type: "video", query: "tram", page: 1, format: "16:9", language: "en-US" } as const;
const archiveData = (id: string, metadata: object = {}, files: unknown[] = [archiveFile]) => Response.json({
  metadata: { identifier: id, mediatype: "movies", collection: ["prelinger", "movies"], title: "Tram", creator: ["A", "B"], ...metadata },
  files,
});

describe("Wikimedia Commons", () => {
  it("uses WebM derivatives for OGV and keeps separate preview quality", async () => {
    const high = derivative(1080, 1920);
    const low = derivative(360, 640);
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(commonsResponse([
      page({ ...ogv, derivatives: [high, null, low, { ...high, type: "video/mp4" }] }),
    ], true));
    const result = await searchOpenArchive({ ...base, page: 3 }, fetcher);
    expect(result).toEqual({ page: 3, hasMore: true, items: [{
      source: "commons", id: "55", type: "video", title: "Tram", width: 1920, height: 1080, durationSec: 17.25,
      author: "Mús & Lima", authorUrl: null, pageUrl: "https://commons.wikimedia.org/wiki/Special:Redirect/page/55",
      previewUrl: low.src, downloadUrl: high.src, thumbUrl: thumb,
      license: { code: "cc-by-sa", url: cc + "/licenses/by-sa/4.0/" },
    }] });
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.origin + url.pathname).toBe("https://commons.wikimedia.org/w/api.php");
    expect(url.searchParams.get("gsrnamespace")).toBe("6");
    expect(url.searchParams.get("gsroffset")).toBe("24");
    expect(url.searchParams.get("gsrsearch")).toBe('"bonde" filetype:video');
    expect(url.searchParams.get("prop")).toBe("videoinfo");
    expect(url.searchParams.get("uselang")).toBe("pt");
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ redirect: "error", signal: expect.any(AbortSignal) });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("prefers a WebM original within the download limit and uses a derivative above it", async () => {
    const url = commons + "/a/ab/Tram.webm";
    const low = derivative(360, 640);
    const info = { ...ogv, url, mime: "video/webm", derivatives: [low] };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(commonsResponse([
      page({ ...info, size: 200_000_000 }), page({ ...info, size: 400_000_001 }, 56),
    ]));
    const result = await searchOpenArchive(base, fetcher);
    expect(result.items.map((item) => [item.id, item.downloadUrl])).toEqual([["55", url], ["56", low.src]]);
  });

  it("supports original bitmap images and Commons public-domain labels", async () => {
    const jpg = commons + "/a/ab/Tram.jpg";
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(commonsResponse([{
      pageid: 20, title: "File:Tram photo.jpg", imageinfo: [{
        url: jpg, thumburl: thumb, mime: "image/jpeg", width: 2200, height: 1400,
        extmetadata: { License: { value: "pd" }, LicenseShortName: { value: "Public domain" }, Copyrighted: { value: "False" } },
      }],
    }]));
    expect((await searchOpenArchive({ ...base, type: "image" }, fetcher)).items[0]).toMatchObject({
      title: "Tram photo", type: "image", previewUrl: thumb, downloadUrl: jpg,
      license: { code: "public-domain", url: "https://commons.wikimedia.org/wiki/Special:Redirect/page/20" },
    });
    expect(new URL(String(fetcher.mock.calls[0]?.[0])).searchParams.get("prop")).toBe("imageinfo");
  });

  it.each([
    { LicenseUrl: { value: "https://creativecommons.org.evil.test/licenses/by-sa/4.0" } },
    { LicenseUrl: { value: cc + "/licenses/by-nc-sa/4.0/" } },
    { LicenseUrl: { value: cc + "/licenses/by-nd/4.0/" } },
    { LicenseUrl: { value: cc + "/licenses/by-sa/3.0/" } },
    { LicenseShortName: { value: "Public domain" } },
    { Restrictions: { value: "Personality rights" } },
    { Copyrighted: { value: "False" } },
    { LicenseUrl: { value: 123 } },
    {},
  ])("rejects unsupported, contradictory, restricted or missing license metadata (%j)", async (metadata) => {
    const extmetadata = Object.keys(metadata).length ? { ...ogv.extmetadata, ...metadata } : metadata;
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(commonsResponse([page({ ...ogv, extmetadata, derivatives: [derivative(360, 640)] })], true));
    expect(await searchOpenArchive(base, fetcher)).toEqual({ items: [], page: 1, hasMore: true });
  });

  it("filters malformed items and off-host media and sorts for the target orientation", async () => {
    const low = derivative(360, 640);
    const vertical = derivative(640, 360);
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(commonsResponse([
      null, page({ ...ogv, derivatives: [null, { ...low, src: low.src.replace("upload.wikimedia.org", "upload.wikimedia.org.evil.test") }] }, 57),
      page({ ...ogv, thumburl: thumb.replace("https:", "http:"), derivatives: [low] }, 58),
      page({ ...ogv, derivatives: [low] }, 59),
      page({ ...ogv, derivatives: [vertical] }, 60),
    ]));
    expect((await searchOpenArchive({ ...base, format: "9:16" }, fetcher)).items.map((item) => item.id)).toEqual(["60", "59"]);
  });
});

describe("Internet Archive", () => {
  it("scopes video search to Prelinger and constructs media URLs from safe identifiers and filenames", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(archiveSearch([{ identifier: "Tram_1" }, { identifier: "../private" }, { identifier: "Tram_1" }], 40))
      .mockResolvedValueOnce(archiveData("Tram_1", { licenseurl: "http://creativecommons.org/licenses/publicdomain/" }, [
        { ...archiveFile, name: "https://example.test/escape.mp4", width: 1920 },
        { ...archiveFile, name: "../escape.mp4", width: 1920 },
        { ...archiveFile, name: "private.mp4", private: "true", width: 1920 },
        { ...archiveFile, name: "wrong.mp4", format: "Metadata", width: 1920 },
        { ...archiveFile, name: "oversize.mp4", size: "400000001", width: 1920 },
        archiveFile,
      ]));
    const result = await searchOpenArchive({ ...archiveBase, query: 'tram") OR collection:other', page: 2 }, fetcher);
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.origin + url.pathname).toBe("https://archive.org/advancedsearch.php");
    expect(url.searchParams.get("q")).toBe('mediatype:movies AND collection:prelinger AND ("tram" AND "OR" AND "collection" AND "other")');
    expect(url.searchParams.get("page")).toBe("2");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[1]?.[0]).toBe("https://archive.org/metadata/Tram_1");
    expect(result).toEqual({ page: 2, hasMore: true, items: [{
      id: "Tram_1", type: "video", source: "archive", title: "Tram", width: 640, height: 480, durationSec: 23.5,
      author: "A, B", authorUrl: null,
      previewUrl: "https://archive.org/download/Tram_1/clips/Tram%20ride.mp4",
      downloadUrl: "https://archive.org/download/Tram_1/clips/Tram%20ride.mp4",
      pageUrl: "https://archive.org/details/Tram_1", thumbUrl: "https://archive.org/services/img/Tram_1",
      license: { code: "public-domain", url: cc + "/publicdomain/certification/1.0/us/" },
    }] });
  });

  it("supports original images with explicit CC0 from rights and ignores cover derivatives", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(archiveSearch([{ identifier: "photo" }]))
      .mockResolvedValueOnce(archiveData("photo", { mediatype: "image", collection: "image_collection", rights: cc + "/publicdomain/zero/1.0/" }, [
        { name: "__ia_thumb.jpg", format: "JPEG", source: "derivative", width: "250", height: "250" },
        { name: "Original.JPG", format: "JPEG", source: "original", width: "1440", height: "2560" },
      ]));
    const result = await searchOpenArchive({ ...archiveBase, type: "image" }, fetcher);
    expect(String(fetcher.mock.calls[0]?.[0])).toContain("mediatype%3Aimage");
    expect(result.items[0]).toMatchObject({
      type: "image", downloadUrl: "https://archive.org/download/photo/Original.JPG", width: 1440, height: 2560, durationSec: null,
      license: { code: "cc0", url: cc + "/publicdomain/zero/1.0/" },
    });
  });

  it("filters missing, conflicting, vague, restricted and non-Prelinger metadata", async () => {
    const cases = [
      {}, { rights: "Believed to be public domain in the US" }, { rights: "Public Domain", collection: ["movies"] },
      { rights: "Public Domain", "access-restricted-item": "true" },
      { licenseurl: [cc + "/licenses/by/4.0/", cc + "/licenses/by-sa/4.0/"] },
      { licenseurl: cc + "/licenses/by/4.0/", rights: "All rights reserved" },
      { rights: "Public Domain" },
    ];
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(archiveSearch(cases.map((_, i) => ({ identifier: "f" + i }))));
    cases.forEach((metadata, i) => fetcher.mockResolvedValueOnce(archiveData("f" + i, metadata)));
    expect((await searchOpenArchive(archiveBase, fetcher)).items.map((item) => item.id)).toEqual(["f6"]);
  });

  it("isolates a failed item and caps metadata calls per page", async () => {
    const docs = Array.from({ length: 40 }, (_, i) => ({ identifier: "item_" + i }));
    const fetcher = vi.fn<typeof fetch>(async (url) => {
      const id = String(url).split("/").at(-1);
      if (id === "item_0") return new Response("not json");
      if (id?.startsWith("item_")) return archiveData(id, { licenseurl: cc + "/licenses/by/4.0/" });
      return archiveSearch(docs);
    });
    expect((await searchOpenArchive(archiveBase, fetcher)).items).toHaveLength(11);
    expect(fetcher).toHaveBeenCalledTimes(13);
  });
});

describe("request bounds and errors", () => {
  it("clamps page and skips empty queries", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(commonsResponse([], true));
    expect(await searchOpenArchive({ ...base, page: NaN, query: "..." }, fetcher)).toEqual({ items: [], page: 1, hasMore: false });
    expect(fetcher).not.toHaveBeenCalled();
    expect(await searchOpenArchive({ ...base, page: 500 }, fetcher)).toEqual({ items: [], page: 50, hasMore: false });
  });

  it.each([
    () => new Response("not json"),
    () => Response.json({ error: { code: "api-error" } }),
    () => Response.json({ query: { pages: "bad shape" } }),
    () => new Response("x".repeat(2 * 1024 * 1024 + 1)),
  ])("rejects malformed and oversized search responses", async (response) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(response());
    await expect(searchOpenArchive(base, fetcher)).rejects.toMatchObject({ status: 502 });
  });

  it("handles valid no-result responses, throttling and network errors", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ batchcomplete: true }))
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "retry-after": "1" } }))
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockRejectedValueOnce(new Error("connection reset"));
    expect(await searchOpenArchive(base, fetcher)).toEqual({ items: [], page: 1, hasMore: false });
    await expect(searchOpenArchive(base, fetcher)).rejects.toMatchObject({ status: 429 });
    await expect(searchOpenArchive(base, fetcher)).rejects.toMatchObject({ status: 502 });
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it("waits and retries once when Wikimedia throttles a burst", async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "retry-after": "1" } }))
      .mockResolvedValueOnce(Response.json({ batchcomplete: true }));
    expect(await searchOpenArchive(base, fetcher)).toEqual({ items: [], page: 1, hasMore: false });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
