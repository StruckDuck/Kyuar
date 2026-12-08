import { json, authRoom } from "../_util.js";

// Setlists live in the room so they follow the performer to any device.
// Each save carries the revision it was based on. If another device saved in
// the meantime, the save is refused and the newer list is sent back instead.

const MAX_ITEMS = 50;
const MAX_BYTES = 150000;

const supported = room => room.setlists_rev !== undefined;

function read(room) {
  let data = {};
  try { if (room.setlists) data = JSON.parse(room.setlists); } catch { /* treat as empty */ }
  return {
    rev: room.setlists_rev || 0,
    active: data.active || null,
    items: Array.isArray(data.items) ? data.items : []
  };
}

const text = (v, max) => typeof v === "string" && v.length <= max;

function cleanItems(list) {
  if (!Array.isArray(list)) return { error: "Setlists must be a list." };
  if (list.length > MAX_ITEMS) return { error: `A room can hold up to ${MAX_ITEMS} setlists. Delete some to save more.` };
  const out = [], ids = new Set();
  for (const p of list) {
    if (!p || typeof p !== "object") return { error: "Bad setlist." };
    const n = Number.isInteger(p.proofCount) ? p.proofCount : parseInt(p.proofCount, 10);
    if (!text(p.id, 60) || !p.id || ids.has(p.id)) return { error: "Bad setlist." };
    if (!text(p.name, 80) || !p.name.trim()) return { error: "Every setlist needs a name." };
    if (!text(p.savedAt, 40)) return { error: "Bad setlist." };
    if (!(n >= 0 && n <= 50)) return { error: "Bad setlist." };
    const randomUrls = p.randomUrls == null ? "" : p.randomUrls;
    const mainUrls = p.mainUrls == null ? "" : p.mainUrls;
    const notes = p.notes == null ? "" : p.notes;
    if (!text(randomUrls, 60000) || !text(mainUrls, 60000) || !text(notes, 2000)) return { error: "A setlist is too long." };
    ids.add(p.id);
    out.push({ id: p.id, name: p.name, savedAt: p.savedAt, proofCount: n, randomUrls, mainUrls, notes });
  }
  return { list: out };
}

export async function onRequestGet({ env, request }) {
  const room = await authRoom(request, env);
  if (!room) return json({ error: "Room not found or key not accepted." }, 401);
  if (!supported(room)) return json({ supported: false });
  return json({ supported: true, ...read(room) });
}

export async function onRequestPut({ env, request }) {
  const room = await authRoom(request, env);
  if (!room) return json({ error: "Room not found or key not accepted." }, 401);
  if (!supported(room)) return json({ error: "Setlist sync isn't switched on for this app yet." }, 501);

  let body;
  try { body = await request.json(); } catch { return json({ error: "Bad request." }, 400); }

  const baseRev = body.baseRev;
  if (!Number.isInteger(baseRev) || baseRev < 0) return json({ error: "Bad request." }, 400);

  const items = cleanItems(body.items);
  if (items.error) return json({ error: items.error }, 400);
  const active = body.active && items.list.some(p => p.id === body.active) ? body.active : null;

  const payload = JSON.stringify({ active, items: items.list });
  if (new TextEncoder().encode(payload).length > MAX_BYTES) {
    return json({ error: "Your setlists are too big to save. Delete some to make room." }, 413);
  }

  const res = await env.DB.prepare(
    "UPDATE rooms SET setlists = ?, setlists_rev = setlists_rev + 1, last_active = ? WHERE tag = ? AND setlists_rev = ?"
  ).bind(payload, Date.now(), room.tag, baseRev).run();

  if (!res.meta || res.meta.changes !== 1) {
    // Another device saved first. Send back what is stored now.
    const fresh = await env.DB.prepare("SELECT setlists, setlists_rev FROM rooms WHERE tag = ?").bind(room.tag).first();
    return json({ error: "Setlists changed on another device.", conflict: true, ...read(fresh || {}) }, 409);
  }
  return json({ ok: true, rev: baseRev + 1 });
}
