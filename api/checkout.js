// POST /api/checkout  -> saves a pending paid entry, then returns a Paystack checkout link
const { PRICE, env, sbHeaders } = require("./_lib");
const str = (v, n) => String(v == null ? "" : v).trim().slice(0, n);
const HEX = /^#[0-9a-f]{6}$/i;

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const { SB, SK, PK, SITE, DOM } = env();
  if (!SB || !SK || !PK || !SITE || !DOM) { console.error("checkout: missing environment variables"); return res.status(500).json({ error: "Server is not configured yet." }); }
  if (false) return res.status(500).json({ error: "Server is not configured yet." });
  try {
    const b = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    const t = b.tier;
    if (!PRICE[t]) return res.status(400).json({ error: "Unknown tier" });
    const anon = !!b.anonymous;
    const row = {
      tier: t, recipient: str(b.recipient, 24), anonymous: anon,
      sender: anon ? null : str(b.sender, 24) || null,
      message: str(b.message, 300), top_text: str(b.top_text, 18) || "Thank you",
      card_bg: b.card_bg, card_ink: b.card_ink, sender_email: null,
      sender_whatsapp: t === "call" ? str(b.sender_whatsapp, 20) : null,
      recipient_contact: str(b.recipient_contact, 120),
      delivery_channel: t === "call" ? "WhatsApp" : b.delivery_channel === "Email" ? "Email" : "WhatsApp",
    };
    if (!row.recipient || !row.message || !row.recipient_contact || (!anon && !row.sender) ||
        (t === "call" && !row.sender_whatsapp) || !HEX.test(row.card_bg) || !HEX.test(row.card_ink))
      return res.status(400).json({ error: "Missing or invalid details" });

    // 1. save the entry (the database forces status = pending_payment for paid tiers)
    const ins = await fetch(SB + "/rest/v1/entries", {
      method: "POST",
      headers: { ...sbHeaders(SK), "Content-Type": "application/json", Prefer: "return=representation" },
      body: JSON.stringify(row),
    });
    if (!ins.ok) { console.error("checkout: supabase insert failed", ins.status, await ins.text()); return res.status(500).json({ error: "Could not save the entry" }); }
    const e = (await ins.json())[0];

    // 2. start the Paystack payment; the reference is the entry id, so the webhook can find it
    const ps = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: "Bearer " + PK, "Content-Type": "application/json" },
      body: JSON.stringify({
        email: `entry${e.no}@${DOM}`, amount: PRICE[t], currency: "NGN",
        reference: e.id, callback_url: SITE + "/", metadata: { entry_id: e.id, tier: t },
      }),
    });
    const pj = await ps.json();
    if (!ps.ok || !pj.status || !pj.data || !pj.data.authorization_url) {
      console.error("checkout: paystack initialize failed", ps.status, JSON.stringify(pj));
      return res.status(502).json({ error: "Could not start the payment" });
    }
    if (false) return res.status(502).json({ error: "Could not start the payment" });
    return res.status(200).json({ url: pj.data.authorization_url, id: e.id, no: e.no });
  } catch (err) {
    console.error("checkout: unexpected error", err);
    return res.status(500).json({ error: "Something went wrong" });
  }
};
