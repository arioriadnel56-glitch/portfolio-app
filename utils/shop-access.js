// Verrou de la bibliothèque.
//  - Bibliothèque OUVERTE : tout le monde voit les produits et peut commander (comportement d'origine).
//  - Bibliothèque FERMÉE  : les produits ne sont envoyés à personne et toute commande est refusée,
//    sauf pour l'admin connecté et les visiteurs qui ont saisi le code d'ouverture.
// Le code n'est jamais stocké en clair (bcrypt). Un code juste donne un « pass » : cookie httpOnly
// signé, valable quelques heures. Changer le code (ou « révoquer ») invalide tous les pass déjà donnés.
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { pool } = require('../db');
const { ADMIN_COOKIE_NAME } = require('./cookies');

const PASS_COOKIE = 'shop_pass';
const DEFAULT_STATE = { open: true, codeHash: null, version: 1, passHours: 24 };
const PASS_HOURS = [1, 6, 24, 72, 168];

// Clé dédiée (dérivée de JWT_SECRET) : un pass bibliothèque ne peut jamais servir de jeton admin.
const passKey = () => crypto.createHash('sha256').update('shop-pass:' + process.env.JWT_SECRET).digest('hex');

// Petit cache mémoire : évite une requête SQL à chaque affichage. Durée courte pour que plusieurs
// instances (Vercel) voient vite un changement fait depuis l'admin.
let cache = null;
let cacheAt = 0;
const CACHE_MS = 5000;

async function getState() {
  if (cache && Date.now() - cacheAt < CACHE_MS) return cache;
  const r = await pool.query("SELECT value, updated_at FROM app_meta WHERE key = 'shop'");
  cache = r.rowCount ? { ...DEFAULT_STATE, ...r.rows[0].value, updatedAt: r.rows[0].updated_at } : { ...DEFAULT_STATE };
  cacheAt = Date.now();
  return cache;
}

async function saveState(state) {
  const { open, codeHash, version, passHours } = state;
  await pool.query(
    `INSERT INTO app_meta (key, value, updated_at) VALUES ('shop', $1, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [JSON.stringify({ open, codeHash, version, passHours })]);
  cache = null;
}

function isAdmin(req) {
  try {
    const token = req.cookies && req.cookies[ADMIN_COOKIE_NAME];
    return !!(token && jwt.verify(token, process.env.JWT_SECRET).admin);
  } catch (e) { return false; }
}

function hasValidPass(req, state) {
  try {
    const token = req.cookies && req.cookies[PASS_COOKIE];
    if (!token) return false;
    const p = jwt.verify(token, passKey());
    return p.shop === true && p.v === state.version;
  } catch (e) { return false; }
}

// true si cette requête a le droit de voir les produits et de commander.
async function hasAccess(req) {
  const state = await getState();
  return state.open || isAdmin(req) || hasValidPass(req, state);
}

function issuePass(res, state) {
  const hours = PASS_HOURS.includes(state.passHours) ? state.passHours : 24;
  const token = jwt.sign({ shop: true, v: state.version }, passKey(), { expiresIn: hours * 3600 });
  res.cookie(PASS_COOKIE, token, { httpOnly: true, secure: true, sameSite: 'lax', maxAge: hours * 3600 * 1000 });
}

function clearPass(res) {
  res.clearCookie(PASS_COOKIE, { httpOnly: true, secure: true, sameSite: 'lax' });
}

// Code lisible et difficile à deviner : 12 caractères sans 0/O/1/I/L (≈ 60 bits d'entropie).
function generateCode() {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 12; i++) out += alphabet[crypto.randomInt(alphabet.length)];
  return out.replace(/(.{4})(?=.)/g, '$1-');
}

// Normalise la saisie : majuscules, sans espaces ni tirets (« abcd-efgh » = « ABCDEFGH »).
const normalizeCode = (s) => String(s || '').toUpperCase().replace(/[\s-]+/g, '');

module.exports = { PASS_COOKIE, PASS_HOURS, getState, saveState, hasAccess, hasValidPass, isAdmin, issuePass, clearPass, generateCode, normalizeCode };
