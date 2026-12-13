#!/usr/bin/env node
/** Quick verification for Tanzania MSISDN normalize / validate / channel align. */
const {
  normalizeTanzaniaMsisdn,
  isValidTanzaniaMsisdn,
  detectTanzaniaMobileProvider,
  resolvePayoutDestination,
  providerLabel,
} = require("../src/services/phone");

const cases = [
  ["0754123456", "255754123456", "MPESA"],
  ["07 541 234 56", "255754123456", "MPESA"],
  ["255754123456", "255754123456", "MPESA"],
  ["+255 754 123 456", "255754123456", "MPESA"],
  ["2550754123456", "255754123456", "MPESA"],
  ["0681234567", "255681234567", "AIRTEL_MONEY"],
  ["0651234567", "255651234567", "TIGO_PESA"],
  ["0621234567", "255621234567", "HALOPESA"],
  ["0611234567", "255611234567", "HALOPESA"],
  ["0712345678", "255712345678", "TIGO_PESA"],
];

let failed = 0;
for (const [input, expectMsisdn, expectProv] of cases) {
  const n = normalizeTanzaniaMsisdn(input);
  const ok = isValidTanzaniaMsisdn(input);
  const det = detectTanzaniaMobileProvider(input);
  const pass = n === expectMsisdn && ok && det === expectProv;
  if (!pass) {
    failed += 1;
    console.error("FAIL", { input, n, expectMsisdn, ok, det, expectProv });
  } else {
    console.log("ok", input, "→", n, providerLabel(det));
  }
}

// Channel alignment: NDC wins over mismatched UI network
try {
  const r = resolvePayoutDestination({ phone: "0621234567", provider: "M-Pesa" });
  if (r.provider !== "HALOPESA" || r.msisdn !== "255621234567") {
    failed += 1;
    console.error("FAIL align", r);
  } else {
    console.log("ok align Halotel NDC over M-Pesa UI →", r.providerLabel);
  }
} catch (e) {
  failed += 1;
  console.error("FAIL align threw", e.message);
}

try {
  resolvePayoutDestination({ phone: "" });
  failed += 1;
  console.error("FAIL empty phone should throw");
} catch (e) {
  console.log("ok empty →", e.code || e.message);
}

try {
  resolvePayoutDestination({ phone: "12345" });
  failed += 1;
  console.error("FAIL short phone should throw");
} catch (e) {
  console.log("ok invalid →", e.code || e.message);
}

if (failed) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nphone-check passed");
