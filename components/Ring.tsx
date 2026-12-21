// Le cercle du logo et sa vague de lignes, redessinés en vectoriel : des arcs du cercle qui se creusent peu à peu vers l'intérieur.
const C = 300;
const R = 296;
const LINES = 24;
const DEPTH = 0.27;

/** Creux de la vague le long de l'arc (t : 0 à gauche, 1 en bas à droite), relevé sur le logo : montée vive, longue descente. */
const hollow = (t: number) => Math.exp(-(((t - 0.47) / (t < 0.47 ? 0.15 : 0.25)) ** 2)) * Math.sin(Math.PI * t) ** 0.6;

function line(k: number) {
  const points = Array.from({ length: 61 }, (_, i) => {
    const t = i / 60;
    const angle = ((184 - 134 * t) * Math.PI) / 180;
    const r = R * (1 - DEPTH * k * hollow(t));
    return `${(C + r * Math.cos(angle)).toFixed(1)} ${(C + r * Math.sin(angle)).toFixed(1)}`;
  });
  return `M${points.join("L")}`;
}

/** `part` : le cercle passe derrière les machines, la vague devant. */
export default function Ring({ part }: { part: "circle" | "wave" }) {
  return (
    <svg className={`ring ring--${part}`} viewBox="0 0 600 600" aria-hidden="true">
      {part === "circle" ? (
        <circle cx={C} cy={C} r={R} pathLength={1} transform="rotate(184 300 300)" />
      ) : (
        Array.from({ length: LINES }, (_, i) => (
          <path key={i} d={line((i + 1) / LINES)} pathLength={1} style={{ animationDelay: `${350 + i * 28}ms` }} />
        ))
      )}
    </svg>
  );
}
