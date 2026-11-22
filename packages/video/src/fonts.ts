import barlow700 from "@fontsource/barlow/files/barlow-latin-700-normal.woff2";
import barlow800 from "@fontsource/barlow/files/barlow-latin-800-normal.woff2";

/** Fonte própria da composição: a mesma na prévia do painel e no Chrome da renderização. */
export const FONT_FAMILY = "Garimpo Display";

let loading: Promise<void> | null = null;

export function loadFonts(): Promise<void> {
  if (loading) return loading;
  if (typeof document === "undefined" || typeof FontFace === "undefined") return (loading = Promise.resolve());
  const faces = [
    new FontFace(FONT_FAMILY, `url(${barlow700}) format("woff2")`, { weight: "700" }),
    new FontFace(FONT_FAMILY, `url(${barlow800}) format("woff2")`, { weight: "800" }),
  ];
  loading = Promise.all(
    faces.map(async (face) => {
      await face.load();
      document.fonts.add(face);
    }),
  )
    .then(() => undefined)
    // Sem a fonte o vídeo sai com a fonte padrão do sistema, mas não trava a renderização.
    .catch(() => undefined);
  return loading;
}
