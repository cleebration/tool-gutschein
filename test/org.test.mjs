// Org-Tests (Auftrag 425, Paket B): Hefte in einer Organisation – Mitglieder sehen/verwalten, Beenden nur Inhaber, Rechte-Entzug sofort (kein Cache).
// Aufruf: node test/org.test.mjs   (echte SQLite, ohne Internet)
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker from "../src/worker.js";

let fehler = 0, ok = 0;
const pruefe = (name, bed, info = "") => { if (bed) ok++; else { fehler++; console.log("FEHLER:", name, info); } };

function d1() {
  const db = new DatabaseSync(":memory:");
  for (const f of ["0001_start.sql", "0002_kit_sitzungen.sql"]) db.exec(readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8"));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async col => { const r = db.prepare(sql).get(...args); return r === undefined ? null : col ? r[col] : { ...r }; },
    all: async () => ({ results: db.prepare(sql).all(...args).map(r => ({ ...r })) }),
    run: async () => { const r = db.prepare(sql).run(...args); return { meta: { changes: Number(r.changes) } }; },
  });
  return { prepare: sql => stmt(sql), batch: async l => { const out = []; db.exec("BEGIN"); try { for (const s of l) out.push(await s.run()); db.exec("COMMIT"); } catch (e) { db.exec("ROLLBACK"); throw e; } return out; }, _db: db };
}

const KONTEN = {
  nate: { konto_id: "k_nate", email: "chris@renateleeb.photos", name: "chrisnate", gesperrt: false, freischaltungen: { basis: true }, rollen: [], teams: [] },
  chris: { konto_id: "k_chris", email: "chris@cleebration.com", name: "chris", gesperrt: false, freischaltungen: { basis: true, plus: true }, rollen: [{ bereich: "alle", rolle: "inhaber" }], teams: [] },
};
let WERTE = { offen_frei: 3, loeschen_monate: 12 };
const inhalte = [];                 // jede meldeInhalt-Registrierung
let SICHTBAR = {};                   // konto_id -> { team:[...], teams:[...] }   (frei veränderbar = Entzug)
const storeFetch = async (url, opts) => {
  const u = new URL(url), b = opts.body ? JSON.parse(opts.body) : null;
  const antw = (j, st = 200) => new Response(JSON.stringify(j), { status: st, headers: { "Content-Type": "application/json" } });
  if (opts.headers.Authorization !== "Bearer test_schluessel_1234567890") return antw({ fehler: "x" }, 401);
  if (u.pathname === "/api/v1/anmeldung/einloesen") return antw({ ...KONTEN[b.code], werte: WERTE });
  if (u.pathname === "/api/v1/produkt/werte") return antw({ produkt: "gutschein", werte: WERTE });
  if (u.pathname === "/api/v1/ereignis") return antw({ ok: true });
  if (u.pathname === "/api/v1/meldung") return antw({ ok: true });
  if (u.pathname === "/api/v1/gesperrt") return antw({ schluessel: [] });
  if (u.pathname === "/api/v1/geloeschte-konten") return antw({ konten: [], bis: 0 });
  let m = u.pathname.match(/^\/api\/v1\/konto\/([^/]+)\/sichtbar$/);
  if (m) return antw({ eigen: [], team: [], teams: [], geteilt: [], ...(SICHTBAR[m[1]] || {}) });
  m = u.pathname.match(/^\/api\/v1\/konto\/([^/]+)\/(freischaltungen|inhalte)$/);
  if (m && m[2] === "freischaltungen") { const k = Object.values(KONTEN).find(x => x.konto_id === m[1]); return antw({ ...k, werte: WERTE }); }
  if (m) { inhalte.push([opts.method, m[1], b]); return antw({ ok: true }); }
  return antw({ fehler: "unbekannt" }, 404);
};

const env = { DB: d1(), STORE_SCHLUESSEL: "test_schluessel_1234567890", STORE_FETCH: storeFetch, OFFEN_FREI: "10", LOESCHEN_MONATE: "12",
  ASSETS: { fetch: async r => new Response("asset", { headers: { "Content-Type": "text/plain" } }) } };
