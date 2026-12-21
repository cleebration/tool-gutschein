-- cleebration-kit v3 (Leitstand Auftrag 591) · nur additiv, einmal je Tool mit D1 NACH kit_sitzungen.sql einspielen:
-- Organisations-Plus der Sitzung (Liste aus dem Store: [{name, anzeigename, staffel, bis, test, frei}]).
-- Ohne diese Spalte läuft Kit v3 weiter wie v2 (Org-Plus wirkt dann nur nicht).
ALTER TABLE kit_sitzungen ADD COLUMN org_plus TEXT NOT NULL DEFAULT '[]';
