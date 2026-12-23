// Auftrag 918: Konto im Store gelöscht → private Inhalte weg, Inhalte einer Organisation bleiben. Nachtlauf wie live, D1 nachgebaut (node:sqlite).
import assert from "node:assert/strict";
import { test } from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/worker.js";

const TABELLEN = ["hefte"];
function umgebung(ereignisse) {
  const db = new DatabaseSync(":memory:"), dir = new URL("../migrations/", import.meta.url);
  for (const f of readdirSync(dir).filter(f => f.endsWith(".sql")).sort()) db.exec(readFileSync(new URL(f, dir), "utf8"));
  const st = (sql, a = []) => ({ bind: (...x) => st(sql, x), async all() { return { results: db.prepare(sql).all(...arg(sql, a)) }; }, async first() { return db.prepare(sql).get(...arg(sql, a)) ?? null; },
    async run() { return { success: true, meta: { changes: Number(db.prepare(sql).run(...arg(sql, a)).changes) } }; } });
  const arg = (sql, a) => (/\?\d/.test(sql) ? [Object.fromEntries(a.map((v, i) => [String(i + 1), v]).filter(([i]) => new RegExp(`\\?${i}(?!\\d)`).test(sql)))] : a);
  const dateien = new Set(), eimer = { async list({ prefix }) { return { objects: [...dateien].filter(k => k.startsWith(prefix)).map(key => ({ key })), truncated: false }; }, async delete(k) { for (const x of [].concat(k)) dateien.delete(x); }, async get() { return null; }, async put() {} };
  const jetzt = Math.floor(Date.now() / 1000), aufrufe = [];
  // Pflichtspalten ohne Vorgabe mit Platzhaltern füllen
  const zeile = (tab, werte) => {
    const sp = db.prepare(`PRAGMA table_info(${tab})`).all().filter(s => s.name in werte || (s.notnull && s.dflt_value === null) || /^(datum|geaendert|erstellt|ablauf)$/.test(s.name));
    const w = sp.map(s => werte[s.name] ?? (s.name === "datum" ? "2099-01-01" : /INT/i.test(s.type) ? jetzt + 9e6 : `${werte.id}-${s.name}`));
    db.prepare(`INSERT INTO ${tab} (${sp.map(s => s.name)}) VALUES (${sp.map(() => "?")})`).run(...w);
  };
  for (const tab of TABELLEN) for (const [id, konto] of [["privat", "weg"], ["orga", "weg"], ["zurueck", "weg"], ["fremd", "bleibt"]]) zeile(tab, { id: tab + "-" + id, konto_id: konto });
  const env = { DB: { prepare: s => st(s), async batch(l) { const r = []; for (const x of l) r.push(await x.run()); return r; } }, FOTOS: eimer, BILDER: eimer, STORE_SCHLUESSEL: "cst_x",
    STORE_FETCH: async (u) => {
      const p = new URL(u); aufrufe.push(p.pathname);
      const seit = +p.searchParams.get("seit") || 0;
      if (p.pathname === "/api/v1/geloeschte-konten") return Response.json(seit ? { konten: [], bis: seit } : { konten: [{ konto_id: "weg", geloescht: 7 }], bis: 7 });
      if (p.pathname === "/api/v1/uebertragungen") { if (!ereignisse) return Response.json({ fehler: "kaputt" }, { status: 500 }); const l = ereignisse.filter(e => e.id > seit).slice(0, 2); return Response.json({ ereignisse: l, bis: l.length ? l.at(-1).id : seit }); }
      return Response.json({});
    } };
  const ids = tab => db.prepare(`SELECT id FROM ${tab} ORDER BY id`).all().map(x => x.id);
  const nacht = async () => { const w = []; await worker.scheduled({ cron: "0 3 * * *", scheduledTime: Date.now() }, env, { waitUntil: p => w.push(p) }); await Promise.all(w); };
  return { db, env, ids, nacht, zeile, dateien, merker: () => db.prepare("SELECT wert FROM kit_merker WHERE schluessel = 'geloescht_seit'").get()?.wert, aufrufe };
}
const b = (id, schluessel, art) => ({ id, schluessel, was: "besitz", besitzer_art: art, besitzer_id: "x" });

test("918: Org-Inhalt bleibt nach Konto-Löschung, Privates und Zurückgegebenes geht", async () => {
  // zwei je Antwort → der Nachtlauf muss weiterblättern
  const u = umgebung(TABELLEN.flatMap((t, i) => [b(i * 3 + 1, t + "-zurueck", "organisation"), b(i * 3 + 2, t + "-orga", "organisation"), b(i * 3 + 3, t + "-zurueck", "person")]));
  await u.nacht();
  for (const t of TABELLEN) assert.deepEqual(u.ids(t), [t + "-fremd", t + "-orga"], t);
  assert.equal(+u.merker(), 7);
});

test("918: Auskunft des Stores fehlt → diese Nacht nichts löschen, nächste Nacht erneut", async () => {
  const u = umgebung(null);
  await u.nacht();
  for (const t of TABELLEN) assert.equal(u.ids(t).length, 4, t);
  assert.equal(u.merker(), undefined);
});
