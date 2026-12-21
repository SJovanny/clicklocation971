"use client";
import { useEffect, useRef } from "react";
import { formatPhone } from "@/lib/phone";
import { message } from "@/lib/errors";

// Le numéro est vérifié pendant la saisie ; le navigateur bloque l'envoi tant qu'il n'est pas valide.
const check = (input: HTMLInputElement) =>
  input.setCustomValidity(input.value.trim() && !formatPhone(input.value) ? message("invalid_phone") : "");

export default function PhoneField({ defaultValue = "", required }: { defaultValue?: string; required?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) check(ref.current);
  }, [defaultValue]);
  return (
    <label className="afield">
      <span>Téléphone</span>
      <input ref={ref} name="phone" type="tel" autoComplete="tel" required={required} maxLength={30} defaultValue={defaultValue} onChange={(e) => check(e.target)} />
    </label>
  );
}
