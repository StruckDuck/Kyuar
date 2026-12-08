import { json, TAG_RE, CODE_RE, isHttpUrl } from "./_util.js";

// Every address that isn't a real file or an API call lands here.
const DELETE_KEEP_MS = 24 * 60 * 60 * 1000;   // a deleted code can be restored for 24 hours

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

const DARK_CSS = `body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;
background:#000;color:#cfcfcf;font:16px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding:24px;text-align:center}
p{margin:0;max-width:320px;line-height:1.45}.note{color:#8a8a8a;font-size:14px}
form{display:flex;gap:10px}button{font:inherit;font-weight:600;border-radius:10px;padding:12px 26px;border:1px solid #333;background:#111;color:#fff}
button.go{background:#fff;color:#000;border-color:#fff}`;

function html(body, title, status = 200) {
  const doc = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0"><meta name="robots" content="noindex">
<title>${title}</title><style>${DARK_CSS}</style></head><body>${body}</body></html>`;
  return new Response(doc, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

// What anyone sees for a code that isn't active: unknown, deleted, or not set up.
function notFound() {
  const doc = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0"><meta name="robots" content="noindex">
<title>404</title><style>
body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;
background:#fff;color:#202124;font:16px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding:24px;text-align:center}
h1{font-size:64px;margin:0;font-weight:500}p{margin:0;color:#5f6368}
</style></head><body><h1>404</h1><p>This site isn't available.</p></body></html>`;
  return new Response(doc, { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

function confirmPage(kind) {
  const del = kind === "delete";
  return html(`<p><strong>${del ? "Delete this code?" : "Restore this code?"}</strong></p>
<p class="note">${del
    ? "Rescan this code in delete mode within 24 hours to restore it."
    : "It goes back into your list and works again."}</p>
<form method="POST"><button name="do" value="cancel" type="submit">Cancel</button>
<button class="go" name="do" value="${kind}" type="submit">${del ? "Delete" : "Restore"}</button></form>`, del ? "Delete" : "Restore");
}

function donePage(text, note) {
  return html(`<p><strong>${text}</strong></p>${note ? `<p class="note">${note}</p>` : ""}`, "Done");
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
  const tag = id.slice(0, 4), code = id.slice(4);

  if (request.method === "POST") return act(context, tag, code);
  if (request.method !== "GET") return new Response("Method not allowed", { status: 405 });

  const result = await scan(context, tag, code);
  if (result.status === "ok") {
    return new Response(null, {
      status: 302,
      headers: { Location: result.url, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" }
    });
  }
  if (result.status === "confirm-delete") return confirmPage("delete");
  if (result.status === "confirm-restore") return confirmPage("restore");
  if (result.status === "used") return donePage("Reset the trick first.", "Delete mode only works before any code has been scanned.");
  if (result.status === "busy") return page("Couldn't connect. Check your signal and try again.", 503, true);
  return notFound();
}

// The Delete / Restore / Cancel buttons on the confirm page.
async function act({ env, request }, tag, code) {
  const db = env.DB;
  const now = Date.now();
  let choice = "";
  try { choice = String((await request.formData()).get("do") || ""); } catch {}
  if (choice === "cancel") return donePage("Nothing changed.");
  if (choice !== "delete" && choice !== "restore") return notFound();
  try {
    let res;
    if (choice === "delete") {
      res = await db.prepare(
        `UPDATE codes SET deleted_at = ? WHERE room = ? AND code = ? AND deleted_at = 0
         AND EXISTS (SELECT 1 FROM rooms WHERE tag = ? AND delete_until > ?)
         AND NOT EXISTS (SELECT 1 FROM assignments WHERE room = ?)`
      ).bind(now, tag, code, tag, now, tag).run();
    } else {
      res = await db.prepare(
        `UPDATE codes SET deleted_at = 0 WHERE room = ? AND code = ? AND deleted_at > ?
         AND EXISTS (SELECT 1 FROM rooms WHERE tag = ? AND delete_until > ?)`
      ).bind(tag, code, now - DELETE_KEEP_MS, tag, now).run();
    }
    if (!res.meta || !res.meta.changes) return notFound();   // mode ran out, or nothing to do
    return choice === "delete"
      ? donePage("Deleted.", "You can throw this code away.")
      : donePage("Restored.", "This code works again.");
  } catch (e) {
    return page("Couldn't connect. Check your signal and try again.", 503, true);
  }
}

async function scan({ env, waitUntil }, tag, code) {
  const db = env.DB;
  const now = Date.now();

  try {
    // Is this a made code, does it already have a link, and is delete mode on?
    // (If the database hasn't had the delete mode update yet, the first query fails
    // and the second one does the same job without it.)
    let row;
    try {
      row = await db.prepare(LOOKUP + LOOKUP_REST).bind(tag, code).first();
    } catch (e) {
      row = await db.prepare(LOOKUP_OLD + LOOKUP_REST).bind(tag, code).first();
    }
    if (!row) return { status: "unknown" };

    const recentlyDeleted = row.deleted_at > 0 && row.deleted_at > now - DELETE_KEEP_MS;
    const modeOn = row.delete_until > now;
    if (row.deleted_at > 0) return modeOn && recentlyDeleted ? { status: "confirm-restore" } : { status: "unknown" };
    if (modeOn) return row.url ? { status: "used" } : { status: "confirm-delete" };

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

const LOOKUP = "SELECT a.url, c.deleted_at, r.delete_until";
const LOOKUP_OLD = "SELECT a.url, 0 AS deleted_at, 0 AS delete_until";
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
