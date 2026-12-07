import { json, randomString, sha256 } from "../_util.js";

// Creates a new private room. Returns its public tag and its secret key.
// The key is shown to the person once; only a fingerprint of it is stored.
export async function onRequestPost({ env }) {
  const now = Date.now();

  // Now and then, sweep out rooms nobody has touched in six months.
  if (Math.random() < 0.05) {
    const cutoff = now - 180 * 86400000;
    try {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM assignments WHERE room IN (SELECT tag FROM rooms WHERE last_active < ?)").bind(cutoff),
        env.DB.prepare("DELETE FROM codes WHERE room IN (SELECT tag FROM rooms WHERE last_active < ?)").bind(cutoff),
        env.DB.prepare("DELETE FROM rooms WHERE last_active < ?").bind(cutoff)
      ]);
      await env.DB.prepare("DELETE FROM test_scans WHERE room NOT IN (SELECT tag FROM rooms)").run().catch(() => {});
    } catch (e) { /* cleanup is best effort */ }
  }

  const key = randomString(24);
  const hash = await sha256(key);
  for (let i = 0; i < 8; i++) {
    const tag = randomString(4);
    try {
      await env.DB.prepare("INSERT INTO rooms (tag, key_hash, created_at, last_active) VALUES (?, ?, ?, ?)")
        .bind(tag, hash, now, now).run();
      return json({ tag, key });
    } catch (e) { /* tag already taken, try another */ }
  }
  return json({ error: "Could not create a room. Please try again." }, 503);
}
