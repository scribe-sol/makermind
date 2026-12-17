// Shared code for the MakerMind functions. Not a function itself (it lives outside netlify/functions);
// esbuild bundles it into each function that imports it.
// Every handler is built by a factory that takes the dev public key, so tests can inject a test key.
// Production always passes DEV below.
import { getStore } from "@netlify/blobs";
import { ed25519 } from "@noble/curves/ed25519";
import bs58 from "bs58";

export const DEV = "9Zc5zJwdx7AERYbvX9KCwvehTnzWrdmAJioGLUp8SXKq";
export const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json", "cache-control": "no-store" } });
export const raw = (t) => new Response(t, { headers: { "content-type": "application/json", "cache-control": "no-store" } });

export const verifySig = (sig, text, pubkey) => {
  try { return ed25519.verify(bs58.decode(sig), new TextEncoder().encode(text), bs58.decode(pubkey)); } catch { return false; }
};
// A Solana public key / mint: base58 that decodes to exactly 32 bytes.
export const isKey = (s) => {
  if (typeof s !== "string" || s.length < 32 || s.length > 44) return false;
  try { return bs58.decode(s).length === 32; } catch { return false; }
};

export async function readRegistry(store) {
  const r = await store.get("registry", { type: "json" }).catch(() => null);
  return r && Array.isArray(r.swarms) ? r : { swarms: [], lastAt: 0 };
}
export async function findSwarm(store, mint) {
  return (await readRegistry(store)).swarms.find((s) => s.mint === mint) || null;
}

// ---------- /api/report and /api/archive ----------
// kind: "report" (MIND keys latest / latest-signed, 400 KB) or "archive" (MIND key archive, 1.5 MB).
export function makeReportHandler({ dev = DEV, kind = "report" } = {}) {
  const isReport = kind === "report";
  const MAX = isReport ? 400_000 : 1_500_000;
  const KEY = isReport ? "latest" : "archive";
  const pKey = (mint) => (isReport ? "swarm:" : "archive:") + mint;
  return async (req) => {
    const store = getStore("makermind");
    const url = new URL(req.url);
    const coinQ = url.searchParams.get("coin");
    if (req.method === "GET") {
      if (coinQ) {
        // Partner swarm. Only served while the coin is in the registry.
        if (!isKey(coinQ) || !(await findSwarm(store, coinQ))) return json({ none: true });
        if (isReport && url.searchParams.get("signed")) {
          const s = await store.get("swarm-signed:" + coinQ, { type: "text" });
          return s ? raw(s) : json({ none: true });
        }
        const r = await store.get(pKey(coinQ), { type: "text" });
        return r ? raw(r) : json({ none: true });
      }
      // MIND: exactly as before.
      // ?signed=1 returns the exact signed text and its signature, so anyone can verify it against the dev wallet
      if (isReport && url.searchParams.get("signed")) {
        const s = await store.get("latest-signed", { type: "text" });
        return s ? raw(s) : json({ none: true });
      }
      const r = await store.get(KEY, { type: "text" });
      return r ? raw(r) : json({ none: true });
    }
    if (req.method !== "POST") return json({ error: "method" }, 405);
    let b; try { b = await req.json(); } catch { return json({ error: "bad json" }, 400); }
    if (typeof b?.report !== "string" || typeof b?.sig !== "string" || b.report.length > MAX) return json({ error: "bad body" }, 400);

    if (!b.coin) {
      // MIND: exactly as before (signed by the dev wallet).
      if (!verifySig(b.sig, b.report, dev)) return json({ error: "bad signature" }, 401);
      let r; try { r = JSON.parse(b.report); } catch { return json({ error: "bad report" }, 400); }
      const prev = await store.get(KEY, { type: "json" }).catch(() => null);
      if (prev?.at && r.at <= prev.at) return json({ ok: true, stale: true });
      await store.set(KEY, b.report);
      if (isReport) await store.set("latest-signed", JSON.stringify({ report: b.report, sig: b.sig }));
      return json({ ok: true });
    }

    // Partner swarm: coin must be registered, and the report signed by that coin's swarm wallet.
    if (!isKey(b.coin)) return json({ error: "bad coin" }, 400);
    const entry = await findSwarm(store, b.coin);
    if (!entry) return json({ error: "coin not in registry" }, 404);
    if (!verifySig(b.sig, b.report, entry.swarm)) return json({ error: "bad signature" }, 401);
    let r; try { r = JSON.parse(b.report); } catch { return json({ error: "bad report" }, 400); }
    if (!r || typeof r !== "object" || r.mint !== b.coin || r.swarm !== entry.swarm) return json({ error: "report does not match the registry" }, 400);
    if (typeof r.at !== "number" || !isFinite(r.at)) return json({ error: "bad report" }, 400);
    const prev = await store.get(pKey(b.coin), { type: "json" }).catch(() => null);
    if (prev?.at && r.at <= prev.at) return json({ ok: true, stale: true });
    await store.set(pKey(b.coin), b.report);
    if (isReport) await store.set("swarm-signed:" + b.coin, JSON.stringify({ report: b.report, sig: b.sig }));
    return json({ ok: true });
  };
}

