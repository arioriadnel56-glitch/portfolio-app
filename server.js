require('dotenv').config();
const express = require('express');
const compression = require('compression');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const path = require('path');
const { init } = require('./db');

const authRoutes = require('./routes/auth');
const settingsRoutes = require('./routes/settings');
const projectsRoutes = require('./routes/projects');
const resourcesRoutes = require('./routes/resources');
const { router: ordersRoutes, webhookHandler: saspayWebhook } = require('./routes/orders');
const futureProjectsRoutes = require('./routes/future-projects');
const reviewsRoutes = require('./routes/reviews');
const contactRoutes = require('./routes/contact');
const trackRoutes = require('./routes/track');
const statsRoutes = require('./routes/stats');
const passkeysRoutes = require('./routes/passkeys');

const app = express();

// L'app tourne derrière le proxy/load-balancer de Render : nécessaire pour
// que les cookies "secure" et la détection HTTPS fonctionnent correctement.
app.set('trust proxy', 1);
app.disable('x-powered-by');

// Compresse toutes les réponses (JSON et fichiers statiques) : réduit
// nettement le temps de chargement, surtout pour les projets avec photos
// (les images sont stockées en base64, donc les réponses JSON sont lourdes).
app.use(compression());

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      imgSrc: ["'self'", 'data:', 'https://i.ytimg.com', 'https://res.cloudinary.com'],
      connectSrc: ["'self'", 'https://api.cloudinary.com'], // envoi direct des fichiers vendus
      // Lecteurs vidéo des "prochains projets" (YouTube / Vimeo) et vidéos directes.
      frameSrc: ["'self'", 'https://www.youtube.com', 'https://www.youtube-nocookie.com', 'https://player.vimeo.com'],
      mediaSrc: ["'self'", 'https:', 'data:'],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'self'"]
    }
  }
}));

app.use(cookieParser());
app.use(express.json({ limit: '30mb', verify: (req, res, buf) => { req.rawBody = buf; } })); // galeries de plusieurs photos en base64 : borné mais généreux

// Pas de middleware CORS : le frontend et l'API sont servis depuis le même
// domaine, donc aucune requête cross-origin n'a besoin d'être autorisée.
// Ça évite d'exposer l'API à n'importe quel site tiers.

// Anti-brute-force sur la connexion admin
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Trop de tentatives. Réessaie dans quelques minutes.' }
});
app.use('/api/auth/login', loginLimiter);

// Anti-spam sur la publication d'avis publics
const reviewLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Trop d'avis envoyés depuis cette connexion. Réessaie plus tard." }
});
app.use('/api/reviews', (req, res, next) => (req.method === 'POST' ? reviewLimiter(req, res, next) : next()));

// Anti-spam sur le formulaire de contact
const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Trop de messages envoyés depuis cette connexion. Réessaie plus tard.' }
});
app.use('/api/contact', contactLimiter);

// Anti-abus sur la création de commandes (chaque commande crée une session SasPay)
const orderLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Trop de tentatives de paiement depuis cette connexion. Réessaie plus tard.' }
});

// Limite générale raisonnable sur le reste de l'API
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false
});
app.use('/api', apiLimiter);

app.use('/api/auth', authRoutes);
app.use('/api/auth/passkey/login-options', loginLimiter);
app.use('/api/auth/passkey/login-verify', loginLimiter);
app.use('/api/auth/passkey', passkeysRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/projects', projectsRoutes);
app.use('/api/future-projects', futureProjectsRoutes);
app.use('/api/payment-settings', require('./routes/payment-settings'));
app.use('/api/resources', resourcesRoutes);
app.post('/api/saspay/webhook', saspayWebhook);
app.use('/api/orders', (req, res, next) => (req.method === 'POST' ? orderLimiter(req, res, next) : next()));
app.use('/api/orders', ordersRoutes);
app.use('/api/download', require('./routes/download'));
// Anti-spam sur l'inscription à l'entrée de la bibliothèque
const visitorLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Trop d’inscriptions depuis cette connexion. Réessaie plus tard.' } });
app.use('/api/visitors', (req, res, next) => (req.method === 'POST' ? visitorLimiter(req, res, next) : next()));
app.use('/api/visitors', require('./routes/visitors'));
// Code d'ouverture de la bibliothèque : 8 essais par quart d'heure et par connexion (anti-devinette).
const shopUnlockLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false, message: { error: 'Trop d’essais. Réessaie dans un quart d’heure.' } });
app.use('/api/shop-access/unlock', shopUnlockLimiter);
app.use('/api/shop-access', require('./routes/shop-access'));
app.use('/api/skills', require('./routes/skills'));
app.use('/api/deals', require('./routes/deals'));
app.use('/api/reviews', reviewsRoutes);
app.use('/api/contact', contactRoutes);
app.use('/api/track', trackRoutes);
app.use('/api/stats', statsRoutes);

