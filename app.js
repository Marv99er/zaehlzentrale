import * as R from "./rechnen.js";
import * as S from "./speicher.js";
import { balken, symbol } from "./diagramm.js";
import { tank } from "./tank.js";

const { daten } = S;
const main = document.querySelector("main"), status = document.querySelector("#status");
const ansicht = { modus: "monat", seite: 0 };
let vorgabe = null;      // Werte, die ein Formular ins nächste mitnimmt
let installieren = null; // Installationsangebot von Android
let backupHinweis = false, meldungTimer;
let spiegelLaeuft = true; // der Ölspiegel bewegt sich beim Start und nach neuen Ölständen, sonst nicht

// ---------- Helfer ----------
// Setzt Inhalte immer als Text ein, nie als HTML.
function el(name, attrs = {}, ...kinder) {
  const e = document.createElement(name);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, "");
    else if (v != null && v !== false) e.setAttribute(k, v);
  }
  e.append(...kinder.flat(3).filter((k) => k != null && k !== false && k !== ""));
  return e;
}
const fmt = (n, stellen = 1) => n.toLocaleString("de-DE", { maximumFractionDigits: stellen });
const menge = (v, einheit) => `${fmt(v, einheit === "m³" ? 2 : Math.abs(v) < 10 ? 1 : 0)}\u00a0${einheit}`;
const eingabe = (v) => v == null ? "" : String(v).replace(".", ",");
const tankText = (cm) => `${fmt(cm)} cm · ${fmt(R.zuLiter(cm), 0)} L · ${fmt(R.zuProzent(cm), 0)} %`;
const heute = () => R.tagVon(R.heuteIso());
const PRO = { woche: "Woche", monat: "Monat", jahr: "Jahr" };
const ART = { ablesung: "Ablesung", lieferung: "Lieferung", wechsel: "Zählerwechsel" };
const neuesteZuerst = (a, b) => b.datum.localeCompare(a.datum) || (a.art === "ablesung") - (b.art === "ablesung");

function melde(text) {
  clearTimeout(meldungTimer);
  status.textContent = text;
  status.hidden = false;
  meldungTimer = setTimeout(() => { status.hidden = true; }, 6000);
}
function versuche(fn) {
  try { fn(); return true; } catch (e) {
    console.error(e);
    melde("Speichern hat nicht geklappt. Vielleicht ist der Speicher des Geräts voll.");
    return false;
  }
}

// Welche Diagramme gehören zu welchem Bereich?
function reihenFuer(bereich, r) {
  if (bereich === "oel") return [{ titel: "Ölverbrauch", farbe: "oel", einheit: "L", reihe: r.oel }];
  if (bereich === "wasser") return [{ titel: "Wasserverbrauch", farbe: "wasser", einheit: "m³", reihe: r.wasser }];
  const liste = [{ titel: "Netzbezug", farbe: "bezug", einheit: "kWh", reihe: r.bezug }, { titel: "Einspeisung", farbe: "einspeisung", einheit: "kWh", reihe: r.einspeisung }];
  if (r.eigenverbrauch.stuetzen.length > 1) {
    liste.push({ titel: "Eigenverbrauch", zusatz: "(inkl. Speicherverluste)", farbe: "eigen", einheit: "kWh", reihe: r.eigenverbrauch },
      { titel: "Gesamtverbrauch im Haus", zusatz: "(inkl. Speicherverluste)", farbe: "haus", einheit: "kWh", reihe: r.hausverbrauch });
  }
  return liste;
}

