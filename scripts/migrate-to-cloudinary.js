// Migre ce qui est déjà dans ta base vers Cloudinary :
//   • fichiers vendus (resource_files.data)  → Cloudinary "private", puis octets effacés de la base
//   • images base64 (projets, ressources, prochains projets, photo de profil) → URL Cloudinary
// Idempotent : on peut le relancer sans risque. Une donnée n'est remplacée qu'APRÈS un envoi réussi.
// Usage :  node scripts/migrate-to-cloudinary.js --dry-run     (ne modifie rien, compte seulement)
//          node scripts/migrate-to-cloudinary.js               (migre pour de bon)
// Pense à faire une sauvegarde de la base avant (pg_dump).
require('dotenv').config();
const { pool } = require('../db');
const cloud = require('../utils/cloudinary');

const DRY = process.argv.includes('--dry-run');
const stats = { files: 0, filesFailed: 0, images: 0, imagesFailed: 0, rows: 0 };
const cache = new Map(); // data:… → URL (évite d'envoyer deux fois la même image)
const isData = (v) => typeof v === 'string' && v.startsWith('data:image/');

async function toUrl(v, kind) {
  if (!isData(v)) return v;
  if (cache.has(v)) return cache.get(v);
  if (DRY) { stats.images++; return v; }
  try {
    const url = await cloud.persistImage(v, kind);
    cache.set(v, url); stats.images++; return url;
  } catch (e) { stats.imagesFailed++; console.error('  ✗ image non migrée :', e.message); return v; } // on garde l'original
}
const mapAll = (list, kind) => Promise.all(list.map((v) => toUrl(v, kind)));

async function migrateFiles() {
  const ids = (await pool.query('SELECT id FROM resource_files WHERE cloudinary_public_id IS NULL AND data IS NOT NULL ORDER BY id')).rows;
  console.log(`Fichiers vendus à migrer : ${ids.length}`);
  for (const { id } of ids) {
    if (DRY) { stats.files++; continue; }
    const f = (await pool.query('SELECT id, resource_id, name, size, data FROM resource_files WHERE id=$1', [id])).rows[0];
    const safe = f.name.replace(/[^\w.\-]+/g, '_');
    const publicId = `portfolio/files/${f.resource_id}/${cloud.rand()}/${safe}`;
    try {
      const r = await cloud.upload(f.data, { resourceType: 'raw', type: 'private', publicId, filename: safe });
      if (r.bytes !== f.data.length) throw new Error(`taille reçue ${r.bytes} ≠ ${f.data.length}`);
      await pool.query('UPDATE resource_files SET cloudinary_public_id=$1, data=NULL WHERE id=$2 AND cloudinary_public_id IS NULL', [publicId, f.id]);
      stats.files++; console.log(`  ✓ ${f.name}`);
    } catch (e) { stats.filesFailed++; console.error(`  ✗ ${f.name} : ${e.message} (conservé en base)`); }
  }
}

async function migrateImages() {
  // Projets : image (vignette) + images (galerie)
  for (const p of (await pool.query('SELECT id, image, images FROM projects')).rows) {
    const images = await mapAll(p.images || [], 'projects');
    const image = isData(p.image) ? (images[0] && !isData(images[0]) && (p.images || [])[0] === p.image ? images[0] : await toUrl(p.image, 'projects')) : p.image;
    if (!DRY && (JSON.stringify(images) !== JSON.stringify(p.images) || image !== p.image)) { await pool.query('UPDATE projects SET image=$1, images=$2 WHERE id=$3', [image, JSON.stringify(images), p.id]); stats.rows++; }
  }
  // Ressources : images
  for (const r of (await pool.query('SELECT id, images FROM resources')).rows) {
    const images = await mapAll(r.images || [], 'resources');
    if (!DRY && JSON.stringify(images) !== JSON.stringify(r.images)) { await pool.query('UPDATE resources SET images=$1 WHERE id=$2', [JSON.stringify(images), r.id]); stats.rows++; }
  }
  // Prochains projets : media [{type:'image'|'video', src}]
  for (const f of (await pool.query('SELECT id, media FROM future_projects')).rows) {
    const media = await Promise.all((f.media || []).map(async (m) => (m.type === 'image' ? { ...m, src: await toUrl(m.src, 'future') } : m)));
    if (!DRY && JSON.stringify(media) !== JSON.stringify(f.media)) { await pool.query('UPDATE future_projects SET media=$1 WHERE id=$2', [JSON.stringify(media), f.id]); stats.rows++; }
  }
  // Photo de profil (settings.data.photo)
  const s = (await pool.query('SELECT data FROM settings WHERE id=1')).rows[0];
  if (s && s.data && isData(s.data.photo)) {
    const photo = await toUrl(s.data.photo, 'profile');
    if (!DRY && photo !== s.data.photo) { await pool.query('UPDATE settings SET data = $1 WHERE id = 1', [{ ...s.data, photo }]); stats.rows++; }
  }
}

(async () => {
  if (!cloud.isConfigured()) { console.error('Configure d’abord CLOUDINARY_URL (voir .env.example).'); process.exit(1); }
  console.log(DRY ? '== SIMULATION (aucune modification) ==' : '== MIGRATION ==');
  await migrateFiles();
  await migrateImages();
  console.log(`\n${DRY ? 'À migrer' : 'Migré'} : ${stats.files} fichier(s), ${stats.images} image(s)` + (DRY ? '' : `, ${stats.rows} ligne(s) mises à jour`));
  if (stats.filesFailed || stats.imagesFailed) console.log(`Échecs : ${stats.filesFailed} fichier(s), ${stats.imagesFailed} image(s) — relance le script, ils restent intacts en base.`);
  else if (!DRY) console.log('Astuce : lance VACUUM FULL resource_files; pour récupérer l’espace disque libéré dans PostgreSQL.');
  await pool.end();
  process.exit(stats.filesFailed || stats.imagesFailed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
