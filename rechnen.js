// Rechenkern ohne Browser-Abhängigkeiten. Gerechnet wird in ganzen Tagen (Tag 0 = 1.1.1970).
// Eine Ablesung gilt für den Beginn ihres Tages: 10.3. bis 14.4. sind 35 Verbrauchstage.

export const TANK = { cm: 150, liter: 5000 };
const L_PRO_CM = TANK.liter / TANK.cm;
export const zuLiter = (cm) => cm * L_PRO_CM;
export const zuProzent = (cm) => cm / TANK.cm * 100;

export const ZAEHLER = {
  wasser: { bereich: "wasser", name: "Wasser", einheit: "m³" },
  bezug: { bereich: "strom", name: "Netzbezug", einheit: "kWh" },
  einspeisung: { bereich: "strom", name: "Einspeisung", einheit: "kWh" },
  solar: { bereich: "strom", name: "Solarertrag", einheit: "kWh", freiwillig: true },
};
export const BEREICHE = { oel: "Öl", wasser: "Wasser", strom: "Strom" };
export const zaehlerVon = (bereich) => Object.keys(ZAEHLER).filter((z) => ZAEHLER[z].bereich === bereich);

const EPS = 1e-6;
// Die Höhenanzeige ist ungenau, vor allem bei fast leerem Tank. Eine Lieferung setzt den Stand darum
// neu: Sie wird nie abgelehnt, nur weil Anzeige und Lieferschein nicht zusammenpassen.
const TOLERANZ_LIEFERUNG = Infinity;

// ---------- Datum ----------
export const tagVon = (iso) => Date.parse(`${iso}T00:00:00Z`) / 864e5;
export const isoVon = (tag) => new Date(tag * 864e5).toISOString().slice(0, 10);
const ausYMD = (j, m, t) => Date.UTC(j, m, t) / 864e5;
const teile = (tag) => { const d = new Date(tag * 864e5); return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()]; };
export const heuteIso = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const datumGueltig = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s)
  && Number.isFinite(tagVon(s)) && isoVon(tagVon(s)) === s;
export const datumText = (iso) => iso.split("-").reverse().join(".");

// ---------- Zahlen ----------
// Liest deutsche Eingaben. "1.234" ist mehrdeutig (Tausender oder Komma?), darum lieber nachfragen als raten.
export function leseZahl(text) {
  const s = String(text).trim().replace(/\s/g, "");
  if (s === "") return { leer: true };
  if (/^\d+(,\d+)?$/.test(s) || /^\d{1,3}(\.\d{3})+,\d+$/.test(s) || /^\d{1,3}(\.\d{3}){2,}$/.test(s)) {
    return { wert: Number(s.replace(/\./g, "").replace(",", ".")) };
  }
  if (/^\d{1,3}\.\d{3}$/.test(s)) {
    return { fehler: `„${s}“ ist nicht eindeutig. Schreib ${s.replace(".", "")} ohne Punkt oder ${s.replace(".", ",")} mit Komma.` };
  }
  if (/^\d+\.\d+$/.test(s)) return { wert: Number(s) };
  return { fehler: "Bitte nur eine Zahl eingeben, z. B. 375 oder 375,4." };
}

// ---------- Einträge ----------
const zahl = (v, max) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max;
const STAND_MAX = 1e8;

// Prüft einen Eintrag für sich allein und gibt nur bekannte Felder zurück (auch für den Import).
export function bereinige(e, heute) {
  const fehler = (text) => ({ fehler: text });
  if (!e || typeof e !== "object" || !Object.hasOwn(BEREICHE, e.bereich)) return fehler("Unbekannter Bereich.");
  if (!datumGueltig(e.datum)) return fehler("Bitte ein gültiges Datum wählen.");
  if (e.datum < "2000-01-01") return fehler("Das Datum liegt zu weit zurück.");
  if (e.datum > heute) return fehler("Das Datum liegt in der Zukunft.");
  const basis = { bereich: e.bereich, art: e.art, datum: e.datum };
  if (e.bereich === "oel") {
    if (e.art !== "ablesung" && e.art !== "lieferung") return fehler("Unbekannte Art.");
    if (!zahl(e.cm, TANK.cm)) return fehler(`Die Höhe muss zwischen 0 und ${TANK.cm} cm liegen.`);
    if (e.art === "ablesung") return { eintrag: { ...basis, cm: e.cm } };
    if (!zahl(e.liter, TANK.liter) || e.liter === 0) return fehler(`Die Liefermenge muss zwischen 0 und ${TANK.liter} Litern liegen.`);
    return { eintrag: { ...basis, cm: e.cm, liter: e.liter } };
  }
  if (e.art === "wechsel") {
    if (!zaehlerVon(e.bereich).includes(e.zaehler)) return fehler("Bitte wählen, welcher Zähler gewechselt wurde.");
    if (!zahl(e.alt, STAND_MAX) || !zahl(e.neu, STAND_MAX)) return fehler("Bitte Endstand und Anfangsstand eintragen.");
    return { eintrag: { ...basis, zaehler: e.zaehler, alt: e.alt, neu: e.neu } };
  }
  if (e.art !== "ablesung") return fehler("Unbekannte Art.");
  const werte = {};
  for (const z of zaehlerVon(e.bereich)) {
    const v = e.werte?.[z];
    if (v == null && ZAEHLER[z].freiwillig) continue;
    if (!zahl(v, STAND_MAX)) return fehler(`Bitte den Stand für ${ZAEHLER[z].name} eintragen.`);
    werte[z] = v;
  }
  return { eintrag: { ...basis, werte } };
}

