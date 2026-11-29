// Point d'entrée Vercel : toutes les requêtes passent par l'application Express.
const app = require('../server');

module.exports = async (req, res) => {
  try {
    await app.ready();
  } catch (e) {
    console.error('Base de données indisponible :', e.message);
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify({ error: 'Base de données indisponible.' }));
  }
  return app(req, res);
};
