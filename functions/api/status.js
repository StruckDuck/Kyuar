import { json, authRoom } from "../_util.js";

// Everything the control panel shows: setup, counter, scanned codes, made codes.
export async function onRequestGet({ env, request }) {
  const room = await authRoom(request, env);
  if (!room) return json({ error: "Room not found or key not accepted." }, 401);

  const [assigned, codes] = await env.DB.batch([
    env.DB.prepare("SELECT code, url, scan_index, rescans FROM assignments WHERE room = ? ORDER BY scan_index DESC LIMIT 300").bind(room.tag),
    env.DB.prepare("SELECT code FROM codes WHERE room = ? ORDER BY rowid").bind(room.tag)
  ]);

  return json({
    tag: room.tag,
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
