import { json, authRoom } from "../_util.js";

// Reset performance: forget every assigned link and start the counter over.
// Made codes stay, so printed codes keep working for the next show.
export async function onRequestPost({ env, request }) {
  const room = await authRoom(request, env);
  if (!room) return json({ error: "Room not found or key not accepted." }, 401);

  await env.DB.batch([
    env.DB.prepare("DELETE FROM assignments WHERE room = ?").bind(room.tag),
    env.DB.prepare("UPDATE rooms SET counter = 0, last_active = ? WHERE tag = ?").bind(Date.now(), room.tag)
  ]);
  return json({ ok: true });
}
