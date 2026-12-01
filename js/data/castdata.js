// Own characters and quotes (aplikace/plan-menu-postavy.md kap. 4), all synced records:
//   cast/<id>        { name, group, quotes: [] }   an own character
//   castEdit/<name>  { added: [], hidden: [] }     own quotes added to an original character, originals hidden
//   quote/<id>       { text }                      an own general quote
//   quoteHide/<key>  { text }                      an original general quote hidden
// Book puzzles never change; generated puzzles use the effective cast and quotes. Originals are never
// deleted, only hidden (and can be shown again). Collection and challenges count only the originals.

import * as store from "./store.js";

const newId = () => `${Date.now().toString(36)}-${store.deviceId}`;
function hashKey(text) {
  let h = 0x811c9dc5;   // FNV-1a
  for (const ch of text) { h ^= ch.codePointAt(0); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

/** Everything the player changed: { own, edits, ownQuotes, hidden }. */
export async function load() {
  const own = (await store.entries("cast/")).map(([k, v]) => ({ id: k.slice(5), name: v.name, group: v.group, quotes: v.quotes ?? [] }));
  const edits = new Map((await store.entries("castEdit/")).map(([k, v]) => [k.slice(9), { added: v.added ?? [], hidden: v.hidden ?? [] }]));
  const ownQuotes = (await store.entries("quote/")).map(([k, v]) => ({ id: k.slice(6), text: v.text }));
  const hidden = new Set((await store.entries("quoteHide/")).map(([, v]) => v.text));
  own.sort((a, b) => a.name.localeCompare(b.name, "cs"));
  return { own, edits, ownQuotes, hidden };
}

/** Characters for the generator: originals with their quote changes, then own characters. */
export function effectiveCast(original, d) {
  const out = original.map(c => {
    const e = d.edits.get(c.name);
    if (!e) return c;
    return { ...c, quotes: [...c.quotes.filter(q => !e.hidden.includes(q)), ...e.added] };
  });
  for (const c of d.own) out.push({ name: c.name, group: c.group, quotes: c.quotes, alwaysQuote: false, own: true });
  return out;
}

/** General quotes for the generator: originals not hidden, then own ones. */
export function effectiveQuotes(original, d) {
  return [...original.filter(q => !d.hidden.has(q.text)), ...d.ownQuotes.map(q => ({ text: q.text, category: "vlastni" }))];
}

const clean = list => [...new Set(list.map(s => s.trim()).filter(Boolean))];

// ---- original characters: own quotes added, originals hidden ----

async function edit(name, fn) {
  const cur = (await store.get(`castEdit/${name}`)) ?? {};
  const next = fn({ added: cur.added ?? [], hidden: cur.hidden ?? [] });
  await store.put(`castEdit/${name}`, { added: clean(next.added), hidden: clean(next.hidden) });
}
export const addQuote = (name, text) => edit(name, e => ({ ...e, added: [...e.added, text] }));
export const changeAddedQuote = (name, old, text) => edit(name, e => ({ ...e, added: e.added.map(q => (q === old ? text : q)) }));
export const removeAddedQuote = (name, text) => edit(name, e => ({ ...e, added: e.added.filter(q => q !== text) }));
export const hideQuote = (name, text, hide) =>
  edit(name, e => ({ ...e, hidden: hide ? [...e.hidden, text] : e.hidden.filter(q => q !== text) }));

// ---- own characters ----

export async function saveCharacter(id, { name, group, quotes }) {
  id ??= newId();
  const prev = await store.get(`cast/${id}`);
  await store.put(`cast/${id}`, { name: name.trim(), group: group.trim(), quotes: clean(quotes) });
  // a renamed character keeps its photos (they are kept by name)
  if (prev && prev.name !== name.trim()) {
    const photo = await store.get(`photo/${prev.name}`);
    if (photo) {
      await store.put(`photo/${name.trim()}`, { uploads: photo.uploads ?? [], chosen: photo.chosen ?? null });
      await store.del(`photo/${prev.name}`);
    }
  }
  return id;
}
export async function deleteCharacter(id) {
  const prev = await store.get(`cast/${id}`);
  await store.del(`cast/${id}`);
  if (prev && await store.get(`photo/${prev.name}`)) await store.del(`photo/${prev.name}`);
}

// ---- general quotes ----

export async function saveOwnQuote(id, text) {
  id ??= newId();
  await store.put(`quote/${id}`, { text: text.trim() });
  return id;
}
export const deleteOwnQuote = id => store.del(`quote/${id}`);
export async function hideGeneral(text, hide) {
  const key = `quoteHide/${hashKey(text)}`;
  if (hide) await store.put(key, { text });
  else if (await store.get(key)) await store.del(key);
}
