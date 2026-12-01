// Client Cloudinary minimaliste (API REST signée, aucune dépendance : fetch/FormData natifs, Node >= 18).
//
// Variables d'environnement (au choix) :
//   CLOUDINARY_URL=cloudinary://API_KEY:API_SECRET@CLOUD_NAME
//   ou CLOUDINARY_CLOUD_NAME + CLOUDINARY_API_KEY + CLOUDINARY_API_SECRET
// Si rien n'est configuré, le site continue de stocker en base (comportement d'origine).
//
//  - Images (projets, ressources, prochains projets, photo de profil) : type "upload" → URL publique CDN.
//  - Fichiers vendus (PDF, ZIP…) : type "private" → aucune URL publique ; le téléchargement passe par
//    une URL signée valable 5 minutes, délivrée uniquement si la commande est payée.
const crypto = require('crypto');

class CloudinaryError extends Error {
  constructor(message, status) { super(message); this.name = 'CloudinaryError'; this.status = status; }
}

function parseConfig() {
  let cloud = process.env.CLOUDINARY_CLOUD_NAME, key = process.env.CLOUDINARY_API_KEY, secret = process.env.CLOUDINARY_API_SECRET;
  const url = process.env.CLOUDINARY_URL;
  if ((!cloud || !key || !secret) && url) {
    const m = /^cloudinary:\/\/([^:]+):([^@]+)@(.+)$/.exec(url.trim());
    if (m) { key = key || m[1]; secret = secret || m[2]; cloud = cloud || m[3]; }
  }
  return cloud && key && secret ? { cloud: cloud.trim(), key: key.trim(), secret: secret.trim() } : null;
}
const isConfigured = () => !!parseConfig();
const apiBase = () => (process.env.CLOUDINARY_API_BASE || 'https://api.cloudinary.com').replace(/\/+$/, '');
function need() {
  const c = parseConfig();
  if (!c) throw new CloudinaryError('Cloudinary n’est pas configuré (CLOUDINARY_URL manquante).');
  return c;
}

// Signature : paramètres non vides triés alphabétiquement ("k=v&k=v") + secret, SHA-1 hex.
// (file, api_key, cloud_name et resource_type ne sont jamais signés.)
function sign(params, secret) {
  const s = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== '')
    .sort().map((k) => `${k}=${params[k]}`).join('&');
  return crypto.createHash('sha1').update(s + secret).digest('hex');
}
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''));
const now = () => Math.floor(Date.now() / 1000);

async function parse(res) {
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* réponse non JSON */ }
  if (!res.ok) throw new CloudinaryError((data && data.error && data.error.message) || `Cloudinary a répondu ${res.status}`, res.status);
  return data;
}

// file : Buffer (fichier) ou chaîne data:… / URL (image). Le chemin est porté par public_id
// (valable aussi bien en mode "dossiers dynamiques" qu'en mode classique).
async function upload(file, { resourceType = 'image', type = 'upload', publicId, filename = 'file' } = {}) {
  const c = need();
  const params = clean({ timestamp: now(), type, public_id: publicId });
  const form = new FormData();
  for (const [k, v] of Object.entries(params)) form.append(k, String(v));
  form.append('api_key', c.key);
  form.append('signature', sign(params, c.secret));
  if (typeof file === 'string') form.append('file', file); // data URI ou URL : champ texte
  else form.append('file', new Blob([file]), filename);    // octets : pièce jointe
  const res = await fetch(`${apiBase()}/v1_1/${c.cloud}/${resourceType}/upload`, {
    method: 'POST', body: form, signal: AbortSignal.timeout(120_000)
  });
  return parse(res);
}

async function destroy(publicId, { resourceType = 'image', type = 'upload' } = {}) {
  const c = need();
  const params = { public_id: publicId, type, timestamp: now(), invalidate: 'true' };
  const body = new URLSearchParams({ ...params, api_key: c.key, signature: sign(params, c.secret) });
  const res = await fetch(`${apiBase()}/v1_1/${c.cloud}/${resourceType}/destroy`, {
    method: 'POST', body, signal: AbortSignal.timeout(30_000)
  });
  return parse(res);
}

// URL de téléchargement signée et temporaire pour un fichier privé.
function privateDownloadUrl(publicId, { resourceType = 'raw', type = 'private', expiresIn = 300, format } = {}) {
  const c = need();
  const t = now();
  const params = clean({ public_id: publicId, type, attachment: 'true', expires_at: t + expiresIn, timestamp: t, format });
  const qs = new URLSearchParams({ ...params, signature: sign(params, c.secret), api_key: c.key });
  return `${apiBase()}/v1_1/${c.cloud}/${resourceType}/download?${qs}`;
}

// Envoi DIRECT navigateur → Cloudinary : le serveur ne fait que signer. La signature couvre
// public_id + type + timestamp ; le navigateur ne peut donc écrire qu'à l'emplacement prévu.
function signUpload({ publicId, type = 'private', resourceType = 'raw' }) {
  const c = need();
  const params = { timestamp: now(), type, public_id: publicId };
  return {
    uploadUrl: `${apiBase()}/v1_1/${c.cloud}/${resourceType}/upload`,
    apiKey: c.key, timestamp: params.timestamp, signature: sign(params, c.secret), type, publicId
  };
}

// API Admin : détails d'un fichier (sert à confirmer qu'un envoi direct a bien abouti et à lire sa taille réelle).
async function getResource(publicId, { resourceType = 'raw', type = 'private' } = {}) {
  const c = need();
  const path = publicId.split('/').map(encodeURIComponent).join('/');
  const res = await fetch(`${apiBase()}/v1_1/${c.cloud}/resources/${resourceType}/${type}/${path}`, {
    headers: { Authorization: 'Basic ' + Buffer.from(`${c.key}:${c.secret}`).toString('base64') },
    signal: AbortSignal.timeout(30_000)
  });
  return parse(res);
}

// Livraison optimisée : format et qualité automatiques selon le navigateur.
const optimizeUrl = (url) => String(url).replace('/image/upload/', '/image/upload/f_auto,q_auto/');

const rand = () => crypto.randomBytes(8).toString('hex');

// Remplace chaque data:image/… par une URL Cloudinary. Les autres valeurs (URL déjà migrées…) sont conservées.
// Échec d'un envoi = erreur explicite (pas de repli silencieux sur la base : on veut savoir si ça ne marche pas).
async function persistImage(value, kind) {
  if (!isConfigured() || typeof value !== 'string' || !value.startsWith('data:image/')) return value;
  const r = await upload(value, { resourceType: 'image', publicId: `portfolio/${kind}/${rand()}` });
  return optimizeUrl(r.secure_url);
}
const persistImages = (list, kind) => Promise.all((list || []).map((v) => persistImage(v, kind)));

// Réponse HTTP adaptée à une erreur Cloudinary (null si ce n'est pas une erreur Cloudinary).
function httpError(e) {
  return e && e.name === 'CloudinaryError' ? { status: 502, error: `Envoi vers Cloudinary impossible : ${e.message}` } : null;
}

module.exports = { CloudinaryError, isConfigured, upload, destroy, signUpload, getResource, privateDownloadUrl, optimizeUrl, persistImage, persistImages, httpError, sign, rand };
