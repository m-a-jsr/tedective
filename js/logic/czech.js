// Czech word forms per theme, count phrases and alphabetical order (port of gen/themes.py and gen/czech.py).
// State 1 is the "marked" state (criminal, greasy, lazy, hidden spider), state 0 the other one.

// ins1/ins: instrumental singular/plural ('sousedí s 1 mastným', 'se 2 mastnými'); every: 'každý'/'každé'.
const adj = (sg, pl, gen, acc, ins1, ins) =>
  ({ sg, pl, gen, acc, all: `všichni ${pl}`, none: `žádný ${sg}`, none1: "žádný", ins1, ins, every: "každý" });

export const THEMES = {
  zlocin: {
    key: "zlocin", title: "Zločinec, nebo nevinný?",
    marked: { sg: "zločinec", pl: "zločinci", gen: "zločinců", acc: "zločince", all: "všichni zločinci", none: "žádný zločinec", none1: "žádný",
              ins1: "zločincem", ins: "zločinci", every: "každý" },
    clear: adj("nevinný", "nevinní", "nevinných", "nevinné", "nevinným", "nevinnými"),
  },
  mastny: {
    key: "mastny", title: "Mastný, nebo čistý?",
    marked: adj("mastný", "mastní", "mastných", "mastné", "mastným", "mastnými"),
    clear: adj("čistý", "čistí", "čistých", "čisté", "čistým", "čistými"),
  },
  liny: {
    key: "liny", title: "Líný, nebo akční?",
    marked: adj("líný", "líní", "líných", "líné", "líným", "línými"),
    clear: adj("akční", "akční", "akčních", "akční", "akčním", "akčními"),
  },
  pavouk: {
    key: "pavouk", title: "Skrytý pavouk, nebo v duši kůzle?",
    marked: { sg: "skrytý pavouk", pl: "skrytí pavouci", gen: "skrytých pavouků", acc: "skryté pavouky",
              all: "všichni skrytí pavouci", none: "žádný skrytý pavouk", none1: "žádný",
              ins1: "skrytým pavoukem", ins: "skrytými pavouky", every: "každý" },
    clear: { sg: "kůzle", pl: "kůzlata", gen: "kůzlat", acc: "kůzlata", all: "všechna kůzlata", none: "žádné kůzle", none1: "žádné",
             ins1: "kůzletem", ins: "kůzlaty", every: "každé" },
  },
};

/** Forms of a Czech adjective in masculine singular (-ý hard, -í soft), or null if it is neither. */
export function adjForms(word) {
  const w = word.trim().toLowerCase();
  if (!/^[a-záčďéěíňóřšťúůýž]+[ýí]$/.test(w)) return null;
  if (w.endsWith("í")) return adj(w, w, `${w.slice(0, -1)}ích`, w, `${w}m`, `${w}mi`);
  const stem = w.slice(0, -1);
  const soft = [["chý", "ší"], ["cký", "čtí"], ["ský", "ští"], ["ký", "cí"], ["hý", "zí"], ["rý", "ří"], ["ý", "í"]];
  const [end, rep] = soft.find(([e]) => w.endsWith(e));
  return adj(w, w.slice(0, -end.length) + rep, `${stem}ých`, `${stem}é`, `${stem}ým`, `${stem}ými`);
}

/** '1 mastný' / '2 mastní' / '5 mastných' / 'žádný mastný' (nominative count, gen/themes.py nom). */
export function nom(w, k) {
  if (k === 0) return w.none;
  if (k === 1) return `1 ${w.sg}`;
  if (k >= 2 && k <= 4) return `${k} ${w.pl}`;
  return `${k} ${w.gen}`;
}

/** Preposition before a number read aloud: 'se' (dvěma, třemi, čtyřmi, šesti, sedmi), else 's'. */
export const sPrep = k => ([2, 3, 4, 6, 7].includes(k) ? "se" : "s");

/** 's 1 mastným' / 'se 2 mastnými' / 's žádným mastným' (gen/themes.py ins). */
export function ins(w, k) {
  if (k === 0) return `s žádným ${w.ins1}`;
  return `${sPrep(k)} ${k} ${k === 1 ? w.ins1 : w.ins}`;
}

/** A theme from two adjectives (the marked state first), or null if one of them is not usable. */
export function customTheme(marked, clear) {
  const m = adjForms(marked), c = adjForms(clear);
  if (!m || !c || m.sg === c.sg) return null;
  return { key: "vlastni", title: `${m.sg.charAt(0).toUpperCase()}${m.sg.slice(1)}, nebo ${c.sg}?`, marked: m, clear: c, custom: [m.sg, c.sg] };
}

/** Theme from its stored form: a key of THEMES or [marked, clear] adjectives. */
export const themeOf = t => (Array.isArray(t) ? customTheme(t[0], t[1]) : THEMES[t]);

export const words = (theme, state) => (state ? theme.marked : theme.clear);

/** 'je právě 1 mastný' / 'jsou právě 2 mastní' / 'je právě 5 mastných' / 'není žádný mastný'. */
export function countPhrase(w, k, atLeast = false) {
  const q = atLeast ? "alespoň" : "právě";
  if (k === 0 && !atLeast) return `není ${w.none}`;
  if (k === 1) return `je ${q} 1 ${w.sg}`;
  if (k >= 2 && k <= 4) return `jsou ${q} ${k} ${w.pl}`;
  return `je ${q} ${k} ${w.gen}`;
}

/** '(z toho) právě 1' / '(z toho) žádný'. */
export const shortCount = (w, k) => (k === 0 ? w.none1 : `právě ${k}`);

const ORDER = ["a", "b", "c", "č", "d", "e", "f", "g", "h", "ch", "i", "j", "k", "l", "m", "n", "o", "p", "q",
  "r", "ř", "s", "š", "t", "u", "v", "w", "x", "y", "z", "ž"];
const RANK = new Map(ORDER.map((ch, i) => [ch, i]));
const SECONDARY = { á: "a", ď: "d", é: "e", ě: "e", í: "i", ň: "n", ó: "o", ť: "t", ú: "u", ů: "u", ý: "y" };

/** Czech alphabetical key: CH after H, háček letters after their base, acute accents secondary. */
export function czechKey(name) {
  const s = name.toLowerCase(), primary = [];
  for (let i = 0; i < s.length;) {
    if (s.slice(i, i + 2) === "ch") { primary.push(RANK.get("ch")); i += 2; continue; }
    const ch = SECONDARY[s[i]] ?? s[i];
    primary.push(RANK.has(ch) ? RANK.get(ch) : 100 + ch.codePointAt(0));
    i += 1;
  }
  return { primary, s };
}

export function czechCompare(a, b) {
  const ka = czechKey(a), kb = czechKey(b);
  for (let i = 0; i < Math.min(ka.primary.length, kb.primary.length); i++)
    if (ka.primary[i] !== kb.primary[i]) return ka.primary[i] - kb.primary[i];
  if (ka.primary.length !== kb.primary.length) return ka.primary.length - kb.primary.length;
  return ka.s < kb.s ? -1 : ka.s > kb.s ? 1 : 0;
}

export const initial = name => (name.slice(0, 2).toLowerCase() === "ch" ? "Ch" : name.slice(0, 1).toUpperCase());

/** Names that contain " a " (a couple, e.g. "X a Y") are quoted inside sentences. */
export const shownName = name => (name.includes(" a ") ? `„${name}“` : name);
