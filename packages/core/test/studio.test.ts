import { describe, expect, it } from "vitest";
import {
  SCENE_TRANSITIONS, SCENE_FILTERS, SCENE_FILTER_CSS, transitionStyle,
  alignToAudio,
  allocateMix,
  applyMix,
  buildRenderProps,
  captionChunks,
  cleanScript,
  creditsText,
  defaultStudioSettings,
  distributeReferences,
  estimateSeconds,
  headlineFrom,
  largestRemainder,
  localKeywords,
  mixShares,
  motionTransform,
  SCENE_MOTIONS,
  sceneMotion,
  shuffleMotions,
  normalizeMix,
  orderStudioStyleSources,
  rebalanceMix,
  scenesFromScript,
  splitScenes,
  splitSentences,
  STUDIO_STYLES,
  STUDIO_STYLE_IDS,
  studioStyleQueries,
  studioStyleMediaMatches,
  ttsKey,
  voiceKey,
  type StudioMedia,
  type StudioReference,
  type StudioScene,
  type StockItem,
} from "../src";

const scene = (over: Partial<StudioScene> = {}): StudioScene => ({
  id: "s1", text: "Texto.", headline: "", query: "", kind: "card", locked: false, media: null,
  durationSec: 5, durationSource: "estimate", audio: null, ...over,
});

const media = (over: Partial<StudioMedia> = {}): StudioMedia => ({
  source: "pexels", id: "1", type: "video", downloadUrl: "https://example.com/v.mp4", previewUrl: "https://example.com/p.mp4",
  thumbUrl: "https://example.com/t.jpg", file: null, width: 1920, height: 1080, durationSec: 4,
  author: "Ana", authorUrl: null, pageUrl: "https://www.pexels.com/video/1/", ...over,
});

describe("estilos de produção", () => {
  it("evita takes de arquivo sem evidência do assunto no título", () => {
    const item = { source: "archive", title: "Home Economics Story, The (Part I)" } as StockItem;
    expect(studioStyleMediaMatches("sports", item)).toBe(false);
    expect(studioStyleMediaMatches("sports", { ...item, title: "Shooting into Crowd Following Football Game" })).toBe(false);
    expect(studioStyleMediaMatches("sports", { ...item, title: "WE ARE FOOTBALL 2024 -- Release Trailer" })).toBe(false);
    expect(studioStyleMediaMatches("sports", { ...item, source: "commons", title: "Ivory Coast penalty" })).toBe(true);
    expect(studioStyleMediaMatches("sports", { ...item, title: "Atletas no estádio de futebol" })).toBe(true);
    expect(studioStyleMediaMatches("cooking", { ...item, title: "Preparación de una receta" })).toBe(true);
    expect(studioStyleMediaMatches("cars", { ...item, title: undefined })).toBe(false);
    expect(studioStyleMediaMatches("classic", item)).toBe(true);
    expect(studioStyleMediaMatches("sports", { ...item, source: "pexels", title: undefined })).toBe(true);
  });
  it("fornece padrões isolados e mantém a duração clássica por formato", () => {
    const mixes = STUDIO_STYLE_IDS.map((style) => ({ ...STUDIO_STYLES[style].mix }));
    expect(mixes.every(({ video, image, card }) => video + image + card === 100)).toBe(true);
    expect(defaultStudioSettings("16:9").sceneSec).toBe(6);
    expect(defaultStudioSettings("9:16").sceneSec).toBe(4);
    const settings = defaultStudioSettings("16:9", "en-US", "sports");
    expect(settings).toMatchObject({ style: "sports", sceneSec: 4, mix: { video: 65, image: 25, card: 10 } });
    settings.mix.video = 0;
    expect(defaultStudioSettings("16:9", "en-US", "sports").mix.video).toBe(65);
  });

  it("prioriza fontes disponíveis e mantém a busca da cena como alternativa", () => {
    expect(studioStyleQueries("sports", "en-US", "youth soccer")).toEqual(["youth soccer sports athletes", "youth soccer"]);
    expect(studioStyleQueries("cars", "pt-BR", "motores antigos")).toEqual(["motores antigos automotivo", "motores antigos"]);
    expect(studioStyleQueries("classic", "es-ES", "taller")).toEqual(["taller"]);
    expect(orderStudioStyleSources("historical", ["pexels", "commons", "archive"])).toEqual(["archive", "commons", "pexels"]);
    expect(orderStudioStyleSources("sports", ["pixabay"])).toEqual(["pixabay"]);
  });
});