// ---------- Bausteine ----------
function zeitwahl(r) {
  const ersterTag = Math.min(...Object.values(r).map((x) => x.erster ?? Infinity));
  const perioden = R.zeitraeume(ansicht.modus, ansicht.seite, heute(), Number.isFinite(ersterTag) ? ersterTag : null);
  const setze = (aenderung, fokus) => {
    Object.assign(ansicht, aenderung);
    zeichne(false);
    (main.querySelector(`#${fokus}:not(:disabled)`) ?? main.querySelector(".blaettern button:not(:disabled)"))?.focus();
  };
  const pfeil = (id, name, zeichen, aus, seite) =>
    el("button", { type: "button", id, "aria-label": name, disabled: aus, onclick: () => setze({ seite }, id) }, symbol(zeichen));
  return [perioden, el("div", { class: "zeitwahl" },
    el("div", { class: "umschalter", role: "group", "aria-label": "Zeitraum" }, Object.entries(PRO).map(([m, name]) =>
      el("button", { type: "button", id: `modus-${m}`, "aria-pressed": String(ansicht.modus === m), onclick: () => setze({ modus: m, seite: 0 }, `modus-${m}`) }, name))),
    el("div", { class: "blaettern" },
      ansicht.modus !== "jahr" && pfeil("seite-frueher", "Frühere Zeiträume", "links", !(ersterTag < perioden[0].von), ansicht.seite + 1),
      el("span", {}, spanne(perioden)),
      ansicht.modus !== "jahr" && pfeil("seite-spaeter", "Spätere Zeiträume", "rechts", ansicht.seite === 0, ansicht.seite - 1)))];
}
function spanne(p) {
  if (ansicht.modus === "jahr") return p.length > 1 ? `${p[0].kurz} bis ${p.at(-1).kurz}` : p[0].kurz;
  if (ansicht.modus === "monat") return [p[0], p.at(-1)].map((x) => `${x.kurz} ${x.lang.slice(-4)}`).join(" bis ");
  return `${R.datumText(R.isoVon(p[0].von))} bis ${R.datumText(R.isoVon(p.at(-1).bis - 1))}`;
}

function zahlen(a, einheit, reihe) {
  const zeile = (name, wert) => el("div", {}, el("dt", {}, name), el("dd", {}, wert));
  return el("dl", { class: "zahlen" },
    zeile("Gesamt im Ausschnitt", a.gesamt == null ? "–" : menge(a.gesamt, einheit)),
    zeile(`Ø pro ${PRO[ansicht.modus]}`, a.schnitt == null ? "–" : menge(a.schnitt, einheit)),
    reihe && zeile("Seit Beginn", menge(reihe.gesamt, einheit)));
}

const reihenTitel = (name, { titel, zusatz }) => el(name, {}, titel, zusatz && el("small", {}, ` ${zusatz}`));

function diagrammBlock(x, perioden) {
  const { titel, einheit, reihe } = x, kopf = reihenTitel("h2", x), rahmen = { class: `blatt reihe-${x.farbe}` };
  if (reihe.stuetzen.length < 2) {
    return el("section", rahmen, kopf, el("p", { class: "leise" }, "Ab der zweiten Ablesung siehst du hier den Verbrauch."));
  }
  const a = R.auswerten(reihe, perioden);
  if (a.gesamt == null) {
    return el("section", rahmen, kopf, zahlen(a, einheit, reihe), el("p", { class: "leise" }, "In diesem Ausschnitt gibt es keine Daten."));
  }
  const text = (w) => w.wert == null ? "keine Daten" : `${menge(w.wert, einheit)}${w.voll ? "" : " (unvollständig)"}`;
  const info = el("p", { class: "auswahl", role: "status" }, "Balken antippen für den genauen Wert.");
  return el("section", rahmen, kopf, zahlen(a, einheit, reihe),
    balken(a, { titel: `${titel} pro ${PRO[ansicht.modus]} in ${einheit}`, format: (v) => fmt(v, v < 10 ? 2 : 0),
      auswahl: (w) => { info.textContent = `${w.lang}: ${text(w)}`; } }),
    info,
    a.werte.some((w) => w.wert != null && !w.voll) && el("p", { class: "leise" }, "Helle Balken sind unvollständig und zählen nicht in den Durchschnitt."),
    el("details", {}, el("summary", {}, "Werte als Tabelle"),
      el("table", {},
        el("thead", {}, el("tr", {}, el("th", { scope: "col" }, PRO[ansicht.modus]), el("th", { scope: "col" }, "Menge"))),
        el("tbody", {}, a.werte.map((w) => el("tr", {}, el("th", { scope: "row" }, w.lang), el("td", {}, text(w))))))));
}

