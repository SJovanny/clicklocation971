"use client";
import { useState } from "react";
import { day as longDay } from "@/lib/format";
import { monthCells, monthLabel, shiftMonth, WEEKDAYS } from "@/lib/calendar";
import type { DayState } from "@/lib/types";

// closed : fermé pour tous ; sinon l'état de la machine choisie. « ok » est réservable, les autres
// états restent cliquables (sauf closed et out) pour proposer une alerte « prévenez-moi ».
export type DayInfo = { state: DayState };

const LABEL: Record<DayState, string> = {
  ok: "disponible",
  booked: "déjà réservée",
  blocked: "indisponible",
  out: "épuisée",
  closed: "fermé",
};

type Props = {
  value: string;
  onChange: (date: string) => void;
  info: (date: string) => DayInfo | null;
  today: string;
  last: string;
  /** Premier jour réservable, s'il est plus tard qu'aujourd'hui (retrait la veille). */
  first?: string;
};

export default function Calendar({ value, onChange, info, today, last, first = today }: Props) {
  const [month, setMonth] = useState((value || first).slice(0, 7));
  const end = last.slice(0, 7);

  return (
    <div className="bcal">
      <div className="month">
        <button type="button" className="btn btn--secondary btn--sm" onClick={() => setMonth(shiftMonth(month, -1))} disabled={month <= today.slice(0, 7)} aria-label="Mois précédent">←</button>
        <h3 aria-live="polite">{monthLabel(month)}</h3>
        <button type="button" className="btn btn--secondary btn--sm" onClick={() => setMonth(shiftMonth(month, 1))} disabled={month >= end} aria-label="Mois suivant">→</button>
      </div>
      <div className="bcal__grid">
        {WEEKDAYS.map((w) => <span className="bcal__head" key={w} aria-hidden="true">{w}</span>)}
        {monthCells(month).map((date, i) => {
          if (!date) return <span key={`empty-${i}`} aria-hidden="true" />;
          const out = date < first || date > last;
          const data = out ? null : info(date);
          const state = data?.state;
          const pickable = !out && state !== undefined && state !== "closed" && state !== "out";
          return (
            <button
              key={date}
              type="button"
              className={`bcal__day${state ? ` bcal__day--${state}` : ""}${date === today ? " bcal__day--today" : ""}`}
              aria-pressed={date === value}
              aria-label={`${longDay(date)}${state ? `, ${LABEL[state]}` : ""}`}
              disabled={!pickable}
              onClick={() => onChange(date)}
            >
              {Number(date.slice(8))}
            </button>
          );
        })}
      </div>
      <p className="bcal__legend">
        <span><i className="bcal__key bcal__key--ok" /> Disponible</span>
        <span><i className="bcal__key bcal__key--booked" /> Complet</span>
        <span><i className="bcal__key bcal__key--closed" /> Fermé</span>
      </p>
    </div>
  );
}
