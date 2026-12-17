// /api/archive  GET: the evolution archive.  POST {report, sig}: a new archive, signed by the dev wallet.
// Partner swarms: GET ?coin=<mint>.  POST {report, sig, coin}: signed by that coin's swarm wallet from the registry.
import { makeReportHandler, DEV } from "../mm-lib.mjs";

export default makeReportHandler({ dev: DEV, kind: "archive" });

export const config = { path: "/api/archive" };
