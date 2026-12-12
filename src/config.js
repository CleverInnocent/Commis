require("dotenv").config();

function required(name, fallback) {
  const v = process.env[name]?.trim();
  if (v) return v;
  if (fallback !== undefined) return fallback;
  throw new Error(`Missing required env: ${name}`);
}

function num(name, fallback) {
  const raw = process.env[name];
  if (raw == null || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`Invalid number for ${name}`);
  return n;
}

const config = {
  port: num("PORT", 4317),
  databaseUrl: required("DATABASE_URL", ""),
  webhookSecret: required("SETTLEMENT_WEBHOOK_SECRET", "dev-settlement-secret-change-me"),
  adminPin: required("ADMIN_PIN", "0000"),
  corsOrigins: Array.from(
    new Set(
      (
        process.env.CORS_ORIGINS ||
        "https://commiss.onrender.com,http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:4173"
      )
        .split(",")
        .map((s) => s.trim().replace(/\/$/, ""))
        .filter(Boolean)
        .concat(["https://commiss.onrender.com"]),
    ),
  ),
  depositRatePct: num("COMMISSION_RATE_DEPOSIT_PCT", 5),
  withdrawalRatePct: num("COMMISSION_RATE_WITHDRAWAL_PCT", 0),
  autoBatchCron: process.env.AUTO_BATCH_CRON?.trim() || "0 */12 * * *",
  /** Default off: commissions accumulate until manual withdraw. */
  autoBatchEnabled:
    (process.env.AUTO_BATCH_ENABLED ?? "false").trim().toLowerCase() === "true",
  /** Optional legacy generic payout URL (unused when SNIPPE_API_KEY is set). */
  payoutProviderUrl: process.env.PAYOUT_PROVIDER_URL?.trim() || "",
  payoutProviderKey: process.env.PAYOUT_PROVIDER_KEY?.trim() || "",
  /** Snippe Disbursement + collection webhooks (all optional at boot). */
  snippeApiKey: process.env.SNIPPE_API_KEY?.trim() || "",
  snippeWebhookSecret: process.env.SNIPPE_WEBHOOK_SECRET?.trim() || "",
  snippeBaseUrl: (
    process.env.SNIPPE_BASE_URL?.trim() || "https://api.snippe.sh"
  ).replace(/\/$/, ""),
  /** Public ledger origin for Snippe payout webhook_url (e.g. https://commisi.onrender.com). */
  publicBaseUrl: (
    process.env.COMMIS_PUBLIC_URL?.trim() ||
    process.env.RENDER_EXTERNAL_URL?.trim() ||
    ""
  ).replace(/\/$/, ""),
  nodeEnv: process.env.NODE_ENV || "development",
};

if (!config.databaseUrl && config.nodeEnv === "production") {
  throw new Error("DATABASE_URL is required in production");
}

module.exports = { config };
