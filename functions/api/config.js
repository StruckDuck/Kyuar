import { json, authRoom, cleanUrlList } from "../_util.js";

// Go live: saves the credibility count and both link lists.
export async function onRequestPut({ env, request }) {
  const room = await authRoom(request, env);
  if (!room) return json({ error: "Room not found or key not accepted." }, 401);

  let body;
  try { body = await request.json(); } catch { return json({ error: "Bad request." }, 400); }

  const proofCount = parseInt(body.proofCount, 10);
  if (!(proofCount >= 0 && proofCount <= 50)) return json({ error: "Credibility scans must be between 0 and 50." }, 400);

  const random = cleanUrlList(body.randomUrls, 200, "Misdirection links");
  if (random.error) return json({ error: random.error }, 400);
  const main = cleanUrlList(body.mainUrls, 100, "The Force");
  if (main.error) return json({ error: main.error }, 400);
  if (!random.list.length || !main.list.length) {
    return json({ error: "Add at least one misdirection link and one Force link." }, 400);
  }

  await env.DB.prepare("UPDATE rooms SET proof_count = ?, random_urls = ?, main_urls = ?, last_active = ? WHERE tag = ?")
    .bind(proofCount, JSON.stringify(random.list), JSON.stringify(main.list), Date.now(), room.tag).run();
  return json({ ok: true });
}
