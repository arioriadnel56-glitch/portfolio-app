CREATE TABLE IF NOT EXISTS admin (
  id SERIAL PRIMARY KEY,
  password_hash TEXT NOT NULL
);

-- Ajouté séparément (ALTER) pour fonctionner même sur une base où la table
-- "admin" existe déjà depuis avant l'ajout des passkeys.
ALTER TABLE admin ADD COLUMN IF NOT EXISTS webauthn_user_id TEXT;

CREATE TABLE IF NOT EXISTS settings (
  id INT PRIMARY KEY DEFAULT 1,
  data JSONB NOT NULL,
  CONSTRAINT settings_single_row CHECK (id = 1)
);

CREATE TABLE IF NOT EXISTS projects (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT,
  technologies TEXT,
  link TEXT,
  github TEXT,
  image TEXT,
  images JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Ajouté séparément (ALTER) pour fonctionner même sur une base où la table
-- "projects" existait déjà avant l'ajout des galeries multi-photos.
ALTER TABLE projects ADD COLUMN IF NOT EXISTS images JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE TABLE IF NOT EXISTS reviews (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  rating INT NOT NULL DEFAULT 5,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS page_views (
  id SERIAL PRIMARY KEY,
  path TEXT NOT NULL,
  referrer TEXT,
  device TEXT,
  visitor_id TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_page_views_created_at ON page_views (created_at);
CREATE INDEX IF NOT EXISTS idx_page_views_visitor_id ON page_views (visitor_id);

-- Section "Prochains projets" (À venir) : projets pas encore publiés, avec
-- médias (photos + vidéos), sondage optionnel et compteur de likes.
CREATE TABLE IF NOT EXISTS future_projects (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  media JSONB NOT NULL DEFAULT '[]'::jsonb,
  poll_question TEXT,
  poll_options JSONB NOT NULL DEFAULT '[]'::jsonb,
  poll_votes JSONB NOT NULL DEFAULT '[]'::jsonb,
  likes_count INT NOT NULL DEFAULT 0,
  dislikes_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Une ligne par visiteur (identifié par le cookie visitor_id) et par projet
-- à venir : empêche de liker/disliker ou voter plusieurs fois, et permet de
-- changer d'avis (réaction ou vote).
CREATE TABLE IF NOT EXISTS future_project_reactions (
  id SERIAL PRIMARY KEY,
  future_project_id INT NOT NULL REFERENCES future_projects(id) ON DELETE CASCADE,
  visitor_id TEXT NOT NULL,
  reaction TEXT CHECK (reaction IN ('like','dislike')),
  voted_option INT,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(future_project_id, visitor_id)
);

CREATE TABLE IF NOT EXISTS passkeys (
  id SERIAL PRIMARY KEY,
  credential_id TEXT NOT NULL UNIQUE,
  public_key TEXT NOT NULL,
  counter BIGINT NOT NULL DEFAULT 0,
  device_type TEXT,
  backed_up BOOLEAN DEFAULT false,
  transports TEXT,
  label TEXT,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- Bibliothèque / ressources : skins, templates, formations, compétences à présenter
-- ou à vendre. price NULL = simple présentation (sur contact), 0 = gratuit.
CREATE TABLE IF NOT EXISTS resources (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  details TEXT,
  category TEXT,
  tags TEXT,
  price INT,
  currency TEXT NOT NULL DEFAULT 'FCFA',
  buy_url TEXT,
  images JSONB NOT NULL DEFAULT '[]'::jsonb,
  featured BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Vidéos explicatives par formation : [{ title, url, duration, preview }]
ALTER TABLE resources ADD COLUMN IF NOT EXISTS videos JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Paiement en ligne (SasPay) : une ligne par tentative d'achat.
-- Le "token" sert de clé d'accès à la page de commande (lien envoyé à l'acheteur).
ALTER TABLE resources ADD COLUMN IF NOT EXISTS delivery_url TEXT;

-- Mode de tarification : FIXED = prix fixe obligatoire ; FREE_WITH_TIP = gratuit avec pourboire
-- optionnel ("M'offrir un café", montant libre dès 0). Les ressources existantes restent FIXED.
ALTER TABLE resources ADD COLUMN IF NOT EXISTS pricing_type TEXT NOT NULL DEFAULT 'FIXED'
  CHECK (pricing_type IN ('FIXED', 'FREE_WITH_TIP'));
CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  resource_id INT REFERENCES resources(id) ON DELETE SET NULL,
  resource_title TEXT NOT NULL,
  amount INT NOT NULL,
  currency TEXT NOT NULL,
  buyer_name TEXT NOT NULL,
  buyer_email TEXT NOT NULL,
  buyer_phone TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING',
  session_id TEXT,
  transaction_reference TEXT,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status, created_at);

CREATE TABLE IF NOT EXISTS resource_files (
  id SERIAL PRIMARY KEY,
  resource_id INTEGER NOT NULL REFERENCES resources(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  mime TEXT NOT NULL DEFAULT 'application/octet-stream',
  size INTEGER NOT NULL,
  data BYTEA NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS resource_files_res_idx ON resource_files(resource_id);

CREATE TABLE IF NOT EXISTS app_secrets (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Stockage des fichiers vendus sur Cloudinary (type "private") : on garde l'identifiant Cloudinary
-- au lieu des octets. Les anciens fichiers (colonne data) restent servis tant qu'ils ne sont pas migrés
-- (voir scripts/migrate-to-cloudinary.js).
ALTER TABLE resource_files ADD COLUMN IF NOT EXISTS cloudinary_public_id TEXT;
ALTER TABLE resource_files ALTER COLUMN data DROP NOT NULL;

-- Commandes copiables (visibles par l'acheteur uniquement après paiement)
ALTER TABLE resources ADD COLUMN IF NOT EXISTS commands JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Visiteurs inscrits à l'entrée de la bibliothèque (prénom + nom)
CREATE TABLE IF NOT EXISTS visitors (
  id SERIAL PRIMARY KEY,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Compétences affichées dans la section « Mes compétences », éditables depuis l'admin.
-- videos : [{ title, url, publicId? }] — démos (motion design…) en lien YouTube/Vimeo/.mp4
-- ou envoyées directement sur Cloudinary (publicId renseigné dans ce cas).
CREATE TABLE IF NOT EXISTS skills (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT,
  videos JSONB NOT NULL DEFAULT '[]'::jsonb,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Petits réglages internes (verrou de la bibliothèque, marqueurs de migration…).
CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- Bons plans : formations / offres externes avec lien, prix (ou gratuit) et vidéos explicatives.
-- videos : [{ title, url, publicId? }] — lien YouTube / Vimeo / .mp4 ou fichier envoyé sur Cloudinary.
-- price NULL = prix non précisé ; 0 = gratuit (badge « Gratuit » affiché automatiquement).
CREATE TABLE IF NOT EXISTS deals (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  details TEXT,
  category TEXT,
  price INT,
  currency TEXT NOT NULL DEFAULT 'FCFA',
  price_note TEXT,
  link_url TEXT,
  link_label TEXT,
  videos JSONB NOT NULL DEFAULT '[]'::jsonb,
  published BOOLEAN NOT NULL DEFAULT true,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);
