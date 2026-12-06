const config = require('../utils/config');
const express = require('express');
const crypto = require('crypto');
const { pool } = require('../db');
const { sendStoredFile } = require('../utils/files');
const { requireAuth } = require('../middleware/auth');
const saspay = require('../utils/saspay');
const { sendMail } = require('../utils/mail');
const { MAX_SHORT, trimTo, isValidEmail } = require('../utils/validate');

const shopAccess = require('../utils/shop-access');
const router = express.Router();
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Paiements SasPay : montant minimum d'un paiement (pourboire libre compris) et plafond de sécurité.
// À ajuster selon les limites de ton compte SasPay.
const MIN_PAID_AMOUNT = 100;
const MAX_TIP_AMOUNT = 1000000;

function siteUrl(req) {
  return (config.get('ORIGIN') || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
}

// Interroge SasPay pour une commande en attente et met la base à jour.
// awaitMail=true (webhook) : on attend l'envoi de l'e-mail avant de rendre la main — indispensable
// en serverless (Vercel), où le calcul s'arrête dès que la réponse est partie.
async function reconcileOrder(order, baseUrl, awaitMail = false) {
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
  if (next === 'PAID') {
    const sent = notifyPaid(updated, baseUrl).catch((e) => console.error(e));
    if (awaitMail) await sent;
  }
  return updated;
}

// E-mail de livraison (lien de téléchargement direct + page d'accès). Renvoie true si l'e-mail est parti.
// Gratuit (montant 0) : le propriétaire n'est pas notifié — la commande reste visible dans l'admin.
async function notifyPaid(order, baseUrl) {
  const access = `${baseUrl}/boutique?commande=${order.token}`;
  const download = `${baseUrl}/api/download/${order.token}`;
  const paid = order.amount > 0;
  const ref = `CMD-${String(order.id).padStart(5, '0')}`;
  const date = new Date(order.paid_at || Date.now()).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Africa/Abidjan' });
  // Commandes copiables de la ressource (visibles uniquement par l'acheteur, après paiement).
  let commands = [];
  if (order.resource_id) {
    const c = await pool.query('SELECT commands FROM resources WHERE id=$1', [order.resource_id]).catch(() => ({ rows: [] }));
    commands = (c.rows[0] && c.rows[0].commands) || [];
  }
  const cmdHtml = commands.length
    ? `<h3 style="margin:24px 0 8px">Tes commandes</h3>` + commands.map((c) =>
        `<p style="margin:12px 0 4px"><strong>${esc(c.label || 'Commande')}</strong>${c.note ? `<br><span style="color:#666">${esc(c.note)}</span>` : ''}</p>` +
        `<pre style="background:#111;color:#f5f5f5;padding:12px;border-radius:8px;white-space:pre-wrap;word-break:break-all;font-size:13px">${esc(c.command)}</pre>`).join('')
    : '';
  const row = (k, v) => `<tr><td style="padding:6px 16px 6px 0;color:#666">${k}</td><td style="padding:6px 0"><strong>${v}</strong></td></tr>`;
  const sent = await sendMail({
    to: order.buyer_email,
    subject: `Confirmation de ta commande ${ref} : ${order.resource_title}`,
    html: `<p>Bonjour ${esc(order.buyer_name || '')},</p>
      <p>${paid ? 'Ton paiement est bien confirmé, merci !' : 'Merci, ta commande est bien enregistrée !'}</p>
      <table style="border-collapse:collapse;margin:12px 0">
        ${row('Référence', esc(ref))}${row('Produit', esc(order.resource_title))}
        ${row('Montant', paid ? `${esc(order.amount)} ${esc(order.currency)}` : 'Gratuit')}${row('Date', esc(date))}
      </table>
      <p><a href="${esc(download)}" style="display:inline-block;background:#FF4D1F;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700">Télécharger</a></p>
      <p>Retrouve tes fichiers${commands.length ? ' et tes commandes' : ''} à tout moment ici :<br><a href="${esc(access)}">${esc(access)}</a></p>
      ${cmdHtml}
      <p>Garde cet email précieusement : ces liens sont personnels.</p>`
  });
  if (order.amount > 0) {
    const s = await pool.query("SELECT data FROM settings LIMIT 1").catch(() => ({ rows: [] }));
    const owner = (s.rows[0] && s.rows[0].data && s.rows[0].data.email) || process.env.CONTACT_TO_EMAIL;
    await sendMail({
      to: owner,
      subject: `Nouvelle vente : ${order.resource_title}`,
      html: `<p><strong>${esc(order.buyer_name || order.buyer_email)}</strong> (${esc(order.buyer_email)}) vient de payer <strong>${esc(order.resource_title)}</strong> — ${esc(order.amount)} ${esc(order.currency)}.</p>`
    });
  }
  return sent;
}

// Réconcilie toutes les commandes récentes en attente (filet de sécurité du webhook).
async function reconcilePending(baseUrl) {
  const pending = await pool.query(
    "SELECT * FROM orders WHERE status='PENDING' AND session_id IS NOT NULL AND created_at > now() - interval '3 days' ORDER BY created_at DESC LIMIT 50"
  );
  for (const o of pending.rows) await reconcileOrder(o, baseUrl, true);
}

// Deux modes (resources.pricing_type) :
//  - FIXED         : prix fixe lu en base, paiement SasPay obligatoire.
//  - FREE_WITH_TIP : le visiteur choisit son montant (0 = gratuit). 0 → commande PAID immédiate,
//                    sans SasPay ; > 0 → commande PENDING + SasPay, débloquée par le webhook.
router.post('/', async (req, res) => {
  const body = req.body || {};
  const name = trimTo(body.name, MAX_SHORT);
  const email = trimTo(body.email, MAX_SHORT);
  if (name.length < 2) return res.status(400).json({ error: 'Indique ton nom.' });
  const phone = trimTo(body.phone, 30);
  if (!isValidEmail(email)) return res.status(400).json({ error: 'Adresse email invalide.' });
  if (phone && !/^\+?[0-9 ()-]{6,30}$/.test(phone)) return res.status(400).json({ error: 'Numéro de téléphone invalide.' });
  if (!/^\d+$/.test(String(body.resourceId))) return res.status(400).json({ error: 'Ressource invalide.' });

  try {
    if (!(await shopAccess.hasAccess(req))) return res.status(403).json({ error: 'La bibliothèque est fermée. Entre le code d’accès pour commander.', shopClosed: true });
    const r = await pool.query('SELECT id, title, price, currency, buy_url, pricing_type FROM resources WHERE id=$1', [body.resourceId]);
    const resource = r.rows[0];
    if (!resource) return res.status(404).json({ error: 'Cette ressource n’est pas à vendre.' });
    if (resource.buy_url) return res.status(400).json({ error: 'Cette ressource utilise un lien de paiement externe.' });

    // Le montant est TOUJOURS décidé côté serveur : prix en base (FIXED) ou pourboire borné (FREE_WITH_TIP).
    let amount;
    if (resource.pricing_type === 'FREE_WITH_TIP') {
      const raw = body.amount;
      amount = (raw === undefined || raw === null || raw === '') ? 0 : Number(raw);
      if (!Number.isInteger(amount) || amount < 0 || amount > MAX_TIP_AMOUNT) return res.status(400).json({ error: 'Montant invalide.' });
      if (amount > 0 && amount < MIN_PAID_AMOUNT) return res.status(400).json({ error: `Le montant minimum est de ${MIN_PAID_AMOUNT} ${resource.currency} (ou 0 pour un téléchargement gratuit).` });
    } else {
      if (!(resource.price > 0)) return res.status(404).json({ error: 'Cette ressource n’est pas à vendre.' });
      amount = resource.price;
    }

    const token = crypto.randomBytes(24).toString('hex');
    const base = siteUrl(req);

    // --- Gratuit (0) : commande PAID immédiate, aucun passage par SasPay ---
    if (amount === 0) {
      const free = await pool.query(
        `INSERT INTO orders (token, resource_id, resource_title, amount, currency, buyer_name, buyer_email, buyer_phone, status, paid_at)
         VALUES ($1,$2,$3,0,$4,$5,$6,$7,'PAID',now()) RETURNING *`,
        [token, resource.id, resource.title, resource.currency, name, email, phone || null]
      );
      const emailSent = await notifyPaid(free.rows[0], base).catch((e) => { console.error(e); return false; });
      const cm = await pool.query('SELECT commands FROM resources WHERE id=$1', [resource.id]);
      return res.status(201).json({ token, status: 'PAID', free: true, commands: (cm.rows[0] && cm.rows[0].commands) || [], downloadUrl: `/api/download/${token}`, emailSent: !!emailSent });
    }

    // --- Payant (prix fixe ou pourboire > 0) : commande PENDING + session SasPay ---
    if (!saspay.isConfigured()) return res.status(503).json({ error: 'Le paiement en ligne n’est pas encore activé.' });
    const ins = await pool.query(
      `INSERT INTO orders (token, resource_id, resource_title, amount, currency, buyer_name, buyer_email, buyer_phone)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [token, resource.id, resource.title, amount, resource.currency, name, email, phone || null]
    );
    let session;
    try {
      session = await saspay.createCheckoutSession({
        amount, currency: resource.currency,
        description: (resource.pricing_type === 'FREE_WITH_TIP' ? 'Pourboire — ' + resource.title : resource.title).slice(0, 200),
        customerEmail: email, customerName: name || email.split('@')[0], customerPhone: phone,
        returnUrl: `${base}/boutique?commande=${token}`,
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
      const r = await pool.query('SELECT title, description, images, videos, delivery_url, details, commands FROM resources WHERE id=$1', [order.resource_id]);
      if (r.rowCount) {
        const x = r.rows[0];
        const f = await pool.query('SELECT id, name, size FROM resource_files WHERE resource_id=$1 ORDER BY id', [order.resource_id]);
        out.resource = { files: f.rows, title: x.title, description: x.description, details: x.details || '', cover: (x.images || [])[0] || '', videos: x.videos || [], deliveryUrl: x.delivery_url || '', commands: x.commands || [] };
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
      `SELECT f.name, f.mime, f.data, f.cloudinary_public_id FROM orders o JOIN resource_files f ON f.resource_id = o.resource_id
       WHERE o.token=$1 AND o.status='PAID' AND f.id=$2`, [req.params.token, req.params.fid]);
    if (!q.rowCount) return res.status(404).json({ error: 'Fichier introuvable.' });
    sendStoredFile(res, q.rows[0]);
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

// Cherche, sans présumer du format exact du payload, les références de commande
// (metadata.order_id que nous envoyons à la création, ou identifiant de session SasPay).
function extractRefs(payload) {
  const orderIds = new Set(), sessionIds = new Set();
  const walk = (o, depth) => {
    if (!o || typeof o !== 'object' || depth > 4) return;
    for (const [k, v] of Object.entries(o)) {
      if (v && typeof v === 'object') {
        if ((k === 'session' || k === 'checkout_session') && typeof v.id === 'string') sessionIds.add(v.id.slice(0, 200));
        walk(v, depth + 1);
      } else if (typeof v === 'string' || typeof v === 'number') {
        const s = String(v);
        if (k === 'order_id' && /^\d{1,9}$/.test(s)) orderIds.add(Number(s));
        if ((k === 'session_id' || k === 'checkout_session_id') && s) sessionIds.add(s.slice(0, 200));
      }
    }
  };
  walk(payload, 0);
  return { orderIds: [...orderIds], sessionIds: [...sessionIds] };
}

// Webhook SasPay : signé en HMAC-SHA256, corps brut requis (voir server.js).
// - Signature invalide → 403 (rien n'est traité).
// - Signature valide → on revérifie le statut auprès de SasPay (le payload n'est jamais cru sur parole),
//   on passe la commande PENDING → PAID (une seule fois, même si le webhook est rejoué), on envoie
//   le PDF par e-mail, puis on répond { received: true } en 200.
async function webhookHandler(req, res) {
  const ok = saspay.verifyWebhook(req.rawBody, req.get('X-Webhook-Signature'), req.get('X-Webhook-Timestamp'), config.get('SASPAY_WEBHOOK_SECRET'));
  if (!ok) return res.status(403).json({ error: 'Signature invalide.' });
  const event = req.body && req.body.event;
  try {
    if (typeof event === 'string' && event.startsWith('transaction.')) {
      const base = siteUrl(req);
      const { orderIds, sessionIds } = extractRefs(req.body);
      let targeted = [];
      if (orderIds.length || sessionIds.length) {
        const q = await pool.query(
          "SELECT * FROM orders WHERE status='PENDING' AND session_id IS NOT NULL AND (id = ANY($1::int[]) OR session_id = ANY($2::text[]))",
          [orderIds, sessionIds]);
        targeted = q.rows;
      }
      if (targeted.length) for (const o of targeted) await reconcileOrder(o, base, true);
      else await reconcilePending(base); // payload sans référence exploitable : on rattrape tout ce qui est en attente
    }
  } catch (e) {
    // Journalisé mais sans effet sur la réponse : le prochain webhook (ou la page de retour) rattrapera la commande.
    console.error('Webhook :', e);
  }
  res.status(200).json({ received: true });
}

module.exports = { router, webhookHandler };
