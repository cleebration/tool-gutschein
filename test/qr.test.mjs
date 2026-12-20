// Auftrag 336: umleitbarer QR je gedrucktem Gutschein im qr-dienst (Binding QR). node:sqlite statt D1, ohne Internet.
// Aufruf: node test/qr.test.mjs
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker, { qrSichern, qrNotiz, qrAdresse } from "../src/worker.js";

let fehler = 0, ok = 0;
const pruefe = (name, bed, info = "") => { if (bed) ok++; else { fehler++; console.log("FEHLER:", name, info); } };
function d1(sqls) {
  const db = new DatabaseSync(":memory:");
  for (const s of sqls) db.exec(s);
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async col => { const r = db.prepare(sql).get(...args); return r === undefined ? null : col ? r[col] : { ...r }; },
    all: async () => ({ results: db.prepare(sql).all(...args).map(r => ({ ...r })) }),
    run: async () => { const r = db.prepare(sql).run(...args); return { meta: { changes: Number(r.changes) } }; },
  });
  return { db, prepare: sql => stmt(sql), batch: async l => { for (const s of l) await s.run(); } };
}
const mig = ["0001_start.sql", "0002_kit_sitzungen.sql", "0003_qr_slug.sql"].map(m => readFileSync(new URL("../migrations/" + m, import.meta.url), "utf8"));
// Ausschnitt aus qr-dienst/worker/schema.sql (bereich, code, ziel)
const QR_SCHEMA = `
CREATE TABLE bereich (id TEXT PRIMARY KEY, name TEXT NOT NULL, domain TEXT NOT NULL UNIQUE, fallback TEXT NOT NULL);
CREATE TABLE code (slug TEXT NOT NULL, bereich TEXT NOT NULL REFERENCES bereich(id), sammlung TEXT, art TEXT NOT NULL CHECK (art IN ('einzel','sammel')),
  titel TEXT NOT NULL, untertitel TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'entwurf' CHECK (status IN ('entwurf','aktiv','gedruckt','archiviert')),
  notiz TEXT NOT NULL DEFAULT '', PRIMARY KEY (bereich, slug));
CREATE TABLE ziel (id INTEGER PRIMARY KEY AUTOINCREMENT, bereich TEXT NOT NULL, slug TEXT NOT NULL, kategorie TEXT NOT NULL, titel TEXT NOT NULL,
  beschreibung TEXT NOT NULL DEFAULT '', url TEXT NOT NULL, extern TEXT NOT NULL DEFAULT '', gueltig_ab TEXT, gueltig_bis TEXT,
  reihenfolge INTEGER NOT NULL DEFAULT 0, aktiv INTEGER NOT NULL DEFAULT 1, FOREIGN KEY (bereich, slug) REFERENCES code(bereich, slug));
INSERT INTO bereich VALUES ('cleebration', 'cleebration', 'go.cleebration.com', 'https://cleebration.com/');
INSERT INTO code (slug, bereich, art, titel, status, notiz) VALUES ('shirt', 'cleebration', 'einzel', 'cleebration T-Shirt', 'gedruckt', 'Spreadshop');`;

const KONTO = "0a1b2c3d-1111-4222-8333-444455556666";
const DB = d1(mig);
DB.db.exec(`INSERT INTO hefte (id, konto_id, slug, titel, erstellt, geaendert) VALUES ('h1', '${KONTO}', 'heftslug', 'Weihnachten', 1, 1);
INSERT INTO gutscheine (id, heft_id, slug, titel, erstellt, geaendert) VALUES ('g1', 'h1', 'gutscheinA1', 'Frühstück ans Bett', 1, 1), ('g2', 'h1', 'gutscheinB2', 'Kinoabend mit einem sehr langen Titel, der weit über vierzig Zeichen hinausgeht', 1, 1);`);
const holeG = id => DB.db.prepare("SELECT * FROM gutscheine WHERE id = ?").get(id);

