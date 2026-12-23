// cleebration-kit · Server-Teil für jedes Tool im cleebration store (Tool-Grundsätze 6–12)
// Eine Datei, keine Abhängigkeiten. Wird in jedes Tool-Repo kopiert (src/cleebration-kit.js) –
// nie im Tool ändern, sondern hier ändern und mit kit-verteilen.command in alle Tools bringen.
// Der Kachel-Check im Store prüft KIT_VERSION über GET /kit/version.
//
// Einbau (Worker, ohne Framework):
//   import { kit } from "./cleebration-kit.js";
//   const k = kit({ tool: "einladung", env });          // env.DB (D1) oder env.KIT_KV (KV), Secret env.STORE_SCHLUESSEL
//   const antwort = await k.route(request);             // /anmelden, /anmelden/zurueck, /abmelden, /kit/version, /kit/ich
//   if (antwort) return antwort;
//   const se = await k.sitzung(request);                // null = nicht angemeldet; frisch aus dem Store (≤ 5 Min.)
//   if (!se) return k.zurAnmeldung(request);            // Grundsatz 6: erst anmelden + Name, dann nutzen
//   if (!se.name) return k.zurNamenswahl(request);
//   k.darf(se, "plus"); (await k.werte()).gaeste_frei;  // Sets und Grenzwerte aus dem Store (/admin/sets)
//   k.darf(se, "plus", { team: inhalt.team });          // Kit v3: Inhalt einer Organisation → auch deren Organisations-Plus zählt
//   await k.inhalt(se, { schluessel, titel, url, bearbeiten, oeffentlich });   // „Meine Sachen“
//   await k.ereignis(se, "geteilt");                    // Nutzung + Analytics (Store wählt danach evtl. einen Tipp)
//   await k.melden({ schluessel, url, grund, text });   // Besucher meldet Inhalt → Meldungen-Inbox im Store
//                                                       // 597: + se (angemeldeter Melder) oder konto_id → „Wer meldet, prüft nicht“; ohne beides wie bisher
//   scheduled: ctx.waitUntil(k.aufraeumen(async (kontoId, { schluessel }) => { /* v4: nur diese Inhalte (Personen-Besitz) löschen */ }));
//
// Kit v4 – Besitzer und Stufen (Auftrag 600, docs/600-kit-besitzer.md):
//   await k.besitzAnlegen(se, { schluessel, org });     // org = Organisation besitzt, se ist nur Ersteller; ohne org = Person
//   const i = await k.besitzLesen(schluessel, { sperre: true });
//   const st = k.zugriff(se, i);                        // null | ansehen | kommentieren | bearbeiten | verwalten | besitzer
//   if (!k.kann(st, "bearbeiten", i)) return 403;       // Tabelle AKTION_JE_STUFE, beachtet Sperre und Papierkorb
//   await k.setFrei(se, "plus", i);                     // Sets über den Besitzer (Org-Inhalt: nur Org-Plus)
//   await k.freigeben(se, i, { konto_id, stufe }); await k.linkFreigeben(se, i); await k.linkZugriff(i, token);
//   await k.loeschen(se, i); await k.wiederherstellen(se, i); await k.widersprechen(se, i, text);
//   scheduled: ctx.waitUntil(k.pflege({ endgueltig: async (schluessel) => { /* Daten endgültig löschen */ } }));
//
// Namen (Auftrag 603, docs/603-namen-adressen.md, Migration kit_namen.sql nach kit_besitzer.sql):
//   k.namePruefen("Unio 2026", { art: "inhalt" })       // → { ok, name: "unio-2026" } – EINE Sperrliste (NAMEN_SPERRLISTE), auch im Store
//   await k.nameFrei(name, { art, besitzer });          // + je Tool einmalig, nie neu vergeben (außer an denselben Besitzer)
//   await k.nameVergeben(se, i, name);                  // beim Veröffentlichen; ein alter Name leitet für immer weiter
//   const n = await k.nameAufloesen(pfadName);          // { schluessel, weiter } → bei weiter: 301 auf /<weiter>
//   await k.nameMelden({ name, art, text });            // Melde-Weg gegen Besetzen (Meldungsart „name“)
//
// Übertragen (Auftrag 601, docs/601-uebertragen.md, Migration kit_uebertragungen.sql nach kit_besitzer.sql):
//   await k.uebertragungAnbieten(se, i, { an: { art, id }, freigaben, titel, url, sets, besucher_eingaben, domain }); // → { link } (14 Tage)
//   await k.uebertragungZurueckziehen(se, i);           // Rückzug jederzeit; solange offen: k.loeschen → "uebertragung_offen"
//   scheduled: k.pflege() wendet angenommene Übertragungen an (k.uebertragungenAnwenden)
//
// Freigaben zentral (Auftrag 605, docs/605-gruppen-freigaben.md, keine Kit-Migration nötig):
//   const st = await k.zugriffZentral(se, i);           // wie k.zugriff + Freigaben an Person/Gruppe/Organisation aus dem Store
//   await k.freigabeSetzen(se, i, { an: { art: "gruppe", id }, stufe: "bearbeiten" });   // Person|Gruppe|Organisation|Link (Link nur ansehen)
//   await k.freigabenLesen(se, i); await k.freigabeLoeschen(se, i, id); await k.linkZugriffZentral(i, token);
//   const f = await k.teilenFenster(se, i, { url, titel }); // f.html = <cleebration-teilen …> mit „Personen & Gruppen“ (ab verwalten)
//
// Einsicht der Betreiber-Organisation (Auftrag 597, src/betreiber.ts im Store; additiv, KIT_VERSION bleibt 4):
//   const e = await k.einsicht(se, inhalt, grund);      // inhalt = Schlüssel oder { schluessel }; grund = Zweck (nur fürs Log), optional
//   if (!e.erlaubt) return 403;                         // → { erlaubt: false|true, grund, art?, bis? }; Store nicht erreichbar = IMMER erlaubt: false
//   Ein Tool fragt NUR so, wenn eine Betreiber-Rolle (Moderation/Support/Admin) in einen fremden Inhalt sehen will – nie für Besitzer.
//
// Sitzungen (D1, Migration kit_sitzungen.sql + kit_sitzungen_org_plus.sql + kit_besitzer.sql) oder KV (Schlüssel kit:s:<hash>).

export const KIT_VERSION = 4; // v2 (Auftrag 396): Abmelden im Store gilt binnen 5 Min. für alle Tools (abgemeldet_ab), Teams/Organisationen beim Abgleich
// v3 (Auftrag 591): Organisations-Plus (org_plus) aus dem Store in der Sitzung; k.darf(se, set, { team|org }) zählt es für Inhalte der Organisation
// v4 (Auftrag 600): Besitzer (Person|Organisation) getrennt vom Ersteller, Stufen ansehen < kommentieren < bearbeiten < verwalten < besitzer,
//   Tabelle AKTION_JE_STUFE + k.zugriff(se, inhalt) → Stufe + k.kann(stufe, aktion), Freigaben, Papierkorb 30 Tage, Sperre mit Begründung.
//   Ohne Migration kit_besitzer.sql läuft v4 wie v3 (Register-Funktionen antworten { ok: false, fehler: "migration" }).
const STORE = "https://store.cleebration.com";
const RANG = { inhaber: 4, admin: 3, moderation: 2, support: 1 };
const TTL = 30 * 24 * 3600;
const FRISCH = 300; // Sekunden, wie oft Name/Sets/Sperre neu aus dem Store kommen

export const SICHERHEIT = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

/* ---------- kleine Helfer (auch für das Tool nutzbar) ---------- */

export const jetzt = () => Math.floor(Date.now() / 1000);
export const esc = t => String(t == null ? "" : t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export async function sha256Hex(t) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}
export function zufall(n = 32) {
  const a = crypto.getRandomValues(new Uint8Array(n));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function cookie(request, name) {
  const m = (request.headers.get("Cookie") || "").match(new RegExp("(?:^|;\\s*)" + name + "=([^;]*)"));
  return m ? decodeURIComponent(m[1]) : "";
}
export const setCookie = (n, v, age) => `${n}=${encodeURIComponent(v)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
export function json(status, body, extra = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...SICHERHEIT, ...extra } });
}
// Nur Pfade im eigenen Tool als Rücksprung (inkl. Query), nie //fremd
export const nurIntern = z => (typeof z === "string" && /^\/(?!\/)[A-Za-z0-9\-/?=&_.%~+#:,]*$/.test(z) ? z : "/");
export function sprache(request) {
  const c = cookie(request, "cleeb_lang");
  if (c === "de" || c === "en") return c;
  return /^en\b/i.test(request.headers.get("Accept-Language") || "") ? "en" : "de";
}

const T = {
  de: {
    abgebrochen: ["Anmeldung abgebrochen", "Die Anmeldung ist abgelaufen oder wurde in einem anderen Fenster gestartet. Bitte nochmal versuchen."],
    fehlgeschlagen: ["Anmeldung fehlgeschlagen", "Der cleebration store hat die Anmeldung nicht bestätigt"],
    gesperrt: ["Konto gesperrt", "Dieses cleebration-Konto ist gesperrt."],
    nochmal: "Nochmal anmelden", zumStore: "Zum Store",
    gruende: { schluessel: "Tool-Schlüssel fehlt", abgelehnt: "Tool-Schlüssel wird nicht angenommen", status: "Store antwortet", weg: "Store nicht erreichbar" },
  },
  en: {
    abgebrochen: ["Sign-in cancelled", "The sign-in expired or was started in another window. Please try again."],
    fehlgeschlagen: ["Sign-in failed", "The cleebration store did not confirm the sign-in"],
    gesperrt: ["Account blocked", "This cleebration account is blocked."],
    nochmal: "Sign in again", zumStore: "To the store",
    gruende: { schluessel: "tool key missing", abgelehnt: "tool key not accepted", status: "store answered", weg: "store unreachable" },
  },
};

// Einheitliche Hinweisseite – folgt hell/dunkel, nutzt die Leiste (Aussehen gilt überall)
export function hinweisSeite({ tool, titel, text, link = "/", linktext = "OK", status = 400, lang = "de" }) {
  return new Response(`<!doctype html><html lang="${lang}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titel)}</title>
<script src="${STORE}/leiste.js" defer></script>
<style>:root{--bg:#f3f4f7;--fg:#15171c;--karte:rgba(255,255,255,.72);--akzent:#d0473a}@media(prefers-color-scheme:dark){:root{--bg:#101217;--fg:#eef0f4;--karte:rgba(30,33,40,.72)}}
html[data-cleeb-ton=hell]{--bg:#f3f4f7;--fg:#15171c;--karte:rgba(255,255,255,.72)}html[data-cleeb-ton=dunkel]{--bg:#101217;--fg:#eef0f4;--karte:rgba(30,33,40,.72)}
body{margin:0;font:16px/1.5 system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--fg);min-height:100vh}
main{display:grid;place-items:center;min-height:calc(100vh - 48px);padding:16px}.k{max-width:440px;padding:24px 28px;border-radius:22px;background:var(--cleeb-glas,var(--karte));backdrop-filter:blur(18px);box-shadow:0 8px 32px rgba(0,0,0,.12)}
h1{font-size:1.3rem;margin:0 0 8px}a.b{display:inline-block;margin-top:14px;padding:10px 18px;border-radius:999px;background:var(--akzent);color:#fff;text-decoration:none;font-weight:700}</style>
<body><cleebration-leiste tool="${esc(tool)}" lang="${lang}"></cleebration-leiste><main><div class="k"><h1>${esc(titel)}</h1><p>${esc(text)}</p><a class="b" href="${esc(link)}">${esc(linktext)}</a></div></main></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...SICHERHEIT } });
}

