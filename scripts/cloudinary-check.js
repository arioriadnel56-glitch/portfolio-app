// Vérifie en ~10 secondes que tes identifiants Cloudinary fonctionnent pour les 3 usages du site :
// image publique, fichier privé, téléchargement signé, suppression.   Usage :  node scripts/cloudinary-check.js
require('dotenv').config();
const cloud = require('../utils/cloudinary');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
let failed = 0;
const step = async (name, fn) => {
  try { const out = await fn(); console.log('PASS', name, out ? `— ${out}` : ''); }
  catch (e) { failed++; console.log('FAIL', name, '—', e.message); }
};

(async () => {
  if (!cloud.isConfigured()) { console.error('CLOUDINARY_URL manquante (ou CLOUDINARY_CLOUD_NAME / _API_KEY / _API_SECRET).'); process.exit(1); }
  const id = 'portfolio/_check/' + cloud.rand();
  let imgUrl, privId = id + '/test.txt';
  const payload = Buffer.from('cloudinary-check ' + Date.now());

  await step('image publique (upload)', async () => { const r = await cloud.upload(PNG, { publicId: id + '-img' }); imgUrl = cloud.optimizeUrl(r.secure_url); return imgUrl; });
  await step('image accessible sans signature', async () => { const r = await fetch(imgUrl); if (!r.ok) throw new Error('HTTP ' + r.status); });
  await step('fichier privé (upload)', async () => { const r = await cloud.upload(payload, { resourceType: 'raw', type: 'private', publicId: privId, filename: 'test.txt' }); return r.public_id; });
  await step('fichier privé : URL publique refusée', async () => {
    const c = process.env.CLOUDINARY_URL ? process.env.CLOUDINARY_URL.split('@')[1] : process.env.CLOUDINARY_CLOUD_NAME;
    const r = await fetch(`https://res.cloudinary.com/${c}/raw/upload/${privId}`);
    if (r.ok) throw new Error('le fichier est accessible publiquement !');
    return 'HTTP ' + r.status;
  });
  await step('fichier privé : téléchargement signé', async () => {
    const r = await fetch(cloud.privateDownloadUrl(privId, { resourceType: 'raw', type: 'private', expiresIn: 120 }));
    if (!r.ok) throw new Error('HTTP ' + r.status);
    if (Buffer.compare(Buffer.from(await r.arrayBuffer()), payload) !== 0) throw new Error('contenu différent');
  });
  await step('nettoyage image', async () => { const r = await cloud.destroy(id + '-img'); return r.result; });
  await step('nettoyage fichier privé', async () => { const r = await cloud.destroy(privId, { resourceType: 'raw', type: 'private' }); return r.result; });

  console.log(failed ? `\n${failed} étape(s) en échec.` : '\nTout fonctionne : tu peux activer Cloudinary en production.');
  process.exit(failed ? 1 : 0);
})();