const staende = (e) => Object.entries(e.werte)
  .map(([z, v]) => `${e.bereich === "strom" ? `${R.ZAEHLER[z].name} ` : ""}${fmt(v, 3)} ${R.ZAEHLER[z].einheit}`).join(" · ");

const letzterEintrag = (bereich, ohneId) => daten.eintraege
  .filter((e) => e.bereich === bereich && e.id !== ohneId && (bereich === "oel" || e.art === "ablesung")).sort(neuesteZuerst)[0];

function letzterStand(bereich) {
  const e = letzterEintrag(bereich);
  return e && el("div", { class: "staende" }, el("p", { class: "leise" }, `Zählerstand vom ${R.datumText(e.datum)}`),
    el("dl", {}, Object.entries(e.werte).map(([z, v]) => el("div", {}, el("dt", {}, R.ZAEHLER[z].name), el("dd", {}, `${fmt(v, 3)} ${R.ZAEHLER[z].einheit}`)))));
}

function reichweite(oel) {
  if (!oel.stuetzen.length) return null;
  const w = R.oelReichweite(oel);
  return el("p", {}, w.zuWenigDaten ? "Reichweite: Schätzung ab zwölf Monaten Daten"
    : w.keinVerbrauch ? "Reichweite: kein Verbrauch im letzten Jahr"
      : `Reicht voraussichtlich bis etwa ${new Date(w.tag * 864e5).toLocaleDateString("de-DE", { month: "long", year: "numeric", timeZone: "UTC" })}`);
}

// ---------- Ansichten ----------
const SYMBOL = { oel: "tank", wasser: "tropfen", strom: "blitz" };

function oelTank(oel) {
  const staende = daten.eintraege.filter((e) => e.bereich === "oel").sort(neuesteZuerst);
  const t = tank(staende[0]?.cm, { von: spiegelLaeuft ? staende[1]?.cm ?? 0 : null });
  spiegelLaeuft = false;
  return [t.element, staende.length > 0 && el("div", { class: "tank-info" }, reichweite(oel), el("p", { class: "leise" }, `Stand vom ${R.datumText(staende[0].datum)}`))];
}

function kurzreihe(x, perioden) {
  const a = R.auswerten(x.reihe, perioden);
  return el("div", { class: `kurz reihe-${x.farbe}` }, reihenTitel("h3", x),
    el("div", { class: "kurz-werte" },
      el("p", { class: "schnittwert" }, a.schnitt == null ? "–" : menge(a.schnitt, x.einheit), el("span", {}, `Ø pro ${PRO[ansicht.modus]}`)),
      el("p", {}, a.gesamt == null ? "–" : menge(a.gesamt, x.einheit), el("span", {}, "Gesamt im Ausschnitt"))),
    a.gesamt == null ? el("p", { class: "leise" }, "Keine Daten in diesem Ausschnitt.") : balken(a, { titel: `${x.titel} pro ${PRO[ansicht.modus]}`, klein: true }));
}