// 1) Anlegen: richtige Notiz, Ziel, Präfix, Slug gemerkt
const QR = d1([QR_SCHEMA]);
const env = { DB, QR };
const slug1 = await qrSichern(env, holeG("g1"), KONTO);
pruefe("Slug mit Präfix gs- und nur [a-z0-9-]", /^gs-[a-z0-9]{8}$/.test(slug1 || ""), slug1);
const c1 = QR.db.prepare("SELECT * FROM code WHERE slug = ?").get(slug1);
pruefe("Code: einzel, aktiv, Bereich cleebration", c1 && c1.art === "einzel" && c1.status === "aktiv" && c1.bereich === "cleebration" && c1.sammlung === null, JSON.stringify(c1));
pruefe("Notiz exakt nach Vertrag", c1.notiz === `gutschein: Frühstück ans Bett · Konto ${KONTO}`, c1.notiz);
const z1 = QR.db.prepare("SELECT * FROM ziel WHERE slug = ?").all(slug1);
pruefe("genau ein Ziel = Tool-Adresse /g/<slug>", z1.length === 1 && z1[0].url === "https://gutschein.cleebration.com/g/gutscheinA1" && z1[0].aktiv === 1, JSON.stringify(z1));
pruefe("Slug im Gutschein gemerkt", holeG("g1").qr_slug === slug1);
pruefe("QR-Adresse", qrAdresse(slug1) === `https://go.cleebration.com/${slug1}`);

// 2) zweiter Aufruf: nicht doppelt, gleicher Slug, Umleitung bleibt
QR.db.prepare("UPDATE ziel SET url = 'https://example.test/umgeleitet' WHERE slug = ?").run(slug1);
const slug1b = await qrSichern(env, holeG("g1"), KONTO);
pruefe("zweiter Aufruf: gleicher Slug", slug1b === slug1);
pruefe("zweiter Aufruf: kein zweiter Code / kein zweites Ziel", QR.db.prepare("SELECT COUNT(*) n FROM code WHERE notiz LIKE 'gutschein%'").get().n === 1 && QR.db.prepare("SELECT COUNT(*) n FROM ziel WHERE slug = ?").get(slug1).n === 1);
pruefe("Umleitung im Cockpit bleibt erhalten", QR.db.prepare("SELECT url FROM ziel WHERE slug = ?").get(slug1).url === "https://example.test/umgeleitet");

// 3) Titel ≤ 40 in der Notiz
const slug2 = await qrSichern(env, holeG("g2"), KONTO.toUpperCase());
const c2 = QR.db.prepare("SELECT notiz FROM code WHERE slug = ?").get(slug2);
pruefe("Notiz: Titel auf 40 gekürzt, Konto klein", c2.notiz === `gutschein: ${"Kinoabend mit einem sehr langen Titel, der".slice(0, 40)} · Konto ${KONTO}`, c2.notiz);
pruefe("qrNotiz Länge des Titelteils ≤ 40", qrNotiz("x".repeat(100), KONTO).split(" · ")[0].length <= "gutschein: ".length + 40);

// 4) fremder Code mit gleichem Slug wird nie angefasst → neuer Slug
QR.db.prepare("UPDATE code SET notiz = 'fremd', titel = 'Fremd' WHERE slug = ?").run(slug1);
const slug1c = await qrSichern(env, holeG("g1"), KONTO);
pruefe("fremder Slug: neuer Slug gewählt", slug1c && slug1c !== slug1 && /^gs-/.test(slug1c), slug1c);
const fremd = QR.db.prepare("SELECT titel, notiz FROM code WHERE slug = ?").get(slug1);
pruefe("fremder Code unverändert", fremd.titel === "Fremd" && fremd.notiz === "fremd");
pruefe("fremdes Ziel unverändert", QR.db.prepare("SELECT url FROM ziel WHERE slug = ?").get(slug1).url === "https://example.test/umgeleitet");
pruefe("Shirt-Code unverändert", QR.db.prepare("SELECT COUNT(*) n FROM code WHERE slug = 'shirt' AND notiz = 'Spreadshop' AND status = 'gedruckt'").get().n === 1);
pruefe("neuer Slug gemerkt", holeG("g1").qr_slug === slug1c);

// 5) alter Weg: ohne Binding, ohne Konto, ohne Bereich, bei Fehler
pruefe("ohne Binding → null", (await qrSichern({ DB }, holeG("g1"), KONTO)) === null);
pruefe("ohne Konto → null", (await qrSichern(env, holeG("g1"), null)) === null);
pruefe("Konto nicht uuid → null", (await qrSichern(env, holeG("g1"), "k_nate")) === null);
const nurLeer = d1([QR_SCHEMA.replace("'go.cleebration.com'", "'andere.example'")]);
pruefe("Bereich fehlt → null", (await qrSichern({ DB, QR: nurLeer }, holeG("g1"), KONTO)) === null);
const kaputt = { prepare() { throw new Error("D1 kaputt"); } };
pruefe("Fehler im QR-Dienst → null, kein Wurf", (await qrSichern({ DB, QR: kaputt }, holeG("g1"), KONTO)) === null);