describe("mistura", () => {
  it("normaliza para inteiros que somam 100", () => {
    expect(normalizeMix({ video: 1, image: 1, card: 1 })).toEqual({ video: 34, image: 33, card: 33 });
    expect(normalizeMix({ video: 0, image: 0, card: 0 })).toEqual({ video: 0, image: 0, card: 100 });
    expect(normalizeMix({ video: -5, image: Number.NaN, card: 20 })).toEqual({ video: 0, image: 0, card: 100 });
    expect(largestRemainder([1, 1, 1], 10)).toEqual([4, 3, 3]);
  });

  it("reequilibra os outros dois controles mantendo a proporção entre eles", () => {
    expect(rebalanceMix({ video: 60, image: 30, card: 10 }, "video", 80)).toEqual({ video: 80, image: 15, card: 5 });
    expect(rebalanceMix({ video: 100, image: 0, card: 0 }, "video", 40)).toEqual({ video: 40, image: 30, card: 30 });
    expect(rebalanceMix({ video: 50, image: 50, card: 0 }, "card", 150)).toEqual({ video: 0, image: 0, card: 100 });
  });

  it("distribui por tempo e intercala os tipos", () => {
    const kinds = allocateMix(Array(10).fill(5), { video: 60, image: 30, card: 10 });
    expect(kinds.filter((k) => k === "video")).toHaveLength(6);
    expect(kinds.filter((k) => k === "image")).toHaveLength(3);
    expect(kinds.filter((k) => k === "card")).toHaveLength(1);
    expect(kinds[0]).toBe("video");
    expect(kinds.join(",")).not.toMatch(/video,video,video/);
    // Uma cena longa pesa mais que várias curtas.
    const weighted = allocateMix([20, 2, 2, 2, 2, 2], { video: 50, image: 50, card: 0 });
    expect(weighted[0]).toBe("video");
    expect(weighted.slice(1).every((k) => k === "image")).toBe(true);
  });

  it("respeita tipos fixados e reaplica sem quebrar mídia compatível", () => {
    expect(allocateMix([5, 5, 5], { video: 100, image: 0, card: 0 }, [null, "card", null])).toEqual(["video", "card", "video"]);
    const scenes = [
      scene({ id: "a", kind: "image", media: media({ type: "image" }) }),
      scene({ id: "b", kind: "card", locked: true }),
      scene({ id: "c", kind: "video", media: media() }),
    ];
    const next = applyMix(scenes, { video: 100, image: 0, card: 0 });
    expect(next.map((s) => s.kind)).toEqual(["video", "card", "video"]);
    expect(next[0]!.media).toBeNull();
    expect(next[2]).toBe(scenes[2]);
    expect(mixShares(next)).toEqual({ video: 67, image: 0, card: 33 });
  });
});

