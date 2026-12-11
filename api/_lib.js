// Shared helpers for the Soul Regalia WOG2026 server functions
const PRICE = { card: 200000, call: 350000 }; // in kobo: N2,000 and N3,500 (the server sets prices, never the browser)
const env = () => ({
  SB: (process.env.SUPABASE_URL || "").replace(/\/$/, ""),
  SK: process.env.SUPABASE_SECRET_KEY || "",
  PK: process.env.PAYSTACK_SECRET_KEY || "",
  SITE: (process.env.SITE_URL || "").replace(/\/$/, ""),
  DOM: process.env.PAYER_EMAIL_DOMAIN || "",
});
// Supabase: new secret keys go in the apikey header; legacy JWT keys also need Authorization
const sbHeaders = (SK) => ({ apikey: SK, ...(SK.startsWith("eyJ") ? { Authorization: "Bearer " + SK } : {}) });
module.exports = { PRICE, env, sbHeaders };
