export type Tone = "info" | "success" | "warning" | "error";

const PATHS: Record<Tone, string> = {
  info: "M12 11v6M12 7.5v.01",
  success: "m7.5 12.5 3 3 6-6.5",
  warning: "M12 7v6.5M12 17v.01",
  error: "m8.5 8.5 7 7m0-7-7 7",
};

export function ToneIcon({ tone }: { tone: Tone }) {
  return (
    <svg className="alert__icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {tone === "warning" ? <path d="M12 3 2.5 20h19L12 3Z" /> : <circle cx="12" cy="12" r="9.5" />}
      <path d={PATHS[tone]} />
    </svg>
  );
}

/** Message affiché dans la page : information, réussite, avertissement ou erreur. */
export default function Alert({ tone = "info", children }: { tone?: Tone; children: React.ReactNode }) {
  return (
    <div className={`alert alert--${tone}`} role={tone === "error" ? "alert" : "status"}>
      <ToneIcon tone={tone} />
      <div className="alert__body">{children}</div>
    </div>
  );
}
