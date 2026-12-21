import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { unstable_cache } from "next/cache";
import { familyOf, MACHINES, OPTIONS, type FamilyId } from "@/lib/data";
import { machineDescription, optionDescription } from "@/lib/products";
import { supabaseConfig } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import type { Machine, Option } from "@/lib/types";

export type HomeMachine = {
  id: string;
  name: string;
  price: number;
  use: string;
  family: FamilyId;
  /** Photo détourée, ou photo ajoutée par l'administrateur ; vide si le matériel n'en a pas. */
  img: string | null;
  alt: string;
  stock: number;
};

/**
 * Machines de la page d'accueil : celles que l'administrateur propose (table machines).
 * La famille et le texte de remplacement des photos viennent de lib/data.ts. Si la base ne répond pas, on garde cette liste.
 */
const fallback: HomeMachine[] = MACHINES.map((m) => ({ ...m, stock: 1 }));

function toHomeMachines(rows: Machine[]): HomeMachine[] {
  return rows.map((m) => ({
    id: m.id,
    name: m.name,
    price: m.price_cents / 100,
    use: machineDescription(m),
    family: familyOf(m.id),
    img: m.image,
    alt: MACHINES.find((k) => k.id === m.id)?.alt || m.name,
    stock: m.stock,
  }));
}

export async function homeMachines(): Promise<HomeMachine[]> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.from("machines").select("*").eq("active", true).order("position").returns<Machine[]>();
    if (error || !data?.length) return fallback;
    return toHomeMachines(data);
  } catch {
    return fallback;
  }
}

export type HomeOption = { id: string; name: string; text: string; price: number; standalone: boolean; image: string | null };

const optionFallback: HomeOption[] = OPTIONS.map((o) => ({ id: o.id, name: o.name, text: o.text, price: o.price, standalone: o.standalone, image: o.img }));

function toHomeOptions(rows: Option[]): HomeOption[] {
  return rows.map((o) => ({ id: o.id, name: o.name, text: optionDescription(o), price: o.price_cents / 100, standalone: o.standalone === true, image: o.image }));
}

/** Options de la page d'accueil : celles que l'administrateur propose (table options), avec repli si la base ne répond pas. */
export async function homeOptions(): Promise<HomeOption[]> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.from("options").select("*").eq("active", true).order("position").returns<Option[]>();
    if (error || !data) return optionFallback;
    return toHomeOptions(data);
  } catch {
    return optionFallback;
  }
}

/**
 * Le même catalogue, lu avec la clé publique et sans cookies pour pouvoir être mis en cache (llms.txt, lu par des robots).
 * Une heure de retard suffit. Une panne ne doit pas être mémorisée : la lecture lève une erreur, rien n'est gardé,
 * et on rend un catalogue vide (llms.txt garde alors son adresse et sa FAQ au lieu d'annoncer des prix peut-être périmés).
 */
const readPublicCatalog = unstable_cache(
  async () => {
    const { url, key } = supabaseConfig();
    const supabase = createSupabaseClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const [machines, options] = await Promise.all([
      supabase.from("machines").select("*").eq("active", true).order("position").returns<Machine[]>(),
      supabase.from("options").select("*").eq("active", true).order("position").returns<Option[]>(),
    ]);
    const error = machines.error ?? options.error;
    if (error) throw new Error(error.message);
    return { machines: toHomeMachines(machines.data ?? []), options: toHomeOptions(options.data ?? []) };
  },
  ["public-catalog"],
  { revalidate: 3600 },
);

export async function getPublicCatalog(): Promise<{ machines: HomeMachine[]; options: HomeOption[] }> {
  try {
    return await readPublicCatalog();
  } catch (error) {
    console.error("Catalogue public : lecture impossible", error instanceof Error ? error.message : error);
    return { machines: [], options: [] };
  }
}