/* ---------- Kit v4 (Auftrag 600): Besitzer, Stufen, Aktion je Stufe ---------- */

// Stufen, aufsteigend. Jede Stufe kann alles, was die Stufen darunter können.
export const STUFEN = Object.freeze(["ansehen", "kommentieren", "bearbeiten", "verwalten", "besitzer"]);
// DIE Tabelle „Aktion je Stufe“ – einzige Stelle, an der festgelegt ist, ab welcher Stufe eine Aktion geht.
// Tools fragen nur k.kann(stufe, aktion[, inhalt]) und bauen keine eigenen Regeln.
export const AKTION_JE_STUFE = Object.freeze({
  ansehen: "ansehen",              // Inhalt öffnen und lesen
  kommentieren: "kommentieren",    // Kommentare/Anmerkungen schreiben
  bearbeiten: "bearbeiten",        // Inhalt ändern
  exportieren: "bearbeiten",       // Daten herunterladen/mitnehmen (gesperrt: nur Besitzer)
  kopieren: "bearbeiten",          // Kopie anlegen (die Kopie gehört dem, der kopiert)
  freigaben_sehen: "verwalten",    // wer hat welche Stufe
  freigeben: "verwalten",          // Personen freigeben (höchstens „verwalten“, nie über die eigene Stufe)
  link_freigeben: "verwalten",     // Link-Freigabe anlegen (gibt immer nur „ansehen“)
  freigabe_entziehen: "verwalten", // Freigaben wieder wegnehmen
  verlauf_sehen: "verwalten",      // Verlauf des Inhalts
  loeschen: "besitzer",            // in den Papierkorb (30 Tage)
  wiederherstellen: "besitzer",    // aus dem Papierkorb zurück
  uebertragen: "besitzer",         // Besitz an eine Organisation/Person übergeben
  sperre_sehen: "besitzer",        // Begründung einer Sperre lesen
  widersprechen: "besitzer",       // einer Sperre widersprechen
});
// Zustände schränken ein: gesperrt → nur der Besitzer, nur diese Aktionen; im Papierkorb → nur der Besitzer, nur diese.
export const GESPERRT_ERLAUBT = Object.freeze(["sperre_sehen", "exportieren", "widersprechen", "loeschen"]);
export const PAPIERKORB_ERLAUBT = Object.freeze(["ansehen", "exportieren", "wiederherstellen"]);
export const PAPIERKORB_TAGE = 30;
// Übertragen (Auftrag 601): Angebot gilt 14 Tage; Support-Übertragung 30 Tage rückholbar; eigene Domain binnen 30 Tagen neu bestätigen.
export const UEBERTRAGUNG_TAGE = 14, UEBERTRAGUNG_RUECKHOL_TAGE = 30, DOMAIN_NEU_BESTAETIGEN_TAGE = 30;
const ohneRegister = e => /no such (table|column)/i.test(String(e && e.message)) && /kit_inhalte|kit_freigaben|kit_namen|kit_uebertragungen|geloescht|besitzer/i.test(String(e && e.message));
const FREIGABE_MAX = "verwalten"; // Besitzer wird man nie über eine Freigabe
const rangStufe = st => STUFEN.indexOf(st); // -1 = keine Stufe
const hoechste = (...l) => l.filter(x => rangStufe(x) >= 0).sort((a, b) => rangStufe(b) - rangStufe(a))[0] || null;
const deckeln = (st, max) => (rangStufe(st) < 0 ? null : rangStufe(st) > rangStufe(max) ? max : st);

// Besitzer eines Inhalts – neu: { art: "person"|"organisation", id }. Alte Inhalte ohne Besitzer-Angabe (Tool ohne
// Migration): wie bisher aus { konto_id, team } – team = Organisation, sonst die Person.
export function besitzerVon(inhalt) {
  if (!inhalt) return null;
  if (inhalt.besitzer && inhalt.besitzer.art && inhalt.besitzer.id) return { art: inhalt.besitzer.art, id: String(inhalt.besitzer.id) };
  if (inhalt.besitzer_art && inhalt.besitzer_id) return { art: inhalt.besitzer_art, id: String(inhalt.besitzer_id) };
  if (inhalt.team) return { art: "organisation", id: String(inhalt.team) };
  if (inhalt.konto_id) return { art: "person", id: String(inhalt.konto_id) };
  return null;
}

// Stufe eines Mitglieds in einer Organisation für dieses Tool (Eintrag aus se.teams, vom Store).
// Store ab 0081 schickt stufe (null = kein Tool-Recht). Ältere Store-Antwort ohne stufe: wie bisher aus der Rolle.
export function teamStufe(t) {
  if (!t) return null;
  if (Object.prototype.hasOwnProperty.call(t, "stufe")) return rangStufe(t.stufe) >= 0 ? t.stufe : null;
  return t.rolle === "inhaber" ? "besitzer" : t.rolle === "admin" ? "verwalten" : "bearbeiten";
}

// k.kann: reine Tabellen-Abfrage. Mit inhalt zusätzlich Sperre/Papierkorb beachten.
export function kann(stufe, aktion, inhalt) {
  const min = AKTION_JE_STUFE[aktion];
  if (!min || rangStufe(stufe) < 0 || rangStufe(stufe) < rangStufe(min)) return false;
  if (inhalt && inhalt.geloescht_am) return stufe === "besitzer" && PAPIERKORB_ERLAUBT.includes(aktion);
  if (inhalt && inhalt.gesperrt) return stufe === "besitzer" && GESPERRT_ERLAUBT.includes(aktion);
  return true;
}

// k.zugriff: höchste Stufe, die die Sitzung an diesem Inhalt hat – oder null (sieht ihn nicht).
// Quellen: Besitz (Person) · Tool-Recht in der besitzenden Organisation (se.teams[].stufe) · persönliche Freigabe.
// Plattform-Rollen (Betreiber-Admin, Moderation …) geben KEINE Stufe: Einsicht nur über den Store (597), Löschen nie (F13).
export function zugriff(se, inhalt) {
  const b = besitzerVon(inhalt);
  if (!se || !se.konto_id || !b) return null;
  if (inhalt.geloescht_am && inhalt.geloescht_am <= jetzt() - PAPIERKORB_TAGE * 86400) return null; // endgültig weg (Pflege räumt ab)
  const art = se.konto_art || "person";
  let st = null;
  if (b.art === "person") { if (art === "person" && b.id === se.konto_id) st = "besitzer"; }
  else if (b.art === "organisation") st = teamStufe((Array.isArray(se.teams) ? se.teams : []).find(t => t && t.name === b.id));
  if (art !== "tool") for (const f of inhalt.freigaben || []) if (f && f.an_art === "konto" && f.an_id === se.konto_id) st = hoechste(st, deckeln(f.stufe, FREIGABE_MAX));
  if (art !== "person") st = deckeln(st, FREIGABE_MAX); // Partner/Tool/Persona besitzen nichts
  if (inhalt.geloescht_am) return st === "besitzer" ? st : null; // Papierkorb sieht nur der Besitzer
  return st;
}

