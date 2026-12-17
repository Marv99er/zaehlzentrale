// Aufruf im App-Ordner: node --test tests/*.mjs
import test from "node:test";
import assert from "node:assert/strict";

const lager = new Map();
globalThis.localStorage = { getItem: (k) => lager.get(k) ?? null, setItem: (k, v) => lager.set(k, v) };
const S = await import("../speicher.js");

const eintraege = [
  { bereich: "oel", art: "lieferung", datum: "2026-02-01", cm: 130, liter: 3000 },
  { bereich: "strom", art: "ablesung", datum: "2026-01-01", werte: { bezug: 1.5, einspeisung: 2 } },
  { bereich: "wasser", art: "wechsel", datum: "2026-03-01", zaehler: "wasser", alt: 9, neu: 0 },
];
const ohneId = (l) => l.map(({ id, ...e }) => e);

test("Speichern und wieder laden", () => {
  eintraege.forEach((e) => S.speichereEintrag(e));
  S.daten.eintraege = [];
  assert.equal(S.lade(), null);
  assert.deepEqual(ohneId(S.daten.eintraege), eintraege);
  assert.deepEqual(ohneId(S.leseBackup(lager.get(S.KEY)).eintraege), eintraege);
});

test("Voller Speicher verändert nichts", () => {
  const echt = localStorage.setItem;
  localStorage.setItem = () => { throw new Error("voll"); };
  assert.throws(() => S.speichereEintrag(eintraege[0]));
  localStorage.setItem = echt;
  assert.equal(S.daten.eintraege.length, 3);
});

test("Fremde oder beschädigte Dateien werden abgelehnt", () => {
  for (const t of ["", "null", "[]", "{}", '{"app":"zaehlzentrale","format":1,"eintraege":[{"bereich":"oel"}]}']) assert.throws(() => S.leseBackup(t), Error, t);
});

test("Beschädigter Speicher wird aufgehoben", () => {
  const gut = lager.get(S.KEY);
  lager.set(S.KEY, "kaputt");
  assert.match(S.lade(), /beschädigt/);
  assert.equal(lager.get(`${S.KEY}-defekt`), "kaputt");
  lager.set(S.KEY, gut);
});

test("Backup-Hinweis erst nach drei Monaten und nur bei neuen Einträgen", () => {
  const alt = new Date(Date.now() - 91 * 864e5).toISOString(), frisch = new Date().toISOString();
  const pruefe = (w, soll) => { Object.assign(S.daten, w); assert.equal(S.backupFaellig(), soll); };
  pruefe({ seit: alt, backupAm: null, neuSeitBackup: true }, true);
  pruefe({ backupAm: frisch }, false);
  pruefe({ backupAm: alt }, true);
  pruefe({ neuSeitBackup: false }, false);
});

test("CSV mit Komma, Semikolon und BOM", () => {
  const zeilen = S.csvText(eintraege).split("\r\n");
  assert.ok(zeilen[0].startsWith("﻿Datum;"));
  assert.ok(zeilen[1].startsWith("2026-01-01;Strom;Ablesung;;;;;1,5;2;"));
  assert.ok(zeilen.slice(0, 4).every((z) => z.split(";").length === 13));
});

test("Nächster Erinnerungstermin, auch über den Jahreswechsel", () => {
  assert.equal(S.naechsterTermin(1, "18:00", new Date(2026, 11, 17, 9)).start, "20270101T180000");
  assert.equal(S.naechsterTermin(17, "18:00", new Date(2026, 11, 17, 9)).start, "20261217T180000");
  assert.match(S.kalenderLink(1, "18:00"), /recur=RRULE%3AFREQ%3DMONTHLY/);
});