describe("roteiro e cenas", () => {
  it("limpa notas de edição do Markdown e usa só a seção do roteiro", () => {
    const md = [
      "# Roteiro modelado: Título",
      "**Duração alvo:** 10 minutos",
      "## ROTEIRO",
      "### 0:00 · GANCHO",
      "> **[Corte rápido a cada frase]**",
      "The download is **massive** `[CONFERIR tamanho]`. See [the guide](https://example.com) now.",
      "",
      "- First, check your storage.",
      "**[B-roll: tela do console]**",
      "=== 02 SETTINGS ===",
      "Turn subtitles on.",
      "## Checklist de produção",
      "- [ ] Confirmar fontes",
    ].join("\n");
    expect(cleanScript(md)).toBe("The download is massive. See the guide now.\n\nFirst, check your storage.\n\nTurn subtitles on.");
  });

  it("divide frases sem cortar abreviações e números", () => {
    expect(splitSentences("Mr. Smith paid 1.5 dollars. Then he left! Did he? “Yes.” Done")).toEqual([
      "Mr. Smith paid 1.5 dollars.", "Then he left!", "Did he?", "“Yes.”", "Done",
    ]);
  });

  it("estima a fala e monta cenas no tamanho pedido", () => {
    expect(estimateSeconds("")).toBe(0);
    expect(estimateSeconds("um dois três quatro cinco seis sete oito nove dez onze doze treze.")).toBeCloseTo(5.25, 2);
    expect(estimateSeconds("one two three four five six seven eight nine ten eleven twelve thirteen.", 2)).toBeCloseTo(2.63, 1);
    const sentence = "This sentence has exactly ten words in it for timing.";
    const script = `${sentence} ${sentence} ${sentence}\n\n${sentence}`;
    const scenes = splitScenes(script, { targetSec: 8 });
    expect(scenes.map((s) => s.text)).toEqual([`${sentence} ${sentence}`, sentence, sentence]);
    expect(scenes.every((s) => s.durationSec >= 2)).toBe(true);
    const long = Array.from({ length: 60 }, (_, i) => `palavra${i}`).join(" ");
    expect(splitScenes(long, { targetSec: 5 }).length).toBeGreaterThan(3);
  });

  it("gera cenas com busca local, frase de cartão e tipo pela mistura", () => {
    const settings = { ...defaultStudioSettings(), mix: { video: 50, image: 50, card: 0 } };
    const scenes = scenesFromScript("Os vulcões ativos da Islândia expelem lava todos os dias. O vulcão mais famoso fica perto da capital.\n\nAs geleiras derretem rápido.", settings);
    expect(scenes).toHaveLength(3);
    expect(scenes[0]!.query.split(" ")).toContain("vulcões");
    expect(scenes.map((s) => s.kind).sort()).toEqual(expect.arrayContaining(["image", "video"]));
    expect(new Set(scenes.map((s) => s.id)).size).toBe(3);
    expect(localKeywords("The ocean waves crash on the rocky ocean shore", "en-US")).toBe("ocean waves crash");
    expect(headlineFrom("Primeiro, confira o espaço livre no seu console antes de tudo. Depois.")).toBe("Primeiro, confira o espaço livre no seu…");
  });

  it("alinha cenas a um áudio enviado e quebra legendas", () => {
    const durations = alignToAudio(["curta.", "uma frase bem mais longa que a primeira, com muitas palavras."], 12);
    expect(durations.reduce((a, b) => a + b, 0)).toBeCloseTo(12, 5);
    expect(durations[1]!).toBeGreaterThan(durations[0]!);
    const chunks = captionChunks("Primeiro, confira o espaço. Depois apague um jogo grande e deixe baixando.", 6, 5);
    expect(chunks.map((c) => c.text)).toEqual(["Primeiro, confira o espaço.", "Depois apague um jogo grande", "e deixe baixando."]);
    expect(chunks[0]!.startSec).toBe(0);
    expect(chunks[chunks.length - 1]!.endSec).toBe(6);
  });
});

describe("composição", () => {
  it("converte segundos em quadros sem acumular erro e usa cartão quando falta mídia", () => {
    const settings = { ...defaultStudioSettings(), narration: { ...defaultStudioSettings().narration, mode: "tts" as const } };
    const props = buildRenderProps({
      title: "Teste",
      settings,
      scenes: [
        scene({ id: "a", kind: "video", media: media({ file: "pexels-1.mp4" }), durationSec: 1.01, audio: { file: "a.wav", durationSec: 0.7, key: "k" } }),
        scene({ id: "b", kind: "image", media: null, durationSec: 1.01 }),
        scene({ id: "c", kind: "card", durationSec: 1.01 }),
      ],
    }, { media: (m) => (m.file ? `/files/media/${m.file}` : m.previewUrl), file: (dir, file) => `/files/${dir}/${file}` });
    expect(props).toMatchObject({ width: 1920, height: 1080, fps: 30, durationInFrames: 91, aiLabel: "Voz gerada por IA" });
    expect(props.scenes.map((s) => [s.from, s.durationInFrames, s.kind])).toEqual([[0, 30, "video"], [30, 31, "card"], [61, 30, "card"]]);
    expect(props.scenes[0]).toMatchObject({ src: "/files/media/pexels-1.mp4", mediaType: "video", mediaFrames: 114, fit: "cover", audioSrc: "/files/voice/a.wav" });
    const vertical = buildRenderProps({ title: "", settings: { ...settings, format: "9:16" }, scenes: [] }, { media: () => null, file: () => "" }, { quality: "720p" });
    expect([vertical.width, vertical.height, vertical.durationInFrames]).toEqual([720, 1280, 1]);
  });

  it("monta os créditos sem repetir mídia e avisa da voz sintética", () => {
    const base = defaultStudioSettings();
    const settings = { ...base, narration: { ...base.narration, engine: "openai" as const } };
    const text = creditsText({
      title: "Teste",
      settings,
      scenes: [scene({ kind: "video", media: media() }), scene({ kind: "video", media: media() }), scene({ kind: "image", media: media({ source: "pixabay", id: "9", type: "image", author: null, pageUrl: null }) })],
    });
    expect(text).toBe([
      "Narração com voz sintética gerada por IA (OpenAI).",
      "Imagens e vídeos de banco: Pexels e Pixabay.",
      "",
      "Vídeo: Ana no Pexels — https://www.pexels.com/video/1/",
      "Foto: autor não informado no Pixabay",
    ].join("\n"));
    expect(ttsKey("a", { voice: "marin", speed: 1, instructions: "" }, "m")).not.toBe(ttsKey("a", { voice: "cedar", speed: 1, instructions: "" }, "m"));
    const free = { ...settings.narration, engine: "piper" as const, localVoice: "pt_BR-faber-medium" as const };
    // Na voz grátis, trocar a voz da OpenAI não invalida a fala; trocar a voz grátis invalida.
    expect(voiceKey("a", free, "m")).toBe(voiceKey("a", { ...free, voice: "cedar" }, "m"));
    expect(voiceKey("a", free, "m")).not.toBe(voiceKey("a", { ...free, localVoice: "pt_BR-jeff-medium" }, "m"));
    expect(creditsText({ title: "", settings: { ...settings, narration: free }, scenes: [] }).split("\n")).toEqual([
      "Narração com voz sintética gerada por IA (Piper, voz Faber).",
      "Voz Faber do Piper, ajustada a partir do conjunto Hi-Fi TTS (CC BY 4.0).",
    ]);
  });
});

