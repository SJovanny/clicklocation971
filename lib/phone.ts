import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";

// Sans indicatif, le début du numéro désigne le territoire ; le reste est lu comme un numéro de métropole.
const AREAS: [RegExp, CountryCode][] = [
  [/^0?(596|696|697)/, "MQ"],
  [/^0?(590|690|691)/, "GP"],
  [/^0?(594|694)/, "GF"],
  [/^0?(262|263|692|693)/, "RE"],
  [/^0?(269|639)/, "YT"],
];

/** Numéro au format international (« +590 690 81 74 72 »), ou null s’il n’est pas valide. */
export function formatPhone(value: string): string | null {
  const digits = value.replace(/\D/g, "");
  const country = AREAS.find(([start]) => start.test(digits))?.[1] ?? "FR";
  const number = parsePhoneNumberFromString(value.trim(), { defaultCountry: country, extract: false });
  return number?.isValid() ? number.formatInternational() : null;
}
