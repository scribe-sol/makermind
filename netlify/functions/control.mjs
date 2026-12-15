// /api/control  GET: the latest kill-switch message.  POST {msg, sig}: a pause/resume message signed by the dev wallet.
// The keeper verifies the signature itself too, so nobody but the dev wallet can pause or resume the swarm.
import { getStore } from "@netlify/blobs";
import { ed25519 } from "@noble/curves/ed25519";
import bs58 from "bs58";

const DEV = "9Zc5zJwdx7AERYbvX9KCwvehTnzWrdmAJioGLUp8SXKq";
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const parse = (msg) => {
  const m = /^MakerMind control\naction: (pause|resume)\nreason: (.{0,140})\nat: (\d{13})$/.exec(msg);
  return m ? { action: m[1], reason: m[2], at: Number(m[3]) } : null;
};

export default async (req) => {
  const store = getStore("makermind");
  if (req.method === "GET") {
    const r = await store.get("control", { type: "text" });
    return r ? new Response(r, { headers: { "content-type": "application/json", "cache-control": "no-store" } }) : json({ none: true });
  }
  if (req.method !== "POST") return json({ error: "method" }, 405);
  let b; try { b = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  if (typeof b?.msg !== "string" || typeof b?.sig !== "string" || b.msg.length > 300) return json({ error: "bad body" }, 400);
  const c = parse(b.msg);
  if (!c) return json({ error: "bad message" }, 400);
  if (Math.abs(Date.now() - c.at) > 10 * 60_000) return json({ error: "message too old, sign a new one" }, 400);
  let ok = false;
  try { ok = ed25519.verify(bs58.decode(b.sig), new TextEncoder().encode(b.msg), bs58.decode(DEV)); } catch {}
  if (!ok) return json({ error: "not signed by the dev wallet" }, 401);
  const prev = await store.get("control", { type: "json" }).catch(() => null);
  const pc = prev?.msg ? parse(prev.msg) : null;
  if (pc && c.at <= pc.at) return json({ error: "older than the current setting" }, 409);
  await store.set("control", JSON.stringify({ msg: b.msg, sig: b.sig }));
  return json({ ok: true, ...c });
};

export const config = { path: "/api/control" };
