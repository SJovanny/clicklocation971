"use client";
import { useEffect, useId, useState } from "react";
import { searchAddresses, type Coords, type Suggestion } from "@/lib/address";

type Props = {
  label?: string;
  defaultValue?: string;
  defaultCoords?: Coords | null;
  required?: boolean;
  onChange?: (value: string) => void;
};

/**
 * Champ « adresse » avec suggestions. Choisir une suggestion remplit aussi les coordonnées
 * (champs cachés address_lat et address_lon) ; une adresse tapée à la main est acceptée sans coordonnées.
 */
export default function AddressField({ label = "Adresse", defaultValue = "", defaultCoords = null, required, onChange }: Props) {
  const id = useId();
  const [value, setValue] = useState(defaultValue);
  const [coords, setCoords] = useState(defaultCoords);
  // Ce que l'utilisateur est en train de taper : vide au chargement et après un choix, donc pas de recherche.
  const [query, setQuery] = useState("");
  const [list, setList] = useState<Suggestion[]>([]);
  const [active, setActive] = useState(-1);
  const open = list.length > 0;

  const close = () => {
    setQuery("");
    setList([]);
    setActive(-1);
  };

  useEffect(() => {
    const abort = new AbortController();
    // Court délai : on n'interroge pas le service à chaque touche.
    const timer = setTimeout(async () => {
      const found = await searchAddresses(query, abort.signal);
      if (abort.signal.aborted) return;
      setList(found);
      setActive(-1);
    }, 250);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [query]);

  const update = (next: string) => {
    setValue(next);
    onChange?.(next);
  };

  const pick = (s: Suggestion) => {
    update(s.label);
    setCoords({ lat: s.lat, lon: s.lon });
    close();
  };

  return (
    <div className="afield address">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        name="address"
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
        autoComplete="off"
        spellCheck={false}
        required={required}
        minLength={5}
        maxLength={300}
        value={value}
        onChange={(e) => {
          update(e.target.value);
          setCoords(null);
          setQuery(e.target.value);
        }}
        onBlur={close}
        onKeyDown={(e) => {
          if (!open) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const step = e.key === "ArrowDown" ? 1 : -1;
            setActive((i) => (i < 0 && step < 0 ? list.length - 1 : (i + step + list.length) % list.length));
          } else if (e.key === "Enter" && active >= 0) {
            e.preventDefault();
            pick(list[active]);
          } else if (e.key === "Escape") {
            close();
          }
        }}
      />
      <ul id={`${id}-list`} role="listbox" aria-label="Adresses proposées" hidden={!open}>
        {list.map((s, i) => (
          <li
            key={`${s.label}-${s.lat}-${s.lon}`}
            id={`${id}-${i}`}
            role="option"
            aria-selected={i === active}
            // mousedown, pas click : le champ garde le focus et la liste reste ouverte jusqu'au choix.
            onMouseDown={(e) => {
              e.preventDefault();
              pick(s);
            }}
          >
            {s.label}
          </li>
        ))}
      </ul>
      <input type="hidden" name="address_lat" value={coords?.lat ?? ""} />
      <input type="hidden" name="address_lon" value={coords?.lon ?? ""} />
    </div>
  );
}
