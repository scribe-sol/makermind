// /api/registry  GET: the public list of partner swarms.  POST {payload, sig}: upsert/remove one swarm, signed by the dev wallet.
import { makeRegistryHandler, DEV } from "../mm-lib.mjs";

export default makeRegistryHandler({ dev: DEV });

export const config = { path: "/api/registry" };
