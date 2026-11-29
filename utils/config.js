// Réglages secrets modifiables depuis l'admin (clés SasPay, etc.).
// Stockés chiffrés (AES-256-GCM, clé dérivée de JWT_SECRET) dans la table app_secrets.
// La valeur saisie dans l'admin prime sur la variable d'environnement du même nom.
const crypto = require('crypto');
const { pool } = require('../db');

const KEYS = ['SASPAY_API_KEY', 'SASPAY_WEBHOOK_SECRET', 'SASPAY_BASE_URL', 'ORIGIN', 'RESEND_API_KEY', 'CONTACT_FROM_EMAIL'];
const cache = {};

const secretKey = () => crypto.createHash('sha256').update('app-secrets:' + process.env.JWT_SECRET).digest();

function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', secretKey(), iv);
  const enc = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map(b => b.toString('base64')).join('.');
}
function decrypt(blob) {
  const [iv, tag, enc] = blob.split('.').map(s => Buffer.from(s, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', secretKey(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}

async function load() {
  const q = await pool.query('SELECT name, value FROM app_secrets');
  for (const k of Object.keys(cache)) delete cache[k];
  for (const r of q.rows) {
    try { cache[r.name] = decrypt(r.value); } catch (e) { console.error('Réglage illisible (JWT_SECRET changé ?) :', r.name); }
  }
}

const get = (name) => cache[name] || process.env[name] || '';
const source = (name) => (cache[name] ? 'admin' : process.env[name] ? 'env' : 'none');

async function set(name, value) {
  if (!KEYS.includes(name)) throw new Error('Réglage inconnu.');
  if (!value) {
    await pool.query('DELETE FROM app_secrets WHERE name=$1', [name]);
    delete cache[name];
  } else {
    await pool.query(
      `INSERT INTO app_secrets (name, value, updated_at) VALUES ($1,$2,now())
       ON CONFLICT (name) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`, [name, encrypt(value)]);
    cache[name] = value;
  }
}

module.exports = { KEYS, load, get, set, source };
