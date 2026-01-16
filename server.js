import express from "express";
import dotenv from "dotenv";
import fetch from "node-fetch";

dotenv.config();

const app = express();
app.use(express.json({ limit: "1mb" }));

/**
 * Credo Base URLs
 * Live: https://api.credocentral.com
 * Demo: https://api.credodemo.com
 */
const CREDO_ENV = (process.env.CREDO_ENV || "demo").toLowerCase();
const CREDO_BASE =
  CREDO_ENV === "live"
    ? "https://api.credocentral.com"
    : "https://api.credodemo.com";

const CREDO_PUBLIC_KEY = process.env.CREDO_PUBLIC_KEY || "";
const CREDO_SECRET_KEY = process.env.CREDO_SECRET_KEY || "";

app.use(express.static(process.cwd(), { extensions: ["html"] }));

// Basic health check (so you know server is running)
app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    credoEnv: CREDO_ENV,
    credoBase: CREDO_BASE,
    hasPublicKey: Boolean(CREDO_PUBLIC_KEY),
    hasSecretKey: Boolean(CREDO_SECRET_KEY)
  });
});

function authHeaderValue(key) {
  // Some Credo setups accept raw key, others require "Bearer <key>".
  // We'll send raw key by default, but if you already included "Bearer", keep it.
  if (!key) return "";
  return key.toLowerCase().startsWith("bearer ") ? key : key;
}

/**
 * INIT: POST /api/credo/init
 */
app.post("/api/credo/init", async (req, res) => {
  try {
    if (!CREDO_PUBLIC_KEY) {
      return res.status(500).json({ ok: false, message: "Missing CREDO_PUBLIC_KEY in .env" });
    }

    const {
      amountKobo,
      email,
      reference,
      callbackUrl,
      bearer = 1,
      currency = "NGN",
      customerFirstName,
      customerLastName,
      customerPhoneNumber,
      metadata
    } = req.body || {};

    if (!amountKobo || !email) {
      return res.status(400).json({ ok: false, message: "amountKobo and email are required" });
    }

    const payload = {
      amount: Number(amountKobo),
      email: String(email),
      currency,
      reference: reference || undefined,
      callbackUrl: callbackUrl || undefined,
      bearer,
      customerFirstName: customerFirstName || undefined,
      customerLastName: customerLastName || undefined,
      customerPhoneNumber: customerPhoneNumber || undefined,
      metadata: metadata || undefined
    };

    const url = `${CREDO_BASE}/transaction/initialize`;

    const r = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: authHeaderValue(CREDO_PUBLIC_KEY),
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });

    const text = await r.text();
    let data = {};
    try { data = JSON.parse(text); } catch { data = { raw: text }; }

    if (!r.ok) {
      return res.status(r.status).json({
        ok: false,
        message: "Credo init failed",
        credoBase: CREDO_BASE,
        credoResponse: data
      });
    }

    const d = data?.data || {};
    if (!d.authorizationUrl) {
      return res.status(500).json({
        ok: false,
        message: "Credo response missing authorizationUrl",
        credoResponse: data
      });
    }

    return res.json({
      ok: true,
      authorizationUrl: d.authorizationUrl,
      reference: d.reference || reference || null,
      transRef: d.credoReference || null,
      crn: d.Crn || null
    });
  } catch (e) {
    console.error("INIT ERROR:", e);
    res.status(500).json({ ok: false, message: "Server error (init)", error: String(e?.message || e) });
  }
});

/**
 * VERIFY: GET /api/credo/verify?transRef=xxxx
 */
app.get("/api/credo/verify", async (req, res) => {
  try {
    if (!CREDO_SECRET_KEY) {
      return res.status(500).json({ ok: false, message: "Missing CREDO_SECRET_KEY in .env" });
    }

    const transRef = req.query.transRef;
    if (!transRef) {
      return res.status(400).json({ ok: false, message: "transRef is required" });
    }

    const url = `${CREDO_BASE}/transaction/${encodeURIComponent(transRef)}/verify`;

    const r = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: authHeaderValue(CREDO_SECRET_KEY),
        "Content-Type": "application/json"
      }
    });

    const text = await r.text();
    let data = {};
    try { data = JSON.parse(text); } catch { data = { raw: text }; }

    if (!r.ok) {
      return res.status(r.status).json({
        ok: false,
        message: "Credo verify failed",
        credoBase: CREDO_BASE,
        credoResponse: data
      });
    }

    return res.json({ ok: true, credo: data });
  } catch (e) {
    console.error("VERIFY ERROR:", e);
    res.status(500).json({ ok: false, message: "Server error (verify)", error: String(e?.message || e) });
  }
});

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, () => {
  console.log(`Running on http://localhost:${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/api/health`);
});
