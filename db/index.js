const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const defaultSettings = require('./default-settings');

// Les 8 compétences qui étaient écrites en dur dans index.html avant l'onglet admin « Compétences ».
const defaultSkills = [
  { title: 'HTML5', description: 'Structure sémantique, formulaires, accessibilité et organisation propre du contenu.' },
  { title: 'CSS3', description: 'Flexbox, Grid, responsive design, animations, transitions et interfaces modernes.' },
  { title: 'JavaScript', description: 'Interactions, DOM, événements, logique frontend et fonctionnalités dynamiques.' },
  { title: 'Responsive Design', description: 'Interfaces adaptées aux smartphones, tablettes et desktops.' },
  { title: 'UI Implementation', description: 'Transformation de designs en interfaces web fonctionnelles.' },
  { title: 'Web Performance', description: 'Optimisation du chargement, des images, du CSS et du JavaScript.' },
  { title: 'Git / GitHub', description: 'Gestion et organisation du code.' },
  { title: 'Déploiement', description: 'Mise en ligne de projets web avec des plateformes adaptées.' }
];

if (!process.env.DATABASE_URL) {
  console.error('ERREUR: la variable d\'environnement DATABASE_URL est manquante.');
}

const pool = new Pool({
  max: process.env.VERCEL ? 3 : 10, // serverless : peu de connexions par instance
  connectionString: process.env.DATABASE_URL,
  // DB_SSL=false pour une base sur ton propre serveur / docker-compose (sans SSL).
  ssl: process.env.DB_SSL === 'false' || (process.env.DATABASE_URL && /@(localhost|127\.0\.0\.1|db)[:/]/.test(process.env.DATABASE_URL))
    ? false
    : { rejectUnauthorized: false }
});

async function init() {
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await pool.query(schema);

  // Seed de l'admin (mot de passe par défaut, changeable ensuite depuis l'espace admin)
  const adminRes = await pool.query('SELECT id FROM admin LIMIT 1');
  if (adminRes.rowCount === 0) {
    const defaultPassword = process.env.ADMIN_PASSWORD || 'admin2026';
    const hash = await bcrypt.hash(defaultPassword, 10);
    await pool.query('INSERT INTO admin (password_hash) VALUES ($1)', [hash]);
    console.log('Compte admin initialisé avec le mot de passe par défaut (ADMIN_PASSWORD).');
  }

  // Identifiant WebAuthn stable de l'admin (nécessaire pour les passkeys),
  // généré une seule fois s'il n'existe pas encore.
  const webauthnRes = await pool.query('SELECT id, webauthn_user_id FROM admin ORDER BY id LIMIT 1');
  if (webauthnRes.rowCount > 0 && !webauthnRes.rows[0].webauthn_user_id) {
    const generated = crypto.randomBytes(32).toString('hex');
    await pool.query('UPDATE admin SET webauthn_user_id = $1 WHERE id = $2', [generated, webauthnRes.rows[0].id]);
  }

  // Seed des paramètres du site (contenu public éditable)
  const settingsRes = await pool.query('SELECT id FROM settings WHERE id = 1');
  if (settingsRes.rowCount === 0) {
    await pool.query('INSERT INTO settings (id, data) VALUES (1, $1)', [defaultSettings]);
    console.log('Paramètres du site initialisés avec les valeurs par défaut.');
  }

  // Compétences par défaut (une seule fois : si tu les supprimes toutes, elles ne reviennent pas).
  const seeded = await pool.query("SELECT 1 FROM app_meta WHERE key = 'skills_seeded'");
  if (seeded.rowCount === 0) {
    const count = await pool.query('SELECT COUNT(*)::int AS n FROM skills');
    if (count.rows[0].n === 0) {
      for (const [i, sk] of defaultSkills.entries()) {
        await pool.query('INSERT INTO skills (title, description, sort_order) VALUES ($1, $2, $3)', [sk.title, sk.description, i]);
      }
    }
    await pool.query("INSERT INTO app_meta (key, value) VALUES ('skills_seeded', 'true'::jsonb) ON CONFLICT (key) DO NOTHING");
  }

  // Migration : les projets créés avant l'ajout des galeries multi-photos
  // n'avaient qu'une seule image dans la colonne "image" — on la reprend
  // dans le nouveau tableau "images" si celui-ci est encore vide.
  await pool.query(`
    UPDATE projects
    SET images = jsonb_build_array(image)
    WHERE image IS NOT NULL AND images = '[]'::jsonb
  `);
}

module.exports = { pool, init };
JUI
