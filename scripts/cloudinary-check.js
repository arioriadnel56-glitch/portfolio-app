// Vérifie en ~10 secondes que tes identifiants Cloudinary fonctionnent pour les 3 usages du site :
// image publique, fichier privé, téléchargement signé, suppression.   Usage :  node scripts/cloudinary-check.js
require('dotenv').config();
const crypto = require('crypto');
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
  // Envoi direct depuis le navigateur : signature serveur + envoi par le client (ici simulé en Node).
  const directForm = (s, blob, name) => { const f = new FormData(); f.append('api_key', s.apiKey); f.append('timestamp', s.timestamp); f.append('signature', s.signature); f.append('type', s.type); f.append('public_id', s.publicId); f.append('file', blob, name); return f; };
  const directId = id + '/direct.txt', bigId = id + '/gros.zip';
  await step('envoi direct signé (comme le navigateur)', async () => {
    const s = cloud.signUpload({ publicId: directId });
    const r = await fetch(s.uploadUrl, { method: 'POST', body: directForm(s, new Blob([payload]), 'direct.txt') }); const j = await r.json();
    if (!r.ok) throw new Error((j.error && j.error.message) || 'HTTP ' + r.status); return j.public_id;
  });
  await step('API Admin : lecture de la taille réelle', async () => {
    const r = await cloud.getResource(directId); if (r.bytes !== payload.length) throw new Error(`taille ${r.bytes} ≠ ${payload.length}`); return r.bytes + ' octets';
  });
  await step('envoi par morceaux (5 Mo + 1 Mo)', async () => {
    const big = crypto.randomBytes(6 * 1048576), s = cloud.signUpload({ publicId: bigId }), uid = cloud.rand(); let last;
    for (const [a, b] of [[0, 5 * 1048576], [5 * 1048576, big.length]]) {
      const r = await fetch(s.uploadUrl, { method: 'POST', body: directForm(s, new Blob([big.subarray(a, b)]), 'gros.zip'), headers: { 'X-Unique-Upload-Id': uid, 'Content-Range': `bytes ${a}-${b - 1}/${big.length}` } });
      last = await r.json(); if (!r.ok) throw new Error((last.error && last.error.message) || 'HTTP ' + r.status);
    }
    const info = await cloud.getResource(bigId); if (info.bytes !== big.length) throw new Error(`taille reconstituée ${info.bytes} ≠ ${big.length}`); return info.bytes + ' octets reconstitués';
  });
  await step('nettoyage envois directs', async () => { await cloud.destroy(directId, { resourceType: 'raw', type: 'private' }); await cloud.destroy(bigId, { resourceType: 'raw', type: 'private' }); });
  await step('nettoyage image', async () => { const r = await cloud.destroy(id + '-img'); return r.result; });
  await step('nettoyage fichier privé', async () => { const r = await cloud.destroy(privId, { resourceType: 'raw', type: 'private' }); return r.result; });

  console.log(failed ? `\n${failed} étape(s) en échec.` : '\nTout fonctionne : tu peux activer Cloudinary en production.');
  process.exit(failed ? 1 : 0);
})();
