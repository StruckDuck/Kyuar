import { json, authRoom, randomString } from "../_util.js";

const MAX_CODES = 200;

// Makes a batch of new codes for this room. Only made codes can be scanned,
// so a stranger can't use up your places in the order with made-up links.
export async function onRequestPost({ env, request }) {
  const room = await authRoom(request, env);
  if (!room) return json({ error: "Room not found or key not accepted." }, 401);

  let body;
  try { body = await request.json(); } catch { return json({ error: "Bad request." }, 400); }
  const count = Math.max(1, Math.min(50, parseInt(body.count, 10) || 1));

  let have;
  try { have = (await env.DB.prepare("SELECT COUNT(*) AS n FROM codes WHERE room = ? AND deleted_at = 0").bind(room.tag).first()).n; }
  catch (e) { have = (await env.DB.prepare("SELECT COUNT(*) AS n FROM codes WHERE room = ?").bind(room.tag).first()).n; }
  if (have + count > MAX_CODES) {
    return json({ error: `A room can hold up to ${MAX_CODES} codes. You have ${have}.` }, 400);
  }

  const now = Date.now();
  const made = new Set();
  while (made.size < count) made.add(randomString(6));

  await env.DB.batch([
    ...[...made].map(code =>
      env.DB.prepare("INSERT OR IGNORE INTO codes (room, code, created_at) VALUES (?, ?, ?)").bind(room.tag, code, now)),
    env.DB.prepare("UPDATE rooms SET last_active = ? WHERE tag = ?").bind(now, room.tag)
  ]);
  return json({ made: [...made] });
}

// Delete every code in the room. Needs the exact confirmation word, and only
// works while the trick is reset, so no place in the order can be lost.
export async function onRequestDelete({ env, request }) {
  const room = await authRoom(request, env);
  if (!room) return json({ error: "Room not found or key not accepted." }, 401);

  let body;
  try { body = await request.json(); } catch { return json({ error: "Bad request." }, 400); }
  if (body.confirm !== "DeLeTe") return json({ error: "Type DeLeTe exactly to confirm." }, 400);

  const used = (await env.DB.prepare("SELECT COUNT(*) AS n FROM assignments WHERE room = ?").bind(room.tag).first()).n;
  if (used) return json({ error: "Reset the trick first. Codes can only be deleted before any code has been scanned." }, 400);

  await env.DB.batch([
    env.DB.prepare("DELETE FROM codes WHERE room = ?").bind(room.tag),
    env.DB.prepare("UPDATE rooms SET delete_until = 0, last_active = ? WHERE tag = ?").bind(Date.now(), room.tag)
  ]).catch(async () => {
    // database not updated for delete mode yet
    await env.DB.prepare("DELETE FROM codes WHERE room = ?").bind(room.tag).run();
  });
  return json({ ok: true });
}
