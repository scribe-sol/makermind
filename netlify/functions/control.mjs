// /api/control  GET: the latest kill-switch message.  POST {msg, sig}: a pause/resume message signed by the dev wallet.
// The keeper verifies the signature itself too, so nobody but the dev wallet can pause or resume the swarm.
// Partner swarms: ?coin=<mint>, stored per coin; the signed message carries a "coin: <mint>" line (see ../mm-lib.mjs).
import { makeControlHandler, DEV } from "../mm-lib.mjs";

export default makeControlHandler({ dev: DEV });

export const config = { path: "/api/control" };