// 6) über die Route: POST /api/hefte/<id>/qr (Besitzer:in angemeldet) – und ohne Binding bleibt es leer
const KONTEN = { u: { konto_id: KONTO, email: "u@example.test", name: "u", gesperrt: false, freischaltungen: { basis: true }, rollen: [], teams: [] } };
const storeFetch = async (url, opts) => {
  const u = new URL(url), b = opts.body ? JSON.parse(opts.body) : null;
  const antw = (j, st = 200) => new Response(JSON.stringify(j), { status: st, headers: { "Content-Type": "application/json" } });
  if (u.pathname === "/api/v1/anmeldung/einloesen") return antw({ ...KONTEN[b.code], werte: { offen_frei: 10, loeschen_monate: 12 } });
  if (u.pathname === "/api/v1/produkt/werte") return antw({ produkt: "gutschein", werte: { offen_frei: 10, loeschen_monate: 12 } });
  if (/\/sichtbar$/.test(u.pathname)) return antw({ team: [], teams: [] });
  return antw({ ok: true });
};
const O = "https://gutschein.cleebration.com";
const RDB = d1(mig), RQR = d1([QR_SCHEMA]);
const renv = { DB: RDB, QR: RQR, STORE_SCHLUESSEL: "test_schluessel_1234567890", STORE_FETCH: storeFetch, OFFEN_FREI: "10", LOESCHEN_MONATE: "12", ASSETS: { fetch: async () => new Response("a") } };
const a = await worker.fetch(new Request(O + "/anmelden?zurueck=/"), renv);
const st = a.headers.get("Set-Cookie").match(/cleeb_gutschein_state=([^;]+)/)[1];
const z = await worker.fetch(new Request(O + `/anmelden/zurueck?code=u&state=${decodeURIComponent(st).split("|")[0]}`, { headers: { Cookie: "cleeb_gutschein_state=" + st } }), renv);
const cookie = "cleeb_gutschein=" + [...z.headers.entries()].filter(([k]) => k === "set-cookie").map(([, v]) => v).join(",").match(/cleeb_gutschein=([^;]+)/)[1];
const post = async (pfad, body, e = renv) => { const r = await worker.fetch(new Request(O + pfad, { method: "POST", headers: { Cookie: cookie, Origin: O, "Content-Type": "application/json" }, body: JSON.stringify(body) }), e); return { status: r.status, j: await r.json() }; };
let r = await post("/api/hefte", { titel: "Test", gutscheine: [{ titel: "Massage" }, { titel: "Zurück", zurueckgezogen: true }] });
pruefe("Heft angelegt", r.status === 201, JSON.stringify(r.j));
const hid = r.j.heft.id, gs = r.j.gutscheine;
r = await post(`/api/hefte/${hid}/qr`, {});
pruefe("Route: QR-Adresse für den offenen Gutschein", r.status === 200 && Object.keys(r.j.qr).length === 1 && /^https:\/\/go\.cleebration\.com\/gs-[a-z0-9]{8}$/.test(r.j.qr[gs[0].slug] || ""), JSON.stringify(r.j));
const erster = r.j.qr[gs[0].slug];
r = await post(`/api/hefte/${hid}/qr`, {});
pruefe("Route zweimal: gleiche Adresse, nur ein Code", r.j.qr[gs[0].slug] === erster && RQR.db.prepare("SELECT COUNT(*) n FROM code WHERE notiz LIKE 'gutschein%'").get().n === 1, JSON.stringify(r.j));
pruefe("Notiz mit Konto des Besitzers", RQR.db.prepare("SELECT notiz FROM code WHERE notiz LIKE 'gutschein%'").get().notiz === `gutschein: Massage · Konto ${KONTO}`);
r = await post(`/api/hefte/${hid}/qr`, {}, { ...renv, QR: undefined });
pruefe("Route ohne Binding: leere Antwort (alter Weg)", r.status === 200 && Object.keys(r.j.qr).length === 0, JSON.stringify(r.j));
r = await post(`/api/hefte/nichtda1234/qr`, {});
pruefe("fremdes/unbekanntes Heft 404", r.status === 404);

console.log(`${ok} ok, ${fehler} Fehler`);
if (fehler) process.exit(1);
