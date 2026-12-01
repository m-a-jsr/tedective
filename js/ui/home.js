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
import { SYNC_TEXT } from "./settings.js";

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
  const selecting = () => document.body.classList.contains("selecting");
  const bookBar = h("div", { class: "book-bar panel", hidden: true });
  const drawBar = () => {
    bookBar.hidden = !selecting();
    const n = picked.size;
    fill(bookBar,
      h("p", {}, n ? `Vybráno: ${n}` : "Ťukni na hádanky, které máš v knize vyřešené nebo rozdělané."),
      h("div", { class: "actions row" },
        h("button", { onclick: () => toggleSelect(false) }, "Zrušit"),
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
  const solvedInBook = async () => {
    const list = [...picked];
    const used = await askDialog("Použila jsi v knize nápovědu?",
      `${list.length === 1 ? "Hádanka se počítá" : "Hádanky se počítají"} do XP, ale ne do výzev na čas.`,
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
      ? levels.map(lv => [h("h3", { class: "level" }, LEVEL_TITLE[lv] ?? lv),
        h("ul", { class: "puzzles" }, items.filter(p => p.level === lv).map(p => puzzleRow(p, app, onPick)))])
      : h("ul", { class: "puzzles" }, items.map(p => puzzleRow(p, app, onPick)));
    return h("section", { class: "panel section" },
      h("h2", {}, icon(sec.icon), sec.title, h("span", { class: "count" }, `${solved}/${items.length}`)), lists);
  });

  const mine = app.generated;
  const own = mine.length ? h("section", { class: "panel section" },
    h("h2", {}, icon("plus"), "Vlastní hádanky",
      h("span", { class: "count" }, `${mine.filter(p => app.progress[p.id]?.solvedAt).length}/${mine.length}`)),
    h("ul", { class: "puzzles" }, mine.map(p => puzzleRow(p, app, onPick)))) : null;

  root.replaceChildren(
    h("header", { class: "bar home-bar" },
      h("h1", {}, "Tedective", h("small", { class: "who" }, app.profiles[app.profile]?.name)),
      levelBadge(app),
      h("div", { class: "jump" }, jump, h("button", { onclick: go }, "Hrát")),
      h("button", { class: "book-btn", title: "Označit hádanky z knihy", "aria-label": "Označit hádanky z knihy",
        onclick: () => toggleSelect(!selecting()) }, icon("book")),
      syncBadge(app),
      h("a", { class: "back", href: "#/nastaveni", "aria-label": "Nastavení" }, icon("gear"))),
    h("main", { class: "home" },
      h("nav", { class: "home-nav" },
        FEATURES.daily ? h("button", { class: "button", onclick: async e => {
          const btn = e.currentTarget;
          btn.disabled = true;
          try { await app.openDaily(pr => { btn.textContent = `Sestavuji… ${pr.done}/${pr.of}`; }); }
          catch (err) { toast(err.message, "bad"); btn.disabled = false; }
        } }, icon("star"), `Denní hádanka${dailyStreak(app) ? ` · ${dailyStreak(app)} dní v řadě` : ""}`) : null,
        h("a", { class: "button", href: "#/nova" }, icon(generatorUnlocked(app).open ? "plus" : "lock"), "Nová hádanka"),
        h("a", { class: "button", href: "#/postavy" }, icon(generatorUnlocked(app).open ? "users" : "lock"), "Postavy a hlášky"),
        h("a", { class: "button", href: "#/sbirka" }, icon("cards"), "Sbírka"),
        h("a", { class: "button", href: "#/cisla" }, icon("star"), "Čísla"),
        h("a", { class: "button", href: "#/vyzvy" }, icon(app.level.level >= CHALLENGES_FROM ? "trophy" : "lock"), "Výzvy"),
        h("a", { class: "button", href: "#/vzhled" }, icon("palette"), "Vzhled"),
        h("a", { class: "button", href: "#/statistiky" }, icon("chart"), "Statistiky"),
        h("a", { class: "button", href: "#/vysvetlivky" }, icon("bulb"), "Vysvětlivky"),
        newsButton(app)),
      sections, own), bookBar);
  document.body.classList.remove("selecting");
}

function puzzleRow(p, app, onPick) {
  const pr = app.progress[p.id];
  // "nové" only on the player's own generated puzzles; untouched book puzzles carry no label
  let state = p.book ? null : h("span", { class: "pill" }, "nové");
  if (pr?.solvedAt) state = h("span", { class: "pill done" }, icon("check", 14),
    pr.solvedInBook ? "v knize" : pr.mistakes ? `chyby ${pr.mistakes}` : "bez chyby");
  else if (pr?.known?.length > 1) state = h("span", { class: "pill doing" }, `${pr.known.length}/${p.grid.n}`);
  return h("li", {},
    h("a", { href: `#/hra/${p.id}`, onclick: e => onPick(e, p, e.currentTarget) },
      h("span", { class: "no" }, p.book ? p.no : p.title.replace("Vlastní ", "V")),
      h("span", { class: "meta" }, `${p.grid.cols}×${p.grid.rows}`, p.variant === "B" ? h("span", { class: "tag" }, "B") : null),
      state));
}

const SYNC_ICON = { syncing: "cloud", ok: "cloudCheck", offline: "cloudOff", conflict: "alert", error: "alert" };

/** Sync state in the bar (hidden when not connected); a tap syncs now. */
function syncBadge(app) {
  const el = h("button", { class: "sync-badge", onclick: () => app.sync.run() });
  const draw = status => {
    if (drawn && !el.isConnected) return stop();
    drawn = true;
    el.hidden = status === "off";
    el.dataset.status = status;
    el.title = SYNC_TEXT[status] + (app.sync.message ? ` – ${app.sync.message}` : "");
    el.setAttribute("aria-label", el.title);
    fill(el, icon(SYNC_ICON[status] ?? "cloud"));
  };
  let drawn = false;
  const stop = app.sync.onStatus(draw);
  draw(app.sync.status);
  return el;
}

/** "Novinky" with the number of unread items (counted after the screen is drawn). */
function newsButton(app) {
  const count = h("span", { class: "news-count", hidden: true });
  const el = h("a", { class: "button news-btn", href: "#/novinky" }, icon("bell"), "Novinky", count);
  unreadCount(app).then(n => { count.hidden = !n; count.textContent = n; }).catch(() => {});
  return el;
}