describe("referências", () => {
  const ref = (id: string, name: string, type: "video" | "image" = "image", note = ""): StudioReference => ({
    media: media({ source: "upload", id, file: id, type, downloadUrl: null, previewUrl: null, thumbUrl: null, author: null, pageUrl: null }),
    name,
    note,
  });

  it("casa pelo nome ou descrição e o resto segue a ordem", () => {
    const scenes = [
      scene({ id: "a", kind: "video", text: "Comece liberando espaço no console." }),
      scene({ id: "b", kind: "image", text: "Ligue as legendas para não perder diálogos." }),
      scene({ id: "c", kind: "card", text: "Fim." }),
      scene({ id: "d", kind: "video", text: "Cuidado com spoilers nas redes." }),
    ];
    const refs = [ref("r1", "tela-de-legendas.png"), ref("r2", "clip.mp4", "video", "armazenamento do Console cheio"), ref("r3", "qualquer.jpg")];
    const { scenes: out, used } = distributeReferences(scenes, refs, "pt-BR");
    expect(used).toBe(3);
    expect(out.map((s) => s.media?.id ?? null)).toEqual(["r2", "r1", null, "r3"]);
    expect(out[1]).toMatchObject({ kind: "image", locked: true });
    expect(out[3]!.kind).toBe("image");
    expect(out[2]!.kind).toBe("card");
  });

  it("respeita mídia já escolhida, cartões fixos e repetição", () => {
    const scenes = [
      scene({ id: "a", kind: "video", media: media({ id: "pexels-1" }) }),
      scene({ id: "b", kind: "card" }),
      scene({ id: "c", kind: "card", locked: true }),
      scene({ id: "d", kind: "card" }),
    ];
    const refs = [ref("r1", "a.jpg")];
    expect(distributeReferences(scenes, refs).used).toBe(0);
    const once = distributeReferences(scenes, refs, "pt-BR", { replaceCards: true });
    expect(once.scenes.map((s) => s.media?.id ?? null)).toEqual(["pexels-1", "r1", null, null]);
    // Já em uso: só entra de novo com repetição.
    expect(distributeReferences(once.scenes, refs, "pt-BR", { replaceCards: true }).used).toBe(0);
    const again = distributeReferences(once.scenes, refs, "pt-BR", { replaceCards: true, repeat: true });
    expect(again.scenes[3]!.media?.id).toBe("r1");
    expect(again.scenes[2]!.media).toBeNull();
  });
});