// URL secrète d'accès admin (optionnelle) : si la variable d'environnement
// ADMIN_ACCESS_PATH est définie (ex: "x7k2-priv-adnel"), visiter
// https://tonsite/x7k2-priv-adnel ouvre automatiquement la fenêtre de
// connexion admin. Le chemin n'apparaît dans aucun fichier envoyé au
// navigateur : seul le serveur le connaît, via cette variable d'environnement.
// Pratique sur mobile (pas de clavier) : ajoute cette URL à l'écran d'accueil
// pour y accéder en un tap. Le tap x7 sur le copyright et Ctrl+Alt+A restent
// disponibles en secours, sans configuration.
const ADMIN_ACCESS_PATH = process.env.ADMIN_ACCESS_PATH
  ? process.env.ADMIN_ACCESS_PATH.replace(/^\/+/, '')
  : null;
if (ADMIN_ACCESS_PATH) {
  app.get('/' + ADMIN_ACCESS_PATH, (req, res) => {
    // Cookie très court (10s), lu une seule fois par le JS public au
    // chargement pour ouvrir la fenêtre de connexion, puis auto-expiré.
    res.cookie('open_admin', '1', { maxAge: 10000, httpOnly: false, sameSite: 'Strict' });
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
  });
}

// Tunnel « bibliothèque seule » : /boutique n'affiche que la bibliothèque (projets, services, avis… masqués),
// pour partager un lien à certaines personnes sans leur présenter tes réalisations. Le HTML est
// modifié côté serveur (classe shop-only) pour éviter tout flash du site complet.
let shopHtml = null;
app.get(['/boutique', '/boutique/'], (req, res, next) => {
  try {
    if (!shopHtml) {
      shopHtml = require('fs').readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8')
        .replace('<html lang="fr">', '<html lang="fr" class="shop-only">')
        .replace('<head>', '<head>\n<meta name="robots" content="noindex, nofollow">')
        .replace(/<title>[^<]*<\/title>/, '<title>Bibliothèque — ARIORI Adnel</title>');
    }
    res.set('Cache-Control', 'no-cache').type('html').send(shopHtml);
  } catch (e) { next(e); }
});
// Cache navigateur : les icônes (rarement modifiées) sont gardées 7 jours.
// HTML / CSS / JS / manifest / service worker sont revalidés à chaque visite
// (ETag : réponse 304 quasi instantanée si rien n'a changé), sinon une mise à
// jour du site restait invisible jusqu'à 7 jours chez les visiteurs.
app.use(express.static(path.join(__dirname, 'public'), {
  maxAge: '7d',
  setHeaders: (res, filePath) => {
    if (/\.(html|js|css|json)$/.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
  }
}));
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
  const msg = "JWT_SECRET est manquant ou trop court. Définis une valeur longue et aléatoire dans les variables d'environnement.";
  if (require.main === module) { console.error('ERREUR: ' + msg); process.exit(1); }
  console.error('ERREUR: ' + msg);
}

// Initialisation de la base (une seule fois par instance). Utilisée par le démarrage classique
// ET par Vercel (api/index.js).
let readyPromise = null;
function ready() {
  if (!readyPromise) {
    readyPromise = init().then(() => require('./utils/config').load()).catch((e) => { readyPromise = null; throw e; });
  }
  return readyPromise;
}

if (require.main === module) {
  ready()
    .then(() => app.listen(PORT, () => console.log(`Portfolio en ligne sur le port ${PORT}`)))
    .catch((e) => {
      console.error('Échec de l\'initialisation de la base de données :', e);
      process.exit(1);
    });
}

module.exports = app;
module.exports.ready = ready;
