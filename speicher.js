// Alle Daten liegen nur in diesem Browser. Der Schlüssel trägt den App-Namen, weil sich
// mehrere Apps dieselbe Adresse (github.io) und damit denselben Speicher teilen.
import { bereinige, heuteIso, ZAEHLER, BEREICHE, zuLiter } from "./rechnen.js";

export const KEY = "zaehlzentrale";
const FORMAT = 1, DREI_MONATE = 90 * 864e5;
export const daten = { eintraege: [], backupAm: null, neuSeitBackup: false, seit: null, erinnerung: { tag: 1, zeit: "18:00" } };

const id = () => crypto.randomUUID();
const zeitstempel = (s) => typeof s === "string" && Number.isFinite(Date.parse(s)) ? s : null;

function uebernehme(roh) {
  if (!roh || roh.app !== KEY || roh.format !== FORMAT || !Array.isArray(roh.eintraege) || roh.eintraege.length > 50000) {
    throw new Error("Das ist keine Backup-Datei der Zählzentrale.");
  }
  const eintraege = roh.eintraege.map((e, i) => {
    const r = bereinige(e, "2999-12-31"); // eine verstellte Uhr darf beim Laden nichts unlesbar machen
    if (r.fehler) throw new Error(`Eintrag ${i + 1} in der Datei ist beschädigt: ${r.fehler}`);
    return { id: id(), ...r.eintrag };
  });
  const t = roh.erinnerung?.tag, z = roh.erinnerung?.zeit;
  return {
    eintraege, backupAm: zeitstempel(roh.backupAm), neuSeitBackup: roh.neuSeitBackup === true, seit: zeitstempel(roh.seit),
    erinnerung: { tag: Number.isInteger(t) && t >= 1 && t <= 28 ? t : 1, zeit: /^([01]\d|2[0-3]):[0-5]\d$/.test(z) ? z : "18:00" },
  };
}

// Gibt eine Fehlermeldung zurück, wenn gespeicherte Daten nicht lesbar sind.
export function lade() {
  const text = localStorage.getItem(KEY);
  if (!text) {
    Object.assign(daten, { eintraege: [], backupAm: null, neuSeitBackup: false, seit: null });
    return null;
  }
  try {
    Object.assign(daten, uebernehme(JSON.parse(text)));
    return null;
  } catch {
    // Nie überschreiben, was vielleicht noch zu retten ist.
    localStorage.setItem(`${KEY}-defekt`, text);
    return "Die gespeicherten Daten sind beschädigt. Bitte unter „Mehr“ ein Backup einspielen.";
  }
}

const alsObjekt = (d) => ({ app: KEY, format: FORMAT, ...d, eintraege: d.eintraege.map(({ id: _, ...e }) => e) });

// Erst auf das Gerät schreiben, dann im Speicher ändern: Ein voller Speicher verliert so nichts.
export function sichere(aenderung) {
  const neu = { ...daten, ...aenderung };
  localStorage.setItem(KEY, JSON.stringify(alsObjekt(neu)));
  Object.assign(daten, neu);
}

export function speichereEintrag(eintrag, alteId) {
  const rest = daten.eintraege.filter((e) => e.id !== alteId);
  sichere({ eintraege: [...rest, { id: alteId ?? id(), ...eintrag }], neuSeitBackup: true, seit: daten.seit ?? new Date().toISOString() });
}
export const loesche = (weg) => sichere({ eintraege: daten.eintraege.filter((e) => e.id !== weg), neuSeitBackup: true });

export function backupFaellig() {
  const seit = daten.backupAm ?? daten.seit;
  return daten.neuSeitBackup && seit != null && Date.now() - Date.parse(seit) > DREI_MONATE;
}

function herunterladen(name, typ, inhalt) {
  const url = URL.createObjectURL(new Blob([inhalt], { type: typ }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function backup() {
  const stand = { backupAm: new Date().toISOString(), neuSeitBackup: false };
  herunterladen(`zaehlzentrale-backup-${heuteIso()}.json`, "application/json", JSON.stringify(alsObjekt({ ...daten, ...stand }), null, 1));
  sichere(stand);
}

export function leseBackup(text) {
  let roh;
  try { roh = JSON.parse(text); } catch { throw new Error("Die Datei ist keine lesbare Backup-Datei."); }
  return uebernehme(roh);
}

export function csvText(eintraege) {
  const z = (v) => v == null ? "" : String(Math.round(v * 1000) / 1000).replace(".", ",");
  const art = { ablesung: "Ablesung", lieferung: "Lieferung", wechsel: "Zählerwechsel" };
  const kopf = ["Datum", "Bereich", "Art", "Öl cm", "Öl Liter", "Geliefert Liter",
    ...Object.values(ZAEHLER).map((x) => `${x.name} ${x.einheit}`), "Gewechselter Zähler", "Endstand alt", "Anfangsstand neu"];
  const zeilen = [...eintraege].sort((a, b) => a.datum.localeCompare(b.datum)).map((e) => [e.datum, BEREICHE[e.bereich], art[e.art],
    z(e.cm), e.cm == null ? "" : z(zuLiter(e.cm)), z(e.liter), ...Object.keys(ZAEHLER).map((k) => z(e.werte?.[k])),
    e.zaehler ? ZAEHLER[e.zaehler].name : "", z(e.alt), z(e.neu)]);
  // BOM, damit Excel die Umlaute erkennt
  return `﻿${[kopf, ...zeilen].map((r) => r.join(";")).join("\r\n")}\r\n`;
}
export const csv = () => herunterladen(`zaehlzentrale-${heuteIso()}.csv`, "text/csv;charset=utf-8", csvText(daten.eintraege));

// ---------- Erinnerung ----------
export function naechsterTermin(tag, zeit, jetzt = new Date()) {
  const [h, m] = zeit.split(":").map(Number);
  let d = new Date(jetzt.getFullYear(), jetzt.getMonth(), tag, h, m);
  if (d <= jetzt) d = new Date(jetzt.getFullYear(), jetzt.getMonth() + 1, tag, h, m);
  const s = (x) => `${heuteIso(x).replace(/-/g, "")}T${String(x.getHours()).padStart(2, "0")}${String(x.getMinutes()).padStart(2, "0")}00`;
  return { start: s(d), ende: s(new Date(d.getTime() + 15 * 6e4)) };
}
const TITEL = "Zählerstände ablesen";

// Der Link enthält nur Titel und Uhrzeit, keine Zählerstände.
export function kalenderLink(tag, zeit) {
  const { start, ende } = naechsterTermin(tag, zeit);
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: "TEMPLATE", text: TITEL, dates: `${start}/${ende}`, ctz: "Europe/Berlin", recur: "RRULE:FREQ=MONTHLY" })}`;
}

export function kalenderDatei(tag, zeit) {
  const { start, ende } = naechsterTermin(tag, zeit);
  herunterladen("zaehlerstaende-ablesen.ics", "text/calendar;charset=utf-8", ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Zaehlzentrale//DE",
    "BEGIN:VEVENT", `UID:${id()}@zaehlzentrale`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, "")}`,
    `DTSTART:${start}`, `DTEND:${ende}`, "RRULE:FREQ=MONTHLY", `SUMMARY:${TITEL}`,
    "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:PT0M", `DESCRIPTION:${TITEL}`, "END:VALARM", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n"));
}
