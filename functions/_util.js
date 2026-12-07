// Shared helpers for the Any Link server code.

// No look-alike characters (no 0/o, 1/l/i).
export const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export const TAG_RE = /^[a-hj-km-np-z2-9]{4}$/;
export const CODE_RE = /^[a-hj-km-np-z2-9]{6}$/;
const URL_RE = /^https?:\/\/[^\s]+$/i;

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}

// Random string with no bias toward any character.
export function randomString(len) {
  const limit = 256 - (256 % ALPHABET.length);
  let out = "";
  while (out.length < len) {
    const bytes = new Uint8Array(len * 2);
    crypto.getRandomValues(bytes);
    for (const b of bytes) {
      if (b < limit && out.length < len) out += ALPHABET[b % ALPHABET.length];
    }
  }
  return out;
}

export async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}

// Finds the room named in the request and checks its secret key.
// Returns the room row, or null if the room or key is wrong.
export async function authRoom(request, env) {
  const tag = (request.headers.get("X-Room") || "").toLowerCase();
  const key = request.headers.get("X-Key") || "";
  if (!TAG_RE.test(tag) || key.length < 16 || key.length > 64) return null;
  const row = await env.DB.prepare("SELECT * FROM rooms WHERE tag = ?").bind(tag).first();
  if (!row) return null;
  if (row.key_hash !== await sha256(key)) return null;
  return row;
}

export function cleanUrlList(list, max, label) {
  if (!Array.isArray(list)) return { error: `${label} must be a list.` };
  const out = [];
  for (const item of list) {
    const u = String(item).trim();
    if (!u) continue;
    if (u.length > 2000 || !URL_RE.test(u)) {
      return { error: `Every link must start with http:// or https://. Check: ${u.slice(0, 40)}` };
    }
    out.push(u);
  }
  if (out.length > max) return { error: `${label} can hold up to ${max} links.` };
  return { list: out };
}

export function isHttpUrl(u) {
  return typeof u === "string" && URL_RE.test(u);
}