describe("animação das cenas de imagem", () => {
  const settings = defaultStudioSettings();
  const urls = { media: () => "https://example.com/i.jpg", file: () => "" };

  it("usa a animação escolhida na prévia e no MP4, e sorteia quando não há escolha", () => {
    const scenes = [
      scene({ id: "a", kind: "image", media: media({ type: "image" }), motion: "pan-left" }),
      scene({ id: "b", kind: "image", media: media({ type: "image" }) }),
    ];
    const props = buildRenderProps({ title: "", settings, scenes }, urls);
    expect(props.scenes[0]!.motion).toBe("pan-left");
    expect(props.scenes[1]!.motion).toBe(sceneMotion(undefined, props.scenes[1]!.seed));
  });

  it("move a imagem na direção certa e sem sair da moldura", () => {
    expect(motionTransform("pan-left", 0)).toContain("translate(3.000%");
    expect(motionTransform("pan-left", 1)).toContain("translate(-3.000%");
    expect(motionTransform("zoom-out", 0)).toContain("scale(1.1600)");
    for (const m of SCENE_MOTIONS) {
      for (const p of [0, 0.5, 1]) {
        const [, scale, dx, dy] = /scale\(([\d.]+)\) translate\((-?[\d.]+)%, (-?[\d.]+)%\)/.exec(motionTransform(m, p))!.map(Number);
        // Com zoom s, o deslocamento máximo sem mostrar borda é (s - 1) / 2 / s.
        const room = ((scale! - 1) / 2 / scale!) * 100;
        expect(Math.abs(dx!)).toBeLessThanOrEqual(room + 0.01);
        expect(Math.abs(dy!)).toBeLessThanOrEqual(room + 0.01);
      }
    }
  });

  it("sorteia de novo só as cenas de imagem pedidas, sem repetir a vizinha", () => {
    const scenes = ["a", "b", "c", "d"].map((id) => scene({ id, kind: "image", media: media({ type: "image" }), motion: "zoom-in" }));
    scenes.push(scene({ id: "v", kind: "video", media: media() }));
    let n = 0;
    const out = shuffleMotions(scenes, new Set(["b", "c", "v"]), () => (n++ % 3) / 3);
    expect(out[0]!.motion).toBe("zoom-in");
    expect(out[3]!.motion).toBe("zoom-in");
    expect(out[4]!.motion).toBeUndefined();
    expect(out[1]!.motion).not.toBe(out[0]!.motion);
    expect(out[2]!.motion).not.toBe(out[1]!.motion);
  });
});

describe("transições, filtros e textos por cima", () => {
  const settings = defaultStudioSettings();
  const urls = { media: () => "https://example.com/i.jpg", file: () => "" };

  it("levam a escolha da cena para a prévia e o MP4, sem gravar os padrões", () => {
    const scenes = [
      scene({ id: "a", kind: "image", media: media({ type: "image" }), transition: "fade", filter: "none" }),
      scene({ id: "b", kind: "image", media: media({ type: "image" }), transition: "wipe", filter: "bw", overlay: { text: "  Inscreva-se!  ", style: "cta" } }),
      scene({ id: "c", kind: "card", overlay: { text: "   ", style: "title" } }),
    ];
    const props = buildRenderProps({ title: "", settings, scenes }, urls);
    expect(props.scenes[0]).not.toHaveProperty("transition");
    expect(props.scenes[0]).not.toHaveProperty("filter");
    expect(props.scenes[1]).toMatchObject({ transition: "wipe", filter: "bw", overlay: { text: "Inscreva-se!", style: "cta" } });
    expect(props.scenes[2]).not.toHaveProperty("overlay");
  });

  it("cada transição começa fora e termina na cena inteira", () => {
    for (const t of SCENE_TRANSITIONS) {
      const end = transitionStyle(t, 1);
      expect(end.opacity).toBe(1);
      if (end.transform) expect(end.transform).toMatch(/translate[XY]\(0\.00%\)|scale\(1\.0000\)/);
      if (end.clipPath) expect(end.clipPath).toBe("inset(0 0.00% 0 0)");
    }
    expect(transitionStyle("fade", 0).opacity).toBe(0);
    expect(transitionStyle("cut", 0).opacity).toBe(1);
    expect(transitionStyle("slide-left", 0).transform).toBe("translateX(100.00%)");
    expect(SCENE_FILTERS.every((f) => f === "none" ? SCENE_FILTER_CSS[f] === undefined : typeof SCENE_FILTER_CSS[f] === "string")).toBe(true);
  });
});