const O = "https://gutschein.cleebration.com";
const cookies = {};
async function req(pfad, { method = "GET", body, wer } = {}) {
  const h = new Headers();
  if (wer && cookies[wer]) h.set("Cookie", cookies[wer]);
  if (method !== "GET") h.set("Origin", O);
  if (body !== undefined) h.set("Content-Type", "application/json");
  const r = await worker.fetch(new Request(O + pfad, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: "manual" }), env);
  const typ = r.headers.get("Content-Type") || "";
  return { status: r.status, j: typ.includes("json") ? await r.json() : null };
}
async function anmelden(wer) {
  const a = await worker.fetch(new Request(O + "/anmelden?zurueck=/"), env);
  const st = a.headers.get("Set-Cookie").match(/cleeb_gutschein_state=([^;]+)/)[1];
  const state = decodeURIComponent(st).split("|")[0];
  const z = await worker.fetch(new Request(O + `/anmelden/zurueck?code=${wer}&state=${state}`, { headers: { Cookie: "cleeb_gutschein_state=" + st } }), env);
  cookies[wer] = "cleeb_gutschein=" + [...z.headers.entries()].filter(([k]) => k === "set-cookie").map(([, v]) => v).join(",").match(/cleeb_gutschein=([^;]+)/)[1];
}

await anmelden("nate"); await anmelden("chris");

// chris legt ein Heft an
let r = await req("/api/hefte", { method: "POST", wer: "chris", body: { titel: "Firmen-Gutscheine", fuer: "Kunden", design: "weihnachten", gutscheine: [{ titel: "Kaffee", motiv: "kaffee" }] } });
pruefe("chris legt Heft an", r.status === 201, JSON.stringify(r.j).slice(0, 200));
const H = r.j.heft.id;
const regNachAnlage = inhalte.length;

// ohne Org: nate sieht das Heft nicht
r = await req("/api/hefte", { wer: "nate" });
pruefe("ohne Org nicht sichtbar", r.status === 200 && !r.j.hefte.some(x => x.id === H), JSON.stringify(r.j.hefte.map(x => x.id)));
r = await req("/api/hefte/" + H, { wer: "nate" });
pruefe("ohne Org kein Zugriff (404)", r.status === 404, r.status);

// Heft in Organisation „orga" legen, nate ist Mitglied
SICHTBAR["k_nate"] = { team: [{ schluessel: H, team: "orga", rolle: "mitglied" }], teams: [{ name: "orga", anzeigename: "Orga Linz", art: "organisation", rolle: "mitglied" }] };

r = await req("/api/hefte", { wer: "nate" });
const orgEintrag = (r.j.hefte || []).find(x => x.id === H);
pruefe("Org-Heft in Liste mit rolle org + von", !!orgEintrag && orgEintrag.rolle === "org" && orgEintrag.von === "Orga Linz", JSON.stringify(orgEintrag));

r = await req("/api/hefte/" + H, { wer: "nate" });
pruefe("Org-Mitglied darf Heft öffnen", r.status === 200, r.status);

// Mitglied darf Gutscheine verwalten (Stand): als eingelöst markieren
const gid = r.j.gutscheine[0].id;
r = await req("/api/hefte/" + H + "/gutscheine/" + gid + "/einloesen", { method: "POST", wer: "nate", body: {} });
pruefe("Org-Mitglied darf einlösen", r.status === 200, JSON.stringify(r.j).slice(0, 150));

// Mitglied ändert Titel: erlaubt, aber KEINE neue Store-Meldung (Umbenennen bleibt bei Inhaber)
const vorPut = inhalte.length;
r = await req("/api/hefte/" + H, { method: "PUT", wer: "nate", body: { titel: "Vom Mitglied" } });
pruefe("Org-PUT erlaubt, keine Remeldung", r.status === 200 && inhalte.length === vorPut, `status ${r.status}, reg +${inhalte.length - vorPut}`);

// Mitglied darf NICHT beenden
r = await req("/api/hefte/" + H, { method: "DELETE", wer: "nate" });
pruefe("Org-Mitglied beendet nicht (403)", r.status === 403, r.status);

// Rechte-Entzug wirkt sofort (kein Cache)
SICHTBAR["k_nate"] = {};
r = await req("/api/hefte/" + H, { wer: "nate" });
pruefe("nach Entzug sofort kein Zugriff (404)", r.status === 404, r.status);
r = await req("/api/hefte", { wer: "nate" });
pruefe("nach Entzug nicht mehr in Liste", r.status === 200 && !r.j.hefte.some(x => x.id === H), JSON.stringify(r.j.hefte.map(x => x.id)));

// Inhaber darf beenden
r = await req("/api/hefte/" + H, { method: "DELETE", wer: "chris" });
pruefe("Inhaber beendet (200)", r.status === 200, r.status);

pruefe("Heft wurde bei Anlage registriert", regNachAnlage >= 1, regNachAnlage);

console.log(`\n${ok} ok, ${fehler} Fehler`);
process.exit(fehler ? 1 : 0);
