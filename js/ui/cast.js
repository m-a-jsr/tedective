// Postavy a hlášky (aplikace/plan-menu-postavy.md kap. 4): locked until the generator unlocks (level 17 or
// all book puzzles). Then four folded sections: original characters, original general quotes, own
// characters, own general quotes. A character opens with "Upravit hlášky" and "Přidat foto". Originals are
// never changed, only hidden; own records can be edited and deleted. Book puzzles stay as printed.

import * as castdata from "../data/castdata.js";
import * as photos from "../data/photos.js";
import { czechCompare } from "../logic/czech.js";
import { avatar, confirmDialog, fill, h, icon, promptDialog, toast } from "./dom.js";
import { GENERATOR_LEVEL } from "../game/progression.js";
import { generatorUnlocked } from "./generator.js";

const QUOTE_CATS = { filip: "Od autora", zajimavosti: "Zajímavosti", hiragana: "Hiragana", "anglictina-c2": "Angličtina C2" };
const QUOTE_MAX = 200;

/** The character's visible rules (hidden rules of the book are not in the app's data at all). */
function rules(c) {
  return c.alwaysQuote ? ["Když má na kartě hlášku, je vždy jeho vlastní."] : [];
}

/** Own photos of one character: the default one, own uploads (tap = show it), upload a new one. */
async function photoEditor(c, app, onChange) {
  const box = h("div", { class: "photo-edit" });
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
  return box;
}

function locked(root, app, lock) {
  root.replaceChildren(
    h("header", { class: "bar" },
      h("a", { class: "back", href: "#/", "aria-label": "Zpět" }, icon("back")),
      h("h1", {}, "Postavy a hlášky")),
    h("main", { class: "cast" }, h("section", { class: "panel locked-panel" },
      icon("lock", 28), h("h2", {}, "Zatím zamčeno"),
      h("p", {}, `Postavy a hlášky se odemknou spolu s tvorbou vlastních hádanek a fotek: na levelu ${GENERATOR_LEVEL}, ` +
        "nebo po vyřešení všech hádanek z knihy – podle toho, co přijde dřív. Do té doby je objevuješ ve hře, najdeš je ve Sbírce."),
      h("p", { class: "note" }, `Level ${app.level.level}/${GENERATOR_LEVEL} · vyřešeno ${lock.solved}/${lock.total}.`))));
}

