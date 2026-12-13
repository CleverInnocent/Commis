/**
 * Payout initiator:
 * 1) Snippe AUTO when SNIPPE_API_KEY is set
 * 2) else optional legacy PAYOUT_PROVIDER_URL
 * 3) else Mode B manual queue (operator Mark paid)
 */

const { config } = require("../config");
const { snippeConfigured, sendMobilePayout } = require("./snippe");
const { normalizeTanzaniaMsisdn, isValidTanzaniaMsisdn } = require("./phone");

/**
 * @param {{
 *   code: string,
 *   amount_tzs: number,
 *   msisdn: string,
 *   provider: string,
 *   account_name?: string,
 *   note?: string,
 * }} batch
 */
async function initiatePayout(batch) {
  const msisdn = normalizeTanzaniaMsisdn(batch.msisdn);
  if (!isValidTanzaniaMsisdn(msisdn)) {
    const err = new Error(
      "Enter a valid Tanzania mobile number (07XXXXXXXX, 06XXXXXXXX, 255…, or +255…)",
    );
    err.status = 400;
    err.code = "PHONE_INVALID";
    throw err;
  }

  if (snippeConfigured()) {
    return sendMobilePayout({
      amount_tzs: batch.amount_tzs,
      msisdn,
      recipient_name: batch.account_name || "Commission payout",
      narration: batch.note || `Commis withdraw ${batch.code}`,
      batch_code: batch.code,
      provider: batch.provider,
    });
  }

  const url = (config.payoutProviderUrl || "").replace(/\/$/, "");
  if (!url) {
    return {
      mode: "manual",
      status: "QUEUED",
      provider_ref: null,
      message: "Queued for manual mobile-money payout (Mode B)",
    };
  }

  const endpoint = `${url}/payouts`;
  const headers = {
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  if (config.payoutProviderKey) {
    headers.Authorization = `Bearer ${config.payoutProviderKey}`;
  }

  let res;
  try {
    res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        external_id: batch.code,
        amount_tzs: batch.amount_tzs,
        currency: "TZS",
        msisdn,
        provider: batch.provider,
        account_name: batch.account_name || "",
        note: batch.note || "",
      }),
    });
  } catch (e) {
    const err = new Error(
      `Payout provider unreachable: ${e.message || "network error"}`,
    );
    err.status = 502;
    err.code = "PAYOUT_PROVIDER_UNREACHABLE";
    throw err;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(
      data.error || data.message || `Payout provider error (${res.status})`,
    );
    err.status = res.status >= 400 && res.status < 500 ? 400 : 502;
    err.code = "PAYOUT_PROVIDER_ERROR";
    throw err;
  }

  const rawStatus = String(data.status || data.outcome || "PROCESSING").toUpperCase();
  let status = "PROCESSING";
  if (rawStatus === "PAID" || rawStatus === "COMPLETED" || rawStatus === "SUCCESS") {
    status = "PAID";
  } else if (rawStatus === "FAILED" || rawStatus === "CANCELLED") {
    status = "FAILED";
  }

  return {
    mode: "provider",
    status,
    provider_ref: data.provider_ref || data.id || data.reference || null,
    message: data.message || "Payout submitted to provider",
  };
}

module.exports = { initiatePayout };
