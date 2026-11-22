import type { STUDIO_STYLES, StudioStyleId } from "@minerador/core";
import type { CSSProperties } from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
import { FONT_FAMILY } from "./fonts";

export type StudioVisual = (typeof STUDIO_STYLES)[StudioStyleId]["visual"];

const FONTS: Record<StudioVisual["font"], string> = {
  sans: `"${FONT_FAMILY}", "Barlow", "Arial Narrow", sans-serif`,
  serif: 'Georgia, "DejaVu Serif", "Times New Roman", serif',
  mono: 'Consolas, "DejaVu Sans Mono", "Courier New", monospace',
};

interface CardTreatment {
  heading: CSSProperties;
  align: "left" | "center";
  fontScale: number;
  enterSeconds: number;
  offset: number;
}

const TREATMENTS: Record<StudioVisual["variant"], CardTreatment> = {
  classic: {
    heading: { fontWeight: 800, textTransform: "uppercase", lineHeight: 1.02 },
    align: "center", fontScale: 1, enterSeconds: 0.36, offset: 0.025,
  },
  editorial: {
    heading: { fontWeight: 700, lineHeight: 1.12 },
    align: "left", fontScale: 0.94, enterSeconds: 0.65, offset: 0.018,
  },
  bold: {
    heading: { fontWeight: 800, textTransform: "uppercase", letterSpacing: "-0.025em", lineHeight: 0.98 },
    align: "center", fontScale: 1.12, enterSeconds: 0.24, offset: 0.036,
  },
  minimal: {
    heading: { fontWeight: 700, lineHeight: 1.16 },
    align: "left", fontScale: 0.83, enterSeconds: 0.40, offset: 0,
  },
};

export function StyledCard({ headline, duration, visual }: {
  headline: string;
  duration: number;
  visual: StudioVisual;
}) {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const unit = Math.min(width, height);
  const vertical = height > width;
  const { accent, background, foreground, variant } = visual;
  const treatment = TREATMENTS[variant];
  const editorial = variant === "editorial";
  const bold = variant === "bold";
  const minimal = variant === "minimal";
  const text = headline.trim();
  const size = unit * treatment.fontScale * Math.min(0.11, 0.11 * Math.sqrt(38 / Math.max(1, text.length)));
  const entrance = interpolate(frame, [0, Math.max(1, Math.min(fps * treatment.enterSeconds, (duration - 1) / 2))], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.cubic),
  });

  return (
    <AbsoluteFill
      style={{
        justifyContent: "center",
        alignItems: "center",
        background: minimal
          ? background
          : `radial-gradient(ellipse at ${editorial ? "12% 85%" : "75% 20%"}, color-mix(in srgb, ${accent} ${bold ? 30 : 16}%, ${background}), ${background} 75%)`,
      }}
    >
      <div
        style={{
          width: vertical ? "82%" : "76%",
          boxSizing: "border-box",
          textAlign: treatment.align,
          color: foreground,
          fontFamily: FONTS[visual.font],
          fontSize: size,
          opacity: entrance,
          transform: `translateY(${(1 - entrance) * unit * treatment.offset}px)`,
          ...(editorial ? { borderLeft: `${unit * 0.005}px solid ${accent}`, paddingLeft: unit * 0.035 } : {}),
          ...(bold ? { backgroundColor: background, padding: unit * 0.045, borderBottom: `${unit * 0.009}px solid ${accent}` } : {}),
        }}
      >
        {minimal && <div style={{ width: unit * 0.075, height: unit * 0.004, backgroundColor: accent, marginBottom: "0.4em" }} />}
        <div style={{ ...treatment.heading, overflowWrap: "anywhere", textWrap: "balance" }}>
          {text}
        </div>
        {variant === "classic" && (
          <div style={{ width: `${entrance * 25}%`, height: unit * 0.007, backgroundColor: accent, margin: "0.3em auto 0" }} />
        )}
      </div>
    </AbsoluteFill>
  );
}
