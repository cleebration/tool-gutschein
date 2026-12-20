// Sprache je Anfrage (Auftrag 872, Muster aus Auftrag 445): ?lang vor Cookie cleeb_lang vor Accept-Language.
import { sprache as kitSprache } from "./cleebration-kit.js";
export function sprache(request) {
  const l = new URL(request.url).searchParams.get("lang");
  return l === "de" || l === "en" ? l : kitSprache(request);
}
// Set-Cookie-Wert, wenn die Adresse ?lang=de|en trägt (damit die Wahl beim Weiterklicken bleibt), sonst null.
export function langCookie(request) {
  const l = new URL(request.url).searchParams.get("lang");
  return l === "de" || l === "en" ? `cleeb_lang=${l}; Path=/; Secure; SameSite=Lax; Max-Age=31536000` : null;
}
