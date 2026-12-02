// Home screen: the book's puzzles by section, with their state, and a jump by number.

import { LEVEL_TITLE, SECTIONS } from "../data/content.js";
import { Session } from "../game/session.js";
import { askDialog, fill, h, icon, toast } from "./dom.js";
import { FEATURES } from "../features.js";
import { dailyStreak } from "../game/daily.js";
import { CHALLENGES_FROM } from "../game/progression.js";
import { generatorUnlocked } from "./generator.js";
import { unreadCount } from "./news.js";
import { levelBadge } from "./stats.js";

export function renderHome(root, app) {
  const jump = h("input", { type: "number", min: 1, max: app.content.puzzles.length, placeholder: "č.", inputmode: "numeric",
    "aria-label": "Číslo hádanky z knihy" });
  const go = () => {
    const no = parseInt(jump.value, 10);
    if (app.content.puzzles.some(p => p.no === no)) app.go(`#/hra/kniha-${no}`);
    else toast("Takové číslo v knize není.");
  };
  jump.addEventListener("keydown", e => { if (e.key === "Enter") go(); });

  // marking puzzles from the paper book: several as solved there, or one as in progress there
  const picked = new Set();
  const anchors = new Map();          // puzzle id -> its link in the list
  const groups = [];                  // bulk pick buttons: a section, a difficulty group in it, or the whole book
  const selecting = () => document.body.classList.contains("selecting");
  const pickable = p => p.book && !app.progress[p.id]?.solvedAt;
  const groupButton = (items, what = "") => {
    const list = items.filter(pickable);
    const btn = h("button", { class: "pick-group", hidden: !list.length, onclick: e => {
      e.preventDefault();
      const all = list.every(p => picked.has(p));
      for (const p of list) {
        if (all) picked.delete(p); else picked.add(p);
        anchors.get(p.id)?.classList.toggle("picked", !all);
      }
      drawBar();
    } });
    groups.push({ btn, list, what });
    return btn;
  };
  const drawGroups = () => {
    for (const { btn, list, what } of groups) {
      const all = list.length && list.every(p => picked.has(p));
      btn.textContent = (all ? "Odebrat" : "Vybrat") + what;
      btn.setAttribute("aria-pressed", String(!!all));
    }
  };
  const bookBar = h("div", { class: "book-bar panel", hidden: true });
  const drawBar = () => {
    bookBar.hidden = !selecting();
    const n = picked.size;
    drawGroups();
    fill(bookBar,
      h("p", {}, n ? `Vybráno: ${n}` : "Ťukni na hádanky, které máš v knize vyřešené nebo rozdělané, nebo vyber celou sekci."),
      h("div", { class: "actions row" },
        h("button", { onclick: () => toggleSelect(false) }, "Zrušit"),
        allBtn,
        n === 1 ? h("button", { onclick: inProgress }, "Rozdělaná v knize") : null,
        h("button", { class: "primary", disabled: !n, onclick: solvedInBook }, "Vyřešeno v knize")));
  };
  const toggleSelect = on => {
    document.body.classList.toggle("selecting", on);
    picked.clear();
    root.querySelectorAll(".puzzles a.picked").forEach(a => a.classList.remove("picked"));
    drawBar();
  };
  const onPick = (e, p, a) => {
    if (!selecting()) return;
    e.preventDefault();
    if (!p.book) return toast("Vlastní hádanky nejsou v knize.");
    if (app.progress[p.id]?.solvedAt) return toast("Tahle je už vyřešená.");
    if (picked.has(p)) picked.delete(p); else picked.add(p);
    a.classList.toggle("picked", picked.has(p));
    drawBar();
  };
  const allBtn = groupButton(app.content.puzzles, " vše");
  allBtn.classList.add("pick-all");
  const solvedInBook = async () => {
    const list = [...picked];
    const used = await askDialog("Použila jsi v knize nápovědu?",
      list.length === 1 ? "Hádanka se počítá do XP, ale ne do výzev na čas."
        : `Označíš ${list.length} ${list.length < 5 ? "hádanky" : "hádanek"} jako vyřešené v knize. Počítají se do XP, ale ne do výzev na čas.`,
      [{ label: list.length > 1 ? "Ano, u všech" : "Ano", value: true }, { label: list.length > 1 ? "Ne, u žádné" : "Ne", value: false, primary: true }]);
    if (used == null) return;
    for (const p of list) {
      const s = new Session(p, app.progress[p.id]);
      s.markSolvedInBook(used);
      await app.saveProgress(p.id, s.save());
    }
    toast(list.length === 1 ? "Označeno jako vyřešené v knize." : `Označeno ${list.length} hádanek jako vyřešené v knize.`);
    document.body.classList.remove("selecting");
    renderHome(root, app);
  };
  const inProgress = () => {
    const [p] = picked;
    const pr = app.progress[p.id];
    if (pr && (pr.known?.length > 1 || pr.mistakes || pr.fromBook)) return toast("Tuhle už máš rozehranou v aplikaci.");
    document.body.classList.remove("selecting");
    app.go(`#/hra/${p.id}?kniha`);
  };

  const sections = SECTIONS.map(sec => {
    const items = app.content.puzzles.filter(p => p.section === sec.key);
    const solved = items.filter(p => app.progress[p.id]?.solvedAt).length;
    // a section with two difficulty groups (weekend, top) shows them as two lists
    const levels = [...new Set(items.map(p => p.level))];
    const lists = levels.length > 1
      ? levels.map(lv => [h("h3", { class: "level" }, LEVEL_TITLE[lv] ?? lv, groupButton(items.filter(p => p.level === lv))),
        h("ul", { class: "puzzles" }, items.filter(p => p.level === lv).map(p => puzzleRow(p, app, onPick, anchors)))])
      : h("ul", { class: "puzzles" }, items.map(p => puzzleRow(p, app, onPick, anchors)));
    return h("section", { class: "panel section" },
      h("h2", {}, icon(sec.icon), sec.title, h("span", { class: "count" }, `${solved}/${items.length}`), groupButton(items)), lists);
  });

  const mine = app.generated;
  const own = mine.length ? h("section", { class: "panel section" },
    h("h2", {}, icon("plus"), "Vlastní hádanky",
      h("span", { class: "count" }, `${mine.filter(p => app.progress[p.id]?.solvedAt).length}/${mine.length}`)),
    h("ul", { class: "puzzles" }, mine.map(p => puzzleRow(p, app, onPick, anchors)))) : null;

  // two views: Menu (the app's sections as footprints) and Hádanky (the puzzle lists); the device remembers which
  const view = homeView();
  const unlocked = generatorUnlocked(app).open;
  const daily = FEATURES.daily ? h("button", { class: "button daily-btn", onclick: async e => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try { await app.openDaily(pr => { btn.textContent = `Sestavuji… ${pr.done}/${pr.of}`; }); }
    catch (err) { toast(err.message, "bad"); btn.disabled = false; }
  } }, icon("star"), `Denní hádanka${dailyStreak(app) ? ` · ${dailyStreak(app)} dní v řadě` : ""}`) : null;
  // footprints from the bottom up: the first item is the lowest step
  const STEPS = [
    ["#/cisla", "Čísla", "star", false],
    ["#/vysvetlivky", "Vysvětlivky", "help", false],
    ["#/nova", "Nová hádanka", "plus", !unlocked],
    ["#/postavy", "Postavy a hlášky", "users", !unlocked],
    ["#/sbirka", "Sbírka", "cards", false],
    ["#/statistiky", "Statistiky", "chart", false],
    ["#/vyzvy", "Výzvy", "trophy", app.level.level < CHALLENGES_FROM],
    ["#/vzhled", "Vzhled", "palette", false],
  ];
  const menu = h("nav", { class: "steps", "aria-label": "Menu" },
    [...STEPS].reverse().map(([href, label, ic, locked], j) => {
      const i = STEPS.length - 1 - j;          // step number from the bottom
      const left = i % 2 === 0;
      return h("a", { class: `step ${left ? "left" : "right"}${locked ? " locked" : ""}`, href,
        style: `--i:${i}` }, footprint(left), h("span", { class: "label" }, icon(locked ? "lock" : ic, 18), h("span", { class: "text" }, label)));
    }));
  const list = [
    h("div", { class: "jump panel" }, jump, h("button", { class: "primary", onclick: go }, "Hrát")),
    daily, sections, own,
  ];

  root.replaceChildren(
    h("header", { class: "bar home-bar" },
      h("div", { class: "who-lv" }, h("span", { class: "who" }, app.profiles[app.profile]?.name), levelBadge(app)),
      h("div", { class: "view-switch", role: "tablist" },
        ["menu", "hadanky"].map(v => h("button", { role: "tab", class: v === view ? "on" : "", "aria-selected": String(v === view),
          onclick: () => { setHomeView(v); renderHome(root, app); } }, v === "menu" ? "Menu" : "Hádanky"))),
      h("div", { class: "bar-icons" },
        view === "hadanky" ? h("button", { class: "book-btn", title: "Označit hádanky z knihy", "aria-label": "Označit hádanky z knihy",
          onclick: () => toggleSelect(!selecting()) }, icon("book")) : null,
        newsBell(app),
        h("a", { class: "back", href: "#/nastaveni", "aria-label": "Nastavení" }, icon("gear")))),
    h("main", { class: `home ${view}` }, view === "menu" ? menu : list),
    bookBar);
  document.body.classList.remove("selecting");
}

