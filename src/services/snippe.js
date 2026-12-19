/**
 * Snippe collection webhook mapping + mobile-money disbursement client.
 * Secrets only from process.env via config — never hardcoded.
 */

const crypto = require("crypto");
const { config } = require("../config");
const {
  normalizeTanzaniaMsisdn,
  detectTanzaniaMobileProvider,
  canonicalizeProvider,
  isValidTanzaniaMsisdn,
} = require("./phone");
const { timingSafeEqualString } = require("../security");

function snippeConfigured() {
  return Boolean(config.snippeApiKey);
}

function requireSnippeApiKey() {
  if (!config.snippeApiKey) {
    const err = new Error("SNIPPE_API_KEY is not configured on the server");
    err.status = 500;
    throw err;
  }
}

/** Snippe channel.provider labels for narration/metadata (auto-detect also runs server-side). */
function snippeNetworkHint(providerCode) {
  const map = {
    MPESA: "M-Pesa",
    AIRTEL_MONEY: "Airtel",
    TIGO_PESA: "Tigo",
    HALOPESA: "Halopesa",
  };
  return map[providerCode] || providerCode || "mobile";
}

/**
 * Verify Snippe webhook: HMAC-SHA256(secret, "{timestamp}.{rawBody}") hex.
 * @returns {{ ok: true } | { ok: false, error: string }}
 */
function verifySnippeWebhook(rawBody, timestampHeader, signatureHeader) {
  if (!config.snippeWebhookSecret) {
    return { ok: false, error: "SNIPPE_WEBHOOK_SECRET is not configured" };
  }
  const timestamp = String(timestampHeader || "").trim();
  const signature = String(signatureHeader || "").trim();
  if (!timestamp || !signature) {
    return { ok: false, error: "Missing X-Webhook-Timestamp or X-Webhook-Signature" };
  }
  const eventTime = Number.parseInt(timestamp, 10);
  if (!Number.isFinite(eventTime)) {
    return { ok: false, error: "Invalid X-Webhook-Timestamp" };
  }
  const age = Math.floor(Date.now() / 1000) - eventTime;
  if (age > 300 || age < -60) {
    return { ok: false, error: "Webhook timestamp outside allowed window" };
  }

  const payload =
    Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody || "");
  const message = `${timestamp}.${payload}`;
  const expected = crypto
    .createHmac("sha256", config.snippeWebhookSecret)
    .update(message)
    .digest("hex");

  try {
    if (!timingSafeEqualString(signature, expected)) {
      return { ok: false, error: "Invalid Snippe webhook signature" };
    }
  } catch {
    return { ok: false, error: "Invalid Snippe webhook signature" };
  }
  return { ok: true };
}

function amountValue(amountField) {
  if (amountField == null) return 0;
  if (typeof amountField === "object") {
    return Number(amountField.value ?? amountField.amount ?? 0);
  }
  return Number(amountField);
}

/**
 * Map Snippe payment.* event data → ledger upsertGatewayTransaction payload.
 */
function mapSnippePaymentToLedger(event) {
  const data = event?.data || event || {};
  const type = String(event?.type || event?.event || "").toLowerCase();
  const meta = data.metadata || {};
  const orderRef = String(
    meta.order_id ||
      meta.order_ref ||
      meta.orderRef ||
      data.reference ||
      "",
  ).trim();
  const transactionId = String(
    data.reference || data.external_reference || data.id || "",
  ).trim();
  const amount = amountValue(data.amount ?? data.settlement?.gross);
  const phone = normalizeTanzaniaMsisdn(
    data.customer?.phone || data.phone_number || data.phone || "",
  );

  let status = "PENDING";
  if (type.includes("completed") || String(data.status).toLowerCase() === "completed") {
    status = "COMPLETED";
  } else if (
    type.includes("failed") ||
    type.includes("voided") ||
    type.includes("expired") ||
    ["failed", "voided", "expired"].includes(String(data.status).toLowerCase())
  ) {
    status = "FAILED";
  }

  return {
    order_ref: orderRef,
    transaction_id: transactionId,
    type: meta.flow_type || meta.type || "DEPOSIT",
    amount_tzs: amount,
    status,
    is_test: Boolean(meta.is_test),
    gateway: "snippe",
    msisdn: phone || null,
    merchant_id: meta.merchant_id || null,
    occurred_at: data.completed_at || data.failed_at || event.created_at || new Date().toISOString(),
    snippe_event_id: event.id || null,
    raw_snippe: event,
  };
}

function webhookCallbackUrl() {
  const base = (config.publicBaseUrl || "").replace(/\/$/, "");
  if (!base) return null;
  return `${base}/api/webhooks/snippe`;
}

/**
 * POST /v1/payouts/send — mobile channel.
 * @returns {{ mode, status: 'PAID'|'PROCESSING'|'FAILED', provider_ref, external_ref?, message, raw? }}
 */