// ---------- Reihen ----------
// Punkt: "vor" ist der Stand, bis zu dem gezählt wurde, "nach" der, ab dem weitergezählt wird.
// Beide unterscheiden sich nur bei Lieferung und Zählerwechsel.
function punkteRoh(eintraege, reihe) {
  const punkte = [];
  for (const e of eintraege) {
    const p = { tag: tagVon(e.datum), sonder: e.art !== "ablesung", tol: EPS };
    if (reihe === "oel") {
      if (e.bereich !== "oel") continue;
      p.nach = zuLiter(e.cm);
      // Vor der Lieferung: Stand danach minus Liefermenge. Passt das nicht zur letzten Ablesung, zählt 0 L Verbrauch.
      p.vor = p.sonder ? Math.max(0, p.nach - e.liter) : p.nach;
      if (p.sonder) p.tol = TOLERANZ_LIEFERUNG;
    } else if (p.sonder) {
      if (e.zaehler !== reihe) continue;
      p.vor = e.alt;
      p.nach = e.neu;
    } else {
      if (e.werte?.[reihe] == null) continue;
      p.vor = p.nach = e.werte[reihe];
    }
    punkte.push(p);
  }
  return punkte.sort((a, b) => a.tag - b.tag || a.sonder - b.sonder);
}

// Baut die aufsummierte Verbrauchskurve. "konflikte" sind Abschnitte mit negativem Verbrauch.
export function baueReihe(eintraege, reihe) {
  const richtung = reihe === "oel" ? -1 : 1; // der Öltank läuft rückwärts
  const diff = (p, q) => richtung * (q.vor - p.nach);
  const roh = punkteRoh(eintraege, reihe);
  const stuetzen = [], konflikte = [];
  let letzter = null, summe = 0;
  for (let i = 0; i < roh.length;) {
    let n = i;
    while (n < roh.length && roh[n].tag === roh[i].tag) n++;
    let tag = roh.slice(i, n);
    i = n;
    // Am selben Tag abgelesen und getankt/gewechselt: Reihenfolge nehmen, die aufgeht.
    const passt = (liste) => liste.every((p, k) => {
      const davor = k ? liste[k - 1] : letzter;
      return !davor || diff(davor, p) >= -p.tol;
    });
    if (tag.length === 2 && !passt(tag) && passt([tag[1], tag[0]])) tag = [tag[1], tag[0]];
    for (const p of tag) {
      if (letzter) {
        const d = diff(letzter, p);
        if (d < -p.tol) konflikte.push({ von: letzter.tag, bis: p.tag, vonStand: letzter.nach, bisStand: p.vor });
        summe += Math.max(0, d);
      }
      letzter = p;
    }
    stuetzen.push({ tag: tag[0].tag, summe });
  }
  return { ...kurve(stuetzen), konflikte, stand: letzter?.nach ?? null };
}

function kurve(stuetzen) {
  const erster = stuetzen[0]?.tag ?? null, letzter = stuetzen.at(-1)?.tag ?? null;
  const bei = (tag) => {
    if (tag <= erster) return stuetzen[0].summe;
    if (tag >= letzter) return stuetzen.at(-1).summe;
    const k = stuetzen.findIndex((s) => s.tag >= tag), a = stuetzen[k - 1], b = stuetzen[k];
    return a.summe + (b.summe - a.summe) * (tag - a.tag) / (b.tag - a.tag);
  };
  return { stuetzen, erster, letzter, bei, gesamt: stuetzen.length ? stuetzen.at(-1).summe - stuetzen[0].summe : 0 };
}

