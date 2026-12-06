// Bons plans : formations / offres externes (lien, prix ou « Gratuit », vidéos explicatives).
// Lecture publique (uniquement les bons plans publiés), écriture admin.
// Les vidéos : lien YouTube / Vimeo / .mp4, ou fichier envoyé du navigateur vers Cloudinary.
const express = require('express');
const jwt = require('jsonwebtoken');
const { pool } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { MAX_SHORT, MAX_MEDIUM, trimTo, isSafeUrl } = require('../utils/validate');
const { ADMIN_COOKIE_NAME } = require('../utils/cookies');
const cloud = require('../utils/cloudinary');

const router = express.Router();

const MAX_DEALS = 200;
const MAX_VIDEOS = 10;
const VIDEO_EXT = ['mp4', 'mov', 'webm', 'm4v'];
const PUBLIC_ID_RE = /^portfolio\/deals\/[a-f0-9]{16}$/;

function isAdmin(req) {
  try {
    const token = req.cookies && req.cookies[ADMIN_COOKIE_NAME];
    return !!(token && jwt.verify(token, process.env.JWT_SECRET).admin);
  } catch (e) { return false; }
}

function validateVideos(value) {
  if (value === undefined || value === null) return { value: [] };
  if (!Array.isArray(value)) return { error: 'Format des vidéos invalide.' };
  if (value.length > MAX_VIDEOS) return { error: `Maximum ${MAX_VIDEOS} vidéos par bon plan.` };
  const out = [];
  for (const v of value) {
    if (!v || typeof v !== 'object') return { error: 'Une vidéo est invalide.' };
    const url = trimTo(v.url, 500);
    const title = trimTo(v.title, MAX_SHORT);
    if (!url || !/^https?:\/\//i.test(url)) return { error: 'Chaque vidéo doit avoir un lien commençant par http:// ou https://.' };
    const item = { title, url };
    if (v.publicId) {
      const publicId = String(v.publicId);
      if (!PUBLIC_ID_RE.test(publicId) || !/^https:\/\/res\.cloudinary\.com\/[\w-]+\/video\/upload\//.test(url) || !url.includes(publicId)) {
        return { error: 'Vidéo envoyée invalide.' };
      }
      item.publicId = publicId;
    }
    out.push(item);
  }
  return { value: out };
}

function validatePayload(body) {
  const title = trimTo(body.title, MAX_SHORT);
  if (!title) return { error: 'Le titre est requis.' };
  const description = trimTo(body.description, MAX_MEDIUM);
  const details = trimTo(body.details, 8000);
  const category = trimTo(body.category, 60);
  const currency = trimTo(body.currency, 12) || 'FCFA';
  const priceNote = trimTo(body.priceNote, 120);
  const linkUrl = trimTo(body.linkUrl, 500);
  const linkLabel = trimTo(body.linkLabel, 60);
  if (linkUrl && !/^https?:\/\//i.test(linkUrl)) return { error: 'Le lien doit commencer par http:// ou https://.' };
  if (!isSafeUrl(linkUrl)) return { error: 'Lien invalide.' };

  // Prix : vide = non précisé, 0 = gratuit, sinon entier positif.
  let price = null;
  if (body.price !== null && body.price !== undefined && String(body.price).trim() !== '') {
    price = Number(body.price);
    if (!Number.isInteger(price) || price < 0 || price > 100000000) return { error: 'Prix invalide (nombre entier positif, 0 = gratuit).' };
  }
  const videos = validateVideos(body.videos);
  if (videos.error) return { error: videos.error };
  return { value: { title, description, details, category, currency, priceNote, linkUrl, linkLabel, price, videos: videos.value, published: body.published !== false } };
}

const shape = (r) => ({
  id: r.id, title: r.title, description: r.description || '', details: r.details || '',
  category: r.category || '', price: r.price, currency: r.currency || 'FCFA',
  priceNote: r.price_note || '', linkUrl: r.link_url || '', linkLabel: r.link_label || '',
  videos: r.videos || [], published: r.published, order: r.sort_order
});

// Supprime (sans bloquer la réponse) les vidéos Cloudinary qui ne sont plus utilisées.
function destroyVideos(list) {
  if (!cloud.isConfigured()) return;
  for (const v of list || []) {
    if (v && v.publicId && PUBLIC_ID_RE.test(v.publicId)) {
      cloud.destroy(v.publicId, { resourceType: 'video', type: 'upload' }).catch((e) => console.error('Suppression vidéo Cloudinary :', e.message));
    }
  }
}

router.get('/', async (req, res) => {
  try {
    const admin = isAdmin(req);
    const r = await pool.query(`SELECT * FROM deals ${admin ? '' : 'WHERE published = true'} ORDER BY sort_order, id`);
    res.set('Cache-Control', 'no-cache');
    res.json(r.rows.map(shape));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

router.post('/', requireAuth, async (req, res) => {
  const { error, value } = validatePayload(req.body || {});
  if (error) return res.status(400).json({ error });
  try {
    const n = await pool.query('SELECT COUNT(*)::int AS n, COALESCE(MAX(sort_order), -1) AS m FROM deals');
    if (n.rows[0].n >= MAX_DEALS) return res.status(400).json({ error: `Maximum ${MAX_DEALS} bons plans.` });
    const r = await pool.query(
      `INSERT INTO deals (title, description, details, category, price, currency, price_note, link_url, link_label, videos, published, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [value.title, value.description, value.details || null, value.category || null, value.price, value.currency,
        value.priceNote || null, value.linkUrl || null, value.linkLabel || null, JSON.stringify(value.videos), value.published, n.rows[0].m + 1]);
    res.status(201).json(shape(r.rows[0]));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// Nouvel ordre d'affichage : { ids: [3, 1, 2, …] }. Déclarée avant /:id.
router.put('/order', requireAuth, async (req, res) => {
  const ids = (req.body || {}).ids;
  if (!Array.isArray(ids) || ids.length > MAX_DEALS || !ids.every((x) => Number.isInteger(x) && x > 0)) {
    return res.status(400).json({ error: 'Ordre invalide.' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const [i, id] of ids.entries()) await client.query('UPDATE deals SET sort_order=$1 WHERE id=$2', [i, id]);
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    console.error(e);
    res.status(500).json({ error: 'Erreur serveur.' });
  } finally { client.release(); }
});

router.put('/:id', requireAuth, async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ error: 'Identifiant invalide.' });
  const { error, value } = validatePayload(req.body || {});
  if (error) return res.status(400).json({ error });
  try {
    const old = await pool.query('SELECT videos FROM deals WHERE id=$1', [req.params.id]);
    if (!old.rowCount) return res.status(404).json({ error: 'Bon plan introuvable.' });
    const r = await pool.query(
      `UPDATE deals SET title=$1, description=$2, details=$3, category=$4, price=$5, currency=$6, price_note=$7,
       link_url=$8, link_label=$9, videos=$10, published=$11, updated_at=now() WHERE id=$12 RETURNING *`,
      [value.title, value.description, value.details || null, value.category || null, value.price, value.currency,
        value.priceNote || null, value.linkUrl || null, value.linkLabel || null, JSON.stringify(value.videos), value.published, req.params.id]);
    const kept = new Set(value.videos.map((v) => v.publicId).filter(Boolean));
    destroyVideos((old.rows[0].videos || []).filter((v) => v.publicId && !kept.has(v.publicId)));
    res.json(shape(r.rows[0]));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

router.delete('/:id', requireAuth, async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ error: 'Identifiant invalide.' });
  try {
    const r = await pool.query('DELETE FROM deals WHERE id=$1 RETURNING videos', [req.params.id]);
    if (r.rowCount) destroyVideos(r.rows[0].videos);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// Signature d'un envoi direct navigateur → Cloudinary pour une vidéo explicative.
router.post('/videos/sign', requireAuth, (req, res) => {
  if (!cloud.isConfigured()) return res.status(501).json({ error: 'Envoi de fichiers indisponible : Cloudinary n’est pas configuré. Colle plutôt un lien YouTube, Vimeo ou .mp4.' });
  const name = String((req.body || {}).name || '');
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (!VIDEO_EXT.includes(ext)) return res.status(400).json({ error: 'Format vidéo non accepté (MP4, MOV, WEBM, M4V).' });
  const size = Number((req.body || {}).size);
  const maxMb = Number(process.env.MAX_UPLOAD_MB);
  if (maxMb > 0 && size > maxMb * 1048576) return res.status(400).json({ error: `La vidéo dépasse la limite de ${maxMb} Mo.` });
  const publicId = `portfolio/deals/${cloud.rand()}`;
  res.json(cloud.signUpload({ publicId, type: 'upload', resourceType: 'video' }));
});

module.exports = router;
