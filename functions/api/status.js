import { json, authRoom } from "../_util.js";

// Everything the control panel shows: setup, counter, scanned codes, made codes.
export async function onRequestGet({ env, request }) {
  const room = await authRoom(request, env);
  if (!room) return json({ error: "Room not found or key not accepted." }, 401);

  const [assigned, codes] = await env.DB.batch([
    env.DB.prepare("SELECT code, url, scan_index, rescans FROM assignments WHERE room = ? ORDER BY scan_index DESC LIMIT 300").bind(room.tag),
    env.DB.prepare("SELECT code FROM codes WHERE room = ? ORDER BY rowid").bind(room.tag)
  ]);

  // Test mode checklist. Quietly empty until the database has been updated for it.
  let tests = [];
  try {
    const t = await env.DB.prepare("SELECT code, count, last_at FROM test_scans WHERE room = ?").bind(room.tag).all();
    tests = t.results.map(r => ({ code: r.code, count: r.count, lastAt: r.last_at }));
  } catch (e) { /* not updated yet */ }

  return json({
    tag: room.tag,
    serverNow: Date.now(),
    testUntil: room.test_until || 0,
    setlistsRev: room.setlists_rev,
    tests,
    config: {
      proofCount: room.proof_count,
      randomUrls: JSON.parse(room.random_urls),
      mainUrls: JSON.parse(room.main_urls)
    },
    counter: room.counter,
    assignments: assigned.results.map(r => ({ code: r.code, url: r.url, scanIndex: r.scan_index, rescans: r.rescans })),
    codes: codes.results.map(r => r.code)
  });
}