function uebersicht() {
  const r = R.alleReihen(daten.eintraege), [perioden, wahl] = zeitwahl(r);
  return [
    el("header", {}, el("h1", {}, "Zählzentrale")),
    installieren && el("section", { class: "hinweis" }, el("p", {}, "Installiere die App, dann hast du sie auf dem Startbildschirm."),
      el("button", { type: "button", onclick: async () => { const i = installieren; installieren = null; await i.prompt(); zeichne(false); } }, "Installieren")),
    backupHinweis && el("section", { class: "hinweis", id: "backup-hinweis" },
      el("p", {}, "Dein letztes Backup ist über drei Monate her. Die Daten liegen nur auf diesem Handy."),
      el("div", { class: "knoepfe" }, el("button", { type: "button", onclick: backupMachen }, "Backup sichern"),
        el("button", { type: "button", class: "zweit", onclick: () => { backupHinweis = false; zeichne(false); } }, "Später"))),
    el("section", { class: "tank-bereich", "aria-label": "Öltank" }, oelTank(r.oel)),
    el("section", { class: "leiste", "aria-label": "Ablesung eintragen" }, el("h2", {}, "Ablesung eintragen"),
      Object.entries(R.BEREICHE).map(([b, name]) => el("a", { href: `#/neu/${b}/ablesung` }, symbol(SYMBOL[b]), name))),
    daten.eintraege.length ? el("div", { class: "blatt verlaufsblatt" }, wahl,
      Object.entries(R.BEREICHE).map(([b, name]) => {
        const reihen = reihenFuer(b, r).filter((x) => x.reihe.stuetzen.length > 1);
        return el("section", { class: "bereich" },
          el("h2", {}, el("a", { href: `#/bereich/${b}` }, symbol(SYMBOL[b]), name, symbol("rechts"))),
          b !== "oel" && letzterStand(b),
          reihen.length ? reihen.map((x) => kurzreihe(x, perioden))
            : el("p", { class: "leise" }, letzterEintrag(b) ? "Ab der zweiten Ablesung siehst du hier den Verbrauch." : "Noch keine Ablesung."));
      }))
      : el("p", { class: "start" }, "Lies deine Zähler ab und trag die Zahlen oben ein. Ab der zweiten Ablesung rechnet die App deinen Verbrauch aus."),
  ];
}

const zurueck = (ziel, text) => el("a", { class: "zurueck", href: ziel }, symbol("links"), text);

function beschreibe(e) {
  if (e.art === "lieferung") return `${fmt(e.liter)} L geliefert, danach ${tankText(e.cm)}`;
  if (e.bereich === "oel") return tankText(e.cm);
  if (e.art === "wechsel") return `${R.ZAEHLER[e.zaehler].name}: alt ${fmt(e.alt, 3)}, neu ${fmt(e.neu, 3)} ${R.ZAEHLER[e.zaehler].einheit}`;
  return staende(e);
}

function bereichAnsicht(b) {
  const r = R.alleReihen(daten.eintraege), [perioden, wahl] = zeitwahl(r);
  const eintraege = daten.eintraege.filter((e) => e.bereich === b).sort(neuesteZuerst);
  return [
    el("header", {}, el("h1", {}, R.BEREICHE[b])),
    b === "oel" ? el("section", { class: "tank-bereich", "aria-label": "Öltank" }, oelTank(r.oel)) : letzterStand(b),
    el("div", { class: "knoepfe" }, el("a", { class: "knopf", href: `#/neu/${b}/ablesung` }, "Ablesung eintragen"),
      b === "oel" ? el("a", { class: "knopf zweit", href: "#/neu/oel/lieferung" }, "Getankt")
        : el("a", { class: "knopf zweit", href: `#/neu/${b}/wechsel` }, "Zähler gewechselt")),
    wahl, reihenFuer(b, r).map((x) => diagrammBlock(x, perioden)),
    el("section", { class: "blatt" }, el("h2", {}, "Verlauf"),
      eintraege.length ? el("ul", { class: "verlauf" }, eintraege.map((e) => el("li", {}, el("a", { href: `#/bearbeiten/${e.id}` },
        el("strong", {}, R.datumText(e.datum)), e.art !== "ablesung" && ` ${ART[e.art]}`, el("br"), beschreibe(e)))))
        : el("p", { class: "leise" }, "Noch keine Einträge.")),
  ];
}

