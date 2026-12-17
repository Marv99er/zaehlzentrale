// Der Öltank als Füllstandsanzeige. Beschriftung und Skala liegen doppelt übereinander, der Ölspiegel
// schneidet die obere Lage ab. So wechselt die Skala im Öl auf Weiß, die Zahlen bleiben schwarz.
import { TANK, zuLiter, zuProzent } from "./rechnen.js";

const text = (klasse, inhalt) => {
  const e = document.createElement("span");
  e.className = klasse;
  e.textContent = inhalt;
  return e;
};
const zahl = (v, stellen = 0) => v.toLocaleString("de-DE", { maximumFractionDigits: stellen });

function lage(klasse) {
  const e = document.createElement("div"), skala = document.createElement("div");
  e.className = `tank-lage ${klasse}`;
  skala.className = "tank-skala";
  for (let cm = 10; cm < TANK.cm; cm += 10) {
    const strich = text(cm % 50 ? "strich" : "strich lang", cm % 50 ? "" : String(cm));
    strich.style.setProperty("--hoehe", `${zuProzent(cm)}%`);
    skala.append(strich);
  }
  const gross = text("tank-liter", ""), klein = text("tank-cm", "");
  e.append(skala, gross, klein);
  return { e, gross, klein };
}

// von: Höhe der vorigen Ablesung, von der aus der Spiegel einmal auf den neuen Stand läuft.
export function tank(cm, { von, klein = false } = {}) {
  const huelle = document.createElement("div"), leer = lage("leer"), oel = lage("oel");
  huelle.className = `tank${klein ? " klein" : ""}${von != null && von !== cm ? " bewegt" : ""}`;
  huelle.setAttribute("role", "img");
  if (von != null) huelle.style.setProperty("--von", `${zuProzent(von)}%`);
  huelle.append(leer.e, oel.e);
  const setze = (neu) => {
    const da = neu != null;
    huelle.style.setProperty("--fuellung", `${da ? zuProzent(neu) : 0}%`);
    for (const l of [leer, oel]) {
      l.gross.textContent = da ? `${zahl(zuLiter(neu))} L` : "";
      l.klein.textContent = da ? `${zahl(neu, 1)} cm · ${zahl(zuProzent(neu))} % voll` : "Noch kein Stand";
    }
    huelle.setAttribute("aria-label", da ? `Öltank: ${l10n(neu)}` : "Öltank, noch kein Stand");
  };
  const l10n = (v) => `${zahl(zuLiter(v))} Liter, ${zahl(v, 1)} von ${TANK.cm} Zentimetern, ${zahl(zuProzent(v))} Prozent voll`;
  setze(cm);
  return { element: huelle, setze };
}
