// POST /api/webhook  <- Paystack calls this when a payment succeeds
const crypto = require("crypto");
const { PRICE, env, sbHeaders } = require("./_lib");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const readRaw = (req) => new Promise((ok, no) => { const c = []; req.on("data", (d) => c.push(d)); req.on("end", () => ok(Buffer.concat(c))); req.on("error", no); });

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).end();
  const { SB, SK, PK } = env();
  if (!SB || !SK || !PK) return res.status(500).end();
  try {
    const body = await readRaw(req);
    // 1. is this really from Paystack? (HMAC-SHA512 of the raw body, keyed with your secret key)
    const sig = Buffer.from(String(req.headers["x-paystack-signature"] || ""));
    const want = Buffer.from(crypto.createHmac("sha512", PK).update(body).digest("hex"));
    if (sig.length !== want.length || !crypto.timingSafeEqual(sig, want)) { console.log("webhook: bad signature (wrong Paystack secret key?)"); return res.status(401).end(); }

    const ev = JSON.parse(body.toString());
    if (ev.event !== "charge.success") return res.status(200).end();
    const ref = ev.data && ev.data.reference;
    if (!UUID.test(String(ref))) return res.status(200).end();

    // 2. ask Paystack directly to confirm the payment
    const vr = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(ref), { headers: { Authorization: "Bearer " + PK } });
    const vj = await vr.json();
    const d = vj && vj.data;
    if (!vr.ok || !vj.status || !d || d.status !== "success") { console.log("webhook: paystack did not confirm the payment", ref); return res.status(200).end(); }

    // 3. does the entry exist, still wait for payment, and was the full price paid?
    const gr = await fetch(`${SB}/rest/v1/entries?id=eq.${ref}&select=tier,status`, { headers: sbHeaders(SK) });
    const e = (await gr.json())[0];
    if (!e || e.status !== "pending_payment") { console.log("webhook: entry not found or not pending", ref, e && e.status); return res.status(200).end(); }
    if (d.currency !== "NGN" || d.amount < PRICE[e.tier]) { console.log("webhook: wrong amount or currency", d.amount, d.currency); return res.status(200).end(); }

    // 4. mark it paid, so it appears on the Wall
    const up = await fetch(`${SB}/rest/v1/entries?id=eq.${ref}&status=eq.pending_payment`, {
      method: "PATCH",
      headers: { ...sbHeaders(SK), "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ status: "paid", paid_at: new Date().toISOString(), paystack_ref: d.reference }),
    });
    console.log("webhook: entry", ref, up.ok ? "marked paid" : "update failed " + up.status);
    return res.status(up.ok ? 200 : 500).end(); // 500 makes Paystack retry later
  } catch (err) {
    console.error("webhook: unexpected error", err);
    return res.status(500).end();
  }
};
module.exports.config = { api: { bodyParser: false } };
