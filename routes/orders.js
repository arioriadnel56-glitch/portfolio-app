const config = require('../utils/config');
const express = require('express');
const crypto = require('crypto');
const { pool } = require('../db');
const { requireAuth } = require('../middleware/auth');
const saspay = require('../utils/saspay');
const { sendMail } = require('../utils/mail');
const { MAX_SHORT, trimTo, isValidEmail } = require('../utils/validate');

const router = express.Router();
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function siteUrl(req) {
  return (config.get('ORIGIN') || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
}

// Interroge SasPay pour une commande en attente et met la base à jour.
async function reconcileOrder(order, baseUrl) {
  if (order.status !== 'PENDING' || !order.session_id) return order;
  let st;
  try { st = await saspay.getSessionStatus(order.session_id); }
  catch (e) { console.error('SasPay status :', e.status || '', e.message); return order; }

  const sessionStatus = String(st.status || '').toUpperCase();
  const txStatus = String(st.transaction_status || '').toUpperCase();
  let next = 'PENDING';
  if (sessionStatus === 'PAID' || txStatus === 'SUCCESS') next = 'PAID';
  else if (['FAILED', 'CANCELLED', 'CANCELED'].includes(txStatus)) next = 'FAILED';
  else if (['EXPIRED', 'FAILED', 'CANCELLED', 'CANCELED'].includes(sessionStatus)) next = 'FAILED';
  if (next === 'PENDING') return order;

  // UPDATE conditionnel : si le webhook et la page de retour arrivent en même
  // temps, un seul des deux "gagne" et envoie l'email.
  const r = await pool.query(
    `UPDATE orders SET status=$1, transaction_reference=COALESCE($2, transaction_reference),
       paid_at = CASE WHEN $1='PAID' THEN now() ELSE paid_at END
     WHERE id=$3 AND status='PENDING' RETURNING *`,
    [next, st.transaction_reference || null, order.id]
  );
  if (r.rowCount === 0) {
    const fresh = await pool.query('SELECT * FROM orders WHERE id=$1', [order.id]);
    return fresh.rows[0] || order;
  }
  const updated = r.rows[0];
  if (next === 'PAID') notifyPaid(updated, baseUrl).catch((e) => console.error(e));
  return updated;
}

async function notifyPaid(order, baseUrl) {
  const link = `${baseUrl}/?commande=${order.token}`;
  await sendMail({
    to: order.buyer_email,
    subject: `Ton accès : ${order.resource_title}`,
    html: `<p>Bonjour ${esc(order.buyer_name)},</p><p>Merci pour ton achat de <strong>${esc(order.resource_title)}</strong> !</p>
      <p>Retrouve tes vidéos et tes fichiers à tout moment ici :<br><a href="${esc(link)}">${esc(link)}</a></p><p>Garde cet email précieusement.</p>`
  });
  const s = await pool.query("SELECT data FROM settings LIMIT 1").catch(() => ({ rows: [] }));
  const owner = (s.rows[0] && s.rows[0].data && s.rows[0].data.email) || process.env.CONTACT_TO_EMAIL;
  await sendMail({
    to: owner,
    subject: `Nouvelle vente : ${order.resource_title}`,
    html: `<p><strong>${esc(order.buyer_name)}</strong> (${esc(order.buyer_email)}) vient d'acheter <strong>${esc(order.resource_title)}</strong> — ${esc(order.amount)} ${esc(order.currency)}.</p>`
  });
}

// Réconcilie toutes les commandes récentes en attente (appelé par le webhook).
async function reconcilePending(baseUrl) {
  const pending = await pool.query(
    "SELECT * FROM orders WHERE status='PENDING' AND session_id IS NOT NULL AND created_at > now() - interval '3 days' ORDER BY created_at DESC LIMIT 50"
  );
  for (const o of pending.rows) await reconcileOrder(o, baseUrl);
}

router.post('/', async (req, res) => {
  if (!saspay.isConfigured()) return res.status(503).json({ error: 'Le paiement en ligne n’est pas encore activé.' });
  const body = req.body || {};
  const name = trimTo(body.name, MAX_SHORT);
  const email = trimTo(body.email, MAX_SHORT);
  const phone = trimTo(body.phone, 30);
  if (!name) return res.status(400).json({ error: 'Indique ton nom.' });
  if (!isValidEmail(email)) return res.status(400).json({ error: 'Adresse email invalide.' });
  if (phone && !/^\+?[0-9 ()-]{6,30}$/.test(phone)) return res.status(400).json({ error: 'Numéro de téléphone invalide.' });
  if (!/^\d+$/.test(String(body.resourceId))) return res.status(400).json({ error: 'Ressource invalide.' });

  try {
    const r = await pool.query('SELECT id, title, price, currency, buy_url FROM resources WHERE id=$1', [body.resourceId]);
    const resource = r.rows[0];
    // Le prix vient TOUJOURS de la base, jamais du navigateur.
    if (!resource || !(resource.price > 0)) return res.status(404).json({ error: 'Cette ressource n’est pas à vendre.' });
    if (resource.buy_url) return res.status(400).json({ error: 'Cette ressource utilise un lien de paiement externe.' });

    const token = crypto.randomBytes(24).toString('hex');
    const base = siteUrl(req);
    const ins = await pool.query(
      `INSERT INTO orders (token, resource_id, resource_title, amount, currency, buyer_name, buyer_email, buyer_phone)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [token, resource.id, resource.title, resource.price, resource.currency, name, email, phone || null]
    );
    let session;
    try {
      session = await saspay.createCheckoutSession({
        amount: resource.price, currency: resource.currency,
        description: resource.title.slice(0, 200),
        customerEmail: email, customerName: name, customerPhone: phone,
        returnUrl: `${base}/?commande=${token}`,
        metadata: { order_id: String(ins.rows[0].id), resource_id: String(resource.id) }
      });
    } catch (e) {
      console.error('SasPay checkout :', e.status || '', JSON.stringify(e.body || e.message));
      await pool.query("UPDATE orders SET status='FAILED' WHERE id=$1", [ins.rows[0].id]);
      return res.status(502).json({ error: 'Le service de paiement est indisponible, réessaie dans un instant.' });
    }
    if (!session || !session.checkout_url) {
      await pool.query("UPDATE orders SET status='FAILED' WHERE id=$1", [ins.rows[0].id]);
      return res.status(502).json({ error: 'Réponse inattendue du service de paiement.' });
    }
    await pool.query('UPDATE orders SET session_id=$1 WHERE id=$2', [session.id, ins.rows[0].id]);
    res.status(201).json({ checkoutUrl: session.checkout_url, token });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// Page de commande : le token (48 caractères aléatoires) fait office de clé d'accès.
router.get('/by-token/:token', async (req, res) => {
  if (!/^[a-f0-9]{48}$/.test(req.params.token)) return res.status(404).json({ error: 'Commande introuvable.' });
  try {
    const o = await pool.query('SELECT * FROM orders WHERE token=$1', [req.params.token]);
    if (!o.rowCount) return res.status(404).json({ error: 'Commande introuvable.' });
    const order = await reconcileOrder(o.rows[0], siteUrl(req));
    res.set('Cache-Control', 'no-store');
    const out = { status: order.status, title: order.resource_title, buyerName: order.buyer_name };
    if (order.status === 'PAID' && order.resource_id) {
      const r = await pool.query('SELECT title, description, images, videos, delivery_url, details FROM resources WHERE id=$1', [order.resource_id]);
      if (r.rowCount) {
        const x = r.rows[0];
        const f = await pool.query('SELECT id, name, size FROM resource_files WHERE resource_id=$1 ORDER BY id', [order.resource_id]);
        out.resource = { files: f.rows, title: x.title, description: x.description, details: x.details || '', cover: (x.images || [])[0] || '', videos: x.videos || [], deliveryUrl: x.delivery_url || '' };
      }
    }
    res.json(out);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});


// Téléchargement d'un fichier acheté : uniquement si la commande est payée.
router.get('/by-token/:token/files/:fid', async (req, res) => {
  if (!/^[a-f0-9]{48}$/.test(req.params.token) || !/^\d+$/.test(req.params.fid)) return res.status(404).end();
  try {
    const q = await pool.query(
      `SELECT f.name, f.mime, f.data FROM orders o JOIN resource_files f ON f.resource_id = o.resource_id
       WHERE o.token=$1 AND o.status='PAID' AND f.id=$2`, [req.params.token, req.params.fid]);
    if (!q.rowCount) return res.status(404).json({ error: 'Fichier introuvable.' });
    const f = q.rows[0];
    res.set({
      'Content-Type': f.mime,
      'Content-Disposition': `attachment; filename="${f.name.replace(/[^\w.\- ]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store'
    });
    res.send(f.data);
  } catch (e) { console.error(e); res.status(500).json({ error: 'Erreur serveur.' }); }
});

router.get('/', requireAuth, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT id, resource_title, amount, currency, buyer_name, buyer_email, buyer_phone, status, created_at, paid_at, token
       FROM orders ORDER BY created_at DESC LIMIT 200`
    );
    res.json(r.rows);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// Webhook SasPay : signé en HMAC-SHA256, corps brut requis (voir server.js).
async function webhookHandler(req, res) {
  const ok = saspay.verifyWebhook(req.rawBody, req.get('X-Webhook-Signature'), req.get('X-Webhook-Timestamp'), config.get('SASPAY_WEBHOOK_SECRET'));
  if (!ok) return res.status(403).json({ error: 'Signature invalide.' });
  const event = req.body && req.body.event;
  res.json({ ok: true }); // répondre vite (timeout SasPay : 15 s)
  if (typeof event === 'string' && event.startsWith('transaction.')) {
    // On ne se fie pas au contenu du webhook : on revérifie auprès de SasPay.
    reconcilePending(siteUrl(req)).catch((e) => console.error('Webhook :', e));
  }
}

module.exports = { router, webhookHandler };
