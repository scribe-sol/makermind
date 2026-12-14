// /api/report  GET: the latest swarm report.  POST {report, sig}: a new report, signed by the dev wallet.
import { getStore } from "@netlify/blobs";
import { ed25519 } from "@noble/curves/ed25519";
import bs58 from "bs58";

const DEV = "9Zc5zJwdx7AERYbvX9KCwvehTnzWrdmAJioGLUp8SXKq";
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });

export default async (req) => {
  const store = getStore("makermind");
  if (req.method === "GET") {
    // ?signed=1 returns the exact signed text and its signature, so anyone can verify it against the dev wallet
    if (new URL(req.url).searchParams.get("signed")) {
      const s = await store.get("latest-signed", { type: "text" });
      return s ? new Response(s, { headers: { "content-type": "application/json", "cache-control": "no-store" } }) : json({ none: true });
    }
    const r = await store.get("latest", { type: "text" });
    return r ? new Response(r, { headers: { "content-type": "application/json", "cache-control": "no-store" } }) : json({ none: true });
  }
  if (req.method !== "POST") return json({ error: "method" }, 405);
  let b; try { b = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  if (typeof b?.report !== "string" || typeof b?.sig !== "string" || b.report.length > 400_000) return json({ error: "bad body" }, 400);
  let ok = false;
  try { ok = ed25519.verify(bs58.decode(b.sig), new TextEncoder().encode(b.report), bs58.decode(DEV)); } catch {}
  if (!ok) return json({ error: "bad signature" }, 401);
  let r; try { r = JSON.parse(b.report); } catch { return json({ error: "bad report" }, 400); }
  const prev = await store.get("latest", { type: "json" }).catch(() => null);
  if (prev?.at && r.at <= prev.at) return json({ ok: true, stale: true });
  await store.set("latest", b.report);
  await store.set("latest-signed", JSON.stringify({ report: b.report, sig: b.sig }));
  return json({ ok: true });
};

export const config = { path: "/api/report" };