/* ---------- Namen und Adressen (Auftrag 603): EINE Sperrliste für alle Namen ---------- */
// Gilt für Kürzel von Organisationen, Namen von Inhalten (<tool-adresse>/<name>), Profil-Namen (/@<name>) und Namen von
// Websites. Der Store nutzt dieselbe Liste (src/lib.ts → nameFrei). Feste Wege gewinnen immer gegen Namen.
// Feste Wege: Pfade/Hauptebenen, die Store, Kit oder Tools schon belegen (Konzept Durchgang 5, 26 Wörter + Store-Pfade).
export const NAMEN_FESTE_WEGE = Object.freeze([
  "abmelden", "admin", "agb", "anmelden", "api", "app", "assets", "auth", "bearbeiten", "cdn", "datenschutz", "einladung", "einladungen",
  "hilfe", "i", "impressum", "kasse", "kit", "konto", "lagebild", "login", "logout", "mail", "neu", "org", "p", "redaktion", "spiele",
  "static", "store", "uebertragung", "www", "name", "kauf", "kaufen", "checkout", "webhook", "webhooks", "auswahl", "teilen", "tipp",
  "kachel", "verwaltung", "kontakt", "status", "smtp", "imap", "pop", "ftp", "dns", "ns1", "ns2", "mx", "autodiscover", "autoconfig",
]);
// Zusatzwörter: übliche Ziele für Täuschung und Wörter, die nach dem Betreiber klingen.
export const NAMEN_ZUSATZ = Object.freeze([
  "offiziell", "official", "support", "cleebration", "team", "sicherheit", "security", "rechnung", "rechnungen", "zahlung", "bezahlen",
  "passwort", "password", "moderation", "service", "kundenservice", "root", "system", "abuse", "postmaster", "hostmaster", "webmaster",
  "noreply", "no-reply", "info", "presse", "recht", "legal", "privacy", "terms", "billing", "account", "accounts", "verify",
  "bestaetigen", "verifizierung", "sperre", "gesperrt", "null", "undefined",
]);
// Marken des Betreibers: gelten wie bestätigte Organisationen (Ähnlichkeit) und sind als Name gesperrt.
export const NAMEN_MARKEN = Object.freeze(["cleebration", "hangthelights", "makelino", "moraro", "jazzexclusive", "eggstra", "lagebild"]);
export const NAMEN_SPERRLISTE = Object.freeze([...new Set([...NAMEN_FESTE_WEGE, ...NAMEN_ZUSATZ, ...NAMEN_MARKEN])].sort());
// Wörter, die auch als Teil eines Kürzels/Profil-/Website-Namens täuschen (cleebration-support, unio-offiziell)
const NAMEN_TAEUSCHUNG = ["cleebration", "offiziell", "official", "support", "sicherheit", "security", "admin", "verwaltung", "moderation"];
export const NAME_MIN = 3, NAME_MAX = 40;
export const NAMEN_ARTEN = Object.freeze(["kuerzel", "inhalt", "profil", "website"]);
const UMSCHRIFT = { "ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss", "æ": "ae", "œ": "oe", "ø": "oe", "å": "a", "ł": "l", "đ": "d", "ð": "d", "þ": "th", "ı": "i" };

// Normalform: Kleinbuchstaben, Umschrift (ä → ae, ß → ss, é → e), Leerzeichen/_/. → Bindestrich, Bindestriche am Rand weg.
// Andere Zeichen bleiben stehen (die Prüfung meldet sie als „zeichen“).
export function nameNormal(v) {
  let s = String(v == null ? "" : v).trim().toLowerCase();
  s = s.replace(/[äöüßæœøåłđðþı]/g, c => UMSCHRIFT[c]).normalize("NFKD").replace(/[̀-ͯ]/g, "");
  return s.replace(/[\s_.]+/g, "-");
}
// Verwechslungs-Form: ohne Bindestriche, 0→o, 1/i→l, 3→e, 4→a, 5→s, rn→m, vv→w, doppelte Buchstaben einfach.
export function nameVerwechslung(v) {
  return nameNormal(v).replace(/-/g, "").replace(/0/g, "o").replace(/[1i|!]/g, "l").replace(/3/g, "e").replace(/4/g, "a").replace(/5/g, "s")
    .replace(/rn/g, "m").replace(/vv/g, "w").replace(/(.)\1+/g, "$1");
}
const NAMEN_FORM = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SPERR_SET = new Set(NAMEN_SPERRLISTE);
const CLEEB_VERW = nameVerwechslung("cleebration");
const SPERR_VERW = new Map(NAMEN_SPERRLISTE.filter(w => w.replace(/-/g, "").length >= 4).map(w => [nameVerwechslung(w), w]));

// k.namePruefen / namePruefen: Form + Sperrliste + Ähnlichkeit (ohne Datenbank).
//   art: kuerzel | inhalt | profil | website · max: Höchstlänge (Standard 40; der Store nutzt 30 für Kürzel und Konto-Namen)
//   bestaetigt: Namen bestätigter Organisationen (Store: teams.bestaetigt = 1) – nur für kuerzel/profil/website
// → { ok: true, name } | { ok: false, name, grund: laenge|zeichen|gesperrt|aehnlich|vergeben, wort?, aehnlich_zu? }
export function namePruefen(roh, { art = "inhalt", max = NAME_MAX, min = NAME_MIN, bestaetigt = [] } = {}) {
  const name = nameNormal(roh);
  const nein = (grund, x = {}) => ({ ok: false, name, grund, ...x });
  if (!NAMEN_FORM.test(name)) return nein(name ? "zeichen" : "laenge");
  if (name.length < min || name.length > max) return nein("laenge");
  if (SPERR_SET.has(name)) return nein("gesperrt", { wort: name });
  const teile = name.split("-");
  const vf = nameVerwechslung(name);
  if (SPERR_VERW.has(vf)) return nein("gesperrt", { wort: SPERR_VERW.get(vf) });          // supp0rt, l0gin, adm1n
  if (teile.some(t => nameVerwechslung(t) === CLEEB_VERW)) return nein("gesperrt", { wort: "cleebration" }); // in jeder Art
  if (art === "inhalt") return { ok: true, name };
  const tw = teile.map(nameVerwechslung).find(t => NAMEN_TAEUSCHUNG.some(w => nameVerwechslung(w) === t));
  if (tw) return nein("gesperrt", { wort: NAMEN_TAEUSCHUNG.find(w => nameVerwechslung(w) === tw) });
  for (const b of [...new Set([...(bestaetigt || []).map(String), ...NAMEN_MARKEN])]) {
    const bf = nameVerwechslung(b);
    if (!bf || bf.length < 3) continue;
    if (name === b) return nein("vergeben", { aehnlich_zu: b });
    const treffer = vf === bf || teile.some(t => nameVerwechslung(t) === bf) || (bf.length >= 5 && (vf.startsWith(bf) || vf.endsWith(bf)));
    if (treffer) return nein("aehnlich", { aehnlich_zu: b });
  }
  return { ok: true, name };
}
// Vorschlag bei vergebenem Namen: kurze Endung (unio-2026-b7), gekürzt auf max
export function nameVorschlag(name, max = NAME_MAX) {
  const z = "abcdefghjkmnpqrstuvwxyz23456789", e = z[Math.floor(Math.random() * z.length)] + z[Math.floor(Math.random() * z.length)];
  return (nameNormal(name).slice(0, max - 3).replace(/-+$/, "") + "-" + e);
}

/* ---------- Sitzungs-Speicher: D1 oder KV ---------- */

function speicher(env) {
  if (env.DB) {
    const db = env.DB;
    // Spalten, die erst spätere Kit-Migrationen bringen (additiv). Fehlt eine, schreibt das Kit ohne sie weiter
    // (v3: org_plus aus kit_sitzungen_org_plus.sql · v4: konto_art aus kit_besitzer.sql).
    const ZUSATZ = { org_plus: s => JSON.stringify(s.org_plus || []), konto_art: s => s.konto_art || "person" };
    const fehlt = new Set();
    return {
      async lesen(h) {
        const r = await db.prepare("SELECT * FROM kit_sitzungen WHERE id_hash = ?1 AND ablauf > ?2").bind(h, jetzt()).first();
        return r ? { ...r, frei: JSON.parse(r.frei || "{}"), werte: JSON.parse(r.werte || "{}"), rollen: JSON.parse(r.rollen || "[]"), teams: JSON.parse(r.teams || "[]"), org_plus: JSON.parse(r.org_plus || "[]"), konto_art: r.konto_art || "person" } : null;
      },
      async schreiben(h, s) {
        const w = [h, s.konto_id, s.email, s.name || null, JSON.stringify(s.frei || {}), JSON.stringify(s.werte || {}), JSON.stringify(s.rollen || []), JSON.stringify(s.teams || []), s.erstellt, s.ablauf, s.geprueft];
        for (;;) {
          const extra = Object.keys(ZUSATZ).filter(c => !fehlt.has(c));
          const spalten = ["id_hash", "konto_id", "email", "name", "frei", "werte", "rollen", "teams", "erstellt", "ablauf", "geprueft", ...extra];
          try {
            await db.prepare(`INSERT OR REPLACE INTO kit_sitzungen (${spalten.join(", ")}) VALUES (${spalten.map((_, i) => "?" + (i + 1)).join(", ")})`)
              .bind(...w, ...extra.map(c => ZUSATZ[c](s))).run();
            return;
          } catch (e) {
            const c = extra.find(x => new RegExp(x, "i").test(String(e && e.message)));
            if (!c) throw e;
            fehlt.add(c); // Kit v3/v4 ohne Migration: wie die Vorversion weiter
            console.error(`kit: Spalte kit_sitzungen.${c} fehlt – Kit-Migration einspielen (${c === "org_plus" ? "kit_sitzungen_org_plus.sql" : "kit_besitzer.sql"})`);
          }
        }
      },
      async loeschen(h) { await db.prepare("DELETE FROM kit_sitzungen WHERE id_hash = ?1").bind(h).run(); },
      async kontoLoeschen(k) { await db.prepare("DELETE FROM kit_sitzungen WHERE konto_id = ?1").bind(k).run(); },
      async aufraeumen() { await db.prepare("DELETE FROM kit_sitzungen WHERE ablauf < ?1").bind(jetzt()).run(); },
      async merken(k, v) { await db.prepare("INSERT OR REPLACE INTO kit_merker (schluessel, wert) VALUES (?1, ?2)").bind(k, String(v)).run(); },
      async merker(k) { const r = await db.prepare("SELECT wert FROM kit_merker WHERE schluessel = ?1").bind(k).first(); return r ? r.wert : null; },
    };
  }
  if (env.KIT_KV) {
    const kv = env.KIT_KV;
    return {
      async lesen(h) { const s = await kv.get("kit:s:" + h, "json"); return s && s.ablauf > jetzt() ? s : null; },
      async schreiben(h, s) { await kv.put("kit:s:" + h, JSON.stringify(s), { expirationTtl: Math.max(60, s.ablauf - jetzt()) }); },
      async loeschen(h) { await kv.delete("kit:s:" + h); },
      async kontoLoeschen() { /* KV läuft von selbst ab; Sperre greift beim nächsten Auffrischen */ },
      async aufraeumen() {},
      async merken(k, v) { await kv.put("kit:m:" + k, String(v)); },
      async merker(k) { return kv.get("kit:m:" + k); },
    };
  }
  throw new Error("cleebration-kit: env.DB (D1) oder env.KIT_KV (KV) fehlt");
}

