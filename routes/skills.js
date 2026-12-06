// Compétences (section « Mes compétences ») : lecture publique, écriture admin.
// Chaque compétence peut avoir des vidéos de démo (motion design, etc.) :
//  - un lien YouTube / Vimeo / fichier .mp4 collé dans l'admin ;
//  - ou un fichier envoyé directement du navigateur vers Cloudinary (le serveur ne fait que signer).
const express = require('express');
const { pool } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { MAX_SHORT, MAX_MEDIUM, trimTo, isSafeUrl } = require('../utils/validate');
const cloud = require('../utils/cloudinary');

const router = express.Router();

const MAX_SKILLS = 60;
const MAX_VIDEOS = 8;
const VIDEO_EXT = ['mp4', 'mov', 'webm', 'm4v'];
const PUBLIC_ID_RE = /^portfolio\/skills\/[a-f0-9]{16}$/;

function validateVideos(value) {
  if (value === undefined || value === null) return { value: [] };
  if (!Array.isArray(value)) return { error: 'Format des vidéos invalide.' };
  if (value.length > MAX_VIDEOS) return { error: `Maximum ${MAX_VIDEOS} vidéos par compétence.` };
  const out = [];
  for (const v of value) {
    if (!v || typeof v !== 'object') return { error: 'Une vidéo est invalide.' };
    const url = trimTo(v.url, 500);
    const title = trimTo(v.title, MAX_SHORT);
    if (!url || !/^https?:\/\//i.test(url) || !isSafeUrl(url)) return { error: 'Chaque vidéo doit avoir un lien commençant par http:// ou https://.' };
    const item = { title, url };
    if (v.publicId) {
      const publicId = String(v.publicId);
      // Vidéo envoyée sur Cloudinary : l'identifiant doit avoir la forme générée par /videos/sign
      // et l'URL doit bien pointer vers ce fichier (empêche d'enregistrer n'importe quel identifiant).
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
  if (!title) return { error: 'Le nom de la compétence est requis.' };
  const description = trimTo(body.description, MAX_MEDIUM);
  const category = trimTo(body.category, MAX_SHORT);
  const videos = validateVideos(body.videos);
  if (videos.error) return { error: videos.error };
  return { value: { title, description, category, videos: videos.value } };
}

const shape = (r) => ({ id: r.id, title: r.title, description: r.description || '', category: r.category || '', videos: r.videos || [], order: r.sort_order });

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
    const r = await pool.query('SELECT * FROM skills ORDER BY sort_order, id');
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
    const n = await pool.query('SELECT COUNT(*)::int AS n, COALESCE(MAX(sort_order), -1) AS m FROM skills');
    if (n.rows[0].n >= MAX_SKILLS) return res.status(400).json({ error: `Maximum ${MAX_SKILLS} compétences.` });
    const r = await pool.query(
      'INSERT INTO skills (title, description, category, videos, sort_order) VALUES ($1,$2,$3,$4,$5) RETURNING *',
      [value.title, value.description, value.category || null, JSON.stringify(value.videos), n.rows[0].m + 1]);
    res.status(201).json(shape(r.rows[0]));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// Nouvel ordre d'affichage : { ids: [3, 1, 2, …] }. Déclarée avant /:id.
router.put('/order', requireAuth, async (req, res) => {
  const ids = (req.body || {}).ids;
  if (!Array.isArray(ids) || ids.length > MAX_SKILLS || !ids.every((x) => Number.isInteger(x) && x > 0)) {
    return res.status(400).json({ error: 'Ordre invalide.' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const [i, id] of ids.entries()) await client.query('UPDATE skills SET sort_order=$1 WHERE id=$2', [i, id]);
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
    const old = await pool.query('SELECT videos FROM skills WHERE id=$1', [req.params.id]);
    if (!old.rowCount) return res.status(404).json({ error: 'Compétence introuvable.' });
    const r = await pool.query(
      'UPDATE skills SET title=$1, description=$2, category=$3, videos=$4, updated_at=now() WHERE id=$5 RETURNING *',
      [value.title, value.description, value.category || null, JSON.stringify(value.videos), req.params.id]);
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
    const r = await pool.query('DELETE FROM skills WHERE id=$1 RETURNING videos', [req.params.id]);
    if (r.rowCount) destroyVideos(r.rows[0].videos);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// Signature d'un envoi direct navigateur → Cloudinary pour une vidéo de démo.
router.post('/videos/sign', requireAuth, (req, res) => {
  if (!cloud.isConfigured()) return res.status(501).json({ error: 'Envoi de fichiers indisponible : Cloudinary n’est pas configuré. Colle plutôt un lien YouTube, Vimeo ou .mp4.' });
  const name = String((req.body || {}).name || '');
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (!VIDEO_EXT.includes(ext)) return res.status(400).json({ error: 'Format vidéo non accepté (MP4, MOV, WEBM, M4V).' });
  const size = Number((req.body || {}).size);
  const maxMb = Number(process.env.MAX_UPLOAD_MB);
  if (maxMb > 0 && size > maxMb * 1048576) return res.status(400).json({ error: `La vidéo dépasse la limite de ${maxMb} Mo.` });
  const publicId = `portfolio/skills/${cloud.rand()}`;
  res.json(cloud.signUpload({ publicId, type: 'upload', resourceType: 'video' }));
});

module.exports = router;
