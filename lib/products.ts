// Textes des produits, partagés par l'accueil, la réservation et la page « Tarifs et stock ».
// La description saisie par l'administrateur (colonne `description`) passe avant ces textes d'origine.
import { MACHINES, OPTIONS } from "@/lib/data";

type Product = { id: string; name: string; description?: string | null };

export const DESCRIPTION_MAX = 300;

export const machineDescription = (m: Product) => m.description?.trim() || MACHINES.find((k) => k.id === m.id)?.use || "";
export const optionDescription = (o: Product) => o.description?.trim() || OPTIONS.find((k) => k.id === o.id)?.text || "";