const VIEW_KEY = "tedective-home-view";
/** Menu at the very first start, then whatever was chosen last on this device. */
function homeView() {
  try { return localStorage.getItem(VIEW_KEY) === "hadanky" ? "hadanky" : "menu"; } catch { return "menu"; }
}
function setHomeView(v) { try { localStorage.setItem(VIEW_KEY, v); } catch { /* private mode: not remembered */ } }

/** A shoe print (forefoot and heel); the right foot is the mirror image of the left one. */
function footprint(left) {
  const shape = '<path d="M46 4C76 2 92 24 90 52C88 74 78 86 72 98L32 98C24 86 12 70 12 48C12 22 24 6 46 4Z"/>' +
    '<path d="M32 106H70C74 120 68 138 51 138C34 138 28 120 32 106Z"/>';
  return h("span", { class: "print", html: `<svg viewBox="0 0 100 140" preserveAspectRatio="none" aria-hidden="true"` +
    `${left ? "" : ' style="transform:scaleX(-1)"'}>${shape}</svg>` });
}

function puzzleRow(p, app, onPick, anchors) {
  const pr = app.progress[p.id];
  // "nové" only on the player's own generated puzzles; untouched book puzzles carry no label
  let state = p.book ? null : h("span", { class: "pill" }, "nové");
  if (pr?.solvedAt) state = h("span", { class: "pill done" }, icon("check", 14),
    pr.solvedInBook ? "v knize" : pr.mistakes ? `chyby ${pr.mistakes}` : "bez chyby");
  else if (pr?.known?.length > 1) state = h("span", { class: "pill doing" }, `${pr.known.length}/${p.grid.n}`);
  const a = h("a", { href: `#/hra/${p.id}`, onclick: e => onPick(e, p, e.currentTarget) },
      h("span", { class: "no" }, p.book ? p.no : p.title.replace("Vlastní ", "V")),
      h("span", { class: "meta" }, `${p.grid.cols}×${p.grid.rows}`, p.variant === "B" ? h("span", { class: "tag" }, "B") : null),
      state);
  anchors?.set(p.id, a);
  return h("li", {}, a);
}

/** Bell for "Novinky" in the bar, with the number of unread items (counted after the screen is drawn). */
function newsBell(app) {
  const count = h("span", { class: "news-count", hidden: true });
  const el = h("a", { class: "news-bell", href: "#/novinky", "aria-label": "Novinky", title: "Novinky" }, icon("bell"), count);
  unreadCount(app).then(n => { count.hidden = !n; count.textContent = n; el.setAttribute("aria-label", n ? `Novinky, ${n} nových` : "Novinky"); })
    .catch(() => {});
  return el;
}
