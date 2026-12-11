// Organisationen für Gutschein – Muster QR 379/410 (Auftrag 425, Paket B, Tool „Gutschein").
// Ein Heft, das in einer Organisation liegt, sehen und verwalten die Mitglieder mit Tool-Recht (z. B. Einlösen am Stand);
// Beenden/Umbenennen bleibt bei der Inhaber:in. /sichtbar je Anfrage frisch, KEIN Cache (Chris 2026-12-11). Fehler blockieren nie.

const STORE = "https://store.cleebration.com";

async function store(env, pfad) {
  if (!env.STORE_SCHLUESSEL) { const e = new Error("STORE_SCHLUESSEL fehlt"); e.status = 0; throw e; }
  const r = await (env.STORE_FETCH || fetch)((env.STORE_URL || STORE) + pfad, {
    headers: { Authorization: "Bearer " + env.STORE_SCHLUESSEL, "Content-Type": "application/json" },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.fehler || "Store " + r.status); e.status = r.status; throw e; }
  return j;
}

export async function orgSichtbar(env, se) {
  const leer = { inhalte: {}, teams: [] };
  if (!se || !env.STORE_SCHLUESSEL) return leer;
  try {
    const j = await store(env, `/api/v1/konto/${encodeURIComponent(se.konto_id)}/sichtbar`);
    if (j.gesperrt) return leer;
    const anzeige = Object.fromEntries((j.teams || []).map(t => [t.name, t.anzeigename || t.anzeige || t.name]));
    const inhalte = {};
    for (const x of j.team || []) if (x && x.schluessel && x.team) inhalte[x.schluessel] = { name: x.team, anzeige: anzeige[x.team] || x.team, rolle: x.rolle || "mitglied" };
    const teams = (j.teams || []).filter(t => t.art === "organisation" || t.art === undefined)
      .map(t => ({ name: t.name, anzeige: t.anzeigename || t.anzeige || t.name, rolle: t.rolle }));
    return { inhalte, teams };
  } catch (e) { console.error("org sichtbar", e.status, e.message); return leer; }
}
