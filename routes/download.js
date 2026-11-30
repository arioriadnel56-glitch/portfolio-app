// Téléchargement sécurisé : GET /api/download/:token
// Le token (48 hex, généré à la création de la commande) ne donne accès à RIEN tant que
// la commande n'est pas PAID (paiement confirmé par SasPay, ou montant 0 = gratuit).
const express = require('express');
const { pool } = require('../db');

const router = express.Router();

router.get('/:token', async (req, res) => {
  const { token } = req.params;
  if (!/^[a-f0-9]{48}$/.test(token)) return res.status(404).json({ error: 'Lien invalide.' });
  const fid = req.query.f;
  if (fid !== undefined && !/^\d+$/.test(String(fid))) return res.status(400).json({ error: 'Fichier invalide.' });

  try {
    const o = await pool.query(
      `SELECT o.status, o.resource_id, r.delivery_url
         FROM orders o LEFT JOIN resources r ON r.id = o.resource_id
        WHERE o.token = $1`, [token]);
    if (!o.rowCount) return res.status(404).json({ error: 'Lien invalide.' });
    const order = o.rows[0];
    // Rien n'est servi tant que le paiement n'est pas confirmé (le webhook passe la commande à PAID).
    if (order.status !== 'PAID') return res.status(403).json({ error: 'Paiement non confirmé.' });
    if (!order.resource_id) return res.status(404).json({ error: 'Ressource introuvable.' });

    const files = await pool.query(
      `SELECT id, name, mime, data FROM resource_files WHERE resource_id = $1
        ${fid !== undefined ? 'AND id = $2' : ''} ORDER BY id`,
      fid !== undefined ? [order.resource_id, fid] : [order.resource_id]);

    // Plusieurs fichiers sans choix précis : on renvoie vers la page d'accès (liste des fichiers).
    if (files.rowCount > 1 && fid === undefined) return res.redirect(302, `/?commande=${token}`);

    if (files.rowCount === 1) {
      const f = files.rows[0];
      res.set({
        'Content-Type': f.mime,
        'Content-Disposition': `attachment; filename="${f.name.replace(/[^\w.\- ]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(f.name)}`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store'
      });
      return res.send(f.data);
    }

    // Pas de fichier stocké en base : lien de livraison externe (Drive, Mega…), jamais exposé avant paiement.
    if (order.delivery_url) {
      res.set('Cache-Control', 'private, no-store');
      return res.redirect(302, order.delivery_url);
    }
    res.status(404).json({ error: 'Aucun fichier disponible pour cette commande.' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

module.exports = router;