// ---------- Formular ----------
function feld(id, name, wert, { hilfe, einheit } = {}) {
  return el("div", { class: "feld" }, el("label", { for: id }, name, einheit && ` (${einheit})`),
    el("input", { id, inputmode: "decimal", autocomplete: "off", maxlength: 16, value: eingabe(wert), "aria-describedby": `${id}-hilfe` }),
    el("p", { class: "leise", id: `${id}-hilfe` }, hilfe));
}

// Felder je nach Bereich und Art. "lies" macht aus den Eingaben den passenden Teil des Eintrags.
function felderFuer(b, art, v, zuletzt) {
  if (b === "oel") {
    const getankt = art === "lieferung";
    return {
      felder: [getankt && feld("liter", "Gelieferte Menge laut Lieferschein", v.liter, { einheit: "Liter" }),
        feld("cm", getankt ? "Höhe nach dem Tanken" : "Höhe im Tank", v.cm,
          { einheit: "cm", hilfe: zuletzt && `Zuletzt ${fmt(zuletzt.cm)} cm am ${R.datumText(zuletzt.datum)}` }),
        el("div", { id: "tankvorschau" })],
      lies: (w) => ({ ...(getankt && { liter: w("liter") }), cm: w("cm") }),
    };
  }
  const zs = R.zaehlerVon(b);
  if (art === "wechsel") {
    const wahl = el("select", { id: "zaehler" }, zs.map((z) => el("option", { value: z, selected: v.zaehler === z }, R.ZAEHLER[z].name)));
    return {
      felder: [zs.length > 1 && el("div", { class: "feld" }, el("label", { for: "zaehler" }, "Welcher Zähler?"), wahl),
        feld("alt", "Endstand des alten Zählers", v.alt), feld("neu", "Anfangsstand des neuen Zählers", v.neu ?? 0)],
      lies: (w) => ({ zaehler: wahl.value, alt: w("alt"), neu: w("neu") }),
    };
  }
  return {
    felder: zs.map((z) => {
      const { name, einheit, freiwillig } = R.ZAEHLER[z], alt = zuletzt?.werte[z];
      return feld(z, b === "wasser" ? "Zählerstand" : freiwillig ? `${name} gesamt, freiwillig` : name, v.werte?.[z], { einheit,
        hilfe: [z === "solar" && "Gesamtwert aus der Anker-App.", alt != null && `Zuletzt ${fmt(alt, 3)} am ${R.datumText(zuletzt.datum)}`].filter(Boolean).join(" ") });
    }),
    lies: (w) => ({ werte: Object.fromEntries(zs.map((z) => [z, w(z, R.ZAEHLER[z].freiwillig)]).filter(([, x]) => x != null)) }),
  };
}

