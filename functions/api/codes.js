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