// Summe/Differenz mehrerer Reihen, nur an Tagen, an denen alle abgelesen wurden. Dazwischen wird
// gleichmäßig verteilt. So entstehen keine Scheinwerte, wenn der Solarertrag einmal fehlt.
function kombiniere(teile) {
  const summen = teile.map(([r]) => new Map(r.stuetzen.map((s) => [s.tag, s.summe])));
  return kurve(teile[0][0].stuetzen.filter((s) => summen.every((m) => m.has(s.tag)))
    .map(({ tag }) => ({ tag, summe: teile.reduce((x, [, f], i) => x + f * summen[i].get(tag), 0) })));
}

export function alleReihen(eintraege) {
  const r = { oel: baueReihe(eintraege, "oel") };
  for (const z of Object.keys(ZAEHLER)) r[z] = baueReihe(eintraege, z);
  // Solarertrag statt der ans Haus abgegebenen Energie: Sonst zählte aus dem Netz geladener Strom doppelt.
  r.eigenverbrauch = kombiniere([[r.solar, 1], [r.einspeisung, -1]]);
  r.hausverbrauch = kombiniere([[r.solar, 1], [r.einspeisung, -1], [r.bezug, 1]]);
  return r;
}

// ---------- Zeiträume ----------
const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const montag = (tag) => tag - ((tag + 3) % 7 + 7) % 7;
function kalenderwoche(mo) {
  const [jahr] = teile(mo + 3); // der Donnerstag bestimmt das Jahr
  return [Math.round((mo - montag(ausYMD(jahr, 0, 4))) / 7) + 1, jahr];
}

// seite 0 endet mit dem laufenden Zeitraum, 1 liegt 12 Zeiträume davor usw. Jahre kommen immer alle.
export function zeitraeume(modus, seite, heute, erster) {
  const [jahr, monat] = teile(heute), liste = [];
  if (modus === "jahr") {
    const start = erster == null ? jahr : Math.min(jahr, teile(erster)[0]);
    for (let j = start; j <= jahr; j++) liste.push({ von: ausYMD(j, 0, 1), bis: ausYMD(j + 1, 0, 1), kurz: String(j), lang: String(j) });
    return liste;
  }
  for (let i = 11; i >= 0; i--) {
    const k = i + seite * 12;
    if (modus === "woche") {
      const von = montag(heute) - k * 7, [kw, kwJahr] = kalenderwoche(von);
      liste.push({ von, bis: von + 7, kurz: String(kw), lang: `KW ${kw}/${kwJahr} (${datumText(isoVon(von))} bis ${datumText(isoVon(von + 6))})` });
    } else {
      const von = ausYMD(jahr, monat - k, 1), [j, m] = teile(von);
      liste.push({ von, bis: ausYMD(j, m + 1, 1), kurz: MONATE[m].slice(0, 3), lang: `${MONATE[m]} ${j}` });
    }
  }
  return liste;
}

// Verbrauch je Zeitraum. Angebrochene zählen zur Summe, aber nicht in den Durchschnitt.
export function auswerten(reihe, perioden) {
  const werte = perioden.map((p) => {
    if (reihe.erster == null) return { ...p, wert: null, voll: false };
    const von = Math.max(p.von, reihe.erster), bis = Math.min(p.bis, reihe.letzter);
    if (bis <= von) return { ...p, wert: null, voll: false };
    return { ...p, wert: reihe.bei(bis) - reihe.bei(von), voll: von === p.von && bis === p.bis };
  });
  const da = werte.filter((w) => w.wert != null), volle = da.filter((w) => w.voll);
  const summe = (l) => l.reduce((s, w) => s + w.wert, 0);
  return { werte, gesamt: da.length ? summe(da) : null, schnitt: volle.length ? summe(volle) / volle.length : null, volle: volle.length };
}

// Wann ist der Tank leer, wenn sich das letzte Jahr samt Jahreszeiten wiederholt?
export function oelReichweite(oel) {
  if (oel.erster == null || oel.letzter - oel.erster < 365) return { zuWenigDaten: true };
  const start = oel.letzter - 365, sockel = oel.bei(start), jahr = oel.bei(oel.letzter) - sockel;
  if (jahr < EPS) return { keinVerbrauch: true };
  const volleJahre = Math.floor(oel.stand / jahr), rest = oel.stand - volleJahre * jahr;
  let d = 0;
  while (d < 365 && oel.bei(start + d) - sockel < rest - EPS) d++;
  return { tag: oel.letzter + volleJahre * 365 + d };
}