function formular(b, art, alt) {
  const v = alt ?? vorgabe ?? {}, danach = alt ? null : vorgabe?.danach, ziel = `#/bereich/${b}`;
  vorgabe = null;
  const { felder, lies } = felderFuer(b, art, v, letzterEintrag(b, alt?.id));
  const antwort = el("div", { id: "antwort", role: "alert" });
  const datum = el("input", { id: "datum", type: "date", min: "2000-01-01", max: R.heuteIso(), value: v.datum ?? R.heuteIso() });
  // Die Meldung steht beim falschen Feld, sonst über den Knöpfen, und wird immer ins Bild geholt.
  const zeige = (...inhalt) => {
    antwort.replaceChildren(...inhalt);
    const fehlerfeld = form.querySelector("[aria-invalid]")?.closest(".feld");
    if (fehlerfeld) fehlerfeld.after(antwort); else form.querySelector(":scope > .knoepfe").before(antwort);
    if (inhalt.length) antwort.scrollIntoView({ block: "center" });
  };

  function absenden(bestaetigt) {
    form.querySelectorAll("[aria-invalid]").forEach((i) => i.removeAttribute("aria-invalid"));
    zeige();
    let schlecht = null;
    const teil = lies((id, freiwillig) => {
      const feld = form.querySelector(`#${id}`), r = R.leseZahl(feld.value);
      if (r.wert == null && !(r.leer && freiwillig)) schlecht ??= { feld, text: r.fehler ?? "Bitte hier eine Zahl eintragen." };
      return r.wert;
    });
    if (schlecht) {
      schlecht.feld.setAttribute("aria-invalid", "true");
      schlecht.feld.focus();
      zeige(el("p", {}, schlecht.text));
      return;
    }
    const { eintrag, fehler } = R.bereinige({ bereich: b, art, datum: datum.value, ...teil }, R.heuteIso());
    if (fehler) return zeige(el("p", {}, fehler));
    const p = R.pruefe(daten.eintraege.filter((e) => e.id !== alt?.id), eintrag);
    if (p.fehler) return zeige(el("p", {}, p.fehler));
    if (p.frage && !(p.frage === "sicher" && bestaetigt)) return frage(p, eintrag);
    if (!versuche(() => S.speichereEintrag(eintrag, alt?.id))) return;
    navigator.storage?.persist?.().catch(() => {}); // bittet den Browser, die Daten nie von selbst zu löschen
    backupHinweis = S.backupFaellig();
    if (b === "oel") spiegelLaeuft = true;
    if (danach) {
      melde("Zählerwechsel gespeichert. Jetzt noch die Ablesung sichern.");
      vorgabe = danach;
      location.replace(`#/neu/${b}/ablesung`);
    } else {
      melde("Gespeichert.");
      location.replace(backupHinweis ? "#/" : ziel);
    }
  }

  function frage(p, eintrag) {
    const knopf = (text, onclick) => el("button", { type: "button", onclick }, text);
    const gehe = (hash, werte) => () => { vorgabe = werte; location.hash = hash; };
    zeige(el("p", {}, p.text), el("div", { class: "knoepfe" },
      p.frage === "sicher" && knopf("Stimmt, speichern", () => absenden(true)),
      p.frage === "getankt" && !alt && knopf("Ja, Lieferung eintragen", gehe("#/neu/oel/lieferung", { datum: eintrag.datum, cm: eintrag.cm })),
      // Die Ablesung wird gemerkt und nach dem Zählerwechsel wieder vorgelegt.
      p.frage === "wechsel" && !alt && knopf("Zähler gewechselt", gehe(`#/neu/${b}/wechsel`, { datum: eintrag.datum, zaehler: p.zaehler, danach: eintrag })),
      el("button", { type: "button", class: "zweit", onclick: () => { zeige(); form.querySelector("input[inputmode]").focus(); } }, "Wert korrigieren")));
  }

  const form = el("form", { class: alt ? null : "neu", novalidate: true, onsubmit: (ev) => { ev.preventDefault(); absenden(false); } },
    felder, el("div", { class: "feld" }, el("label", { for: "datum" }, { ablesung: "Abgelesen am", lieferung: "Tag der Lieferung", wechsel: "Tag des Wechsels" }[art]), datum),
    antwort,
    el("div", { class: "knoepfe" }, el("button", { type: "submit" }, "Speichern"), el("a", { class: "knopf zweit", href: ziel }, "Abbrechen")));
  if (b === "oel") {
    // Der Tank füllt sich beim Tippen mit. So fällt ein Zahlendreher sofort auf.
    const bild = tank(null, { klein: true });
    form.querySelector("#tankvorschau").append(bild.element);
    const rechne = () => {
      const cm = R.leseZahl(form.querySelector("#cm").value).wert;
      bild.setze(cm != null && cm <= R.TANK.cm ? cm : null);
    };
    form.addEventListener("input", rechne);
    rechne();
  }
  return [
    el("header", {}, zurueck(ziel, R.BEREICHE[b]), el("h1", {}, `${R.BEREICHE[b]}: ${ART[art]} ${alt ? "bearbeiten" : "eintragen"}`)),
    !alt && !danach && el("nav", { class: "umschalter", "aria-label": "Art des Eintrags" }, ["ablesung", b === "oel" ? "lieferung" : "wechsel"].map((a) =>
      el("a", { href: `#/neu/${b}/${a}`, "aria-current": a === art ? "page" : null }, ART[a]))),
    form, alt && el("button", { type: "button", class: "gefahr", onclick: () => loeschen(alt, ziel) }, "Eintrag löschen"),
  ];
}

