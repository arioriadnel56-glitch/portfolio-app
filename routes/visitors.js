const express = require('express');
const { pool } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { trimTo } = require('../utils/validate');

const router = express.Router();

// Lettres (accents compris), espaces, apostrophes et tirets : 2 à 60 caractères.
const NAME_RE = /^[\p{L}][\p{L}\p{M} '’.-]{1,59}$/u;
const clean = (v) => trimTo(typeof v === 'string' ? v.replace(/\s+/g, ' ') : '', 200);

// Inscription à l'entrée de la bibliothèque.
router.post('/', async (req, res) => {
  const first = clean((req.body || {}).firstName);
  const last = clean((req.body || {}).lastName);
  if (!NAME_RE.test(first)) return res.status(400).json({ error: 'Indique ton prénom (lettres uniquement).' });
  if (!NAME_RE.test(last)) return res.status(400).json({ error: 'Indique ton nom (lettres uniquement).' });
  try {
    const r = await pool.query('INSERT INTO visitors (first_name, last_name) VALUES ($1,$2) RETURNING id', [first, last]);
    res.status(201).json({ id: r.rows[0].id, firstName: first, lastName: last });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

// Liste des inscrits (admin).
router.get('/', requireAuth, async (req, res) => {
  try {
    const r = await pool.query('SELECT id, first_name, last_name, created_at FROM visitors ORDER BY created_at DESC LIMIT 500');
    const c = await pool.query('SELECT COUNT(*)::int AS n FROM visitors');
    res.json({ total: c.rows[0].n, visitors: r.rows });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

router.delete('/:id', requireAuth, async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) return res.status(400).json({ error: 'Identifiant invalide.' });
  try {
    await pool.query('DELETE FROM visitors WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Erreur serveur.' });
  }
});

module.exports = router;