// ---------- /api/registry ----------
const STATUSES = new Set(["paper", "live", "paused"]);
const okText = (s, max) => typeof s === "string" && s.trim().length > 0 && s.length <= max && !/[\u0000-\u001f<>]/.test(s);
export function makeRegistryHandler({ dev = DEV } = {}) {
  return async (req) => {
    const store = getStore("makermind");
    if (req.method === "GET") {
      const reg = await readRegistry(store);
      return json({ swarms: reg.swarms, updated: reg.lastAt || null });
    }
    if (req.method !== "POST") return json({ error: "method" }, 405);
    let b; try { b = await req.json(); } catch { return json({ error: "bad json" }, 400); }
    if (typeof b?.payload !== "string" || typeof b?.sig !== "string" || b.payload.length > 2000) return json({ error: "bad body" }, 400);
    if (!verifySig(b.sig, b.payload, dev)) return json({ error: "not signed by the dev wallet" }, 401);
    let p; try { p = JSON.parse(b.payload); } catch { return json({ error: "bad payload" }, 400); }
    if (!p || (p.action !== "upsert" && p.action !== "remove") || typeof p.entry !== "object" || !p.entry) return json({ error: "bad payload" }, 400);
    if (typeof p.at !== "number" || !isFinite(p.at)) return json({ error: "bad at" }, 400);
    if (Math.abs(Date.now() - p.at) > 10 * 60_000) return json({ error: "payload too old, sign a new one" }, 400);
    const reg = await readRegistry(store);
    if (reg.lastAt && p.at <= reg.lastAt) return json({ error: "older than the current registry" }, 409);
    const e = p.entry;
    if (!isKey(e.mint)) return json({ error: "bad mint" }, 400);
    let swarms = reg.swarms.slice();
    if (p.action === "remove") {
      if (!swarms.some((s) => s.mint === e.mint)) return json({ error: "not in registry" }, 404);
      swarms = swarms.filter((s) => s.mint !== e.mint);
    } else {
      if (!isKey(e.swarm)) return json({ error: "bad swarm" }, 400);
      if (e.swarm === dev) return json({ error: "swarm wallet can't be the dev wallet" }, 400);
      if (typeof e.slug !== "string" || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(e.slug)) return json({ error: "bad slug" }, 400);
      if (!okText(e.name, 40) || !okText(e.symbol, 12)) return json({ error: "bad name or symbol" }, 400);
      if (!STATUSES.has(e.status)) return json({ error: "bad status" }, 400);
      if (swarms.some((s) => s.slug === e.slug && s.mint !== e.mint)) return json({ error: "slug taken" }, 409);
      const old = swarms.find((s) => s.mint === e.mint);
      const next = { slug: e.slug, mint: e.mint, swarm: e.swarm, name: e.name.trim(), symbol: e.symbol.trim(), status: e.status, added: old?.added ?? p.at, updated: p.at };
      swarms = old ? swarms.map((s) => (s.mint === e.mint ? next : s)) : [...swarms, next];
    }
    await store.set("registry", JSON.stringify({ swarms, lastAt: p.at }));
    await store.set("registry-signed", JSON.stringify({ payload: b.payload, sig: b.sig }));
    return json({ ok: true, swarms });
  };
}

// ---------- /api/control ----------
// MIND message (unchanged):   "MakerMind control\naction: pause|resume\nreason: ...\nat: <13 digits>"
// Partner message (?coin=):   "MakerMind control\ncoin: <mint>\naction: pause|resume\nreason: ...\nat: <13 digits>"
// The coin line binds a signed message to one swarm, so it can't be replayed on MIND or another coin.
export const parseControl = (msg) => {
  const m = /^MakerMind control\naction: (pause|resume)\nreason: (.{0,140})\nat: (\d{13})$/.exec(msg);
  return m ? { action: m[1], reason: m[2], at: Number(m[3]) } : null;
};
export const parseCoinControl = (msg) => {
  const m = /^MakerMind control\ncoin: ([1-9A-HJ-NP-Za-km-z]{32,44})\naction: (pause|resume)\nreason: (.{0,140})\nat: (\d{13})$/.exec(msg);
  return m ? { coin: m[1], action: m[2], reason: m[3], at: Number(m[4]) } : null;
};
export function makeControlHandler({ dev = DEV } = {}) {
  return async (req) => {
    const store = getStore("makermind");
    const coinQ = new URL(req.url).searchParams.get("coin");
    const partner = !!coinQ;
    if (partner && !isKey(coinQ)) return json({ error: "bad coin" }, 400);
    const KEY = partner ? "control:" + coinQ : "control";
    const parse = partner ? (m) => { const c = parseCoinControl(m); return c && c.coin === coinQ ? c : null; } : parseControl;
    if (req.method === "GET") {
      const r = await store.get(KEY, { type: "text" });
      return r ? raw(r) : json({ none: true });
    }
    if (req.method !== "POST") return json({ error: "method" }, 405);
    let b; try { b = await req.json(); } catch { return json({ error: "bad json" }, 400); }
    if (typeof b?.msg !== "string" || typeof b?.sig !== "string" || b.msg.length > 300) return json({ error: "bad body" }, 400);
    const c = parse(b.msg);
    if (!c) return json({ error: "bad message" }, 400);
    if (Math.abs(Date.now() - c.at) > 10 * 60_000) return json({ error: "message too old, sign a new one" }, 400);
    if (!verifySig(b.sig, b.msg, dev)) return json({ error: "not signed by the dev wallet" }, 401);
    if (partner && !(await findSwarm(store, coinQ))) return json({ error: "coin not in registry" }, 404);
    const prev = await store.get(KEY, { type: "json" }).catch(() => null);
    const pc = prev?.msg ? parse(prev.msg) : null;
    if (pc && c.at <= pc.at) return json({ error: "older than the current setting" }, 409);
    await store.set(KEY, JSON.stringify({ msg: b.msg, sig: b.sig }));
    return json({ ok: true, ...c });
  };
}
