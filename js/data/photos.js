// Own photos of the characters (plan-napovedy.md kap. 4.2), unlocked at level 17 together with the generator.
//
// The picture itself is a separate file in the private data repository: photos/<id>.jpg (256 px square
// JPEG). Which pictures a character has and which one is shown is a synced record
//   photo/<name> = { uploads: [id, …], chosen: id | null }
// (chosen null = the default photo from the book's data, which can never be replaced or deleted).
// Pictures are kept in the device (cache/photo/<id>); new ones wait in cfg/photoUploads until the sync
// uploads them, and pictures chosen on another device are downloaded by the sync.

import * as gh from "./github.js";
import * as store from "./store.js";

export const SIZE = 256;
const recKey = name => `photo/${name}`;
const cacheKey = id => `cache/photo/${id}`;
const filePath = id => `photos/${id}.jpg`;

/** Square crop (centre), resize and JPEG-encode a picked image file: base64 without the data: prefix. */
export async function prepare(file) {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const canvas = Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE });
  canvas.getContext("2d").drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  const url = canvas.toDataURL("image/jpeg", 0.85);
  return url.slice(url.indexOf(",") + 1);
}

/** { uploads, chosen } of a character. */
export async function record(name) {
  const r = await store.get(recKey(name));
  return { uploads: r?.uploads ?? [], chosen: r?.chosen ?? null };
}

const src = b64 => `data:image/jpeg;base64,${b64}`;
/** The picture of an uploaded photo as a data URL, or null while it is not in this device yet. */
export async function picture(id) {
  const b64 = await store.get(cacheKey(id));
  return typeof b64 === "string" ? src(b64) : null;
}

/** Add a picture to a character and show it. */
export async function add(name, b64) {
  const id = `${Date.now().toString(36)}-${store.deviceId}`;
  await store.putRaw(cacheKey(id), b64);
  await store.setCfg("photoUploads", [...((await store.getCfg("photoUploads")) ?? []), id]);
  const r = await record(name);
  await store.put(recKey(name), { uploads: [...r.uploads, id], chosen: id });
  return id;
}

/** Show this picture (null: the default photo). */
export async function choose(name, id) {
  const r = await record(name);
  await store.put(recKey(name), { uploads: r.uploads, chosen: id });
}

/** Take an own picture away from a character (the file stays in the repository). */
export async function remove(name, id) {
  const r = await record(name);
  await store.put(recKey(name), { uploads: r.uploads.filter(x => x !== id), chosen: r.chosen === id ? null : r.chosen });
}

/** name -> data URL: the chosen own picture where there is one in the device, else the default photo. */
export async function effective(defaults) {
  const out = new Map(defaults);
  for (const [key, r] of await store.entries("photo/")) {
    if (!r.chosen) continue;
    const pic = await picture(r.chosen);
    if (pic) out.set(key.slice("photo/".length), pic);
  }
  return out;
}

/** Part of every sync run: upload waiting pictures, download the ones this device lacks.
 *  Returns true when a picture arrived (the screens should redraw). */
export async function syncFiles(token) {
  const waiting = (await store.getCfg("photoUploads")) ?? [];
  const uploaded = new Set();
  for (const id of waiting) {
    const b64 = await store.get(cacheKey(id));
    if (typeof b64 !== "string") { uploaded.add(id); continue; }
    try {
      await gh.writeBase64(token, filePath(id), b64, `photo ${id}`);
      uploaded.add(id);
    } catch (e) {
      if (e.status === 422 || e.status === 409) uploaded.add(id);    // 422: the file is already there
    }
  }
  // read the list again: a photo added during the uploads must stay queued
  await store.setCfg("photoUploads", ((await store.getCfg("photoUploads")) ?? []).filter(id => !uploaded.has(id)));
  let arrived = false;
  for (const [, r] of await store.entries("photo/")) {
    for (const id of r.uploads ?? []) {
      if (typeof (await store.get(cacheKey(id))) === "string") continue;
      try {
        await store.putRaw(cacheKey(id), await gh.readBase64(token, filePath(id)));
        arrived = true;
      } catch (e) {
        if (e.status !== 404) throw e;          // not uploaded yet by the other device: next time
      }
    }
  }
  return arrived;
}
