// Aufruf im App-Ordner: node --test tests/rechnen.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../rechnen.js";

const nah = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} statt ${b}`);
let nr = 0;
const oel = (datum, cm, liter) => ({ id: `${nr++}`, bereich: "oel", art: liter ? "lieferung" : "ablesung", datum, cm, ...(liter && { liter }) });
const wasser = (datum, v) => ({ id: `${nr++}`, bereich: "wasser", art: "ablesung", datum, werte: { wasser: v } });
const strom = (datum, bezug, einspeisung, solar) => ({ id: `${nr++}`, bereich: "strom", art: "ablesung", datum, werte: { bezug, einspeisung, ...(solar != null && { solar }) } });
const wechsel = (datum, zaehler, alt, neu) => ({ id: `${nr++}`, bereich: R.ZAEHLER[zaehler].bereich, art: "wechsel", datum, zaehler, alt, neu });
const T = R.tagVon;
const monate = (reihe, heute) => R.auswerten(reihe, R.zeitraeume("monat", 0, T(heute), reihe.erster));

test("200 auf 375 in 35 Tagen wird gleichmäßig verteilt", () => {
  const r = R.baueReihe([wasser("2026-04-14", 375), wasser("2026-03-10", 200)], "wasser");
  nah(r.gesamt, 175);
  const a = monate(r, "2026-04-20");
  nah(a.werte.at(-2).wert, 22 * 5);
  nah(a.werte.at(-1).wert, 13 * 5);
  nah(a.gesamt, 175);
  assert.equal(a.schnitt, null);
});

test("Durchschnitt nur aus vollständigen Monaten", () => {
  const r = R.baueReihe([wasser("2026-01-01", 0), wasser("2026-02-01", 31), wasser("2026-03-01", 87), wasser("2026-03-11", 1087)], "wasser");
  const a = monate(r, "2026-03-11");
  assert.equal(a.volle, 2);
  nah(a.schnitt, 43.5);
  nah(a.gesamt, 1087);
});

test("Tank: Umrechnung und Rückwärtslauf", () => {
  nah(R.zuLiter(150), 5000);
  nah(R.zuLiter(84), 2800);
  nah(R.zuProzent(84), 56);
  nah(R.baueReihe([oel("2026-01-01", 84), oel("2026-02-01", 81)], "oel").gesamt, 100);
});

test("Lieferung: Stand davor wird zurückgerechnet", () => {
  // 60 -> 40 cm verbraucht, 3000 L geliefert, danach 130, dann auf 127
  const r = R.baueReihe([oel("2026-01-01", 60), oel("2026-02-01", 130, 3000), oel("2026-03-01", 127)], "oel");
  nah(r.gesamt, R.zuLiter(23));
  assert.equal(r.konflikte.length, 0);
});

test("Ablesung und Lieferung am selben Tag, vorher wie nachher", () => {
  for (const cm of [40, 130]) {
    const r = R.baueReihe([oel("2026-01-01", 60), oel("2026-02-01", cm), oel("2026-02-01", 130, 3000)], "oel");
    nah(r.gesamt, R.zuLiter(20));
    assert.equal(r.konflikte.length, 0);
  }
});

test("Lieferung setzt den Stand neu, auch wenn Anzeige und Lieferschein nicht passen", () => {
  const vorher = [oel("2026-01-01", 40)];
  assert.deepEqual(R.pruefe(vorher, oel("2026-01-02", 131, 3000)), {});
  assert.deepEqual(R.pruefe(vorher, oel("2026-01-02", 145, 3000)), {});
  // Fast leerer Tank, Anzeige zeigt nach 3000 L nur 85 cm (2833 L)
  assert.ok(R.bereinige(oel("2026-01-02", 85, 3000), "2026-12-31").eintrag);
  assert.deepEqual(R.pruefe([oel("2026-01-01", 2)], oel("2026-01-02", 85, 3000)), {});
  // Grober Zahlendreher: nur nachfragen, nie ablehnen
  assert.equal(R.pruefe([oel("2026-01-01", 2)], oel("2026-01-02", 50, 3000)).frage, "sicher");
  const r = R.baueReihe([oel("2026-01-01", 5), oel("2026-02-01", 145, 3000), oel("2026-03-01", 140)], "oel");
  assert.equal(r.konflikte.length, 0);
  nah(r.gesamt, R.zuLiter(5));
});

test("Höherer Ölstand fragt nach dem Tanken", () => {
  assert.equal(R.pruefe([oel("2026-01-01", 40)], oel("2026-02-01", 130)).frage, "getankt");
  assert.ok(R.pruefe([oel("2026-02-01", 130)], oel("2026-01-01", 40)).fehler);
});

test("Zählerwechsel läuft lückenlos weiter", () => {
  const e = [wasser("2026-01-01", 900), wechsel("2026-01-11", "wasser", 910, 0), wasser("2026-01-21", 5)];
  nah(R.baueReihe(e, "wasser").gesamt, 15);
  assert.equal(R.loeschbar(e, e[1].id), false);
  assert.equal(R.loeschbar(e, e[2].id), true);
});

test("Wechsel und neue Ablesung am selben Tag", () => {
  const e = [wasser("2026-01-01", 900), wechsel("2026-01-11", "wasser", 910, 0)];
  const neu = wasser("2026-01-11", 1);
  assert.deepEqual(R.pruefe(e, neu), {});
  nah(R.baueReihe([...e, neu], "wasser").gesamt, 11);
});

test("Kleinerer Zählerstand fragt nach Wechsel, doppelter Tag ist ein Fehler", () => {
  assert.equal(R.pruefe([wasser("2026-01-01", 900)], wasser("2026-02-01", 90)).frage, "wechsel");
  assert.ok(R.pruefe([wasser("2026-02-01", 900)], wasser("2026-01-01", 950)).fehler);
  assert.ok(R.pruefe([wasser("2026-01-01", 900)], wasser("2026-01-01", 901)).fehler);
});

test("Zehnfacher Verbrauch fragt nach", () => {
  const e = [wasser("2026-01-01", 100), wasser("2026-02-01", 110)];
  assert.equal(R.pruefe(e, wasser("2026-03-01", 1190)).frage, "sicher");
  assert.deepEqual(R.pruefe(e, wasser("2026-03-01", 119)), {});
});

test("Eigenverbrauch und Hausverbrauch", () => {
  const r = R.alleReihen([strom("2026-01-01", 1000, 500, 2000), strom("2026-02-01", 1100, 540, 2150)]);
  nah(r.eigenverbrauch.gesamt, 110);
  nah(r.hausverbrauch.gesamt, 210);
});

test("Fehlender Solarertrag: Rechnung läuft zwischen den Nachbarn weiter", () => {
  const r = R.alleReihen([strom("2026-01-01", 0, 0, 0), strom("2026-01-11", 10, 90), strom("2026-01-21", 20, 100, 200)]);
  nah(r.eigenverbrauch.gesamt, 100);
  nah(r.eigenverbrauch.bei(T("2026-01-11")), 50);
  assert.equal(R.alleReihen([strom("2026-01-01", 0, 0), strom("2026-01-11", 10, 90)]).hausverbrauch.erster, null);
});

test("Mehr eingespeist als erzeugt fragt nach", () => {
  assert.equal(R.pruefe([strom("2026-01-01", 0, 0, 0)], strom("2026-02-01", 10, 90, 50)).frage, "sicher");
});

test("Öl-Reichweite erst ab zwölf Monaten, mit Jahreszeiten", () => {
  assert.ok(R.oelReichweite(R.baueReihe([oel("2025-01-01", 100), oel("2025-12-31", 70)], "oel")).zuWenigDaten);
  // Im ersten Halbjahr 30 cm, im zweiten nichts: Rest von 45 cm = 1 Jahr + halbes Winterhalbjahr
  const r = R.baueReihe([oel("2025-01-01", 75), oel("2025-06-30", 45), oel("2026-01-01", 45)], "oel");
  assert.equal(R.isoVon(R.oelReichweite(r).tag), "2027-04-01");
});

test("Zeiträume: Woche ab Montag, Jahreswechsel, Blättern", () => {
  const w = R.zeitraeume("woche", 0, T("2027-01-02"), null);
  assert.equal(w.length, 12);
  assert.equal(R.isoVon(w.at(-1).von), "2026-12-28");
  assert.match(w.at(-1).lang, /^KW 53\/2026/);
  const m0 = R.zeitraeume("monat", 0, T("2026-12-17"), null), m1 = R.zeitraeume("monat", 1, T("2026-12-17"), null);
  assert.equal(m0[0].lang, "Januar 2026");
  assert.equal(m1.at(-1).bis, m0[0].von);
  assert.deepEqual(R.zeitraeume("jahr", 0, T("2026-12-17"), T("2024-05-01")).map((j) => j.kurz), ["2024", "2025", "2026"]);
});

test("Deutsche Zahlen", () => {
  assert.equal(R.leseZahl("375,4").wert, 375.4);
  assert.equal(R.leseZahl("1.234,5").wert, 1234.5);
  assert.equal(R.leseZahl("84.5").wert, 84.5);
  assert.equal(R.leseZahl("1.234.567").wert, 1234567);
  assert.ok(R.leseZahl("1.234").fehler);
  assert.ok(R.leseZahl("-5").fehler);
  assert.ok(R.leseZahl("12abc").fehler);
  assert.ok(R.leseZahl(" ").leer);
});

test("Einträge werden bereinigt und geprüft", () => {
  const h = "2026-12-17";
  assert.deepEqual(R.bereinige({ ...wasser("2026-01-01", 5), boese: 1 }, h).eintrag, { bereich: "wasser", art: "ablesung", datum: "2026-01-01", werte: { wasser: 5 } });
  for (const e of [wasser("2026-12-18", 5), wasser("2026-02-30", 5), wasser("2026-01-01", "5"), oel("2026-01-01", 151), strom("2026-01-01", 5), null, { bereich: "constructor" }]) {
    assert.ok(R.bereinige(e, h).fehler, JSON.stringify(e));
  }
});
