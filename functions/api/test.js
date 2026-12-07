import { json, authRoom } from "../_util.js";

const TEST_MINUTES = 30;

// Test mode: for a limited time, scanning a code shows its number and uses nothing up.
// Actions: start (clears old checks), extend (restarts the timer), stop, clear (forget the checks).
export async function onRequestPost({ env, request }) {
  const room = await authRoom(request, env);
  if (!room) return json({ error: "Room not found or key not accepted." }, 401);

  let body;
  try { body = await request.json(); } catch { return json({ error: "Bad request." }, 400); }
  const action = body.action;
  const now = Date.now();
  const until = now + TEST_MINUTES * 60000;

  try {
    if (action === "start") {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM test_scans WHERE room = ?").bind(room.tag),
        env.DB.prepare("UPDATE rooms SET test_until = ?, last_active = ? WHERE tag = ?").bind(until, now, room.tag)
      ]);
      return json({ ok: true, testUntil: until });
    }
    if (action === "extend") {
      await env.DB.prepare("UPDATE rooms SET test_until = ?, last_active = ? WHERE tag = ? AND test_until > ?")
        .bind(until, now, room.tag, now).run();
      return json({ ok: true });
    }
    if (action === "stop") {
      await env.DB.prepare("UPDATE rooms SET test_until = 0 WHERE tag = ?").bind(room.tag).run();
      return json({ ok: true });
    }
    if (action === "clear") {
      await env.DB.prepare("DELETE FROM test_scans WHERE room = ?").bind(room.tag).run();
      return json({ ok: true });
    }
  } catch (e) {
    return json({ error: "Test mode needs a database update first. See migrate-test-mode.sql." }, 500);
  }
  return json({ error: "Unknown action." }, 400);
}