// ---------- Prüfung gegen die übrigen Einträge ----------
const reihenVon = (e) => e.bereich === "oel" ? ["oel"] : e.art === "wechsel" ? [e.zaehler] : Object.keys(e.werte);

// Antwort: { fehler } | { frage: "getankt" | "wechsel" | "sicher", text, zaehler? } | {}
export function pruefe(andere, neu) {
  const doppelt = andere.find((e) => e.bereich === neu.bereich && e.datum === neu.datum && e.art === neu.art && e.zaehler === neu.zaehler);
  if (doppelt) return { fehler: `Für den ${datumText(neu.datum)} gibt es schon so einen Eintrag. Bearbeite ihn im Verlauf.` };
  // Nur ein grober Zahlendreher wird nachgefragt, kleine Abweichungen der Anzeige nie.
  if (neu.art === "lieferung" && zuLiter(neu.cm) < neu.liter - zuLiter(10)) {
    const l = (v) => Math.round(v).toLocaleString("de-DE");
    return { frage: "sicher", text: `Laut Anzeige sind nur ${l(zuLiter(neu.cm))} L im Tank, geliefert wurden ${l(neu.liter)} L. Stimmen beide Werte?` };
  }
  const alle = [...andere, neu], tag = tagVon(neu.datum);
  for (const r of reihenVon(neu)) {
    const reihe = baueReihe(alle, r);
    const k = reihe.konflikte.find((x) => x.von === tag || x.bis === tag) ?? reihe.konflikte[0];
    if (!k) continue;
    const spaeter = k.bis !== tag, wann = datumText(isoVon(spaeter ? k.bis : k.von));
    if (r === "oel") {
      if (neu.art === "lieferung") return { fehler: `Liefermenge und Stand passen nicht zum Eintrag vom ${wann}. Bitte beide Werte prüfen.` };
      if (spaeter) return { fehler: `Der Stand ist niedriger als am ${wann}, obwohl dazwischen keine Lieferung steht. Bitte Wert und Datum prüfen.` };
      return { frage: "getankt", text: `Der Stand ist höher als am ${wann}. Wurde getankt? Falls die Anzeige nur etwas schwankt, trag den alten Stand noch einmal ein.` };
    }
    const name = ZAEHLER[r].name;
    if (neu.art === "wechsel") return { fehler: `${name}: Der Zählerwechsel passt nicht zum Eintrag vom ${wann}. Bitte Stände und Datum prüfen.` };
    if (spaeter) return { fehler: `${name}: Der Stand ist höher als am ${wann}. Bitte Wert und Datum prüfen.` };
    return { frage: "wechsel", zaehler: r, text: `${name}: Der Stand ist kleiner als am ${wann}. Tippfehler oder Zähler gewechselt?` };
  }
  const auffaellig = reihenVon(neu).find((r) => {
    const vorher = baueReihe(andere, r), nachher = baueReihe(alle, r);
    if (vorher.erster == null || vorher.letzter - vorher.erster < 30 || vorher.gesamt <= 0 || tag <= vorher.letzter) return false;
    const proTag = (nachher.gesamt - vorher.gesamt) / (tag - vorher.letzter);
    return proTag > 10 * vorher.gesamt / (vorher.letzter - vorher.erster);
  });
  if (auffaellig) {
    return { frage: "sicher", text: `${ZAEHLER[auffaellig]?.name ?? "Öl"}: Das ist mehr als das Zehnfache des bisherigen Verbrauchs. Stimmt der Wert?` };
  }
  if (neu.bereich === "strom" && alleReihen(alle).eigenverbrauch.stuetzen.some((s, i, l) => i && s.summe < l[i - 1].summe - EPS)
    && !alleReihen(andere).eigenverbrauch.stuetzen.some((s, i, l) => i && s.summe < l[i - 1].summe - EPS)) {
    return { frage: "sicher", text: "Es wurde mehr eingespeist, als die Solaranlage laut Solarertrag erzeugt hat. Stimmen die Werte?" };
  }
  return {};
}

// Darf der Eintrag weg? Ein Zählerwechsel oder eine Lieferung kann für spätere Werte nötig sein.
export function loeschbar(eintraege, id) {
  const weg = eintraege.find((e) => e.id === id), rest = eintraege.filter((e) => e.id !== id);
  return reihenVon(weg).every((r) => baueReihe(rest, r).konflikte.length <= baueReihe(eintraege, r).konflikte.length);
}
