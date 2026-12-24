export function Mark() {
  return <img className="brand-mark" src="/brand/estuary-logo.png" alt="" width="44" height="44" />;
}

export function BrandText() {
  return (
    <span>
      Estuary Solutions<span className="brand-sub">REDMINE WORKSPACE</span>
    </span>
  );
}

// Two identical periods, so moving by half of the width loops without a jump.
const wave = (height: number) =>
  `M0 60 q150 ${-height} 300 0 t300 0 t300 0 t300 0 t300 0 t300 0 t300 0 t300 0`;

/** Moving water behind the navy panels: drifting light, turning rings and flowing waves. */
export function WaterBackdrop() {
  return (
    <div className="water" aria-hidden="true">
      <span className="water-glow" />
      <span className="water-glow second" />
      <div className="water-rings">
        {Array.from({ length: 5 }, (_, i) => (
          <span key={i} />
        ))}
      </div>
      <div className="water-waves">
        {[34, 48, 62, 44].map((height, i) => (
          <svg key={i} viewBox="0 0 2400 120" preserveAspectRatio="none" focusable="false">
            <path d={wave(height)} />
          </svg>
        ))}
      </div>
    </div>
  );
}
