// Vysvětlivky: what the wording on the cards means (the same text as the last page of the book,
// sazba/vysvetlivky.md). Keep the two in step.

import { h, icon } from "./dom.js";

const TERMS = [
  ["(B3)", "políčko osoby: písmeno je sloupec, číslo řádek."],
  ["sousedí", "osoby ve vedlejších políčkách, i šikmo. Každá osoba má nejvýš 8 sousedů, sama sebe mezi ně nepočítá."],
  ["mj. X", "„mimo jiné X“: X je jedním z nich."],
  ["Společní sousedé X a Y", "osoby, které sousedí s X i s Y zároveň."],
  ["Nad / pod / vlevo od / vpravo od X", "celý zbytek sloupce (řádku) od X tím směrem, ne jen nejbližší políčko."],
  ["Mezi X a Y", "políčka ležící mezi nimi ve stejném řádku nebo sloupci, bez nich samotných."],
  ["Okraj mřížky", "všechna políčka na kraji. Rohy: čtyři rohová políčka."],
  ["Skupina …", "osoby se stejným označením pod jménem (rodinka, láska, …)."],
  ["Jména na T", "osoby, jejichž jméno začíná tím písmenem."],
  ["z toho / z nich", "kolik z právě jmenovaných osob splňuje i druhou část věty."],
  ["jeden úsek", "ty osoby stojí v řádku (sloupci) těsně za sebou, bez mezery, a aspoň jedna taková tam je. " +
    "U sousedů jedné osoby: spojují se stranou políčka, ne jen rohem (šikmo se nepočítá)."],
  ["sousedí s jiným …", "každý takový má aspoň jednoho souseda stejného druhu, a aspoň jeden takový tam je."],
  ["víc než každý jiný řádek", "žádný jiný řádek jich nemá stejně ani víc."],
  ["Jediný řádek se 2 …", "ostatní řádky mají jiný počet."],
  ["aspoň 2", "2 nebo víc."],
  ["lichý počet", "1, 3, 5, …"],
];

export function renderHelp(root) {
  root.replaceChildren(
    h("header", { class: "bar" },
      h("a", { class: "back", href: "#/", "aria-label": "Zpět" }, icon("back")),
      h("h1", {}, "Vysvětlivky")),
    h("main", { class: "help" }, helpBody()));
}

/** The explanations themselves (the screen above, and the panel over a game). */
export function helpBody() {
  return [
      h("section", { class: "panel" },
        h("dl", { class: "terms" }, TERMS.flatMap(([t, d]) => [h("dt", {}, t), h("dd", {}, d)]))),
      h("section", { class: "panel" },
        h("h2", {}, "Varianta B"),
        h("p", {}, "Všechny výpovědi jsou vidět hned od začátku, odhalují se jen verdikty.")),
      h("section", { class: "panel" },
        h("h2", {}, "Finále"),
        h("p", {}, "Výpovědi jsou česky, anglicky, španělsky a kódem. Kód je anglický text: každé písmeno je jeho pořadí " +
          "v anglické abecedě (A = 1, … Z = 26), písmena slova spojuje pomlčka, slova odděluje lomítko, čísla zůstávají " +
          "číslicemi se značkou # (#2 = 2) a políčko zůstává v závorce.")),
  ];
}
