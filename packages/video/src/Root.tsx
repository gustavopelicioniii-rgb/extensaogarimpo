import type { StudioRenderProps } from "@minerador/core";
import { Composition } from "remotion";
import { GarimpoVideo } from "./GarimpoVideo";

export const COMPOSITION_ID = "garimpo";

const defaultProps: StudioRenderProps = {
  title: "Garimpo",
  width: 1920,
  height: 1080,
  fps: 30,
  durationInFrames: 90,
  scenes: [],
  narrationSrc: null,
  music: null,
  captions: false,
  aiLabel: null,
};

export function RemotionRoot() {
  return (
    <Composition
      id={COMPOSITION_ID}
      component={GarimpoVideo}
      durationInFrames={defaultProps.durationInFrames}
      fps={defaultProps.fps}
      width={defaultProps.width}
      height={defaultProps.height}
      defaultProps={defaultProps}
      calculateMetadata={({ props }) => ({ durationInFrames: props.durationInFrames, fps: props.fps, width: props.width, height: props.height })}
    />
  );
}
