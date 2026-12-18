// Balkendiagramm als SVG. Nur textContent und Attribute, nie innerHTML.
const NS = "http://www.w3.org/2000/svg";
const svg = (name, attrs = {}, text) => {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
};

const PFADE = {
  tank: "M4 8.5A1.5 1.5 0 0 1 5.5 7h13A1.5 1.5 0 0 1 20 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5zM7.5 7V4h4v3M4 13.5h16",
  tropfen: "M12 3c4 4.8 6.5 8 6.5 11.2a6.5 6.5 0 0 1-13 0C5.5 11 8 7.8 12 3z",
  blitz: "M13.5 2.5 5 13.5h6l-1 8 9-11.5h-6.5z",
  links: "m14.5 5-7 7 7 7",
  rechts: "m9.5 5 7 7-7 7",
  haus: "M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z",
  mehr: "M6.5 12a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM13.5 12a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0zM20.5 12a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z",
};
export function symbol(name) {
  const s = svg("svg", { viewBox: "0 0 24 24", class: `symbol symbol-${name}`, "aria-hidden": "true" });
  s.append(svg("path", { d: PFADE[name] }));
  return s;
}

function schritt(max) {
  const roh = max / 3, p = 10 ** Math.floor(Math.log10(roh));
  return [1, 2, 5, 10].find((f) => f * p >= roh) * p;
}

// auswahl(periode) wird beim Antippen, Überfahren oder Fokussieren eines Balkens gerufen.
export function balken({ werte, schnitt }, { titel, format, klein = false, auswahl }) {
  const B = 360, H = klein ? 64 : 210, links = klein ? 0 : 44, unten = klein ? 2 : 22, oben = klein ? 4 : 12, rechts = klein ? 0 : 4;
  const s = svg("svg", { viewBox: `0 0 ${B} ${H}`, class: klein ? "diagramm klein" : "diagramm", role: klein ? "img" : "group", "aria-label": titel });
  const groesster = Math.max(0, schnitt ?? 0, ...werte.map((w) => w.wert ?? 0));
  const st = groesster > 0 ? schritt(groesster) : 1, max = klein ? groesster || 1 : Math.ceil(groesster / st - 1e-9) * st || 1;
  const y = (v) => oben + (H - oben - unten) * (1 - v / max), feld = (B - links - rechts) / werte.length;
  if (klein) s.append(svg("line", { x1: 0, x2: B, y1: y(0), y2: y(0), class: "gitter" }));
  else {
    for (let i = 0; i * st <= max * 1.001; i++) {
      s.append(svg("line", { x1: links, x2: B - rechts, y1: y(i * st), y2: y(i * st), class: "gitter" }),
        svg("text", { x: links - 6, y: y(i * st) + 4, class: "achse rechts" }, format(i * st)));
    }
  }
  werte.forEach((w, i) => {
    const b = Math.min(24, feld - (klein ? 5 : 4)), x = links + i * feld + (feld - b) / 2, g = svg("g", { class: "periode" });
    if (w.wert != null) {
      const h = Math.max(w.wert > 0 ? 1 : 0, y(0) - y(Math.max(0, w.wert))), r = Math.min(5, h, b / 2);
      g.append(svg("path", { class: w.voll ? "balken" : "balken unvollstaendig",
        d: `M${x} ${y(0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${b - 2 * r}q${r} 0 ${r} ${r}v${h - r}z` }));
    }
    if (!klein) {
      g.append(svg("text", { x: x + b / 2, y: H - 6, class: "achse mitte" }, w.kurz),
        svg("rect", { x: links + i * feld, y: 0, width: feld, height: H, class: "treffer" }));
      g.setAttribute("tabindex", "0");
      g.setAttribute("role", "button");
      g.setAttribute("aria-label", `${w.lang}: ${w.wert == null ? "keine Daten" : format(w.wert)}${w.wert != null && !w.voll ? ", unvollständig" : ""}`);
      for (const art of ["pointerenter", "click", "focus"]) {
        g.addEventListener(art, () => {
          s.querySelectorAll(".gewaehlt").forEach((a) => a.classList.remove("gewaehlt"));
          g.classList.add("gewaehlt");
          auswahl(w);
        });
      }
    }
    s.append(g);
  });
  if (schnitt != null) {
    s.append(svg("line", { x1: links, x2: B - rechts, y1: y(schnitt), y2: y(schnitt), class: "schnitt" }));
    if (!klein) s.append(svg("text", { x: B - rechts, y: y(schnitt) - 4, class: "achse rechts schnitt-text" }, `Ø ${format(schnitt)}`));
  }
  return s;
}
