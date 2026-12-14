// /api/archive  GET: the evolution archive.  POST {report, sig}: a new archive, signed by the dev wallet.
import { getStore } from "@netlify/blobs";
import { ed25519 } from "@noble/curves/ed25519";
import bs58 from "bs58";

const DEV = "9Zc5zJwdx7AERYbvX9KCwvehTnzWrdmAJioGLUp8SXKq";
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export default async (req) => {
  const store = getStore("makermind");
  if (req.method === "GET") {
    const r = await store.get("archive", { type: "text" });
    return r ? new Response(r, { headers: { "content-type": "application/json", "cache-control": "no-store" } }) : json({ none: true });
  }
  if (req.method !== "POST") return json({ error: "method" }, 405);
  let b; try { b = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  if (typeof b?.report !== "string" || typeof b?.sig !== "string" || b.report.length > 1_500_000) return json({ error: "bad body" }, 400);
  let ok = false;
  try { ok = ed25519.verify(bs58.decode(b.sig), new TextEncoder().encode(b.report), bs58.decode(DEV)); } catch {}
  if (!ok) return json({ error: "bad signature" }, 401);
  let r; try { r = JSON.parse(b.report); } catch { return json({ error: "bad report" }, 400); }
  const prev = await store.get("archive", { type: "json" }).catch(() => null);
  if (prev?.at && r.at <= prev.at) return json({ ok: true, stale: true });
  await store.set("archive", b.report);
  return json({ ok: true });
};

export const config = { path: "/api/archive" };
