// Hilfe für Tests: wertet die Sprach-Deklaration (const L = (() => …)(); bzw. const sprache = () => …;) einer Client-Datei mit gefälschtem Browser aus.
import { readFileSync } from "node:fs";
export function clientSprache(datei, { search = "", cookie = "", nav = "en-GB", lang = "" } = {}) {
  const z = readFileSync(new URL(datei, import.meta.url), "utf8").split("\n");
  const i = z.findIndex(x => /^\s*(export )?const (L|sprache) = /.test(x) && /URLSearchParams/.test(x));
  if (i < 0) throw new Error("Sprachzeile mit URLSearchParams nicht gefunden in " + datei);
  // Deklaration kann über mehrere Zeilen gehen: so lange Zeilen anhängen, bis der Ausdruck übersetzbar ist
  let ausdruck = null;
  for (let j = i; j < Math.min(z.length, i + 6) && ausdruck === null; j++) {
    const kandidat = z.slice(i, j + 1).join("\n").replace(/^\s*(export )?const (L|sprache) = /, "").replace(/;\s*$/, "");
    try { new Function("return " + kandidat); ausdruck = kandidat; } catch { /* weiter */ }
  }
  if (ausdruck === null) throw new Error("Sprach-Deklaration nicht auswertbar in " + datei);
  const wert = new Function("location", "document", "navigator", "return " + ausdruck)({ search }, { cookie, documentElement: { lang } }, { language: nav });
  return typeof wert === "function" ? wert() : wert;
}
