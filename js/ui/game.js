// Game screen: the grid of cards, verdicts, marks, two-stage hint, undo, reset,
// continuing from the paper book, summary.

import { FEATURES } from "../features.js";
import { chosen, celebrate } from "./look.js";
import { printPuzzle } from "./print.js";
import { meadow, play } from "./sound.js";
import { Session, VERDICT } from "../game/session.js";
import { helpBody } from "./help.js";
import { focusCells, namedPeople } from "../logic/clues.js";
import { words } from "../logic/czech.js";
import * as store from "../data/store.js";
import { askDialog, avatar, capitalize, confirmDialog, faceUp, fill, formatTime, h, icon, initials, placeNames, toast } from "./dom.js";

/** `opts.fromBook`: opened from the list as "in progress in the book", so start picking the last card. */
export function renderGame(root, app, puzzle, opts = {}) {
  // a puzzle marked as solved in the paper book opens face down and can be played again as practice:
  // nothing is saved (the record, its XP and challenges stay as they are); "Odhalit" turns the cards
  let practice = !!app.progress[puzzle.id]?.solvedInBook;
  let s = new Session(puzzle, practice ? null : app.progress[puzzle.id]);
  let markMode = false;
  let bookMode = null;   // null | "last" (pick the last card from the book) | "fill" (add other solved cards)
  let hint = null;       // { statementCells, cell, stage }
  let picked = null;     // cell waiting for a verdict

  let award = null;      // XP and challenges from solving it just now
  const save = () => (practice ? Promise.resolve() : app.saveProgress(puzzle.id, s.save()).then(res => {
    if (!res) return;
    award = res;
    announce(res);
    draw();
  }));
  const reveal = () => {
    practice = false;
    s = new Session(puzzle, app.progress[puzzle.id]);
    hint = null; markMode = false; closeSheet();
    draw();
  };
  const theme = puzzle.theme;
  const word = v => capitalize(words(theme, v).sg);
  const fresh = () => s.known.size === 1 && !s.mistakes && !s.fromBook;

  const mistakes = h("span", { class: "mistakes" });
  const markBtn = h("button", { class: "tool", "aria-label": "Značky", "aria-pressed": "false", onclick: () => { markMode = !markMode; closeSheet(); draw(); } },
    icon("pencil"), h("span", {}, "Značky"));
  const tools = h("div", { class: "tools" });
  const banner = h("div", { class: "banner", hidden: true });
  const grid = h("div", { class: `grid cols-${puzzle.grid.cols}`, style: `--cols:${puzzle.grid.cols}` });
  const gridWrap = h("div", { class: "grid-wrap" }, grid);
  // 6×9 on a narrow screen: the grid is laid out at its normal width and scaled down to fit, so every card is
  // seen at once (pinch to zoom in); the negative margins give back the room the scaling saved
  const fitGrid = () => {
    if (puzzle.grid.cols < 6) return;
    grid.style.transform = grid.style.marginRight = grid.style.marginBottom = grid.style.width = "";
    const room = gridWrap.clientWidth - 24, w = grid.scrollWidth;   // 24: the wrap's side padding; w: 6 columns at their minimum
    if (!room || w <= room + 1) return;
    const k = room / w;
    grid.style.width = `${w}px`;
    grid.style.transform = `scale(${k})`;
    grid.style.marginRight = `${-w * (1 - k)}px`;
    grid.style.marginBottom = `${-grid.offsetHeight * (1 - k)}px`;
  };
  new ResizeObserver(fitGrid).observe(gridWrap);
  new ResizeObserver(fitGrid).observe(grid);
  const sheet = h("div", { class: "sheet", hidden: true });
  const summary = h("div", { class: "summary panel", hidden: true });
  // pause cover; its picture becomes selectable in the Vzhled step
  const helpPanel = h("div", { class: "help-panel", hidden: true, role: "dialog", "aria-label": "Vysvětlivky" },
    h("div", { class: "help-head" }, h("h2", {}, "Vysvětlivky"),
      h("button", { class: "primary", onclick: () => showHelp(false) }, icon("play"), "Zpět do hry")),
    h("div", { class: "help" }, helpBody()));
  const cover = h("div", { class: "pause-cover", hidden: true },
    h("div", { class: "panel" }, h("p", {}, "Pauza"), h("button", { class: "primary", onclick: () => setPaused(false) }, icon("play"), "Pokračovat")));

  root.replaceChildren(
    h("header", { class: "bar" },
      h("a", { class: "back", href: "#/", "aria-label": "Zpět na seznam" }, icon("back")),
      h("h1", {}, puzzle.title, h("small", {}, theme.title)),
      mistakes,
      h("button", { class: "help-btn", "aria-label": "Vysvětlivky", title: "Vysvětlivky", onclick: () => showHelp(true) }, icon("help", 22))),
    h("main", { class: "game" }, tools, banner, gridWrap, summary),
    sheet, cover, helpPanel);

  // explanations over the game; the game pauses while they are open
  function showHelp(on) {
    helpPanel.hidden = !on;
    if (s.solved) return;
    if (on) { closeSheet(); s.pause(); } else s.resume();
    save();
  }

  function setPaused(on) {
    if (on) { closeSheet(); s.pause(); } else s.resume();
    cover.hidden = !on;
    save();
  }
  const onVisibility = () => { if (document.hidden && !s.solved) setPaused(true); };
  document.addEventListener("visibilitychange", onVisibility);

  function drawTools() {
    const btn = (ic, label, fn) => h("button", { class: "tool", onclick: fn, "aria-label": label }, icon(ic), h("span", {}, label));
    const item = (label, fn) => h("button", { onclick: e => { e.target.closest("details").open = false; fn(); } }, label);
    fill(tools, 
      markBtn,
      btn("bulb", "Nápověda", onHint),
      // undo takes back marks and cards filled in from the book (verdicts are final): greyed out when there are none
      Object.assign(btn("undo", "Zpět", () => { if (s.undo()) { save(); draw(); } }),
        { disabled: !s.history.length, title: "Vrátí poslední značku" }),
      s.solved ? null : btn("pause", "Pauza", () => setPaused(true)),
      h("details", { class: "more" },
        h("summary", { class: "tool", "aria-label": "Další" }, icon("dots")),
        h("div", { class: "menu panel" },
          item("Smazat značky", () => { s.clearMarks(); save(); draw(); }),
          puzzle.book && fresh() && !bookMode && !practice ? item("Mám ji rozdělanou v knize", startBook) : null,
          puzzle.book && !s.solved && !bookMode && !practice ? item("Vyřešeno v knize", solvedInBook) : null,
          practice ? item("Odhalit karty", reveal) : null,
          puzzle.code ? item("Kód hádanky", showCode) : null,
          FEATURES.print ? item("Vytisknout / PDF", () => printPuzzle(puzzle)) : null,
          puzzle.book ? null : item("Smazat hádanku", onDelete),
          item("Začít znovu", onReset))));
  }

  // a tapped solved card with a statement: the people it talks about are highlighted
  let focus = null;      // { from, about: Set, named: Set }
  const setFocus = i => {
    const c = puzzle.statements.get(i);
    focus = !c || focus?.from === i ? null : { from: i, about: new Set(focusCells(c)), named: new Set(namedPeople(c)) };
  };
  store.getCfg("dimSolved").then(v => grid.classList.toggle("dim-solved", !!v));

  let shown = new Set(s.known.keys());   // cards already on screen as turned: no flip animation for them
  function card(i) {
    const solved = s.known.has(i);
    const state = solved ? s.known.get(i) : null;
    const text = s.visible(i) ? puzzle.texts[i] : solved && puzzle.quotes[i] ? `„${puzzle.quotes[i]}“` : null;
    const cls = ["card", solved ? (state ? "bad" : "good") : "hidden", solved && !shown.has(i) ? "flip-in" : "",
      !solved && s.marks.get(i) === "g" ? "mark-g" : "", !solved && s.marks.get(i) === "r" ? "mark-r" : "",
      picked === i ? "picked" : "", hint?.stage === 2 && hint.cell === i ? "hint-cell" : "",
      hint?.statementCells.includes(i) ? "hint-st" : "",
      focus?.from === i ? "focus-from" : "", focus?.named.has(i) ? "focus-named" : focus?.about.has(i) ? "focus-about" : "",
      // a card with text is compact (small photo next to the name), so turning it over does not make it bigger
      solved || text ? "compact" : "",
      lengthClass(text)].filter(Boolean).join(" ");
    const label = `${puzzle.grid.label(i)} ${puzzle.names[i]}${solved ? `, ${words(theme, state).sg}` : ""}`;
    if (solved) return h("button", { class: cls, onclick: () => onCard(i), "aria-label": label },
      ...face(i, state, text, s.visible(i) ? "statement" : "quote"));
    if (text) return h("button", { class: `${cls} barred`, onclick: () => onCard(i), "aria-label": label },
      ...faceUp({ coord: puzzle.grid.label(i), name: puzzle.names[i], role: puzzle.roles[i], marked: null, text }));
    return h("button", { class: cls, onclick: () => onCard(i), "aria-label": label },
      h("span", { class: "coord" }, puzzle.grid.label(i)),
      h("span", { class: "head" }, avatar(puzzle.names[i], app.photos, puzzle.roles[i]),
        h("span", { class: "name" }, puzzle.names[i])),
      h("span", { class: "sub" }, h("span", { class: "role" }, puzzle.roles[i])));   // the role stays: statements about roles need it
  }

  const face = (i, state, text, kind) => faceUp({ coord: puzzle.grid.label(i), name: puzzle.names[i], role: puzzle.roles[i],
    marked: state, verdict: words(theme, state).sg, text, kind,
    star: i === puzzle.star && puzzle.number != null ? puzzle.number : null });

  const lengthClass = text => text && text.length > 75 ? "text-xl" : text && text.length > 55 ? "text-l" : "";
  /** Every card gets, for the whole game, the height of the tallest card once turned over (with its statement
   *  or quote), so turning a card over never makes it or its row bigger. Measured on invisible copies. */
  function sizeCards() {
    const probe = h("div", { class: grid.className, "aria-hidden": "true",
      style: `--cols:${puzzle.grid.cols};position:absolute;visibility:hidden;pointer-events:none;width:${grid.clientWidth}px;grid-auto-rows:auto` });
    for (let i = 0; i < puzzle.grid.n; i++) {
      const text = puzzle.statements.has(i) ? puzzle.texts[i] : puzzle.quotes[i] ? `„${puzzle.quotes[i]}“` : null;
      // the ★ number takes room in the bottom bar: the ★ card is measured with one
      const f = face(i, false, text, "statement");
      // measured at 10 px: a long text then fits with a smaller font (fitTexts) instead of making all cards tall
      if (text) Object.assign(f[1], { className: "text overflow", style: "font-size:10px" });
      probe.append(h("div", { class: ["card compact good", lengthClass(text)].join(" ") }, ...f));
    }
    grid.after(probe);
    placeNames(probe);
    let tallest = Math.max(...[...probe.children].map(c => c.offsetHeight));
    // Vzhled "vlastní tvar": its width-to-height ratio, as far as the texts allow
    const root = document.documentElement;
    if (root.dataset.lookTvar === "vlastni") {
      const ratio = parseFloat(getComputedStyle(root).getPropertyValue("--card-ratio")) || 1;
      tallest = Math.max(tallest, probe.firstElementChild.offsetWidth * ratio);
    }
    probe.remove();
    grid.style.gridAutoRows = `minmax(${Math.ceil(tallest)}px, 1fr)`;
  }

  /** Safety net: a text that still does not fit gets a smaller font; only if even the smallest does not fit,
   *  the card grows (and with it its row: all rows keep the same height). */
  function fitTexts() {
    for (const t of grid.querySelectorAll(".card .text")) {
      t.style.fontSize = "";
      t.classList.remove("overflow");
      let fs = parseFloat(getComputedStyle(t).fontSize);
      while (t.scrollHeight > t.clientHeight + 1 && fs > 9) {
        fs -= 0.5;
        t.style.fontSize = fs + "px";
      }
      if (t.scrollHeight > t.clientHeight + 1) t.classList.add("overflow");
    }
  }
  let fitWidth = 0;
  new ResizeObserver(() => {
    if (grid.isConnected && grid.clientWidth && grid.clientWidth !== fitWidth) {
      fitWidth = grid.clientWidth; placeNames(grid); sizeCards(); fitTexts();
    }
  }).observe(grid);

  function draw() {
    mistakes.textContent = s.mistakes ? `chyby ${s.mistakes}` : "";
    markBtn.setAttribute("aria-pressed", String(markMode));
    markBtn.classList.toggle("on", markMode);
    drawTools();
    banner.hidden = !bookMode && !practice;
    if (practice && !bookMode) banner.replaceChildren(
      h("p", {}, "Vyřešeno v knize. Karty jsou rubem nahoru – můžeš si ji zahrát znovu, nic se neukládá."),
      h("button", { class: "primary", onclick: reveal }, "Odhalit"));
    if (bookMode === "last") banner.replaceChildren(h("p", {}, "Ťukni na kartu, jejíž nápovědu jsi v knize odkryla naposledy."),
      h("button", { onclick: () => { bookMode = null; draw(); } }, "Zrušit"));
    if (bookMode === "fill") banner.replaceChildren(h("p", {}, "Máš v knize vyřešené ještě jiné karty? Ťukni na ně."),
      h("button", { class: "primary", onclick: () => { bookMode = null; save(); draw(); } }, "Hrát dál"));
    grid.replaceChildren(...Array.from({ length: puzzle.grid.n }, (_, i) => card(i)));
    placeNames(grid);
    fitTexts();
    shown = new Set(s.known.keys());
    summary.hidden = !s.solved;
    if (s.solved) showSummary();
  }

  function onCard(i) {
    if (bookMode === "last") {
      const n = s.continueFromBook(i, bookHint);
      bookMode = "fill";
      toast(n ? `Otočeno ${n} karet podle knihy.` : "Tahle karta je hned na začátku, nic se neotočilo.");
      save(); draw();
      return;
    }
    if (s.known.has(i) || s.solved) {
      if (s.visible(i)) { setFocus(i); draw(); }
      return;
    }
    focus = null;
    if (markMode) { s.cycleMark(i); save(); draw(); return; }
    picked = i;
    sheet.replaceChildren(
      h("p", {}, `${puzzle.names[i]} je…`),
      h("div", { class: "choices" },
        h("button", { class: "choice bad", onclick: () => decide(1) }, word(1)),
        h("button", { class: "choice good", onclick: () => decide(0) }, word(0))),
      h("button", { class: "cancel", onclick: () => { closeSheet(); draw(); } }, "Zrušit"));
    sheet.hidden = false;
    draw();
  }

  function closeSheet() { picked = null; sheet.hidden = true; }

  function decide(v) {
    const i = picked;
    closeSheet();
    if (bookMode === "fill") {
      if (!s.fillFromBook(i, v)) toast("Takhle to v knize vyjít nemohlo. Zkontroluj, prosím.");
      save(); draw();
      return;
    }
    const r = s.verdict(i, v);
    if (r === VERDICT.OK) {
      if (hint && s.known.has(hint.cell)) hint = null;
      play(chosen(app).zvuky, s.solved ? "solved" : "ok");
      if (s.solved && chosen(app).animace === "konfety") celebrate();
      navigator.vibrate?.(15);
    } else if (r === VERDICT.WRONG) {
      toast("Tudy ne – přečti si nápovědy znovu.", "bad");
      play(chosen(app).zvuky, "wrong");
      navigator.vibrate?.([40, 60, 40]);
    } else {
      toast("Na tohle ještě nemáš dost důkazů.");
    }
    save(); draw();
  }

  let bookHint = null;
  const askBookHint = () => askDialog("Použila jsi v knize nápovědu?",
    "Hádanka z knihy se počítá do XP. Čas se měří až v aplikaci a do výzev na čas se nepočítá.",
    [{ label: "Ano", value: true }, { label: "Ne", value: false, primary: true }]);

  async function startBook() {
    const used = await askBookHint();
    if (used == null) return;
    bookHint = used;
    markMode = false;
    hint = null;
    bookMode = "last";
    draw();
  }

  async function solvedInBook() {
    const used = await askBookHint();
    if (used == null) return;
    s.markSolvedInBook(used);
    bookMode = null; hint = null; markMode = false;
    save(); draw();
  }

  function onHint() {
    if (s.solved || bookMode) return;
    if (!hint) {
      const found = s.hint();
      if (!found) return toast("Teď se nedá nic dokázat.");
      hint = { ...found, stage: 1 };
      s.hints[0]++;
      toast(found.statementCells.length > 1 ? "Přečti si zvýrazněné výpovědi dohromady." : "Podívej se na zvýrazněnou výpověď.");
    } else if (hint.stage === 1) {
      hint.stage = 2;
      s.hints[1]++;
      toast(`Rozhodnout se dá o kartě ${puzzle.grid.label(hint.cell)} (${puzzle.names[hint.cell]}).`);
    } else {
      toast(`Rozhodnout se dá o kartě ${puzzle.grid.label(hint.cell)} (${puzzle.names[hint.cell]}).`);
    }
    save(); draw();
  }

  async function onReset() {
    if (practice) {                    // practice only starts over; the book record stays
      s = new Session(puzzle, null); hint = null; markMode = false; draw();
      return;
    }
    const ok = await confirmDialog(`Začít hádanku ${puzzle.title} znovu?`,
      "Smaže se postup v této hádance a její chyby, nápovědy a čas. XP, level, výzvy a odměny zůstanou.",
      { ok: "Začít znovu" });
    if (!ok) return;
    await app.resetProgress(puzzle.id);
    s = new Session(puzzle, null);
    bookMode = null; hint = null; markMode = false; bookHint = null;
    draw();
  }

  async function showCode() {
    try { await navigator.clipboard.writeText(puzzle.code); toast("Kód zkopírován."); }
    catch { toast(puzzle.code); }
  }

  async function onDelete() {
    const ok = await confirmDialog(`Smazat hádanku ${puzzle.title}?`,
      "Hádanka zmizí ze seznamu vlastních hádanek na všech zařízeních a u všech profilů.", { ok: "Smazat" });
    if (!ok) return;
    await app.deleteGenerated(puzzle.id);
    app.go("#/");
  }

  function announce(res) {
    if (res.levelAfter > res.levelBefore) toast(`Level ${res.levelAfter}!`, "good");
    res.challenges.forEach((ch, i) => setTimeout(() => toast(`Výzva splněna: ${ch.text}`, "good"), 2800 * (i + 1)));
  }

  function showSummary() {
    if (practice) {
      fill(summary, h("h2", {}, icon("check"), "Vyřešeno znovu"),
        h("p", { class: "note" }, `Nanečisto, nic se neukládá (chyby ${s.mistakes}, čas ${formatTime(s.time())}). Hádanka zůstává vyřešená v knize.`),
        h("a", { class: "button", href: "#/" }, "Zpět na seznam"));
      return;
    }
    const ev = award?.event ?? [...app.history].reverse().find(e => e.kind === "solve" && e.puzzle === puzzle.id);
    fill(summary, 
      h("h2", {}, icon("check"), s.solvedInBook ? "Vyřešeno v knize" : "Vyřešeno"),
      s.solvedInBook ? null : h("dl", {},
        h("dt", {}, "Chyby"), h("dd", {}, s.mistakes),
        h("dt", {}, "Nápovědy"), h("dd", {}, s.hints[0] + s.hints[1]),
        h("dt", {}, s.fromBook ? "Čas v aplikaci" : "Čas"), h("dd", {}, formatTime(s.elapsed))),
      ev ? h("p", { class: "xp-gain" }, `+${ev.xp} XP`, ev.replay ? h("small", {}, " (opakované vyřešení, 25 %)") : null) : null,
      award && award.levelAfter > award.levelBefore ? h("p", { class: "level-up" }, `Nový level ${award.levelAfter}!`) : null,
      s.fromBook ? h("p", { class: "note" }, `Navázáno na knihu${s.bookHint ? ", s nápovědou z knihy" : ""}. Do výzev na čas se nepočítá.`) : null,
      puzzle.number != null ? h("p", { class: "note" }, "Číslo z ★ karty si zapiš.") : null,
      puzzle.book ? null : h("a", { class: "button", href: "#/nova" }, "Další nová hádanka"),
      h("a", { class: "button", href: "#/" }, "Zpět na seznam"));
  }

  draw();
  if (opts.fromBook && fresh()) startBook();
  meadow(chosen(app).zvuky === "louka");
  return (keepRemote = false) => {   // called when leaving the screen
    meadow(false);
    document.removeEventListener("visibilitychange", onVisibility);
    if (!keepRemote) save();
  };   // called when leaving the screen
}