async function sendMobilePayout({
  amount_tzs,
  msisdn,
  recipient_name,
  narration,
  batch_code,
  provider,
}) {
  requireSnippeApiKey();

  const phone = normalizeTanzaniaMsisdn(msisdn);
  if (!phone || !isValidTanzaniaMsisdn(phone)) {
    const err = new Error(
      "Enter a valid Tanzania mobile number (07XXXXXXXX, 06XXXXXXXX, 255…, or +255…)",
    );
    err.status = 400;
    err.code = "PHONE_INVALID";
    throw err;
  }

  const amount = Math.round(Number(amount_tzs));
  if (!(amount > 0)) {
    const err = new Error("Payout amount must be greater than 0");
    err.status = 400;
    err.code = "AMOUNT_INVALID";
    throw err;
  }

  // Channel alignment: NDC detection wins over UI/settings labels.
  const detected = detectTanzaniaMobileProvider(phone);
  const requested = canonicalizeProvider(provider);
  const network = detected || requested || "MPESA";
  const body = {
    amount,
    channel: "mobile",
    recipient_phone: phone,
    recipient_name: String(recipient_name || "Commission payout").slice(0, 120),
    narration: String(narration || `Mobile ${batch_code}`).slice(0, 200),
    metadata: {
      batch_code: batch_code,
      network_hint: snippeNetworkHint(network),
      network_code: network,
      source: "commis",
    },
  };
  const cb = webhookCallbackUrl();
  if (cb) body.webhook_url = cb;

  const base = (config.snippeBaseUrl || "https://api.snippe.sh").replace(/\/$/, "");
  let res;
  try {
    res = await fetch(`${base}/v1/payouts/send`, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.snippeApiKey}`,
        "Idempotency-Key": String(batch_code),
      },
      body: JSON.stringify(body),
    });
  } catch (e) {
    const err = new Error(`Snippe unreachable: ${e.message || "network error"}`);
    err.status = 502;
    throw err;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      data?.message ||
      data?.error ||
      data?.errors?.[0]?.message ||
      `Snippe payout error (${res.status})`;
    const err = new Error(msg);
    err.status = res.status >= 400 && res.status < 500 ? 400 : 502;
    err.snippe = data;
    throw err;
  }

  const payout = data.data || data;
  const status = String(payout.status || "").toLowerCase();
  const providerRef = payout.reference || payout.id || null;
  const externalRef = payout.external_reference || null;

  if (status === "completed") {
    return {
      mode: "snippe",
      status: "PAID",
      provider_ref: providerRef || externalRef,
      external_ref: externalRef,
      message: "Snippe payout completed",
      raw: payout,
    };
  }
  if (status === "failed") {
    return {
      mode: "snippe",
      status: "FAILED",
      provider_ref: providerRef || externalRef,
      external_ref: externalRef,
      message: payout.failure_reason || "Snippe payout failed",
      raw: payout,
    };
  }
  return {
    mode: "snippe",
    status: "PROCESSING",
    provider_ref: providerRef || externalRef,
    external_ref: externalRef,
    message: "Snippe payout pending",
    raw: payout,
  };
}

/**
 * Extract batch code + outcome from payout.* webhook event.
 */
function mapSnippePayoutEvent(event) {
  const type = String(event?.type || event?.event || "").toLowerCase();
  const data = event?.data || {};
  const meta = data.metadata || {};
  const batchCode = String(meta.batch_code || meta.batchCode || "").trim();
  const ref = String(
    data.reference || data.external_reference || data.id || "",
  ).trim();

  let outcome = null;
  if (type === "payout.completed" || String(data.status).toLowerCase() === "completed") {
    outcome = "PAID";
  } else if (
    type === "payout.failed" ||
    type === "payout.reversed" ||
    ["failed", "reversed"].includes(String(data.status).toLowerCase())
  ) {
    outcome = "FAILED";
  }

  return {
    batch_code: batchCode,
    payment_ref: ref,
    outcome,
    failure_reason: data.failure_reason || data.failureReason || type,
    event_id: event.id || null,
  };
}

/**
 * GET /v1/payments/balance — main Snippe account (collection/disbursement wallet).
 * Never logs or returns secrets. Returns a safe summary for the dashboard.
 * @returns {{
 *   configured: boolean,
 *   provider: 'snippe'|null,
 *   available_tzs: number|null,
 *   balance_tzs: number|null,
 *   currency: string,
 *   error: string|null,
 *   checked_at: string
 * }}
 */
async function getSnippeAccountBalance() {
  const checkedAt = new Date().toISOString();
  if (!snippeConfigured()) {
    return {
      configured: false,
      provider: null,
      available_tzs: null,
      balance_tzs: null,
      currency: "TZS",
      error: "SNIPPE_API_KEY not configured",
      checked_at: checkedAt,
    };
  }

  const base = (config.snippeBaseUrl || "https://api.snippe.sh").replace(/\/$/, "");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`${base}/v1/payments/balance`, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${config.snippeApiKey}`,
      },
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg =
        data?.message ||
        data?.error ||
        data?.errors?.[0]?.message ||
        `Snippe balance error (${res.status})`;
      return {
        configured: true,
        provider: "snippe",
        available_tzs: null,
        balance_tzs: null,
        currency: "TZS",
        error: msg,
        checked_at: checkedAt,
      };
    }
    const body = data.data || data;
    const available = Number(
      body?.available?.value ?? body?.available ?? body?.available_balance ?? NaN,
    );
    const balance = Number(
      body?.balance?.value ?? body?.balance ?? body?.total_balance ?? available,
    );
    const currency =
      body?.available?.currency ||
      body?.balance?.currency ||
      body?.currency ||
      "TZS";
    return {
      configured: true,
      provider: "snippe",
      available_tzs: Number.isFinite(available) ? available : null,
      balance_tzs: Number.isFinite(balance) ? balance : null,
      currency: String(currency || "TZS"),
      error: null,
      checked_at: checkedAt,
    };
  } catch (e) {
    const aborted = e?.name === "AbortError";
    return {
      configured: true,
      provider: "snippe",
      available_tzs: null,
      balance_tzs: null,
      currency: "TZS",
      error: aborted
        ? "Snippe balance timed out"
        : `Snippe unreachable: ${e.message || "network error"}`,
      checked_at: checkedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  snippeConfigured,
  verifySnippeWebhook,
  mapSnippePaymentToLedger,
  mapSnippePayoutEvent,
  sendMobilePayout,
  snippeNetworkHint,
  getSnippeAccountBalance,
};
