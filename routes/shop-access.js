// Ouverture / fermeture de la bibliothèque et code d'accès (voir utils/shop-access.js).
const express = require('express');
const bcrypt = require('bcryptjs');
const { requireAuth } = require('../middleware/auth');
const shop = require('../utils/shop-access');

const router = express.Router();
const MIN_CODE = 6;
const MAX_CODE = 64;
let dummyHash = null;

// État public : la bibliothèque est-elle ouverte, et ce visiteur a-t-il déjà un pass ?
router.get('/', async (req, res) => {
  try {
    const state = await shop.getState();
    res.set('Cache-Control', 'no-store');
    res.json({
      open: state.open,
      unlocked: state.open || shop.isAdmin(req) || shop.hasValidPass(req, state),
      admin: shop.isAdmin(req)
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// Saisie du code d'ouverture (limité en nombre d'essais dans server.js).
router.post('/unlock', async (req, res) => {
  const code = shop.normalizeCode((req.body || {}).code);
  if (!code || code.length > MAX_CODE) return res.status(400).json({ error: 'Entre le code d’accès.' });
  try {
    const state = await shop.getState();
    if (state.open) return res.json({ ok: true });
    // Pas de code défini : personne ne peut entrer. On fait quand même un calcul bcrypt pour que
    // le temps de réponse ne révèle pas s'il existe un code.
    if (!dummyHash) dummyHash = await bcrypt.hash('aucun-code-defini', 12);
    const ok = await bcrypt.compare(code, state.codeHash || dummyHash);
    if (!ok || !state.codeHash) return res.status(401).json({ error: 'Code incorrect.' });
    shop.issuePass(res, state);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// Le visiteur ressort (retire son pass sur cet appareil).
router.post('/leave', (req, res) => { shop.clearPass(res); res.json({ ok: true }); });

/* ---------- Admin ---------- */
router.get('/admin', requireAuth, async (req, res) => {
  try {
    const s = await shop.getState();
    res.set('Cache-Control', 'no-store');
    res.json({ open: s.open, codeSet: !!s.codeHash, passHours: s.passHours, passHoursChoices: shop.PASS_HOURS, updatedAt: s.updatedAt || null });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// Corps accepté : { open?, code?, generate?, passHours?, revoke? }
//  - code     : nouveau code choisi par l'admin (6 à 64 caractères, lettres/chiffres).
//  - generate : le serveur crée un code fort et le renvoie UNE seule fois (il n'est stocké que haché).
//  - revoke   : déconnecte tous les visiteurs qui avaient déjà saisi le code.
router.put('/admin', requireAuth, async (req, res) => {
  const b = req.body || {};
  try {
    const s = { ...(await shop.getState()) };
    let generatedCode = null;

    if (b.code !== undefined && b.code !== null && b.code !== '') {
      const code = shop.normalizeCode(b.code);
      if (code.length < MIN_CODE || code.length > MAX_CODE || !/^[A-Z0-9]+$/.test(code)) {
        return res.status(400).json({ error: `Le code doit faire entre ${MIN_CODE} et ${MAX_CODE} caractères (lettres et chiffres).` });
      }
      s.codeHash = await bcrypt.hash(code, 12);
      s.version += 1;
    } else if (b.generate === true) {
      generatedCode = shop.generateCode();
      s.codeHash = await bcrypt.hash(shop.normalizeCode(generatedCode), 12);
      s.version += 1;
    }
    if (b.revoke === true) s.version += 1;
    if (b.passHours !== undefined) {
      const h = Number(b.passHours);
      if (!shop.PASS_HOURS.includes(h)) return res.status(400).json({ error: 'Durée d’accès invalide.' });
      s.passHours = h;
    }
    if (b.open !== undefined) {
      if (typeof b.open !== 'boolean') return res.status(400).json({ error: 'Valeur invalide.' });
      if (!b.open && !s.codeHash) return res.status(400).json({ error: 'Définis d’abord un code d’accès avant de fermer la bibliothèque.' });
      s.open = b.open;
    }
    await shop.saveState(s);
    res.json({ open: s.open, codeSet: !!s.codeHash, passHours: s.passHours, generatedCode });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

module.exports = router;