function loeschen(e, ziel) {
  if (!R.loeschbar(daten.eintraege, e.id)) return melde(`Geht nicht: Ohne diesen Eintrag (${ART[e.art]}) passen die übrigen Stände nicht mehr zusammen.`);
  if (confirm(`Eintrag vom ${R.datumText(e.datum)} endgültig löschen?`) && versuche(() => S.loesche(e.id))) {
    melde("Gelöscht.");
    location.replace(ziel);
  }
}

// ---------- Mehr: Erinnerung und Backup ----------
function backupMachen() {
  if (!versuche(S.backup)) return;
  backupHinweis = false;
  zeichne(false);
  melde("Backup liegt in deinen Downloads. Kopier es am besten in Google Drive.");
}

async function einspielen(datei) {
  const f = datei.files[0];
  if (!f) return;
  try {
    if (f.size > 2e7) throw new Error("Die Datei ist zu groß.");
    const neu = S.leseBackup(await f.text());
    if (confirm(`Backup mit ${neu.eintraege.length} Einträgen einspielen? Es ersetzt deine jetzigen ${daten.eintraege.length} Einträge.`)
      && versuche(() => S.sichere(neu))) {
      zeichne(false);
      melde("Backup eingespielt.");
    }
  } catch (e) { melde(e.message); }
  datei.value = "";
}

function mehr() {
  const tag = el("select", { id: "tag" }, Array.from({ length: 28 }, (_, i) => el("option", { value: i + 1, selected: daten.erinnerung.tag === i + 1 }, `${i + 1}.`)));
  const zeit = el("input", { type: "time", id: "zeit", value: daten.erinnerung.zeit });
  const link = el("a", { class: "knopf", target: "_blank", rel: "noopener noreferrer", href: S.kalenderLink(daten.erinnerung.tag, daten.erinnerung.zeit) }, "In Google Kalender öffnen");
  for (const f of [tag, zeit]) {
    f.addEventListener("change", () => {
      if (!zeit.value) zeit.value = "18:00";
      const erinnerung = { tag: Number(tag.value), zeit: zeit.value.slice(0, 5) };
      if (versuche(() => S.sichere({ erinnerung }))) link.href = S.kalenderLink(erinnerung.tag, erinnerung.zeit);
    });
  }
  const leer = !daten.eintraege.length;
  return [
    el("header", {}, el("h1", {}, "Mehr")),
    el("section", { class: "blatt" }, el("h2", {}, "Monatliche Erinnerung"),
      el("p", {}, "Dein Kalender erinnert dich jeden Monat ans Ablesen. Wähl Tag und Uhrzeit und speichere den Termin dann in deinem Kalender. Wenn du am 1. abliest, sind die Monatswerte am genauesten."),
      el("div", { class: "feld" }, el("label", { for: "tag" }, "Tag im Monat"), tag),
      el("div", { class: "feld" }, el("label", { for: "zeit" }, "Uhrzeit"), zeit),
      el("div", { class: "knoepfe" }, link,
        el("button", { type: "button", class: "zweit", onclick: () => S.kalenderDatei(daten.erinnerung.tag, daten.erinnerung.zeit) }, "Als Kalenderdatei")),
      el("p", { class: "leise" }, "Willst du den Tag später ändern, lösch zuerst den alten Termin im Kalender.")),
    el("section", { class: "blatt" }, el("h2", {}, "Backup"),
      el("p", {}, "Alle Werte liegen nur auf diesem Handy. Leg das Backup deshalb woanders ab, z. B. in Google Drive."),
      el("p", { class: "leise" }, daten.backupAm ? `Letztes Backup: ${new Date(daten.backupAm).toLocaleDateString("de-DE")}` : "Noch kein Backup gesichert."),
      el("div", { class: "knoepfe" }, el("button", { type: "button", disabled: leer, onclick: backupMachen }, "Backup sichern"),
        el("button", { type: "button", class: "zweit", disabled: leer, onclick: S.csv }, "Für Excel (CSV)")),
      el("div", { class: "feld" }, el("label", { for: "datei" }, "Backup einspielen"),
        el("input", { type: "file", id: "datei", accept: ".json,application/json", onchange: (ev) => einspielen(ev.target) }))),
  ];
}

