// Envoi d'un fichier acheté. Appelé UNIQUEMENT après vérification que la commande est PAID.
//  - stocké sur Cloudinary (cloudinary_public_id) : redirection vers une URL signée valable 5 min ;
//  - stocké en base (ancien mode, colonne data) : envoi direct des octets.
const cloud = require('./cloudinary');

function sendStoredFile(res, f) {
  res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
  if (f.cloudinary_public_id) {
    return res.redirect(302, cloud.privateDownloadUrl(f.cloudinary_public_id, { resourceType: 'raw', type: 'private', expiresIn: 300 }));
  }
  res.set({
    'Content-Type': f.mime,
    'Content-Disposition': `attachment; filename="${f.name.replace(/[^\w.\- ]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(f.name)}`
  });
  return res.send(f.data);
}

module.exports = { sendStoredFile };
