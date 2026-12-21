export type Platform = "ios" | "android" | "other";

// iPadOS se présente comme un Mac, mais avec un écran tactile.
export function platformOf(ua: string, touchPoints: number): Platform {
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return "ios";
  return /Android/.test(ua) ? "android" : "other";
}

// Navigateur ouvert à l'intérieur d'une autre application : l'installation n'y est pas proposée.
export const isInApp = (ua: string) => /Instagram|FBAN|FBAV|FB_IAB|Snapchat|musical_ly|BytedanceWebview|; wv\)/.test(ua);

export type Browser = "safari" | "chrome" | "samsung" | "other";

// L'ordre compte : Samsung Internet, Edge et Opera se présentent aussi comme Chrome.
export function browserOf(ua: string): Browser {
  if (/SamsungBrowser/.test(ua)) return "samsung";
  if (/Firefox|FxiOS|EdgA|EdgiOS|OPR\/|OPT\//.test(ua)) return "other";
  if (/Chrome|CriOS/.test(ua)) return "chrome";
  return /Version\/.*Safari/.test(ua) ? "safari" : "other";
}