// ---------- Navigation ----------
// Die Leiste unten steht in jeder Ansicht. Formulare zählen zu ihrem Bereich.
function navLeiste() {
  const [, wo, a] = location.hash.split("/");
  const bearbeitet = wo === "bearbeiten" && daten.eintraege.find((x) => x.id === a);
  const aktiv = wo === "mehr" ? "mehr" : bearbeitet ? bearbeitet.bereich
    : (wo === "bereich" || wo === "neu") && Object.hasOwn(R.BEREICHE, a ?? "") ? a : "start";
  const ziele = [["start", "#/", "haus", "Übersicht"], ...Object.entries(R.BEREICHE).map(([b, name]) => [b, `#/bereich/${b}`, SYMBOL[b], name]),
    ["mehr", "#/mehr", "mehr", "Mehr"]];
  return el("nav", { class: "tabs", "aria-label": "Bildschirme" }, ziele.map(([id, href, bild, name]) =>
    el("a", { href, "aria-current": id === aktiv ? "page" : null }, symbol(bild), el("span", {}, name))));
}

function seite() {
  const [, wo, a, b] = location.hash.split("/");
  const bereich = Object.hasOwn(R.BEREICHE, a ?? "");
  if (wo === "bereich" && bereich) return bereichAnsicht(a);
  if (wo === "neu" && bereich && ["ablesung", a === "oel" ? "lieferung" : "wechsel"].includes(b)) return formular(a, b);
  if (wo === "bearbeiten") {
    const e = daten.eintraege.find((x) => x.id === a);
    if (e) return formular(e.bereich, e.art, e);
  }
  if (wo === "mehr") return mehr();
  return uebersicht();
}
function zeichne(neueSeite = true) {
  main.replaceChildren(...seite().flat(3).filter(Boolean), navLeiste());
  if (!neueSeite) return;
  scrollTo(0, 0);
  (main.querySelector("form.neu input") ?? main).focus({ preventScroll: true });
}
// Für Ereignisse von außen: nie ein Formular neu zeichnen, in dem gerade getippt wird.
const auffrischen = () => { if (!main.querySelector("form")) zeichne(false); };

addEventListener("hashchange", () => zeichne());
addEventListener("storage", (e) => { if (e.key === S.KEY) { S.lade(); auffrischen(); } });
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installieren = e; auffrischen(); });
addEventListener("appinstalled", () => { installieren = null; auffrischen(); });
// Bleibt die App über Nacht offen, stimmt "heute" beim Zurückkehren wieder.
let tagZuletzt = R.heuteIso();
document.addEventListener("visibilitychange", () => {
  if (document.hidden || tagZuletzt === R.heuteIso()) return;
  tagZuletzt = R.heuteIso();
  auffrischen();
});

const ladefehler = S.lade();
zeichne(false);
if (ladefehler) melde(ladefehler);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(console.error);
