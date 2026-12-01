// Character bank (plan 3.6): all characters with photo, group and quotes, and the general quotes.
// Viewing is always open; own photos (upload, choose) unlock together with the generator (level 17).

import * as photos from "../data/photos.js";
import { czechCompare } from "../logic/czech.js";
import { avatar, fill, h, icon, toast } from "./dom.js";
import { GENERATOR_LEVEL } from "../game/progression.js";
import { generatorUnlocked } from "./generator.js";

const QUOTE_CATS = { filip: "Od autora", zajimavosti: "Zajímavosti", hiragana: "Hiragana", "anglictina-c2": "Angličtina C2" };

/** The character's visible rules (hidden rules of the book are not in the app's data at all). */
function rules(c) {
  return c.alwaysQuote ? ["Když má na kartě hlášku, je vždy jeho vlastní."] : [];
}

/** Own photos of one character: the default one, own uploads (tap = show it), upload a new one. */
async function photoEditor(c, app, onChange) {
  const box = h("div", { class: "photo-edit" });
  const draw = async () => {
    const r = await photos.record(c.name);
    const thumb = (id, src, label, removable) => h("div", { class: `thumb${(r.chosen ?? null) === id ? " on" : ""}` },
      h("button", { type: "button", class: "pick", "aria-label": `Ukázat ${label}`, onclick: async () => {
        await photos.choose(c.name, id); await app.loadPhotos(); onChange(); } },
      src ? h("img", { src, alt: "" }) : h("span", { class: "wait" }, id ? "stahuje se…" : "bez fotky")),
      h("small", {}, label),
      removable ? h("button", { type: "button", class: "small", onclick: async () => {
        await photos.remove(c.name, id); await app.loadPhotos(); onChange(); } }, "Odebrat") : null);
    const pics = await Promise.all(r.uploads.map(id => photos.picture(id)));
    const input = h("input", { type: "file", accept: "image/*", hidden: true, onchange: async e => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        await photos.add(c.name, await photos.prepare(f));
        await app.loadPhotos();
        toast("Fotka nahrána, ukáže se na všech zařízeních.");
        onChange();
      } catch { toast("Tenhle obrázek se nepodařilo načíst."); }
    } });
    fill(box,
      h("div", { class: "thumbs" },
        thumb(null, app.content.photos.get(c.name), "výchozí", false),
        r.uploads.map((id, j) => thumb(id, pics[j], `vlastní ${j + 1}`, true))),
      h("button", { type: "button", onclick: () => input.click() }, icon("plus", 16), "Nahrát fotku"), input);
  };
  await draw();
  return box;
}

export function renderCast(root, app) {
  const { cast, quotes } = app.content;
  const lock = generatorUnlocked(app);
  const editable = lock.open;
  if (!lock.open) {
    // the whole bank stays closed until then: characters and quotes are discovered through play (Sbírka)
    root.replaceChildren(
      h("header", { class: "bar" },
        h("a", { class: "back", href: "#/", "aria-label": "Zpět" }, icon("back")),
        h("h1", {}, "Postavy a hlášky")),
      h("main", { class: "cast" }, h("section", { class: "panel locked-panel" },
        icon("lock", 28), h("h2", {}, "Zatím zamčeno"),
        h("p", {}, `Postavy a hlášky se odemknou spolu s tvorbou vlastních hádanek a fotek: na levelu ${GENERATOR_LEVEL}, ` +
          "nebo po vyřešení všech hádanek z knihy – podle toho, co přijde dřív. Do té doby je objevuješ ve hře, najdeš je ve Sbírce."),
        h("p", { class: "note" }, `Level ${app.level.level}/${GENERATOR_LEVEL} · vyřešeno ${lock.solved}/${lock.total}.`))));
    return;
  }
  let tab = "postavy", query = "", filter = "";
  let editing = null;   // name of the character whose photos are open
  const list = h("div", { class: "cast-list" });
  const search = h("input", { type: "search", placeholder: "Hledat", "aria-label": "Hledat" });
  const select = h("select", { "aria-label": "Filtr" });
  const tabs = h("div", { class: "tabs", role: "tablist" });
  const plain = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

  const drawTabs = () => fill(tabs, [["postavy", `Postavy (${cast.length})`], ["hlasky", `Obecné hlášky (${quotes.length})`]].map(([k, label]) =>
    h("button", { role: "tab", class: k === tab ? "on" : "", "aria-selected": String(k === tab),
      onclick: () => { tab = k; filter = ""; drawFilter(); drawTabs(); draw(); } }, label)));

  const drawFilter = () => {
    const opts = tab === "postavy"
      ? [...new Set(cast.map(c => c.group))].sort(czechCompare).map(g => [g, g])
      : Object.entries(QUOTE_CATS).filter(([k]) => quotes.some(q => q.category === k));
    fill(select, h("option", { value: "" }, tab === "postavy" ? "Všechny skupiny" : "Všechny druhy"),
      opts.map(([v, label]) => h("option", { value: v }, label)));
    select.value = filter;
  };

  const draw = () => {
    const q = plain(query);
    if (tab === "postavy") {
      const shown = cast.filter(c => (!filter || c.group === filter)
        && (!q || plain([c.name, c.group, ...c.quotes].join(" ")).includes(q)))
        .sort((a, b) => czechCompare(a.name, b.name));
      fill(list, shown.length ? shown.map(c => {
        const slot = h("div");
        if (editing === c.name) photoEditor(c, app, draw).then(box => slot.replaceChildren(box));
        return h("article", { class: "panel person" },
          avatar(c.name, app.photos, c.group),
          h("div", {},
            h("h3", {}, c.name, h("span", { class: "group" }, c.group)),
            rules(c).map(r => h("p", { class: "rule" }, r)),
            c.quotes.length ? h("ul", { class: "own-quotes" }, c.quotes.map(t => h("li", {}, `„${t}“`))) : null,
            editable ? h("button", { class: "small", onclick: () => { editing = editing === c.name ? null : c.name; draw(); } },
              editing === c.name ? "Zavřít fotky" : "Fotky") : null,
            slot));
      })
        : h("p", { class: "note" }, "Nic nenalezeno."));
    } else {
      const shown = quotes.filter(x => (!filter || x.category === filter) && (!q || plain(x.text).includes(q)));
      fill(list, h("ul", { class: "panel general" }, shown.length
        ? shown.map(x => h("li", {}, x.text, h("span", { class: "cat" }, QUOTE_CATS[x.category] ?? "")))
        : h("li", { class: "note" }, "Nic nenalezeno.")));
    }
  };

  search.addEventListener("input", () => { query = search.value; draw(); });
  select.addEventListener("change", () => { filter = select.value; draw(); });
  drawTabs(); drawFilter(); draw();

  root.replaceChildren(
    h("header", { class: "bar" },
      h("a", { class: "back", href: "#/", "aria-label": "Zpět" }, icon("back")),
      h("h1", {}, "Postavy a hlášky")),
    h("main", { class: "cast" },
      tabs,
      h("div", { class: "filters" }, search, select),
      editable ? null : h("p", { class: "note lock" }, icon("lock", 16),
        " Vlastní fotky postav se odemknou spolu s tvorbou vlastních hádanek (level 17 nebo všech 100 hádanek z knihy)."),
      list));
}
