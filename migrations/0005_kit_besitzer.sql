-- cleebration-kit v4 (Leitstand Auftrag 600) · nur additiv, einmal je Tool mit D1 NACH kit_sitzungen.sql (+ kit_sitzungen_org_plus.sql) einspielen.
-- Besitz-Register: Besitzer (Person|Organisation) an jedem Inhalt, Ersteller getrennt, Papierkorb (geloescht_am), Freigaben mit Stufe.
-- Die Inhalts-Tabellen des Tools bleiben unverändert; der Schlüssel verbindet (wie bei k.inhalt / „Meine Sachen“).
-- Ohne diese Migration läuft Kit v4 wie v3 (Register-Funktionen antworten { ok: false, fehler: "migration" }).

-- Konto-Art der Sitzung (person | partner | tool | persona) – nur Personen besitzen etwas, Tool-Konten bekommen keine Freigaben.
ALTER TABLE kit_sitzungen ADD COLUMN konto_art TEXT NOT NULL DEFAULT 'person';

CREATE TABLE IF NOT EXISTS kit_inhalte (
  schluessel     TEXT PRIMARY KEY,                -- wie im Tool / in k.inhalt
  besitzer_art   TEXT NOT NULL CHECK (besitzer_art IN ('person', 'organisation')),
  besitzer_id    TEXT NOT NULL,                   -- Konto-ID (person) oder Name der Organisation (teams.name)
  ersteller_id   TEXT,                            -- Konto-ID; NULL, wenn das Konto gelöscht wurde (Org-Inhalt bleibt)
  erstellt       INTEGER NOT NULL,
  geloescht_am   INTEGER,                         -- Papierkorb: gesetzt = gelöscht, nach 30 Tagen endgültig (k.pflege)
  geloescht_von  TEXT
);
CREATE INDEX IF NOT EXISTS kit_inhalte_besitzer ON kit_inhalte(besitzer_art, besitzer_id);
CREATE INDEX IF NOT EXISTS kit_inhalte_papierkorb ON kit_inhalte(geloescht_am);

CREATE TABLE IF NOT EXISTS kit_freigaben (
  id          TEXT PRIMARY KEY,
  schluessel  TEXT NOT NULL,                      -- kit_inhalte.schluessel
  an_art      TEXT NOT NULL CHECK (an_art IN ('konto', 'link')),
  an_id       TEXT NOT NULL,                      -- Konto-ID oder SHA-256 des Link-Schlüssels
  stufe       TEXT NOT NULL CHECK (stufe IN ('ansehen', 'kommentieren', 'bearbeiten', 'verwalten')),
  von         TEXT NOT NULL,                      -- Konto, das freigegeben hat
  erstellt    INTEGER NOT NULL,
  CHECK (an_art = 'konto' OR stufe = 'ansehen'),  -- Link-Freigabe gibt nie mehr als Ansehen
  UNIQUE (schluessel, an_art, an_id)
);
CREATE INDEX IF NOT EXISTS kit_freigaben_an ON kit_freigaben(an_art, an_id);
