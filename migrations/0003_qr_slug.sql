-- 0003 · Auftrag 336: umleitbarer QR-Code je Gutschein im zentralen QR-Dienst (go.cleebration.com).
-- qr_slug = Code im QR-Dienst (Präfix gs-). NULL = noch keiner angelegt (QR zeigt dann die Tool-Adresse /g/<slug>). Rein additiv.
ALTER TABLE gutscheine ADD COLUMN qr_slug TEXT;
