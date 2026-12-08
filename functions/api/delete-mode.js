import { json, authRoom } from "../_util.js";

const MINUTES = 5;

// Delete mode: for 5 minutes, scanning a code asks whether to delete it (or restore it).
// Only available while the trick is reset, so no place in the order can be lost.
// Actions: start, stop.
export async function onRequestPost({ env, request }) {
  const room = await authRoom(request, env);
  if (!room) return json({ error: "Room not found or key not accepted." }, 401);

  let body;
  try { body = await request.json(); } catch { return json({ error: "Bad request." }, 400); }
  const now = Date.now();

  try {
    if (body.action === "start") {
      const used = (await env.DB.prepare("SELECT COUNT(*) AS n FROM assignments WHERE room = ?").bind(room.tag).first()).n;
      if (used) return json({ error: "Reset the trick first. Delete mode only works before any code has been scanned." }, 400);
      const until = now + MINUTES * 60000;
      await env.DB.prepare("UPDATE rooms SET delete_until = ?, last_active = ? WHERE tag = ?").bind(until, now, room.tag).run();
      return json({ ok: true, deleteUntil: until });
    }
    if (body.action === "stop") {
      await env.DB.prepare("UPDATE rooms SET delete_until = 0 WHERE tag = ?").bind(room.tag).run();
      return json({ ok: true });
    }
  } catch (e) {
    return json({ error: "Delete mode needs a database update first. See migrate-delete-mode.sql." }, 500);
  }
  return json({ error: "Unknown action." }, 400);
}