export function renderCast(root, app) {
  const lock = generatorUnlocked(app);
  if (!lock.open) return locked(root, app, lock);

  const plain = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const st = { query: "", group: "", open: {}, expanded: null, editing: null, photo: null, form: null };
  const body = h("div", { class: "cast-sections" });
  const search = h("input", { type: "search", placeholder: "Hledat…", "aria-label": "Hledat jméno, skupinu nebo hlášku", title: "Hledá ve jménech, skupinách i hláškách",
    oninput: () => { st.query = search.value; draw(); } });
  const groupSel = h("select", { "aria-label": "Skupina", onchange: () => { st.group = groupSel.value; draw(); } });

  const refresh = async () => { await app.loadCastData(); draw(); };
  const allNames = () => [...app.content.cast, ...app.castData.own].map(c => c.name.toLowerCase());
  const groups = () => [...new Set([...app.content.cast, ...app.castData.own].map(c => c.group))].sort(czechCompare);

  const fold = (key, title, count, children) => {
    const open = Boolean(st.open[key] || (st.query && count > 0));   // folded by default (an empty query is "" → must not open)
    const el = h("details", { class: "panel fold", open },
      h("summary", {}, h("span", {}, title), h("span", { class: "count" }, count)), children);
    el.addEventListener("toggle", () => { st.open[key] = el.open; });
    return el;
  };

  const matches = c => (!st.group || c.group === st.group)
    && (!st.query || plain([c.name, c.group, ...c.quotes].join(" ")).includes(plain(st.query)));

  // ---- one character ----
  function person(c, own) {
    const key = own ? `own:${c.id}` : c.name;
    const open = st.expanded === key;
    const edits = own ? null : app.castData.edits.get(c.name) ?? { added: [], hidden: [] };
    const editing = st.editing === key;
    const head = h("button", { class: "person-head", "aria-expanded": String(open),
      onclick: () => { st.expanded = open ? null : key; st.editing = null; st.photo = null; draw(); } },
      avatar(c.name, app.photos, c.group),
      h("span", { class: "who" }, h("strong", {}, c.name), h("span", { class: "group" }, c.group)),
      icon("chevron", 18));
    if (!open) return h("article", { class: "panel person" }, head);

    const quoteRow = (text, { hidden = false, mine = false }) => h("li", { class: hidden ? "hidden-q" : "" },
      h("span", {}, `„${text}“`, mine && !own ? h("small", { class: "tag-own" }, " vlastní") : null,
        hidden ? h("small", {}, " skrytá") : null),
      editing ? h("span", { class: "q-actions" },
        mine ? [
          h("button", { class: "small", onclick: async () => {
            const t = await promptDialog("Upravit hlášku", "Hláška", text, "Uložit", QUOTE_MAX);
            if (!t || t === text) return;
            if (own) await castdata.saveCharacter(c.id, { ...c, quotes: c.quotes.map(q => (q === text ? t : q)) });
            else await castdata.changeAddedQuote(c.name, text, t);
            refresh();
          } }, "Upravit"),
          h("button", { class: "small", onclick: async () => {
            if (own) await castdata.saveCharacter(c.id, { ...c, quotes: c.quotes.filter(q => q !== text) });
            else await castdata.removeAddedQuote(c.name, text);
            refresh();
          } }, "Smazat")]
          : h("button", { class: "small", onclick: async () => { await castdata.hideQuote(c.name, text, !hidden); refresh(); } },
            hidden ? "Vrátit" : "Skrýt")) : null);

    const quotes = own
      ? c.quotes.map(q => quoteRow(q, { mine: true }))
      : [...app.content.cast.find(x => x.name === c.name).quotes.map(q => quoteRow(q, { hidden: edits.hidden.includes(q) })),
        ...edits.added.map(q => quoteRow(q, { mine: true }))];
    const addInput = h("input", { placeholder: "Nová hláška", maxlength: QUOTE_MAX, "aria-label": "Nová hláška" });
    const add = async () => {
      const t = addInput.value.trim();
      if (!t) return;
      if (own) await castdata.saveCharacter(c.id, { ...c, quotes: [...c.quotes, t] });
      else await castdata.addQuote(c.name, t);
      refresh();
    };
    addInput.addEventListener("keydown", e => { if (e.key === "Enter") add(); });

    const photoSlot = h("div");
    if (st.photo === key) photoEditor(c, app, draw).then(box => photoSlot.replaceChildren(box));

    return h("article", { class: "panel person open" }, head,
      h("div", { class: "person-body" },
        rules(c).map(r => h("p", { class: "rule" }, r)),
        quotes.length ? h("ul", { class: "own-quotes" }, quotes) : h("p", { class: "note" }, "Zatím žádné hlášky."),
        editing ? h("div", { class: "row add-q" }, addInput, h("button", { onclick: add }, "Přidat")) : null,
        h("div", { class: "actions row" },
          h("button", { onclick: () => { st.editing = editing ? null : key; draw(); } }, editing ? "Hotovo" : "Upravit hlášky"),
          h("button", { onclick: () => { st.photo = st.photo === key ? null : key; draw(); } }, st.photo === key ? "Zavřít fotky" : "Přidat foto"),
          own ? h("button", { onclick: () => { st.form = { id: c.id, name: c.name, group: c.group, quotes: c.quotes }; draw(); } }, "Jméno a skupina") : null,
          own ? h("button", { class: "danger", onclick: async () => {
            if (!await confirmDialog(`Smazat postavu ${c.name}?`, "Zmizí i její hlášky a vlastní fotky. Knižní ani už vytvořené hádanky se nezmění.", { ok: "Smazat" })) return;
            await castdata.deleteCharacter(c.id); st.expanded = null; await app.loadPhotos(); refresh();
          } }, "Smazat") : null),
        photoSlot));
  }

  // ---- form for a new or renamed own character ----
  function characterForm() {
    const f = st.form;
    const name = h("input", { value: f.name ?? "", maxlength: 30, placeholder: "Jméno", "aria-label": "Jméno" });
    const NEW = "__new__";
    const sel = h("select", { "aria-label": "Skupina" },
      groups().map(g => h("option", { value: g, selected: g === f.group }, g)), h("option", { value: NEW }, "Nová skupina…"));
    const newGroup = h("input", { maxlength: 20, placeholder: "Název nové skupiny", hidden: true, "aria-label": "Nová skupina" });
    sel.addEventListener("change", () => { newGroup.hidden = sel.value !== NEW; });
    const quotes = h("textarea", { rows: 4, placeholder: "Hlášky, každá na nový řádek", "aria-label": "Hlášky" }, (f.quotes ?? []).join("\n"));
    const err = h("p", { class: "err", hidden: true });
    const save = async () => {
      const n = name.value.trim(), g = sel.value === NEW ? newGroup.value.trim() : sel.value;
      const others = allNames().filter(x => x !== (f.name ?? "").toLowerCase());
      const problem = !n ? "Napiš jméno." : others.includes(n.toLowerCase()) ? "Postava s tímhle jménem už je." : !g ? "Vyber nebo napiš skupinu." : null;
      if (problem) { err.textContent = problem; err.hidden = false; return; }
      const id = await castdata.saveCharacter(f.id ?? null, { name: n, group: g, quotes: quotes.value.split("\n") });
      st.form = null; st.open.own = true; st.expanded = `own:${id}`;
      await app.loadPhotos();
      refresh();
      toast(f.id ? "Postava uložena." : `Postava ${n} přidána. Objeví se v nových hádankách.`);
    };
    return h("div", { class: "char-form" },
      h("h3", {}, f.id ? `Upravit ${f.name}` : "Nová postava"),
      name, sel, newGroup, quotes, err,
      h("div", { class: "actions row" },
        h("button", { class: "primary", onclick: save }, "Uložit"),
        h("button", { onclick: () => { st.form = null; draw(); } }, "Zrušit")));
  }

  const quoteItem = (text, cat, actions) => h("li", {}, h("span", {}, text, cat ? h("span", { class: "cat" }, cat) : null), actions);

  function draw() {
    const d = app.castData;
    const origCast = app.content.cast.filter(matches).sort((a, b) => czechCompare(a.name, b.name));
    const ownCast = d.own.filter(matches);
    const q = plain(st.query);
    const origQuotes = app.content.quotes.filter(x => !q || plain(x.text).includes(q));
    const ownQuotes = d.ownQuotes.filter(x => !q || plain(x.text).includes(q));
    const groupList = groups();
    fill(groupSel, h("option", { value: "" }, "Všechny skupiny"), groupList.map(g => h("option", { value: g, selected: g === st.group }, g)));

    fill(body,
      fold("origCast", "Původní postavy", origCast.length,
        h("div", { class: "cast-list" }, origCast.length ? origCast.map(c => person(c, false)) : h("p", { class: "note" }, "Nic nenalezeno."))),
      fold("origQuotes", "Původní obecné hlášky", origQuotes.length,
        h("ul", { class: "general" }, origQuotes.map(x => {
          const hidden = d.hidden.has(x.text);
          return h("li", { class: hidden ? "hidden-q" : "" }, h("span", {}, x.text, h("span", { class: "cat" }, hidden ? "skrytá" : QUOTE_CATS[x.category] ?? "")),
            h("button", { class: "small", onclick: async () => { await castdata.hideGeneral(x.text, !hidden); refresh(); } }, hidden ? "Vrátit" : "Skrýt"));
        }))),
      fold("own", "Moje postavy", ownCast.length, [
        st.form ? characterForm()
          : h("button", { class: "primary add-new", onclick: () => { st.form = { group: groupList[0] }; draw(); } }, icon("plus", 16), "Nová postava"),
        h("div", { class: "cast-list" }, ownCast.map(c => person(c, true)))]),
      fold("ownQuotes", "Moje obecné hlášky", ownQuotes.length, [
        h("button", { class: "primary add-new", onclick: async () => {
          const t = await promptDialog("Nová obecná hláška", "Hláška", "", "Přidat", QUOTE_MAX);
          if (!t) return;
          await castdata.saveOwnQuote(null, t); st.open.ownQuotes = true; refresh();
        } }, icon("plus", 16), "Nová obecná hláška"),
        h("ul", { class: "general" }, ownQuotes.map(x => quoteItem(x.text, null, h("span", { class: "q-actions" },
          h("button", { class: "small", onclick: async () => {
            const t = await promptDialog("Upravit hlášku", "Hláška", x.text, "Uložit", QUOTE_MAX);
            if (t && t !== x.text) { await castdata.saveOwnQuote(x.id, t); refresh(); }
          } }, "Upravit"),
          h("button", { class: "small", onclick: async () => { await castdata.deleteOwnQuote(x.id); refresh(); } }, "Smazat")))))]));
  }

  draw();
  root.replaceChildren(
    h("header", { class: "bar" },
      h("a", { class: "back", href: "#/", "aria-label": "Zpět" }, icon("back")),
      h("h1", {}, "Postavy a hlášky")),
    h("main", { class: "cast" },
      h("div", { class: "filters" }, search, groupSel),
      h("p", { class: "note" }, "Změny platí pro nově vytvořené hádanky. Hádanky z knihy zůstávají jako v knize, jen fotky se ukážou všude."),
      body));
}
