// /api/report  GET: the latest swarm report.  POST {report, sig}: a new report, signed by the dev wallet.
// Partner swarms: GET ?coin=<mint> (and &signed=1).  POST {report, sig, coin}: signed by that coin's swarm wallet
// from the registry. The handler lives in ../mm-lib.mjs.
import { makeReportHandler, DEV } from "../mm-lib.mjs";

export default makeReportHandler({ dev: DEV, kind: "report" });

export const config = { path: "/api/report" };
