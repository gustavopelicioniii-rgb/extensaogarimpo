import { SCENE_FILTER_CSS, STUDIO_STYLES, motionTransform, sceneMotion, transitionStyle, type RenderScene, type SceneOverlay, type StudioRenderProps } from "@minerador/core";
import { useEffect, useState, type CSSProperties } from "react";
import { AbsoluteFill, Audio, Img, Loop, OffthreadVideo, Sequence, continueRender, delayRender, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { FONT_FAMILY, loadFonts } from "./fonts";
import { StyledCard, type StudioVisual } from "./StyledCard";

/** Quadros de transição: a cena seguinte aparece por cima enquanto a anterior ainda roda. */
export const FADE_FRAMES = 8;

const INK = "#f6f4f5";
const ACCENT = "#ff4d55";
const BG = "#08080b";
const FILL: CSSProperties = { width: "100%", height: "100%", objectFit: "cover" };

export function GarimpoVideo(props: StudioRenderProps) {
  const { scenes, narrationSrc, music, captions, aiLabel, durationInFrames, fps, style = "classic" } = props;
  const visual = style === "classic" ? undefined : STUDIO_STYLES[style]?.visual;
  const [fontHandle] = useState(() => delayRender("Carregando a fonte do vídeo"));
  useEffect(() => {
    void loadFonts().then(() => continueRender(fontHandle));
  }, [fontHandle]);

  return (
    <AbsoluteFill style={{ backgroundColor: visual?.background ?? BG, fontFamily: `"${FONT_FAMILY}", "Barlow", "Arial Narrow", sans-serif` }}>
      {scenes.map((scene, i) => (
        <Sequence
          key={scene.id}
          from={scene.from}
          durationInFrames={scene.durationInFrames + (i < scenes.length - 1 ? FADE_FRAMES : 0)}
          premountFor={fps}
          name={`Cena ${i + 1}`}
        >
          <SceneView scene={scene} fadeIn={i > 0} visual={visual} historical={style === "historical"} />
        </Sequence>
      ))}

      {scenes.map((scene) =>
        scene.overlay ? (
          <Sequence key={`texto-${scene.id}`} from={scene.from} durationInFrames={scene.durationInFrames} name="Texto por cima">
            <Overlay overlay={scene.overlay} visual={visual} />
          </Sequence>
        ) : null,
      )}

      {captions &&
        scenes.map((scene) =>
          scene.kind === "card" || !scene.captions.length ? null : (
            <Sequence key={`legenda-${scene.id}`} from={scene.from} durationInFrames={scene.durationInFrames} name="Legenda">
              <Captions scene={scene} visual={visual} />
            </Sequence>
          ),
        )}

      {scenes.map((scene) =>
        scene.audioSrc ? (
          <Sequence key={`voz-${scene.id}`} from={scene.from} durationInFrames={scene.durationInFrames} name="Narração">
            <Audio src={scene.audioSrc} />
          </Sequence>
        ) : null,
      )}
      {narrationSrc && <Audio src={narrationSrc} />}
      {music && <Audio src={music.src} volume={music.volume} loop />}

      {aiLabel && (
        <Sequence from={0} durationInFrames={Math.min(durationInFrames, fps * 5)} name="Aviso de voz por IA">
          <AiLabel text={aiLabel} visual={visual} />
        </Sequence>
      )}
    </AbsoluteFill>
  );
}

function SceneView({ scene, fadeIn, visual, historical }: {
  scene: RenderScene;
  fadeIn: boolean;
  visual?: StudioVisual;
  historical: boolean;
}) {
  const frame = useCurrentFrame();
  const enter = fadeIn ? transitionStyle(scene.transition ?? "fade", frame / FADE_FRAMES) : { opacity: 1 };
  const fadeInOpacity = enter.opacity;
  // Cartão que sai some enquanto o próximo entra: duas frases sobrepostas ficam ilegíveis.
  // Vídeo e imagem continuam por baixo, para a transição ficar suave.
  const fadeOutOpacity = scene.kind === "card" || !scene.src
    ? interpolate(frame, [scene.durationInFrames, scene.durationInFrames + FADE_FRAMES / 2], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
    : 1;
  const opacity = fadeInOpacity * fadeOutOpacity;
  const total = scene.durationInFrames + FADE_FRAMES;
  const colorFilter = scene.src && scene.mediaType
    ? [historical ? "sepia(0.22) saturate(0.82) contrast(1.04)" : undefined, scene.filter ? SCENE_FILTER_CSS[scene.filter] : undefined].filter(Boolean).join(" ") || undefined
    : undefined;
  const filter = [colorFilter, enter.filter].filter(Boolean).join(" ") || undefined;
  return (
    <AbsoluteFill style={{ opacity, overflow: "hidden", backgroundColor: visual?.background ?? BG, filter, transform: enter.transform, clipPath: enter.clipPath }}>
      {scene.src && scene.mediaType === "video" ? (
        <VideoLayer scene={scene} total={total} />
      ) : scene.src && scene.mediaType === "image" ? (
        <ImageLayer scene={scene} total={total} />
      ) : visual ? (
        <StyledCard headline={scene.headline} duration={scene.durationInFrames} visual={visual} />
      ) : (
        <CardLayer scene={scene} total={total} />
      )}
    </AbsoluteFill>
  );
}

/** Fundo desfocado para mídia em proporção diferente do quadro (ex.: foto vertical num vídeo 16:9). */
function Backdrop({ children }: { children: React.ReactNode }) {
  return <AbsoluteFill style={{ filter: "blur(38px) brightness(0.45)", transform: "scale(1.2)" }}>{children}</AbsoluteFill>;
}

function VideoLayer({ scene, total }: { scene: RenderScene; total: number }) {
  const frame = useCurrentFrame();
  const scale = interpolate(frame, [0, total], [1, 1.05], { extrapolateRight: "clamp" });
  const clip = scene.mediaFrames;
  const loop = clip !== null && clip < total;
  const video = (style: CSSProperties) => {
    const element = <OffthreadVideo src={scene.src!} trimBefore={scene.trimStartFrame} durationInFrames={scene.trimEndFrame !== undefined && scene.trimStartFrame !== undefined ? scene.trimEndFrame - scene.trimStartFrame : undefined} muted pauseWhenBuffering style={style} />;
    return loop ? <Loop durationInFrames={clip!}>{element}</Loop> : element;
  };
  if (scene.fit === "contain") {
    return (
      <>
        <Backdrop>{video(FILL)}</Backdrop>
        <AbsoluteFill style={{ transform: `scale(${scale})` }}>{video({ ...FILL, objectFit: "contain" })}</AbsoluteFill>
      </>
    );
  }
  return <AbsoluteFill style={{ transform: `scale(${scale})` }}>{video(FILL)}</AbsoluteFill>;
}

/** Movimento de câmera lento (Ken Burns): o escolhido na cena ou o sorteado pela semente. */
function ImageLayer({ scene, total }: { scene: RenderScene; total: number }) {
  const frame = useCurrentFrame();
  const transform = motionTransform(scene.motion ?? sceneMotion(null, scene.seed), frame / Math.max(1, total));
  if (scene.fit === "contain") {
    return (
      <>
        <Backdrop>
          <Img src={scene.src!} style={FILL} />
        </Backdrop>
        <AbsoluteFill style={{ transform }}>
          <Img src={scene.src!} style={{ ...FILL, objectFit: "contain" }} />
        </AbsoluteFill>
      </>
    );
  }
  return (
    <AbsoluteFill style={{ transform }}>
      <Img src={scene.src!} style={FILL} />
    </AbsoluteFill>
  );
}

function CardLayer({ scene, total }: { scene: RenderScene; total: number }) {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const vertical = height > width;
  const words = (scene.headline || " ").split(/\s+/).filter(Boolean);
  const size = vertical ? width * (words.length > 5 ? 0.095 : 0.115) : height * (words.length > 6 ? 0.095 : 0.115);
  const drift = interpolate(frame, [0, total], [0, 1], { extrapolateRight: "clamp" });
  const glowX = 20 + (scene.seed % 60) + drift * 8;
  const bar = spring({ frame: frame - 4, fps, config: { damping: 200 } });
  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(circle at ${glowX}% 30%, rgba(255,77,85,0.30), transparent 55%), radial-gradient(circle at ${100 - glowX}% 85%, rgba(241,176,119,0.16), transparent 50%), ${BG}`,
        justifyContent: "center",
        alignItems: "center",
      }}
    >
      <div style={{ maxWidth: vertical ? "84%" : "78%", textAlign: "center" }}>
        <div style={{ color: INK, fontWeight: 800, fontSize: size, lineHeight: 1.02, letterSpacing: "-0.01em", textTransform: "uppercase" }}>
          {words.map((word, i) => {
            const s = spring({ frame: frame - i * 3, fps, config: { damping: 200 } });
            return (
              <span key={i} style={{ display: "inline-block", opacity: s, transform: `translateY(${(1 - s) * size * 0.35}px)`, marginRight: "0.24em" }}>
                {word}
              </span>
            );
          })}
        </div>
        <div style={{ height: Math.max(6, size * 0.08), width: `${bar * 28}%`, background: ACCENT, margin: `${size * 0.32}px auto 0`, borderRadius: 99 }} />
      </div>
    </AbsoluteFill>
  );
}

function Captions({ scene, visual }: { scene: RenderScene; visual?: StudioVisual }) {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const chunk = scene.captions.find((c) => frame >= c.from && frame < c.to);
  if (!chunk) return null;
  const vertical = height > width;
  return (
    <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center", paddingBottom: vertical ? height * 0.2 : height * 0.075 }}>
      <div
        style={{
          color: "#ffffff",
          fontWeight: 700,
          fontSize: vertical ? width * 0.068 : height * 0.05,
          lineHeight: 1.18,
          textAlign: "center",
          maxWidth: vertical ? "86%" : "76%",
          padding: "0.14em 0.5em 0.2em",
          borderRadius: 14,
          background: "rgba(0,0,0,0.58)",
          textShadow: "0 2px 10px rgba(0,0,0,0.55)",
          ...(visual && {
            background: visual.background,
            color: visual.foreground,
            borderRadius: visual.variant === "bold" ? 0 : 6,
            borderBottom: `0.07em solid ${visual.accent}`,
            textShadow: "none",
            overflowWrap: "anywhere",
          }),
        }}
      >
        {chunk.text}
      </div>
    </AbsoluteFill>
  );
}

function AiLabel({ text, visual }: { text: string; visual?: StudioVisual }) {
  const frame = useCurrentFrame();
  const { fps, width, height, durationInFrames } = useVideoConfig();
  const opacity = interpolate(frame, [0, 10, durationInFrames - 12, durationInFrames], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const unit = Math.min(width, height);
  return (
    <AbsoluteFill style={{ alignItems: "flex-start", justifyContent: "flex-start", padding: unit * 0.035, opacity }}>
      <div
        style={{
          color: INK,
          fontWeight: 700,
          fontSize: unit * 0.026,
          letterSpacing: "0.04em",
          textTransform: "uppercase",
          padding: `${unit * 0.008}px ${unit * 0.018}px`,
          borderRadius: 99,
          background: "rgba(8,8,11,0.62)",
          border: "1px solid rgba(246,244,245,0.25)",
          ...(visual && {
            background: visual.background,
            color: visual.foreground,
            borderColor: visual.accent,
          }),
          transform: `translateY(${interpolate(frame, [0, fps * 0.4], [-8, 0], { extrapolateRight: "clamp" })}px)`,
        }}
      >
        {text}
      </div>
    </AbsoluteFill>
  );
}

/** Texto por cima da cena: título no centro, faixa no rodapé ou chamada para ação. */
function Overlay({ overlay, visual }: { overlay: SceneOverlay; visual?: StudioVisual }) {
  const frame = useCurrentFrame();
  const { fps, width, height, durationInFrames } = useVideoConfig();
  const unit = Math.min(width, height);
  const vertical = height > width;
  const inP = spring({ frame, fps, config: { damping: 200 } });
  const out = interpolate(frame, [durationInFrames - 8, durationInFrames], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const accent = visual?.accent ?? ACCENT;
  if (overlay.style === "title") {
    return (
      <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", opacity: inP * out }}>
        <div style={{ maxWidth: vertical ? "86%" : "74%", textAlign: "center", color: "#fff", fontWeight: 800, fontSize: unit * 0.085, lineHeight: 1.05, textTransform: "uppercase",
          textShadow: "0 4px 24px rgba(0,0,0,0.75)", transform: `scale(${0.92 + 0.08 * inP})`, overflowWrap: "anywhere" }}>
          {overlay.text}
        </div>
      </AbsoluteFill>
    );
  }
  if (overlay.style === "lower") {
    return (
      <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "flex-start", padding: `0 0 ${height * (vertical ? 0.3 : 0.17)}px ${unit * 0.05}px`, opacity: out }}>
        <div style={{ transform: `translateX(${(1 - inP) * -110}%)`, background: "rgba(8,8,11,0.82)", borderLeft: `${unit * 0.012}px solid ${accent}`, color: "#fff",
          fontWeight: 700, fontSize: unit * 0.042, padding: `${unit * 0.014}px ${unit * 0.028}px`, maxWidth: "70%", overflowWrap: "anywhere" }}>
          {overlay.text}
        </div>
      </AbsoluteFill>
    );
  }
  const pulse = 1 + 0.035 * Math.sin((frame / fps) * Math.PI * 2);
  return (
    <AbsoluteFill style={{ justifyContent: "flex-start", alignItems: "center", paddingTop: height * (vertical ? 0.12 : 0.08), opacity: inP * out }}>
      <div style={{ background: accent, color: "#fff", fontWeight: 800, fontSize: unit * 0.05, padding: `${unit * 0.016}px ${unit * 0.04}px`, borderRadius: 999,
        textTransform: "uppercase", boxShadow: "0 10px 30px rgba(0,0,0,0.45)", transform: `scale(${pulse * (0.8 + 0.2 * inP)})`, maxWidth: "86%", textAlign: "center", overflowWrap: "anywhere" }}>
        {overlay.text}
      </div>
    </AbsoluteFill>
  );
}