/* ---------- das Kit ---------- */

export function kit({ tool, env, produkt = tool, cookieName = "cleeb_" + tool.replace(/[^a-z0-9]/g, "") }) {
  if (!tool) throw new Error("cleebration-kit: tool fehlt");
  const storeUrl = env.STORE_URL || STORE;
  const sp = speicher(env);
  const stateName = cookieName + "_state";
  let werteCache = null, werteZeit = 0;
  let bestaetigtCache = null, bestaetigtZeit = 0;

  async function store(pfad, opts = {}) {
    if (!env.STORE_SCHLUESSEL) { const e = new Error("STORE_SCHLUESSEL fehlt"); e.status = 0; throw e; }
    const r = await (env.STORE_FETCH || fetch)(storeUrl + pfad, {
      method: opts.method || "GET",
      headers: { Authorization: "Bearer " + env.STORE_SCHLUESSEL, "Content-Type": "application/json", "X-Kit-Version": String(KIT_VERSION) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.fehler || "Store " + r.status); e.status = r.status; throw e; }
    return j;
  }

  // 918: Schlüssel, die laut Besitz-Ereignissen des Stores zuletzt einer Organisation gehören (Konto-Löschung meldet sie vorab)
  async function orgBesitz() {
    const org = new Set();
    let seit = 0;
    for (;;) {
      const j = await store(`/api/v1/uebertragungen?seit=${seit}`), l = j.ereignisse;
      if (!Array.isArray(l)) throw new Error("Besitz-Ereignisse nicht lesbar");
      for (const x of l) if (x.was === "besitz") org[x.besitzer_art === "organisation" ? "add" : "delete"](String(x.schluessel));
      if (!l.length || !(+j.bis > seit)) return org;
      seit = +j.bis;
    }
  }

  async function sitzung(request) {
    const sid = cookie(request, cookieName);
    if (!sid) return null;
    const h = await sha256Hex(sid);
    let se = await sp.lesen(h);
    if (!se) return null;
    if (se.geprueft > jetzt() - FRISCH && se.name) return se;
    try {
      const j = await store(`/api/v1/konto/${encodeURIComponent(se.konto_id)}/freischaltungen?produkt=${encodeURIComponent(produkt)}`);
      if (j.gesperrt) { await sp.loeschen(h); return null; }
      // Kit v2: im Store abgemeldet, nachdem diese Sitzung begann → hier auch abmelden (ein Login für alles)
      if (j.abgemeldet_ab && (se.erstellt || 0) < j.abgemeldet_ab) { await sp.loeschen(h); return null; }
      se = { ...se, name: j.name || se.name || null, frei: j.freischaltungen || {}, werte: j.werte || se.werte || {}, rollen: j.rollen || se.rollen || [], teams: j.teams || se.teams || [], org_plus: Array.isArray(j.org_plus) ? j.org_plus : [], konto_art: j.konto_art || se.konto_art || "person", geprueft: jetzt() };
      await sp.schreiben(h, se);
    } catch (e) { console.error("kit auffrischen", e.status, e.message); }
    return se;
  }

  function anmelden(request, url) {
    const state = zufall(24);
    const ziel = nurIntern(url.searchParams.get("zurueck"));
    const to = `${storeUrl}/anmelden-fuer?tool=${encodeURIComponent(tool)}&zurueck=${encodeURIComponent(url.origin + "/anmelden/zurueck")}&state=${encodeURIComponent(state)}`;
    const h = new Headers({ Location: to, "Cache-Control": "no-store" });
    h.append("Set-Cookie", setCookie(stateName, state + "|" + ziel, 900));
    return new Response(null, { status: 302, headers: h });
  }

  async function zurueck(request, url) {
    const lang = sprache(request), t = T[lang];
    const code = url.searchParams.get("code") || "", state = url.searchParams.get("state") || "";
    const roh = cookie(request, stateName), i = roh.indexOf("|");
    const soll = i > 0 ? roh.slice(0, i) : "", ziel = i > 0 ? roh.slice(i + 1) : "/";
    if (!code || !state || !soll || state !== soll)
      return hinweisSeite({ tool, titel: t.abgebrochen[0], text: t.abgebrochen[1], link: "/anmelden", linktext: t.nochmal, lang });
    let k;
    try { k = await store("/api/v1/anmeldung/einloesen", { method: "POST", body: { code } }); }
    catch (e) {
      const g = !env.STORE_SCHLUESSEL ? t.gruende.schluessel : e.status === 401 ? t.gruende.abgelehnt : e.status ? `${t.gruende.status} ${e.status}` : t.gruende.weg;
      return hinweisSeite({ tool, titel: t.fehlgeschlagen[0], text: `${t.fehlgeschlagen[1]} (${g}).`, link: "/anmelden", linktext: t.nochmal, status: 502, lang });
    }
    if (k.gesperrt) return hinweisSeite({ tool, titel: t.gesperrt[0], text: t.gesperrt[1], link: storeUrl, linktext: t.zumStore, status: 403, lang });
    const sid = zufall(32);
    await sp.schreiben(await sha256Hex(sid), {
      konto_id: k.konto_id, email: k.email, name: k.name || null, frei: k.freischaltungen || {}, werte: k.werte || {},
      rollen: k.rollen || [], teams: k.teams || [], org_plus: Array.isArray(k.org_plus) ? k.org_plus : [], konto_art: k.konto_art || "person", erstellt: jetzt(), ablauf: jetzt() + TTL, geprueft: jetzt(),
    });
    // Den Namen erzwingt schon der Store (/anmelden-fuer → /name), bevor er den Code ausgibt
    const h = new Headers({ Location: url.origin + nurIntern(ziel), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
    h.append("Set-Cookie", setCookie(cookieName, sid, TTL));
    h.append("Set-Cookie", setCookie(stateName, "", 0));
    return new Response(null, { status: 302, headers: h });
  }

  async function abmelden(request, url) {
    const sid = cookie(request, cookieName);
    if (sid) await sp.loeschen(await sha256Hex(sid));
    const h = new Headers({ Location: `${storeUrl}/abmelden?zurueck=${encodeURIComponent(url.origin + "/")}`, "Cache-Control": "no-store" });
    // 905: kein Clear-Site-Data – das leerte den ganzen Browser-Speicher der App, auch Daten ohne Konto. Die Anmeldung hängt nur
    // an der Sitzung (oben gelöscht) und den Cookies. Hält ein Tool selbst Konto-Daten im Browser, räumt es genau diese selbst weg.
    h.append("Set-Cookie", setCookie(cookieName, "", 0));
    h.append("Set-Cookie", setCookie(stateName, "", 0));
    return new Response(null, { status: 302, headers: h });
  }

  // Kit v4: Besitz-Register (D1, Migration kit_besitzer.sql). Fehlt es, antworten die Register-Funktionen mit fehler "migration".
  let sperrCache = null, sperrZeit = 0;
  const zentralCache = new Map(); // 605: zentrale Stufe je Konto+Inhalt (60 s)
  const plusCache = new Map();
  const nein = fehler => ({ ok: false, fehler });
  async function reg(f) {
    if (!env.DB) return nein("migration");
    try { return await f(env.DB); }
    catch (e) { if (ohneRegister(e)) { console.error("kit: Besitz-Register fehlt – Migration kit_besitzer.sql einspielen"); return nein("migration"); } throw e; }
  }
  async function besitzerPlus(b) {
    const key = b.art + ":" + b.id, c = plusCache.get(key);
    if (c && Date.now() - c.t < 300000) return c.frei;
    try {
      const j = await store(`/api/v1/besitzer-plus?art=${encodeURIComponent(b.art)}&id=${encodeURIComponent(b.id)}`);
      plusCache.set(key, { t: Date.now(), frei: j.freischaltungen || {} });
      return j.freischaltungen || {};
    } catch (e) { console.error("kit besitzer-plus", e.status, e.message); return null; }
  }

  const k = {
    tool, produkt, version: KIT_VERSION, store, sitzung,

    // Übernimmt die Standard-Routen; gibt null zurück, wenn die Anfrage dem Tool gehört
    async route(request) {
      const url = new URL(request.url);
      switch (url.pathname) {
        case "/anmelden": return anmelden(request, url);
        case "/anmelden/zurueck": return zurueck(request, url);
        case "/abmelden": return abmelden(request, url);
        case "/kit/version": return json(200, { tool, produkt, kit: KIT_VERSION });
        case "/kit/ich": {
          const se = await sitzung(request);
          if (!se) return json(200, { angemeldet: false, anmelden: "/anmelden" });
          return json(200, { angemeldet: true, konto_id: se.konto_id, name: se.name, frei: se.frei, werte: se.werte, rollen: se.rollen, teams: se.teams, org_plus: se.org_plus || [], konto_art: se.konto_art || "person" });
        }
      }
      return null;
    },

    zurAnmeldung(request) {
      const url = new URL(request.url);
      return Response.redirect(url.origin + "/anmelden?zurueck=" + encodeURIComponent(url.pathname + url.search), 302);
    },
    // Alte Sitzung ohne Namen: neu über den Store anmelden – der verlangt den Namen und kommt zurück
    zurNamenswahl(request) { return k.zurAnmeldung(request); },

    // Prüft Herkunft für schreibende API-Aufrufe aus dem Browser (gegen fremde Seiten)
    herkunftOk(request) {
      if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return true;
      const o = request.headers.get("Origin");
      return !o || o === new URL(request.url).origin;
    },

    // darf(se, set): eigenes Plus (frei). Kit v3: darf(se, set, { team } | { org }) – gehört der Inhalt einer Organisation
    // (team = Name wie in se.teams / Inhalt mit team), zählt zusätzlich deren Organisations-Plus, wenn es noch läuft und das Set enthält.
    darf: (se, set, wo) => {
      if (!se) return false;
      if (se.frei && (se.frei[set] || se.frei.alle)) return true;
      const org = wo && typeof wo === "object" ? (wo.org || wo.team) : null;
      if (!org) return false;
      return (Array.isArray(se.org_plus) ? se.org_plus : []).some(o => !!o && o.name === org
        && (o.bis == null || o.bis > jetzt()) && Array.isArray(o.frei) && (o.frei.includes(set) || o.frei.includes("alle")));
    },
    hatRolle: (se, mind) => !!se && (se.rollen || []).some(r => (r.bereich === "alle" || r.bereich === "tool:" + tool) && (RANG[r.rolle] || 0) >= RANG[mind]),

    // ---------- Kit v4 (Auftrag 600): Besitzer, Stufen, Aktion je Stufe, Papierkorb ----------
    STUFEN, AKTION_JE_STUFE,
    zugriff: (se, inhalt) => zugriff(se, inhalt),
    kann: (stufe, aktion, inhalt) => kann(stufe, aktion, inhalt),
    // Kurzform: darf diese Sitzung diese Aktion an diesem Inhalt?
    darfAktion: (se, inhalt, aktion) => kann(zugriff(se, inhalt), aktion, inhalt),
    besitzerVon,

    // Ist das Besitz-Register da (Migration kit_besitzer.sql)? Ohne läuft das Tool wie mit Kit v3.
    async besitzBereit() {
      if (!env.DB) return false;
      try { await env.DB.prepare("SELECT schluessel FROM kit_inhalte LIMIT 1").first(); await env.DB.prepare("SELECT id FROM kit_freigaben LIMIT 1").first(); return true; }
      catch (e) { if (ohneRegister(e)) return false; throw e; }
    },

    // Inhalt im Register anlegen: org = Name der Organisation (Besitzer Organisation, Ersteller = diese Sitzung), sonst Besitzer = Person.
    async besitzAnlegen(se, { schluessel, org = null }) {
      if (!se) return nein("anmelden");
      schluessel = String(schluessel || "");
      if (!schluessel) return nein("schluessel");
      let besitzer;
      if (org) {
        const st = teamStufe((se.teams || []).find(t => t && t.name === org));
        if (rangStufe(st) < rangStufe("bearbeiten")) return nein("recht"); // ohne Tool-Recht „bearbeiten“ nichts in der Organisation anlegen
        besitzer = { art: "organisation", id: String(org) };
      } else {
        if ((se.konto_art || "person") !== "person") return nein("kein_besitz"); // Partner/Tool/Persona besitzen nichts
        besitzer = { art: "person", id: se.konto_id };
      }
      return reg(async db => {
        const r = await db.prepare(`INSERT OR IGNORE INTO kit_inhalte (schluessel, besitzer_art, besitzer_id, ersteller_id, erstellt) VALUES (?1, ?2, ?3, ?4, ?5)`)
          .bind(schluessel, besitzer.art, besitzer.id, se.konto_id, jetzt()).run();
        if (r && r.meta && r.meta.changes === 0) return nein("vorhanden");
        return { ok: true, inhalt: { schluessel, besitzer, ersteller_id: se.konto_id, erstellt: jetzt(), geloescht_am: null, freigaben: [] } };
      });
    },

    // Inhalt aus dem Register (mit Freigaben). { sperre: true } hängt die Sperre aus dem Store an (inhalt.gesperrt).
    async besitzLesen(schluessel, { sperre = false } = {}) {
      const i = await reg(async db => {
        const r = await db.prepare("SELECT * FROM kit_inhalte WHERE schluessel = ?1").bind(String(schluessel)).first();
        if (!r) return null;
        const f = await db.prepare("SELECT id, an_art, an_id, stufe, von, erstellt FROM kit_freigaben WHERE schluessel = ?1").bind(String(schluessel)).all();
        return { ...r, besitzer: { art: r.besitzer_art, id: r.besitzer_id }, freigaben: (f && f.results) || [] };
      });
      if (!i || i.ok === false) return null;
      if (sperre) i.gesperrt = await k.sperre(i.schluessel);
      return i;
    },

    // Person freigeben (Stufe höchstens „verwalten“ und nie über die eigene). Keine Freigaben an Tool-Konten.
    async freigeben(se, inhalt, { konto_id, stufe = "ansehen" }) {
      const meine = zugriff(se, inhalt);
      if (!kann(meine, "freigeben", inhalt)) return nein("recht");
      if (rangStufe(stufe) < 0 || rangStufe(stufe) > rangStufe(FREIGABE_MAX) || rangStufe(stufe) > rangStufe(meine)) return nein("stufe");
      if (!konto_id || konto_id === se.konto_id) return nein("ziel");
      let ziel;
      const b = besitzerVon(inhalt);
      const org = b && b.art === "organisation" ? b.id : null;
      try { ziel = await store(`/api/v1/konto/${encodeURIComponent(konto_id)}/art${org ? `?org=${encodeURIComponent(org)}` : ""}`); }
      catch (e) { return nein(e.status === 404 ? "unbekannt" : "store"); } // ohne Bestätigung aus dem Store keine Freigabe
      if (ziel.gesperrt) return nein("gesperrt");
      if ((ziel.konto_art || "person") === "tool") return nein("tool_konto");
      if (org && ziel.nur_intern && !ziel.in_org) return nein("nur_intern"); // 605: Organisation teilt nur intern
      return reg(async db => {
        await db.prepare(`INSERT INTO kit_freigaben (id, schluessel, an_art, an_id, stufe, von, erstellt) VALUES (?1, ?2, 'konto', ?3, ?4, ?5, ?6)
          ON CONFLICT(schluessel, an_art, an_id) DO UPDATE SET stufe = excluded.stufe, von = excluded.von, erstellt = excluded.erstellt`)
          .bind(zufall(12), inhalt.schluessel, konto_id, stufe, se.konto_id, jetzt()).run();
        return { ok: true };
      });
    },

    // Link-Freigabe: gibt nie mehr als „ansehen“. Antwort enthält den Link-Schlüssel einmal (gespeichert wird nur sein Hash).
    async linkFreigeben(se, inhalt) {
      if (!kann(zugriff(se, inhalt), "link_freigeben", inhalt)) return nein("recht");
      const b = besitzerVon(inhalt);
      if (b && b.art === "organisation") { // 605: „nur intern teilen“ sperrt Links; ohne Antwort aus dem Store kein Link
        const j = await k.freigabenLesen(se, inhalt);
        if (!j.ok) return nein("store");
        if (j.nur_intern) return nein("nur_intern");
      }
      const token = zufall(24);
      return reg(async db => {
        await db.prepare("INSERT INTO kit_freigaben (id, schluessel, an_art, an_id, stufe, von, erstellt) VALUES (?1, ?2, 'link', ?3, 'ansehen', ?4, ?5)")
          .bind(zufall(12), inhalt.schluessel, await sha256Hex(token), se.konto_id, jetzt()).run();
        return { ok: true, token, stufe: "ansehen" };
      });
    },
    async linkZugriff(inhalt, token) {
      if (!inhalt || !token || inhalt.geloescht_am || inhalt.gesperrt) return null;
      const h = await sha256Hex(String(token));
      return (inhalt.freigaben || []).some(f => f && f.an_art === "link" && f.an_id === h) ? "ansehen" : null; // immer nur ansehen
    },
    async freigabeEntziehen(se, inhalt, { konto_id = null, freigabe_id = null }) {
      if (!kann(zugriff(se, inhalt), "freigabe_entziehen", inhalt)) return nein("recht");
      return reg(async db => {
        if (freigabe_id) await db.prepare("DELETE FROM kit_freigaben WHERE schluessel = ?1 AND id = ?2").bind(inhalt.schluessel, freigabe_id).run();
        else await db.prepare("DELETE FROM kit_freigaben WHERE schluessel = ?1 AND an_art = 'konto' AND an_id = ?2").bind(inhalt.schluessel, konto_id).run();
        return { ok: true };
      });
    },

    // Papierkorb: Löschen ist weich (geloescht_am), 30 Tage wiederherstellbar; endgültig nur durch k.pflege().
    async loeschen(se, inhalt) {
      if (!inhalt || inhalt.geloescht_am) return nein("schon_geloescht");
      if (!kann(zugriff(se, inhalt), "loeschen", inhalt)) return nein("recht");
      if (await k.uebertragungOffen(inhalt.schluessel)) return nein("uebertragung_offen"); // 601: solange ein Angebot offen ist, nicht löschen
      return reg(async db => {
        await db.prepare("UPDATE kit_inhalte SET geloescht_am = ?1, geloescht_von = ?2 WHERE schluessel = ?3 AND geloescht_am IS NULL").bind(jetzt(), se.konto_id, inhalt.schluessel).run();
        return { ok: true, endgueltig_ab: jetzt() + PAPIERKORB_TAGE * 86400 };
      });
    },
    async wiederherstellen(se, inhalt) {
      if (!inhalt || !inhalt.geloescht_am) return nein("nicht_geloescht");
      if (!kann(zugriff(se, inhalt), "wiederherstellen", inhalt)) return nein(zugriff(se, { ...inhalt, geloescht_am: null }) === "besitzer" ? "abgelaufen" : "recht");
      return reg(async db => {
        await db.prepare("UPDATE kit_inhalte SET geloescht_am = NULL, geloescht_von = NULL WHERE schluessel = ?1").bind(inhalt.schluessel).run();
        return { ok: true };
      });
    },
    // Papierkorb der Sitzung: eigene Inhalte + Inhalte der Organisationen, in denen sie Besitzer-Stufe hat
    async papierkorb(se) {
      if (!se) return [];
      const orgs = (se.teams || []).filter(t => teamStufe(t) === "besitzer").map(t => t.name);
      const r = await reg(async db => (await db.prepare(`SELECT * FROM kit_inhalte WHERE geloescht_am IS NOT NULL AND geloescht_am > ?1
          AND ((besitzer_art = 'person' AND besitzer_id = ?2) OR (besitzer_art = 'organisation' AND besitzer_id IN (SELECT value FROM json_each(?3))))
          ORDER BY geloescht_am DESC`).bind(jetzt() - PAPIERKORB_TAGE * 86400, se.konto_id, JSON.stringify(orgs)).all()).results || []);
      return Array.isArray(r) ? r.map(x => ({ ...x, besitzer: { art: x.besitzer_art, id: x.besitzer_id }, endgueltig_ab: x.geloescht_am + PAPIERKORB_TAGE * 86400 })) : [];
    },

    // Sperre aus der Moderation (Store): { grund, begruendung, seit } oder null. 5 Min. zwischengespeichert.
    async sperre(schluessel) {
      if (!sperrCache || Date.now() - sperrZeit > 300000) {
        try { const j = await store("/api/v1/gesperrt?mit=grund"); sperrCache = new Map((j.inhalte || (j.schluessel || []).map(x => ({ schluessel: x }))).map(x => [x.schluessel, x])); sperrZeit = Date.now(); }
        catch (e) { console.error("kit sperre", e.status, e.message); return sperrCache ? sperrCache.get(String(schluessel)) || null : null; }
      }
      const x = sperrCache.get(String(schluessel));
      return x ? { grund: x.grund || null, begruendung: x.begruendung || null, seit: x.seit || null } : null;
    },
    // Besitzer widerspricht einer Sperre → Store (Moderation sieht den Widerspruch)
    async widersprechen(se, inhalt, text = "") {
      if (!inhalt || !inhalt.gesperrt) return nein("nicht_gesperrt");
      if (!kann(zugriff(se, inhalt), "widersprechen", inhalt)) return nein("recht");
      try { await store("/api/v1/widerspruch", { method: "POST", body: { schluessel: String(inhalt.schluessel), konto_id: se.konto_id, text: String(text).slice(0, 2000) } }); return { ok: true }; }
      catch (e) { return nein("store"); }
    },

    // Sets über den Besitzer (baut auf 591 auf): Inhalt einer Organisation → NUR deren Organisations-Plus zählt
    // (eigenes Plus des Erstellers nicht); Inhalt einer Person → deren Plus. Alter Inhalt ohne Besitzer → wie k.darf.
    async setFrei(se, set, inhalt) {
      const b = besitzerVon(inhalt);
      if (!se || !b) return false;
      if (b.art === "person" && b.id === se.konto_id) return !!(se.frei && (se.frei[set] || se.frei.alle));
      if (b.art === "organisation") {
        const o = (Array.isArray(se.org_plus) ? se.org_plus : []).find(x => x && x.name === b.id && (x.bis == null || x.bis > jetzt()));
        if (o) return Array.isArray(o.frei) && (o.frei.includes(set) || o.frei.includes("alle"));
      }
      const frei = await besitzerPlus(b); // fremder Besitzer (z. B. über Freigabe): Store fragen
      return !!(frei && (frei[set] || frei.alle));
    },

    // Nachts (mit aufraeumen): Papierkorb nach 30 Tagen endgültig leeren + Austritte/Tool-Entzug aus dem Store anwenden.
    // endgueltig(schluessel, besitzer) löscht die Daten im Tool; wirft sie, bleibt der Eintrag für den nächsten Lauf.
    async pflege({ endgueltig } = {}) {
      const erg = { endgueltig: 0, freigaben_entzogen: 0 };
      if (!(await k.besitzBereit())) return erg;
      const db = env.DB;
      const alt = (await db.prepare("SELECT schluessel, besitzer_art, besitzer_id FROM kit_inhalte WHERE geloescht_am IS NOT NULL AND geloescht_am <= ?1").bind(jetzt() - PAPIERKORB_TAGE * 86400).all()).results || [];
      for (const r of alt) {
        try { if (typeof endgueltig === "function") await endgueltig(r.schluessel, { art: r.besitzer_art, id: r.besitzer_id }); }
        catch (e) { console.error("kit pflege endgültig", r.schluessel, e.message); continue; }
        await db.prepare("DELETE FROM kit_freigaben WHERE schluessel = ?1").bind(r.schluessel).run();
        await db.prepare("DELETE FROM kit_inhalte WHERE schluessel = ?1").bind(r.schluessel).run();
        erg.endgueltig++;
      }
      // Austritt aus einer Organisation oder Entzug des Tool-Rechts → persönliche Freigaben an deren Inhalten weg
      const seit = +(await sp.merker("austritte_seit")) || 0;
      try {
        const j = await store(`/api/v1/org-austritte?seit=${seit}`);
        for (const a of j.austritte || []) {
          if (a.tool && a.tool !== tool) continue;
          const r = await db.prepare(`DELETE FROM kit_freigaben WHERE an_art = 'konto' AND an_id = ?1
              AND schluessel IN (SELECT schluessel FROM kit_inhalte WHERE besitzer_art = 'organisation' AND besitzer_id = ?2)`).bind(a.konto_id, a.org).run();
          erg.freigaben_entzogen += (r && r.meta && r.meta.changes) || 0;
        }
        if (j.bis) await sp.merken("austritte_seit", j.bis);
      } catch (e) { console.error("kit austritte", e.status, e.message); }
      erg.uebertragen = await k.uebertragungenAnwenden(); // 601: angenommene Übertragungen in den Besitz übernehmen
      return erg;
    },

    // ---------- Übertragen mit Annahme (Auftrag 601, docs/601-uebertragen.md, Migration kit_uebertragungen.sql) ----------
    // Anbieten: nur die Besitzerin selbst bzw. Inhaber:in der besitzenden Organisation (Stufe besitzer), nie Personas/Partner/Tools,
    // nicht gesperrt, nicht im Papierkorb. Der Store prüft zusätzlich Meldung, Empfänger, Tool-Recht und „ein Angebot je Inhalt“.
    // an = { art: "person"|"organisation", id } · freigaben = "uebernehmen"|"zuruecksetzen" · vorschau: url, sets (genutzte Sets), besucher_eingaben, domain
    async uebertragungAnbieten(se, inhalt, { an, freigaben = "uebernehmen", titel = "", url = null, sets = [], besucher_eingaben = false, domain = null } = {}) {
      if (!se || !inhalt) return nein("inhalt");
      if ((se.konto_art || "person") !== "person") return nein("kein_besitz");
      if (inhalt.geloescht_am) return nein("papierkorb");
      if (inhalt.gesperrt) return nein("gesperrt");
      if (!kann(zugriff(se, inhalt), "uebertragen", inhalt)) return nein("recht");
      const b = besitzerVon(inhalt);
      if (!an || !["person", "organisation"].includes(an.art) || !an.id || (an.art === b.art && String(an.id) === String(b.id))) return nein("ziel");
      if (!["uebernehmen", "zuruecksetzen"].includes(freigaben)) return nein("freigaben");
      if (await k.uebertragungOffen(inhalt.schluessel)) return nein("schon_offen");
      const fr = inhalt.freigaben || [];
      let j;
      try {
        j = await store("/api/v1/uebertragung", { method: "POST", body: { schluessel: String(inhalt.schluessel), titel: String(titel).slice(0, 160), von: b, von_konto: se.konto_id, an: { art: an.art, id: String(an.id) }, freigaben, domain,
          vorschau: { url, sets, besucher_eingaben: !!besucher_eingaben, links: fr.filter(f => f && f.an_art === "link").length, freigaben: fr.filter(f => f && f.an_art === "konto").map(f => ({ an_id: f.an_id, stufe: f.stufe })) } } });
      } catch (e) { return nein(e.status ? e.message : "store"); }
      await reg(async db => db.prepare("INSERT OR REPLACE INTO kit_uebertragungen (schluessel, id, an_art, an_id, ablauf, erstellt) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
        .bind(String(inhalt.schluessel), j.id, an.art, String(an.id), j.ablauf, jetzt()).run());
      return { ok: true, id: j.id, link: j.link, ablauf: j.ablauf, gesperrte_funktionen: j.gesperrte_funktionen || [] };
    },
    // Offenes Angebot dieses Inhalts (lokal gemerkt; Frist beachtet) oder null
    async uebertragungOffen(schluessel) {
      const r = await reg(async db => db.prepare("SELECT * FROM kit_uebertragungen WHERE schluessel = ?1 AND ablauf > ?2").bind(String(schluessel), jetzt()).first());
      return r && r.ok !== false ? r : null;
    },
    // Rückzug jederzeit (Besitzer-Stufe)
    async uebertragungZurueckziehen(se, inhalt) {
      if (!inhalt || !kann(zugriff(se, inhalt), "uebertragen", { ...inhalt, gesperrt: null })) return nein("recht");
      let id = (await k.uebertragungOffen(inhalt.schluessel) || {}).id;
      if (!id) { try { id = ((await store(`/api/v1/uebertragung?schluessel=${encodeURIComponent(inhalt.schluessel)}`)).offen || {}).id; } catch (e) { return nein("store"); } }
      if (!id) return nein("nicht_offen");
      try { await store(`/api/v1/uebertragung/${encodeURIComponent(id)}/zurueckziehen`, { method: "POST", body: { konto_id: se.konto_id } }); }
      catch (e) { if (e.status !== 409) return nein(e.status ? e.message : "store"); }
      await reg(async db => db.prepare("DELETE FROM kit_uebertragungen WHERE schluessel = ?1").bind(String(inhalt.schluessel)).run());
      return { ok: true };
    },
    // Nachts/stündlich (auch in k.pflege): Ereignisse aus dem Store anwenden – Besitz umschreiben (Register, Namen),
    // Freigaben „zurücksetzen“ = alle Freigaben und Links weg; beendete Angebote lokal vergessen. Ersteller bleibt.
    async uebertragungenAnwenden() {
      if (!(await k.besitzBereit())) return 0;
      const db = env.DB;
      const seit = +(await sp.merker("uebertragungen_seit")) || 0;
      let n = 0, j;
      try { j = await store(`/api/v1/uebertragungen?seit=${seit}`); } catch (e) { console.error("kit uebertragungen", e.status, e.message); return 0; }
      for (const x of j.ereignisse || []) {
        try {
          if (x.was === "besitz" && (x.besitzer_art === "person" || x.besitzer_art === "organisation")) {
            await db.prepare("UPDATE kit_inhalte SET besitzer_art = ?1, besitzer_id = ?2 WHERE schluessel = ?3").bind(x.besitzer_art, x.besitzer_id, x.schluessel).run();
            if (x.freigaben === "zuruecksetzen") await db.prepare("DELETE FROM kit_freigaben WHERE schluessel = ?1").bind(x.schluessel).run();
            try { await db.prepare("UPDATE kit_namen SET besitzer_art = ?1, besitzer_id = ?2 WHERE schluessel = ?3").bind(x.besitzer_art, x.besitzer_id, x.schluessel).run(); } catch (e) { if (!ohneRegister(e)) throw e; }
            n++;
          }
          try { await db.prepare("DELETE FROM kit_uebertragungen WHERE schluessel = ?1").bind(x.schluessel).run(); } catch (e) { if (!ohneRegister(e)) throw e; }
        } catch (e) { console.error("kit uebertragung anwenden", x.schluessel, e.message); return n; } // nächster Lauf macht hier weiter
        await sp.merken("uebertragungen_seit", x.id);
      }
      return n;
    },

    // ---------- Freigaben zentral im Store (Auftrag 605, docs/605-gruppen-freigaben.md) ----------
    // Ziel: { art: "person"|"gruppe"|"organisation"|"link", id }. Stufe nach AKTION_JE_STUFE (höchstens verwalten, Link nur ansehen).
    // Der Store prüft alles selbst (Stufe ≥ verwalten, keine Tool-Konten, „nur intern teilen“). Ist er nicht erreichbar, wird nichts geteilt.
    async freigabeSetzen(se, inhalt, { an, stufe = "ansehen", titel = null, url = null } = {}) {
      if (!se || !inhalt) return nein("recht");
      if (!kann(await k.zugriffZentral(se, inhalt), "freigeben", inhalt)) return nein("recht");
      if (an && an.art === "link" && stufe !== "ansehen") return nein("link_nur_ansehen");
      try {
        const j = await store("/api/v1/freigaben", { method: "PUT", body: { schluessel: inhalt.schluessel, von_konto: se.konto_id, besitzer: besitzerVon(inhalt), an, stufe, titel, url } });
        zentralCache.clear();
        return { ok: true, id: j.id, ...(j.token ? { token: j.token } : {}) };
      } catch (e) { return nein(e.status ? e.message : "store"); }
    },
    // Liste der Freigaben (ab verwalten) + eigene Stufe aus dem Store
    async freigabenLesen(se, inhalt) {
      if (!se || !inhalt) return nein("recht");
      const b = besitzerVon(inhalt) || {};
      try {
        const j = await store(`/api/v1/freigaben?schluessel=${encodeURIComponent(inhalt.schluessel)}&konto=${encodeURIComponent(se.konto_id)}${b.art ? `&besitzer_art=${encodeURIComponent(b.art)}&besitzer_id=${encodeURIComponent(b.id)}` : ""}`);
        return { ok: true, stufe: j.stufe || null, zentral: j.zentral || null, nur_intern: !!j.nur_intern, freigaben: j.freigaben || null };
      } catch (e) { return nein(e.status ? e.message : "store"); }
    },
    async freigabeLoeschen(se, inhalt, id) {
      if (!se || !inhalt || !id) return nein("recht");
      const b = besitzerVon(inhalt) || {};
      try {
        await store(`/api/v1/freigaben?schluessel=${encodeURIComponent(inhalt.schluessel)}&id=${encodeURIComponent(id)}&von_konto=${encodeURIComponent(se.konto_id)}${b.art ? `&besitzer_art=${encodeURIComponent(b.art)}&besitzer_id=${encodeURIComponent(b.id)}` : ""}`, { method: "DELETE" });
        zentralCache.clear();
        return { ok: true };
      } catch (e) { return nein(e.status ? e.message : "store"); }
    },
    // k.zugriff + zentrale Freigaben (direkt, Gruppe, Organisation) aus dem Store, 60 s zwischengespeichert.
    // Store nicht erreichbar → nur die lokale Stufe (nie mehr Rechte als ohne Store).
    async zugriffZentral(se, inhalt) {
      const lokal = zugriff(se, inhalt);
      if (!se || !se.konto_id || !inhalt || (se.konto_art || "person") === "tool") return lokal;
      if (inhalt.geloescht_am) return lokal; // Papierkorb: nur der Besitzer
      const key = se.konto_id + "|" + inhalt.schluessel, c = zentralCache.get(key);
      let zentral = null;
      if (c && Date.now() - c.t < 60000) zentral = c.st;
      else {
        try { const j = await k.freigabenLesen(se, inhalt); zentral = j.ok ? j.zentral : null; if (j.ok) zentralCache.set(key, { t: Date.now(), st: zentral }); }
        catch (e) { zentral = null; }
      }
      return hoechste(lokal, deckeln(zentral, FREIGABE_MAX));
    },
    // Link aus dem Store (?freigabe=<token>): immer nur ansehen
    async linkZugriffZentral(inhalt, token) {
      if (!inhalt || !token || inhalt.geloescht_am || inhalt.gesperrt) return null;
      const b = besitzerVon(inhalt) || {};
      try { const j = await store(`/api/v1/freigaben?schluessel=${encodeURIComponent(inhalt.schluessel)}&link=${encodeURIComponent(String(token))}${b.art ? `&besitzer_art=${encodeURIComponent(b.art)}&besitzer_id=${encodeURIComponent(b.id)}` : ""}`); return j.stufe === "ansehen" ? "ansehen" : null; }
      catch (e) { return null; }
    },
    // Teilen-Fenster: baut auf <cleebration-teilen> aus kit.js (Store) auf. Ab „verwalten“ kommt die Kachel „Personen & Gruppen“ dazu,
    // die das Teilen-Fenster im Store öffnet (/konto/teilen, zentrale Freigaben). Gibt { ok, html, zugriff, freigaben } zurück.
    async teilenFenster(se, inhalt, { url, titel = "", text = "", lang = "de", symbol = false } = {}) {
      if (!inhalt || !url) return nein("angaben");
      const st = await k.zugriffZentral(se, inhalt);
      if (!kann(st, "ansehen", inhalt)) return nein("recht");
      let zg = "", zt = "", freigaben = null;
      if (kann(st, "freigeben", inhalt)) {
        zg = `${storeUrl}/konto/teilen?tool=${encodeURIComponent(tool)}&schluessel=${encodeURIComponent(inhalt.schluessel)}`;
        const j = await k.freigabenLesen(se, inhalt);
        if (j.ok && Array.isArray(j.freigaben)) {
          freigaben = j.freigaben;
          const n = a => j.freigaben.filter(f => f.an_art === a).length, en = lang === "en";
          zt = [n("konto") && `${n("konto")} ${en ? "people" : "Personen"}`, n("gruppe") && `${n("gruppe")} ${en ? "groups" : "Gruppen"}`, n("link") && `${n("link")} Link`].filter(Boolean).join(" · ");
        }
      }
      const a = (k2, v) => (v ? ` ${k2}="${esc(v)}"` : "");
      const html = `<script src="${storeUrl}/kit.js?v=teilen6" defer></script><cleebration-teilen${a("url", url)}${a("titel", titel)}${a("text", text)}${a("lang", lang)}${a("produkt", produkt)}${a("zugriff", zg)}${a("zugriff-text", zt)}${symbol ? " symbol" : ""}></cleebration-teilen>`;
      return { ok: true, html, zugriff: zg || null, freigaben, stufe: st };
    },

    // ---------- Namen (Auftrag 603): eine Sperrliste, Namen je Tool einmalig und für immer ----------
    NAMEN_SPERRLISTE, NAMEN_FESTE_WEGE, NAMEN_ZUSATZ, nameNormal, nameVerwechslung,
    namePruefen: (name, opt) => namePruefen(name, opt),
    // Namen bestätigter Organisationen aus dem Store (5 Min. zwischengespeichert; Store weg → nur die Marken des Betreibers)
    async bestaetigteNamen() {
      if (bestaetigtCache && Date.now() - bestaetigtZeit < 300000) return bestaetigtCache;
      try { const j = await store("/api/v1/namen/bestaetigt"); bestaetigtCache = (j.namen || []).map(String); bestaetigtZeit = Date.now(); }
      catch (e) { console.error("kit bestaetigt", e.status, e.message); bestaetigtZeit = Date.now() - 240000; bestaetigtCache = bestaetigtCache || []; }
      return bestaetigtCache;
    },
    // Ist der Name in diesem Tool frei? Form + Sperrliste (+ Ähnlichkeit für profil/website) + Register kit_namen:
    // ein Name, der je vergeben war, bleibt beim Besitzer – auch nach Löschen oder Umbenennen (nur derselbe Besitzer bekommt ihn wieder).
    async nameFrei(roh, { art = "inhalt", besitzer = null, max = NAME_MAX } = {}) {
      const p = namePruefen(roh, { art, max, bestaetigt: art === "inhalt" ? [] : await k.bestaetigteNamen() });
      if (!p.ok) return p;
      const r = await reg(async db => db.prepare("SELECT name, schluessel, besitzer_art, besitzer_id, status FROM kit_namen WHERE name = ?1").bind(p.name).first());
      if (r && r.ok === false) return r;
      if (!r) return { ok: true, name: p.name };
      if (besitzer && r.besitzer_art === besitzer.art && String(r.besitzer_id) === String(besitzer.id)) return { ok: true, name: p.name, wieder: true };
      return { ok: false, name: p.name, grund: "vergeben", vorschlag: nameVorschlag(p.name, max) };
    },
    // Namen vergeben (beim Veröffentlichen, ab „bearbeiten“). Hatte der Inhalt schon einen Namen, leitet der alte für immer weiter.
    async nameVergeben(se, inhalt, roh) {
      if (!inhalt || !kann(zugriff(se, inhalt), "bearbeiten", inhalt)) return nein("recht");
      const b = besitzerVon(inhalt);
      const f = await k.nameFrei(roh, { art: "inhalt", besitzer: b });
      if (!f.ok) return f;
      return reg(async db => {
        const alt = (await db.prepare("SELECT name FROM kit_namen WHERE schluessel = ?1 AND status = 'aktiv'").bind(String(inhalt.schluessel)).all()).results || [];
        if (alt.some(a => a.name === f.name)) return { ok: true, name: f.name };
        await db.prepare("UPDATE kit_namen SET status = 'alt', geaendert = ?1 WHERE schluessel = ?2 AND status = 'aktiv'").bind(jetzt(), String(inhalt.schluessel)).run();
        await db.prepare(`INSERT INTO kit_namen (name, schluessel, besitzer_art, besitzer_id, status, vergeben) VALUES (?1, ?2, ?3, ?4, 'aktiv', ?5)
          ON CONFLICT(name) DO UPDATE SET schluessel = excluded.schluessel, status = 'aktiv', geaendert = excluded.vergeben
          WHERE kit_namen.besitzer_art = excluded.besitzer_art AND kit_namen.besitzer_id = excluded.besitzer_id`)
          .bind(f.name, String(inhalt.schluessel), b.art, String(b.id), jetzt()).run();
        return { ok: true, name: f.name, weiter_von: alt.map(a => a.name) };
      });
    },
    // Name → Inhalt. Alter Name: { schluessel, weiter: aktueller Name } (Tool leitet mit 301 weiter). Unbekannt: null.
    async nameAufloesen(roh) {
      const name = nameNormal(roh);
      const r = await reg(async db => {
        const x = await db.prepare("SELECT name, schluessel, status FROM kit_namen WHERE name = ?1").bind(name).first();
        if (!x) return null;
        if (x.status === "aktiv") return { name: x.name, schluessel: x.schluessel, weiter: null };
        const neu = await db.prepare("SELECT name FROM kit_namen WHERE schluessel = ?1 AND status = 'aktiv' ORDER BY vergeben DESC LIMIT 1").bind(x.schluessel).first();
        return { name: x.name, schluessel: x.schluessel, weiter: neu ? neu.name : null };
      });
      return r && r.ok === false ? null : r;
    },
    // Besetzen melden (Melde-Weg, Meldungsart „name“) → Meldungen-Inbox im Store, der Betreiber entscheidet
    async nameMelden({ name, art = "inhalt", text = "", von = null }) {
      return store("/api/v1/meldung", { method: "POST", body: { schluessel: "name:" + art + ":" + nameNormal(name), url: "", grund: "name", text: String(text).slice(0, 1000), von } });
    },

    // Grenzwerte je Produkt (Admin → Gratis oder bezahlt). rueckfall = Werte, wenn der Store schweigt
    async werte(rueckfall = {}) {
      if (werteCache && Date.now() - werteZeit < 300000) return { ...rueckfall, ...werteCache };
      try { const j = await store("/api/v1/produkt/werte"); werteCache = j.werte || {}; werteZeit = Date.now(); }
      catch (e) { console.error("kit werte", e.status, e.message); werteZeit = Date.now() - 240000; werteCache = werteCache || {}; }
      return { ...rueckfall, ...werteCache };
    },

    // „Meine Sachen“: Fehler blockieren nie das Tool
    async inhalt(se, { schluessel, titel, url, bearbeiten, oeffentlich = false }) {
      if (!se) return;
      try { await store(`/api/v1/konto/${encodeURIComponent(se.konto_id)}/inhalte`, { method: "PUT", body: { schluessel: String(schluessel), titel: String(titel || "").slice(0, 160), url, bearbeiten, oeffentlich } }); }
      catch (e) { console.error("kit inhalt", schluessel, e.status, e.message); }
    },
    async inhaltWeg(se, schluessel) {
      if (!se) return;
      try { await store(`/api/v1/konto/${encodeURIComponent(se.konto_id)}/inhalte?schluessel=${encodeURIComponent(schluessel)}`, { method: "DELETE" }); }
      catch (e) { console.error("kit inhalt weg", schluessel, e.status, e.message); }
    },

    // Ereignis: zählt Nutzung (Konto) + Analytics (anonym). se = null für Besucher
    async ereignis(se, name, { anzahl = 1 } = {}) {
      try { await store("/api/v1/ereignis", { method: "POST", body: { ereignis: String(name).slice(0, 40), konto_id: se ? se.konto_id : null, anzahl } }); }
      catch (e) { console.error("kit ereignis", name, e.status, e.message); }
    },

    // Besucher meldet einen Inhalt → Meldungen-Inbox im Store (Moderation zentral)
    // 597: se (Sitzung) oder konto_id des Melders mitgeben, wenn die Person angemeldet ist – der Store lässt sie die Meldung dann nicht selbst prüfen.
    async melden({ schluessel, url, grund = "sonstiges", text = "", von = null, se = null, konto_id = null }) {
      const melder = konto_id || (se && se.konto_id) || null;
      const body = { schluessel: String(schluessel), url, grund: String(grund).slice(0, 40), text: String(text).slice(0, 1000), von };
      if (melder) body.konto_id = String(melder);
      return store("/api/v1/meldung", { method: "POST", body });
    },

    // Auftrag 597: Darf dieses Betreiber-Konto gerade in diesen (fremden) Inhalt sehen? Fragt GET /api/v1/einsicht mit dem Tool-Schlüssel (serverseitig).
    // Ergebnis: { erlaubt, grund, art?, bis? } – nie eine Ausnahme. Alles außer einem klaren „darf: true“ des Stores ist „nicht erlaubt“
    // (Store weg, Zeitüberschreitung, falscher Schlüssel, unlesbare Antwort, keine Sitzung, kein Schlüssel).
    async einsicht(se, inhalt, grund = "") {
      const schluessel = String(inhalt && typeof inhalt === "object" ? (inhalt.schluessel ?? "") : (inhalt ?? ""));
      const nein_ = (g) => ({ erlaubt: false, grund: g });
      if (!se || !se.konto_id) return nein_("anmelden");
      if (!schluessel || schluessel.length > 120) return nein_("schluessel");
      let timer;
      try {
        const j = await Promise.race([
          store(`/api/v1/einsicht?konto=${encodeURIComponent(se.konto_id)}&schluessel=${encodeURIComponent(schluessel)}`),
          new Promise((_, rej) => { timer = setTimeout(() => rej(Object.assign(new Error("Zeitüberschreitung"), { status: 0 })), 5000); }),
        ]);
        if (j && j.darf === true) return { erlaubt: true, grund: String(j.grund || j.art || "einsicht"), art: j.art || null, bis: +j.bis || null };
        return nein_("keine_einsicht");
      } catch (e) {
        console.error("kit einsicht", schluessel, grund ? String(grund).slice(0, 80) : "", e && e.status, e && e.message);
        return nein_(e && e.status === 401 ? "tool_schluessel" : "store_nicht_erreichbar");
      } finally { clearTimeout(timer); }
    },

    // Moderation aus dem Store: welche Inhalte dieses Tools sind gesperrt?
    async gesperrteInhalte() {
      try { const j = await store("/api/v1/gesperrt"); return new Set(j.schluessel || []); }
      catch (e) { console.error("kit gesperrt", e.status, e.message); return new Set(); }
    },

    // Nachts: abgelaufene Sitzungen weg + gelöschte Konten im Tool löschen (DSGVO).
    // Kit v4 mit Register: kontoGeloescht(kontoId, { schluessel }) – NUR diese Schlüssel (Personen-Besitz) löschen, nie Org-Inhalte.
    // 918: Tools ohne eigenes Register bekommen { bleibt } (Set): Inhalte, die laut Store einer Organisation gehören – nie löschen.
    // Ist diese Auskunft nicht zu haben, wird in dieser Nacht gar nichts gelöscht (der Merker bleibt stehen, nächste Nacht erneut).
    async aufraeumen(kontoGeloescht) {
      await sp.aufraeumen();
      if (typeof kontoGeloescht !== "function") return 0;
      const seit = +(await sp.merker("geloescht_seit")) || 0;
      let n = 0;
      try {
        const j = await store(`/api/v1/geloeschte-konten?seit=${seit}`);
        const register = await k.besitzBereit();
        const bleibt = (j.konten || []).length ? await orgBesitz() : new Set();
        for (const x of j.konten || []) {
          if (register) {
            // Kit v4: nur Personen-Besitz löschen. Inhalte von Organisationen bleiben (Ersteller wird anonym).
            const eigen = ((await env.DB.prepare("SELECT schluessel FROM kit_inhalte WHERE besitzer_art = 'person' AND besitzer_id = ?1").bind(x.konto_id).all()).results || []).map(r => r.schluessel);
            await kontoGeloescht(x.konto_id, { schluessel: eigen, nurPersonenBesitz: true, bleibt });
            await env.DB.prepare("DELETE FROM kit_freigaben WHERE (an_art = 'konto' AND an_id = ?1) OR schluessel IN (SELECT schluessel FROM kit_inhalte WHERE besitzer_art = 'person' AND besitzer_id = ?1)").bind(x.konto_id).run();
            await env.DB.prepare("DELETE FROM kit_inhalte WHERE besitzer_art = 'person' AND besitzer_id = ?1").bind(x.konto_id).run();
            await env.DB.prepare("UPDATE kit_inhalte SET ersteller_id = NULL WHERE ersteller_id = ?1").bind(x.konto_id).run();
            await env.DB.prepare("UPDATE kit_inhalte SET geloescht_von = NULL WHERE geloescht_von = ?1").bind(x.konto_id).run();
          } else await kontoGeloescht(x.konto_id, { bleibt });
          await sp.kontoLoeschen(x.konto_id); n++;
        }
        if (j.bis) await sp.merken("geloescht_seit", j.bis);
      } catch (e) { console.error("kit geloeschte konten", e.status, e.message); }
      return n;
    },

    // Antworten mit Sicherheits-Headern versehen (z. B. für ASSETS)
    sicher(response, { html = false } = {}) {
      const h = new Headers(response.headers);
      for (const [a, b] of Object.entries(SICHERHEIT)) h.set(a, b);
      if (html) h.set("Cache-Control", "no-store");
      return new Response(response.body, { status: response.status, headers: h });
    },
  };
  return k;
}
