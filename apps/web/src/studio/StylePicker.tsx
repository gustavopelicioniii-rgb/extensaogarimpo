import { STUDIO_STYLE_IDS, STUDIO_STYLES, type StudioStyleId } from "@minerador/core";
import { useId, type CSSProperties } from "react";
import { Icon } from "../Icon";

const illustratedStyles = STUDIO_STYLE_IDS.filter((id) => id !== "classic");

type StylePickerProps = {
  value: StudioStyleId;
  onChange: (id: StudioStyleId) => void;
};

function StyleArtwork({ id }: { id: StudioStyleId }) {
  const { visual } = STUDIO_STYLES[id];
  const index = illustratedStyles.findIndex((style) => style === id);
  const style = {
    "--art-background": visual.background,
    "--art-foreground": visual.foreground,
    "--art-accent": visual.accent,
    "--art-x": `${((index % 4) * 100) / 3}%`,
    "--art-y": `${Math.floor(index / 4) * 25}%`,
  } as CSSProperties;
  return (
    <span className="est-style-art" data-illustrated={index >= 0} style={style} aria-hidden="true">
      <Icon name="film" />
    </span>
  );
}

export function StyleGallery({ value, onChange }: StylePickerProps) {
  const name = useId();
  const descriptionId = useId();
  return (
    <fieldset className="est-style-gallery" aria-describedby={descriptionId}>
      <legend>Estilo do vídeo</legend>
      <p id={descriptionId} className="est-style-description" role="status">{STUDIO_STYLES[value].description}</p>
      <div className="est-style-grid">
        {STUDIO_STYLE_IDS.map((id) => (
          <label className="est-style-option" key={id}>
            <input type="radio" name={name} checked={id === value} value={id} onChange={() => onChange(id)} />
            <StyleArtwork id={id} />
            <span className="est-style-name">{STUDIO_STYLES[id].name}</span>
            {value === id && <span className="est-style-selected" aria-hidden="true"><Icon name="check" /></span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function StyleEditPanel({ value, onChange, disabled }: StylePickerProps & { disabled: boolean }) {
  const titleId = useId();
  const descriptionId = useId();
  const hintId = useId();
  const preset = STUDIO_STYLES[value];
  return (
    <section className="panel pad" aria-labelledby={titleId}>
      <h2 id={titleId}><Icon name="card" /> Estilo do vídeo</h2>
      <div className="est-style-edit">
        <StyleArtwork id={value} />
        <div>
          <label className="est-field">
            Estilo do projeto
            <select className="select" disabled={disabled} value={value} aria-describedby={`${descriptionId} ${hintId}`}
              onChange={(event) => {
                const id = STUDIO_STYLE_IDS.find((style) => style === event.target.value);
                if (id && value !== id) onChange(id);
              }}>
              {STUDIO_STYLE_IDS.map((id) => <option key={id} value={id}>{STUDIO_STYLES[id].name}</option>)}
            </select>
          </label>
          <p id={descriptionId} className="est-style-description">{preset.description}</p>
        </div>
      </div>
      <p id={hintId} className="est-hint">Ao trocar o estilo, a mistura e a duração alvo voltam aos padrões escolhidos. As cenas e mídias que você já escolheu são mantidas.</p>
    </section>
  );
}
