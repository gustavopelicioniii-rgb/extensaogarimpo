/**
 * Renderização local com o Remotion. Só o `serve` local importa este arquivo (via import dinâmico):
 * o pacote da Vercel nunca carrega o bundler nem o Chrome.
 */
import { resolve } from "node:path";
import { bundle } from "@remotion/bundler";
import { ensureBrowser, makeCancelSignal, renderMedia, selectComposition } from "@remotion/renderer";
import { ROOT_DIR } from "../config";
import { StudioError } from "./files";
import type { StudioRenderer } from "./runner";

export const COMPOSITION_ID = "garimpo";
export const VIDEO_ENTRY = resolve(ROOT_DIR, "packages/video/src/index.ts");

export function createRemotionRenderer(opts: { entryPoint?: string; concurrency?: number | null } = {}): StudioRenderer {
  const entryPoint = opts.entryPoint ?? VIDEO_ENTRY;
  let bundled: Promise<string> | null = null;

  return {
    async render({ props, output, log, progress, signal }) {
      let lastBrowserStep = -1;
      await ensureBrowser({
        onBrowserDownload: () => {
          log("Baixando o navegador da renderização (só na primeira vez, cerca de 100 MB)…");
          return {
            version: null,
            onProgress: ({ percent }) => {
              const step = Math.floor(percent * 4);
              if (step !== lastBrowserStep) {
                lastBrowserStep = step;
                log(`  navegador: ${Math.round(percent * 100)}%`);
              }
            },
          };
        },
      });
      if (!bundled) {
        log("Preparando a composição do vídeo (a primeira vez depois de abrir o servidor demora mais)…");
        bundled = bundle({ entryPoint }).catch((error: unknown) => {
          bundled = null;
          throw error;
        });
      }
      const serveUrl = await bundled;
      if (signal.aborted) throw new StudioError("Renderização cancelada.", 409);
      const composition = await selectComposition({ serveUrl, id: COMPOSITION_ID, inputProps: props });
      const { cancelSignal, cancel } = makeCancelSignal();
      const onAbort = () => cancel();
      signal.addEventListener("abort", onAbort, { once: true });
      log(`Renderizando ${composition.width}×${composition.height} a ${composition.fps} quadros/s, ${Math.round(composition.durationInFrames / composition.fps)} s de vídeo…`);
      let lastStep = -1;
      try {
        await renderMedia({
          composition,
          serveUrl,
          codec: "h264",
          audioCodec: "aac",
          outputLocation: output,
          inputProps: props,
          crf: 20,
          imageFormat: "jpeg",
          jpegQuality: 90,
          concurrency: opts.concurrency ?? null,
          timeoutInMilliseconds: 120_000,
          overwrite: true,
          cancelSignal,
          onProgress: ({ progress: p }) => {
            progress(p);
            const step = Math.floor(p * 10);
            if (step !== lastStep) {
              lastStep = step;
              log(`  ${Math.round(p * 100)}%`);
            }
          },
        });
      } catch (error) {
        if (signal.aborted) throw new StudioError("Renderização cancelada.", 409);
        throw error;
      } finally {
        signal.removeEventListener("abort", onAbort);
      }
    },
  };
}
