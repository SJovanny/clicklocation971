// Recherche d'adresses et géocodage : service public Géoplateforme (BAN), sans clé, appelé depuis le navigateur.
const ENDPOINT = "https://data.geopf.fr/geocodage/search";
// Baie-Mahault : les adresses proches passent devant, sans exclure les autres.
const NEAR = { lat: "16.27", lon: "-61.59" };

export type Coords = { lat: number; lon: number };
export type Suggestion = Coords & { label: string };

type Feature = { geometry: { coordinates: [number, number] }; properties: { label: string } };

/** Suggestions pour un début d'adresse. Liste vide si le service ne répond pas : la saisie libre reste possible. */
export async function searchAddresses(text: string, signal?: AbortSignal): Promise<Suggestion[]> {
  // Le service exige 3 à 200 caractères, et un chiffre ou une lettre en tête.
  const q = text.replace(/^[^\p{L}\p{N}]+/u, "").trim().slice(0, 200);
  if (q.length < 3) return [];
  try {
    const params = new URLSearchParams({ q, autocomplete: "1", limit: "5", ...NEAR });
    const res = await fetch(`${ENDPOINT}?${params}`, { signal });
    if (!res.ok) return [];
    const { features } = (await res.json()) as { features: Feature[] };
    return features.map(({ geometry, properties }) => {
      const [lon, lat] = geometry.coordinates;
      return { label: properties.label, lat, lon };
    });
  } catch {
    return [];
  }
}

/** Coordonnées reçues d'un formulaire : null si elles manquent ou sortent des bornes. */
export function parseCoords(lat: unknown, lon: unknown): Coords | null {
  const read = (value: unknown, max: number) => {
    const n = typeof value === "string" && value.trim() ? Number(value) : NaN;
    return Math.abs(n) <= max ? n : null;
  };
  const a = read(lat, 90);
  const b = read(lon, 180);
  return a === null || b === null ? null : { lat: a, lon: b };
}
