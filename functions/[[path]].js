import { json, TAG_RE, CODE_RE, isHttpUrl } from "./_util.js";

// Every address that isn't a real file or an API call lands here.
// A scan link looks like /k7m2xq4pzt: 4 characters for the room, 6 for the code.

function page(message, status, retry = false) {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0"><meta name="robots" content="noindex">
<title>Loading</title><style>
body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;
background:#000;color:#8a8a8a;font:15px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding:24px;text-align:center}
a{color:#fff;border:1px solid #333;background:#111;padding:12px 28px;border-radius:10px;text-decoration:none;font-weight:600}
</style></head><body><div>${message}</div>${retry ? '<a href="">Try again</a>' : ""}</body></html>`;
  return new Response(html, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

function testPage(num) {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0"><meta name="robots" content="noindex">
<title>Test</title><style>
body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;
background:#000;color:#fff;font:15px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;text-align:center;padding:24px}
.l{color:#8a8a8a;letter-spacing:2px;text-transform:uppercase;font-size:13px}
.n{font-size:120px;font-weight:700;line-height:1;font-variant-numeric:tabular-nums}
.f{color:#555;font-size:12px;margin-top:18px}
</style></head><body><div class="l">Code</div><div class="n">${Number(num) || "?"}</div>
<div class="f">Test mode. Nothing was used up.</div></body></html>`;
  return new Response(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/+|\/+$/g, "").toLowerCase();

  if (path.startsWith("api/")) return json({ error: "Not found." }, 404);

  const id = path;
  const looksLikeCode = id.length === 10 && TAG_RE.test(id.slice(0, 4)) && CODE_RE.test(id.slice(4));
  if (!looksLikeCode) return env.ASSETS.fetch(request); // front page, control panel, files

  // Link previewers and bots must not use up a place in the order.
  if (request.method === "HEAD") return new Response(null, { status: 200, headers: { "Cache-Control": "no-store" } });
  if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });

  const result = await scan(context, id.slice(0, 4), id.slice(4));
  if (result.status === "ok") {
    return new Response(null, {
      status: 302,
      headers: { Location: result.url, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" }
    });
  }
  if (result.status === "test") return testPage(result.num);
  if (result.status === "busy") return page("Couldn't connect. Check your signal and try again.", 503, true);
  if (result.status === "unconfigured") return page("Not set up yet.", 404);
  return page("This code isn't set up.", 404);
}

async function scan({ env, waitUntil }, tag, code) {
  const db = env.DB;
  const now = Date.now();

  try {
    // Is this a made code, and does it already have a link? Also: is test mode on?
    // (If the database hasn't had the test mode update yet, the first query fails
    // and the second one does the same job without it.)
    let row;
    try {
      row = await db.prepare(LOOKUP + LOOKUP_REST).bind(tag, code).first();
    } catch (e) {
      row = await db.prepare(LOOKUP_OLD + LOOKUP_REST).bind(tag, code).first();
    }
    if (!row) return { status: "unknown" };

    // Test mode: show the code's number. Nothing is assigned or used up.
    if (row.test_until && row.test_until > now) {
      waitUntil(db.prepare(
        "INSERT INTO test_scans (room, code, count, last_at) VALUES (?, ?, 1, ?) ON CONFLICT (room, code) DO UPDATE SET count = count + 1, last_at = excluded.last_at"
      ).bind(tag, code, now).run().catch(() => {}));
      return { status: "test", num: row.num };
    }

    // Seen before: same link every time.
    if (row.url) {
      waitUntil(db.prepare("UPDATE assignments SET rescans = rescans + 1 WHERE room = ? AND code = ?").bind(tag, code).run());
      return isHttpUrl(row.url) ? { status: "ok", url: row.url } : { status: "unknown" };
    }

    // New code: claim the next place in the order. The whole choice happens
    // inside one database step, so scans at the same moment can never take
    // the same place or the same misdirection link.
    try {
      await db.batch([
        db.prepare(CLAIM_SQL).bind(code, now, tag, code, code),
        db.prepare("UPDATE rooms SET counter = (SELECT COUNT(*) FROM assignments WHERE room = ?), last_active = ? WHERE tag = ?")
          .bind(tag, now, tag)
      ]);
    } catch (e) {
      // Nothing to hand out (the room has no links for this stage yet).
      const room = await db.prepare("SELECT random_urls, main_urls FROM rooms WHERE tag = ?").bind(tag).first();
      if (!room || (JSON.parse(room.random_urls).length === 0 && JSON.parse(room.main_urls).length === 0)) {
        return { status: "unconfigured" };
      }
      throw e;
    }

    const got = await db.prepare("SELECT url FROM assignments WHERE room = ? AND code = ?").bind(tag, code).first();
    if (!got) return { status: "unconfigured" };
    return isHttpUrl(got.url) ? { status: "ok", url: got.url } : { status: "unconfigured" };
  } catch (e) {
    return { status: "busy" };
  }
}

const NUM = "(SELECT COUNT(*) FROM codes c2 WHERE c2.room = c.room AND c2.rowid <= c.rowid) AS num";
const LOOKUP = `SELECT a.url, r.test_until, ${NUM}`;
const LOOKUP_OLD = `SELECT a.url, 0 AS test_until, ${NUM}`;
const LOOKUP_REST = " FROM codes c JOIN rooms r ON r.tag = c.room LEFT JOIN assignments a ON a.room = c.room AND a.code = c.code WHERE c.room = ? AND c.code = ?";

// Picks the link for a brand new code:
//  - during the force: the next reveal link, in order
//  - otherwise: a misdirection link nobody has had yet, or if they're all used, any of them
const FORCE_NOW = "(r.counter >= r.proof_count AND r.counter - r.proof_count < json_array_length(r.main_urls))";
const UNUSED = "SELECT value FROM json_each(r.random_urls) WHERE value NOT IN (SELECT url FROM assignments WHERE room = r.tag AND fresh = 1)";
const CLAIM_SQL = `
INSERT INTO assignments (room, code, url, scan_index, fresh, assigned_at)
SELECT r.tag, ?,
  CASE WHEN ${FORCE_NOW}
    THEN json_extract(r.main_urls, '$[' || (r.counter - r.proof_count) || ']')
    ELSE COALESCE(
      (${UNUSED} ORDER BY random() LIMIT 1),
      (SELECT value FROM json_each(r.random_urls) ORDER BY random() LIMIT 1))
  END,
  r.counter,
  CASE WHEN NOT ${FORCE_NOW} AND EXISTS (${UNUSED}) THEN 1 ELSE 0 END,
  ?
FROM rooms r
WHERE r.tag = ?
  AND EXISTS (SELECT 1 FROM codes WHERE room = r.tag AND code = ?)
  AND NOT EXISTS (SELECT 1 FROM assignments WHERE room = r.tag AND code = ?)`;
