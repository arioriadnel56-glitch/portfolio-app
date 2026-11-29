const express = require('express');
const { requireAuth } = require('../middleware/auth');
const config = require('../utils/config');

const router = express.Router();
const SECRET = new Set(['SASPAY_API_KEY', 'SASPAY_WEBHOOK_SECRET', 'RESEND_API_KEY']);

const mask = (v) => (v.length <= 8 ? '••••' : '••••••••' + v.slice(-4));

router.get('/', requireAuth, (req, res) => {
  const origin = (config.get('ORIGIN') || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  const fields = {};
  for (const k of config.KEYS) {
    const v = config.get(k);
    fields[k] = { set: !!v, source: config.source(k), preview: v ? (SECRET.has(k) ? mask(v) : v) : '' };
  }
  const key = config.get('SASPAY_API_KEY');
  res.set('Cache-Control', 'no-store');
  res.json({
    fields,
    mode: !key ? null : key.startsWith('sk_test_') ? 'test' : key.startsWith('sk_live_') ? 'live' : 'inconnu',
    webhookUrl: origin + '/api/saspay/webhook',
    ready: !!key && !!config.get('SASPAY_WEBHOOK_SECRET')
  });
});

// body: { SASPAY_API_KEY: "valeur" }  — chaîne vide = supprimer (retour à la variable d'environnement)
router.put('/', requireAuth, async (req, res) => {
  const body = req.body || {};
  try {
    for (const k of config.KEYS) {
      if (typeof body[k] !== 'string') continue;
      const v = body[k].trim();
      if (v.length > 500 || /[\r\n\s]/.test(v)) return res.status(400).json({ error: `Valeur invalide pour ${k}.` });
      if (k === 'SASPAY_API_KEY' && v && !/^sk_(test|live)_/.test(v)) return res.status(400).json({ error: 'La clé secrète SasPay commence par sk_test_ ou sk_live_.' });
      if ((k === 'ORIGIN' || k === 'SASPAY_BASE_URL') && v && !/^https?:\/\//.test(v)) return res.status(400).json({ error: `${k} doit commencer par https://.` });
      await config.set(k, v);
    }
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ error: 'Erreur serveur.' }); }
});

module.exports = router;
