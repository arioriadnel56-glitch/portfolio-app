const express = require('express');
const { pool } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { MAX_SHORT, MAX_MEDIUM, trimTo, isSafeUrl, validateImagesArray } = require('../utils/validate');

const jwt = require('jsonwebtoken');
const saspay = require('../utils/saspay');
const cloud = require('../utils/cloudinary');
const crypto = require('crypto');
const { ADMIN_COOKIE_NAME } = require('../utils/cookies');

const shopAccess = require('../utils/shop-access');
const router = express.Router();
const MAX_VIDEOS = 40;

// Le GET est public, mais les liens des leçons non gratuites ne doivent pas
// fuiter : seul l'admin connecté les reçoit.
function isAdmin(req) {
  try {
    const token = req.cookies && req.cookies[ADMIN_COOKIE_NAME];
    return !!(token && jwt.verify(token, process.env.JWT_SECRET).admin);
  } catch (e) { return false; }
}

function validateVideos(value) {
  if (value === undefined || value === null) return { value: [] };
  if (!Array.isArray(value)) return { error: 'Format des vidéos invalide.' };
  if (value.length > MAX_VIDEOS) return { error: `Maximum ${MAX_VIDEOS} vidéos par ressource.` };
  const out = [];
  for (const v of value) {
    if (!v || typeof v !== 'object') return { error: 'Une vidéo est invalide.' };
    const title = trimTo(v.title, MAX_SHORT);
    const url = trimTo(v.url, 500);
    if (!title) return { error: 'Chaque vidéo doit avoir un titre.' };
    if (!url || !/^https?:\/\//i.test(url)) return { error: `Le lien de la vidéo « ${title} » doit commencer par http:// ou https://.` };
    out.push({ title, url, duration: trimTo(v.duration, 20), preview: v.preview === true });
  }
  return { value: out };
}
const MAX_RESOURCE_IMAGES = 5;

function validateResourcePayload(body) {
  const title = trimTo(body.title, MAX_SHORT);
  const description = trimTo(body.description, MAX_MEDIUM);
  const details = trimTo(body.details, 8000);
  const category = trimTo(body.category, 60);
  const tags = trimTo(body.tags, MAX_SHORT);
  const currency = trimTo(body.currency, 12) || 'FCFA';
  const buyUrl = trimTo(body.buyUrl, 500);
  const deliveryUrl = trimTo(body.deliveryUrl, 500);

  if (!title || !description) return { error: 'Titre et description requis.' };
  if (!isSafeUrl(deliveryUrl)) return { error: 'Le lien de livraison doit commencer par http:// ou https://.' };
  if (!isSafeUrl(buyUrl)) return { error: 'Le lien d’achat doit commencer par http:// ou https://.' };

  // Mode de tarification : FIXED (défaut) ou FREE_WITH_TIP (gratuit + pourboire libre).
  const pricingType = body.pricingType === 'FREE_WITH_TIP' ? 'FREE_WITH_TIP' : 'FIXED';

  // Prix : vide = présentation seule, 0 = gratuit, sinon entier positif.
  let price = null;
  if (body.price !== null && body.price !== undefined && String(body.price).trim() !== '') {
    price = Number(body.price);
    if (!Number.isInteger(price) || price < 0 || price > 100000000) return { error: 'Prix invalide (nombre entier positif).' };
  }
  // En mode "gratuit + pourboire", le prix de base est toujours 0 (le montant est choisi par le visiteur).
  if (pricingType === 'FREE_WITH_TIP') price = 0;

  const imagesResult = validateImagesArray(body.images);
  if (imagesResult.error) return { error: imagesResult.error };
  if (imagesResult.value.length > MAX_RESOURCE_IMAGES) return { error: `Maximum ${MAX_RESOURCE_IMAGES} images par ressource.` };

  const videosResult = validateVideos(body.videos);
  if (videosResult.error) return { error: videosResult.error };

  // Commandes copiables : visibles par l'acheteur uniquement après paiement.
  const commands = [];
  if (body.commands !== undefined && body.commands !== null) {
    if (!Array.isArray(body.commands)) return { error: 'Commandes invalides.' };
    if (body.commands.length > 50) return { error: 'Maximum 50 commandes par ressource.' };
    for (const c of body.commands) {
      const command = String((c && c.command) || '').replace(/\r\n/g, '\n').trim();
      if (!command) continue;
      if (command.length > 4000) return { error: 'Une commande est trop longue (4000 caractères maximum).' };
      commands.push({ label: String((c && c.label) || '').trim().slice(0, 150), command, note: String((c && c.note) || '').trim().slice(0, 500) });
    }
  }

  return {
    value: {
      commands,
      videos: videosResult.value,
      title, description, details, category, tags, price, pricingType, currency, buyUrl, deliveryUrl,
      images: imagesResult.value, featured: body.featured === true
    }
  };
}

function format(r, admin) {
  const tipMode = r.pricing_type === 'FREE_WITH_TIP';
  return {
    id: r.id, title: r.title, description: r.description, details: r.details || '',
    category: r.category || '', tags: r.tags || '', price: r.price, currency: r.currency,
    pricingType: tipMode ? 'FREE_WITH_TIP' : 'FIXED',
    buyUrl: r.buy_url || '', deliveryUrl: admin ? (r.delivery_url || '') : undefined,
    // FIXED : paiement SasPay obligatoire. FREE_WITH_TIP : le téléchargement gratuit marche
    // même sans SasPay ; seuls les pourboires > 0 en ont besoin (tipsEnabled).
    payable: tipMode ? !r.buy_url : (saspay.isConfigured() && r.price > 0 && !r.buy_url),
    tipsEnabled: saspay.isConfigured(),
    commandsCount: (r.commands || []).length,
    commands: admin ? (r.commands || []) : undefined, // jamais exposées publiquement
    images: r.images || [],
    // Gratuit + pourboire : les vidéos non "aperçu" restent verrouillées jusqu'à la commande (e-mail).
    videos: (r.videos || []).map(v => (admin || v.preview || (r.price === 0 && !tipMode)) ? v : { title: v.title, duration: v.duration, preview: false, locked: true }), featured: r.featured, createdAt: r.created_at
  };
}

router.get('/', async (req, res) => {
  try {
    // Bibliothèque fermée : aucun produit n'est envoyé sans le code d'ouverture (ou session admin).
    res.set('Cache-Control', 'private, no-store');
    if (!(await shopAccess.hasAccess(req))) return res.json([]);
    const result = await pool.query('SELECT * FROM resources ORDER BY featured DESC, created_at DESC');
    const admin = isAdmin(req);
    res.json(result.rows.map(r => format(r, admin)));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

router.post('/', requireAuth, async (req, res) => {
  const { error, value } = validateResourcePayload(req.body || {});
  if (error) return res.status(400).json({ error });
  try {
    value.images = await cloud.persistImages(value.images, 'resources'); // Cloudinary si configuré
    const r = await pool.query(
      `INSERT INTO resources (title, description, details, category, tags, price, currency, buy_url, images, featured, videos, delivery_url, pricing_type, commands)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [value.title, value.description, value.details || null, value.category || null, value.tags || null,
        value.price, value.currency, value.buyUrl || null, JSON.stringify(value.images), value.featured, JSON.stringify(value.videos), value.deliveryUrl || null, value.pricingType, JSON.stringify(value.commands)]
    );
    res.status(201).json(format(r.rows[0], true));
  } catch (e) {
    console.error(e);
    const ce = cloud.httpError(e); if (ce) return res.status(ce.status).json({ error: ce.error });
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

router.put('/:id', requireAuth, async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ error: 'Identifiant invalide.' });
  const { error, value } = validateResourcePayload(req.body || {});
  if (error) return res.status(400).json({ error });
  try {
    value.images = await cloud.persistImages(value.images, 'resources');
    const r = await pool.query(
      `UPDATE resources SET title=$1, description=$2, details=$3, category=$4, tags=$5, price=$6,
       currency=$7, buy_url=$8, images=$9, featured=$10, videos=$11, delivery_url=$12, pricing_type=$13, commands=$14, updated_at=now() WHERE id=$15 RETURNING *`,
      [value.title, value.description, value.details || null, value.category || null, value.tags || null,
        value.price, value.currency, value.buyUrl || null, JSON.stringify(value.images), value.featured, JSON.stringify(value.videos), value.deliveryUrl || null, value.pricingType, JSON.stringify(value.commands), req.params.id]
    );
    if (r.rowCount === 0) return res.status(404).json({ error: 'Ressource introuvable.' });
    res.json(format(r.rows[0], true));
  } catch (e) {
    console.error(e);
    const ce = cloud.httpError(e); if (ce) return res.status(ce.status).json({ error: ce.error });
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

router.delete('/:id', requireAuth, async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ error: 'Identifiant invalide.' });
  try {
    const own = await pool.query('SELECT cloudinary_public_id FROM resource_files WHERE resource_id=$1 AND cloudinary_public_id IS NOT NULL', [req.params.id]);
    await pool.query('DELETE FROM resources WHERE id=$1', [req.params.id]);
    for (const f of own.rows) destroyFile(f.cloudinary_public_id);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});


// ---- Fichiers vendus (PDF, ZIP, vidéos MP4…) : jamais publics ----
// Stockés sur Cloudinary (type "private") si CLOUDINARY_URL est configurée, sinon en base (ancien mode).
// Suppression Cloudinary « au mieux » : un échec est journalisé mais ne bloque pas l'action de l'admin.
function destroyFile(publicId) {
  cloud.destroy(publicId, { resourceType: 'raw', type: 'private' }).catch((e) => console.error('Cloudinary destroy', publicId, e.message));
}

const FILE_TYPES = {
  pdf: 'application/pdf', zip: 'application/zip', epub: 'application/epub+zip',
  mp4: 'video/mp4', mp3: 'audio/mpeg', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
};
const MAX_FILE_BYTES = 40 * 1024 * 1024;
const rawFile = express.raw({ type: () => true, limit: MAX_FILE_BYTES });

router.get('/:id/files', requireAuth, async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ error: 'Identifiant invalide.' });
  try {
    const q = await pool.query('SELECT id, name, size FROM resource_files WHERE resource_id=$1 ORDER BY id', [req.params.id]);
    res.json(q.rows);
  } catch (e) { console.error(e); res.status(500).json({ error: 'Erreur serveur.' }); }
});

// ---- Envoi direct navigateur → Cloudinary (aucune limite de taille côté site) ----
// 1) /sign : le serveur valide la demande et renvoie une signature pour un emplacement précis ;
// 2) le navigateur envoie le fichier (par morceaux de 20 Mo) directement à Cloudinary ;
// 3) /register : le serveur vérifie chez Cloudinary que le fichier existe, puis l'enregistre en base.
// Limite facultative côté site : MAX_UPLOAD_MB (sinon seule ton offre Cloudinary limite la taille).
const cleanFileName = (raw) => String(raw || '').replace(/[\\/\r\n"]/g, '_').slice(0, 150);
const extOf = (n) => (String(n).split('.').pop() || '').toLowerCase();

router.post('/:id/files/sign', requireAuth, async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ error: 'Identifiant invalide.' });
  if (!cloud.isConfigured()) return res.status(501).json({ error: 'Cloudinary non configuré : envoi par le serveur (40 Mo max).', fallback: true });
  const name = cleanFileName((req.body || {}).name);
  if (!name || !FILE_TYPES[extOf(name)]) return res.status(400).json({ error: 'Format non accepté (PDF, ZIP, EPUB, MP4, MP3, DOCX, XLSX, PPTX).' });
  const size = Number((req.body || {}).size);
  const maxMb = Number(process.env.MAX_UPLOAD_MB);
  if (maxMb > 0 && size > maxMb * 1048576) return res.status(400).json({ error: `${name} dépasse la limite de ${maxMb} Mo.` });
  try {
    const n = await pool.query('SELECT COUNT(*)::int AS c FROM resource_files WHERE resource_id=$1', [req.params.id]);
    if (n.rows[0].c >= 20) return res.status(400).json({ error: '20 fichiers maximum par ressource.' });
    const exists = await pool.query('SELECT 1 FROM resources WHERE id=$1', [req.params.id]);
    if (!exists.rowCount) return res.status(404).json({ error: 'Ressource introuvable.' });
    const publicId = `portfolio/files/${req.params.id}/${cloud.rand()}/${name.replace(/[^\w.\-]+/g, '_')}`;
    res.json({ ...cloud.signUpload({ publicId, type: 'private' }), name });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Erreur serveur.' }); }
});

router.post('/:id/files/register', requireAuth, async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ error: 'Identifiant invalide.' });
  if (!cloud.isConfigured()) return res.status(501).json({ error: 'Cloudinary non configuré.' });
  const publicId = String((req.body || {}).publicId || '');
  const name = cleanFileName((req.body || {}).name);
  // Le public_id doit être EXACTEMENT de la forme générée par /sign pour CETTE ressource.
  if (!new RegExp(`^portfolio/files/${req.params.id}/[a-f0-9]{16}/[\\w.\\-]+$`).test(publicId) || !FILE_TYPES[extOf(name)] || extOf(publicId) !== extOf(name)) {
    return res.status(400).json({ error: 'Fichier invalide.' });
  }
  try {
    const dup = await pool.query('SELECT 1 FROM resource_files WHERE cloudinary_public_id=$1', [publicId]);
    if (dup.rowCount) return res.status(409).json({ error: 'Fichier déjà enregistré.' });
    let info;
    try { info = await cloud.getResource(publicId, { resourceType: 'raw', type: 'private' }); }
    catch (e) { if (e.status === 404) return res.status(400).json({ error: 'Fichier introuvable chez Cloudinary : l’envoi n’a pas abouti.' }); throw e; }
    const n = await pool.query('SELECT COUNT(*)::int AS c FROM resource_files WHERE resource_id=$1', [req.params.id]);
    if (n.rows[0].c >= 20) { destroyFile(publicId); return res.status(400).json({ error: '20 fichiers maximum par ressource.' }); }
    try {
      const q = await pool.query(
        'INSERT INTO resource_files (resource_id, name, mime, size, data, cloudinary_public_id) VALUES ($1,$2,$3,$4,NULL,$5) RETURNING id, name, size',
        [req.params.id, name, FILE_TYPES[extOf(name)], Number(info.bytes) || 0, publicId]);
      res.status(201).json(q.rows[0]);
    } catch (e) { destroyFile(publicId); throw e; }
  } catch (e) {
    console.error(e);
    const ce = cloud.httpError(e); if (ce) return res.status(ce.status).json({ error: ce.error });
    res.status(e.code === '23503' ? 404 : 500).json({ error: e.code === '23503' ? 'Ressource introuvable.' : 'Erreur serveur.' });
  }
});

router.post('/:id/files', requireAuth, rawFile, async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ error: 'Identifiant invalide.' });
  if (process.env.VERCEL) return res.status(501).json({ error: "Sur Vercel, l'envoi de fichiers est limité à 4,5 Mo. Utilise le champ « Lien de livraison » (Drive, Mega…)." });
  const name = String(req.query.name || '').replace(/[\\/\r\n"]/g, '_').slice(0, 150);
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (!name || !FILE_TYPES[ext]) return res.status(400).json({ error: 'Format non accepté (PDF, ZIP, EPUB, MP4, MP3, DOCX, XLSX, PPTX).' });
  if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Fichier vide.' });
  try {
    const n = await pool.query('SELECT COUNT(*)::int AS c FROM resource_files WHERE resource_id=$1', [req.params.id]);
    if (n.rows[0].c >= 20) return res.status(400).json({ error: '20 fichiers maximum par ressource.' });
    if (cloud.isConfigured()) {
      const exists = await pool.query('SELECT 1 FROM resources WHERE id=$1', [req.params.id]);
      if (!exists.rowCount) return res.status(404).json({ error: 'Ressource introuvable.' });
      // Chemin imprévisible ; le dernier segment = nom du fichier tel que le verra l'acheteur.
      const safe = name.replace(/[^\w.\-]+/g, '_');
      const publicId = `portfolio/files/${req.params.id}/${cloud.rand()}/${safe}`;
      await cloud.upload(req.body, { resourceType: 'raw', type: 'private', publicId, filename: safe });
      try {
        const q = await pool.query(
          'INSERT INTO resource_files (resource_id, name, mime, size, data, cloudinary_public_id) VALUES ($1,$2,$3,$4,NULL,$5) RETURNING id, name, size',
          [req.params.id, name, FILE_TYPES[ext], req.body.length, publicId]);
        return res.status(201).json(q.rows[0]);
      } catch (e) { destroyFile(publicId); throw e; } // pas d'orphelin si l'enregistrement échoue
    }
    const q = await pool.query(
      'INSERT INTO resource_files (resource_id, name, mime, size, data) VALUES ($1,$2,$3,$4,$5) RETURNING id, name, size',
      [req.params.id, name, FILE_TYPES[ext], req.body.length, req.body]);
    res.status(201).json(q.rows[0]);
  } catch (e) {
    console.error(e);
    const ce = cloud.httpError(e); if (ce) return res.status(ce.status).json({ error: ce.error });
    res.status(e.code === '23503' ? 404 : 500).json({ error: e.code === '23503' ? 'Ressource introuvable.' : 'Erreur serveur.' });
  }
});

router.delete('/:id/files/:fid', requireAuth, async (req, res) => {
  if (!/^\d+$/.test(req.params.id) || !/^\d+$/.test(req.params.fid)) return res.status(400).json({ error: 'Identifiant invalide.' });
  try {
    const d = await pool.query('DELETE FROM resource_files WHERE id=$1 AND resource_id=$2 RETURNING cloudinary_public_id', [req.params.fid, req.params.id]);
    for (const f of d.rows) if (f.cloudinary_public_id) destroyFile(f.cloudinary_public_id);
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Erreur serveur.' }); }
});

module.exports = router;
