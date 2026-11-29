// Petit client SasPay (https://docs.saspay.me). Clé secrète : côté serveur uniquement.
const crypto = require('crypto');

const config = require('./config');
const base = () => (config.get('SASPAY_BASE_URL') || 'https://api.saspay.me/api/v1').replace(/\/+$/, '');

const isConfigured = () => !!config.get('SASPAY_API_KEY');

// "FCFA" n'est pas un code ISO : SasPay attend XOF (Bénin, UEMOA).
function toIsoCurrency(c) {
  const v = String(c || '').toUpperCase().replace(/\s+/g, '');
  if (!v || v === 'FCFA' || v === 'CFA' || v === 'XOF') return 'XOF';
  if (v === 'XAF') return 'XAF';
  return /^[A-Z]{3}$/.test(v) ? v : 'XOF';
}

async function call(path, options = {}) {
  const res = await fetch(base() + path, {
    ...options,
    headers: {
      'Authorization': `Bearer ${config.get('SASPAY_API_KEY')}`,
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    signal: AbortSignal.timeout(15000)
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { /* réponse non JSON */ }
  if (!res.ok) {
    const err = new Error('SasPay ' + res.status);
    err.status = res.status;
    err.body = data || text;
    throw err;
  }
  // Certaines réponses sont enveloppées dans { success, data }
  return data && data.data !== undefined && data.success !== undefined ? data.data : data;
}

function createCheckoutSession({ amount, currency, description, customerEmail, customerName, customerPhone, returnUrl, metadata }) {
  const body = {
    amount: Number(amount).toFixed(2),
    currency: toIsoCurrency(currency),
    description,
    customer_email: customerEmail,
    customer_name: customerName,
    return_url: returnUrl,
    metadata
  };
  if (customerPhone) body.customer_phone = customerPhone;
  return call('/checkout-sessions/', { method: 'POST', body: JSON.stringify(body) });
}

const getSessionStatus = (sessionId) => call(`/checkout-sessions/${encodeURIComponent(sessionId)}/status/`);

// HMAC-SHA256 hex de `${timestamp}.${corps brut}` ; fenêtre de 5 minutes.
function verifyWebhook(rawBody, signature, timestamp, secret) {
  if (!rawBody || !signature || !timestamp || !secret) return false;
  const ts = parseInt(timestamp, 10);
  if (!Number.isFinite(ts) || Math.abs(Math.floor(Date.now() / 1000) - ts) > 300) return false;
  const expected = crypto.createHmac('sha256', secret)
    .update(Buffer.concat([Buffer.from(`${timestamp}.`), rawBody]))
    .digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(String(signature).toLowerCase());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { isConfigured, toIsoCurrency, createCheckoutSession, getSessionStatus, verifyWebhook };
