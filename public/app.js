// Tunnel « bibliothèque seule » : /boutique ou /?boutique (repli si le serveur ne gère pas /boutique).
(function () {
  try {
    const u = new URL(window.location.href);
    if (u.pathname.replace(/\/+$/, '') === '/boutique' || u.searchParams.has('boutique')) {
      document.documentElement.classList.add('shop-only');
      if (!document.querySelector('meta[name="robots"]')) { const m = document.createElement('meta'); m.name = 'robots'; m.content = 'noindex, nofollow'; document.head.appendChild(m); }
    }
  } catch (e) { /* ignore */ }
})();

document.getElementById('year').textContent = new Date().getFullYear();

/* ---------- Thème clair / sombre ---------- */
document.getElementById('theme-toggle').addEventListener('click', () => {
  const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  try { localStorage.setItem('theme', next); } catch (e) { /* stockage indisponible : pas grave */ }
  const m = document.querySelector('meta[name="theme-color"]');
  if (m) m.setAttribute('content', next === 'dark' ? '#0D0D0C' : '#F6F5F1');
});

/* ---------- Menu mobile ---------- */
const navToggle = document.getElementById('nav-toggle');
const mobileMenu = document.getElementById('mobile-menu');
function setMobileMenu(open) {
  mobileMenu.classList.toggle('open', open);
  navToggle.setAttribute('aria-expanded', String(open));
  navToggle.setAttribute('aria-label', open ? 'Fermer le menu' : 'Ouvrir le menu');
  document.body.style.overflow = open ? 'hidden' : '';
}
navToggle.addEventListener('click', () => setMobileMenu(!mobileMenu.classList.contains('open')));
mobileMenu.querySelectorAll('a').forEach(a => a.addEventListener('click', () => setMobileMenu(false)));
document.addEventListener('keydown', e => { if (e.key === 'Escape' && mobileMenu.classList.contains('open')) setMobileMenu(false); });
window.addEventListener('resize', () => { if (window.innerWidth > 980) setMobileMenu(false); });

/* ---------- Nav : ombre au scroll, lien actif, bouton retour en haut ---------- */
(function navEffects() {
  const nav = document.getElementById('nav');
  const backTop = document.getElementById('back-top');
  let ticking = false;
  function onScroll() {
    nav.classList.toggle('scrolled', window.scrollY > 8);
    backTop.classList.toggle('show', window.scrollY > 700);
    ticking = false;
  }
  window.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
  onScroll();
  backTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

  if (!('IntersectionObserver' in window)) return;
  const links = Array.from(document.querySelectorAll('#nav-links a'));
  const byId = new Map(links.map(a => [a.getAttribute('href').slice(1), a]));
  const spy = new IntersectionObserver(entries => {
    entries.forEach(en => {
      if (!en.isIntersecting) return;
      links.forEach(a => a.classList.remove('active'));
      const a = byId.get(en.target.id);
      if (a) a.classList.add('active');
    });
  }, { rootMargin: '-45% 0px -50% 0px' });
  byId.forEach((_, id) => { const el = document.getElementById(id); if (el) spy.observe(el); });
})();

/* ---------- Halo de survol sur les cartes + barre de progression ---------- */
document.addEventListener('mousemove', (e) => {
  const card = e.target.closest && e.target.closest('.service-card,.skill-card,.why-card,.project-card,.review-card,.future-card,.shop-card');
  if (!card) return;
  const r = card.getBoundingClientRect();
  card.style.setProperty('--mx', (e.clientX - r.left) + 'px');
  card.style.setProperty('--my', (e.clientY - r.top) + 'px');
}, { passive: true });
(function readingProgress() {
  const bar = document.createElement('div');
  bar.className = 'progress';
  bar.setAttribute('aria-hidden', 'true');
  document.body.appendChild(bar);
  let t = false;
  window.addEventListener('scroll', () => {
    if (t) return; t = true;
    requestAnimationFrame(() => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      bar.style.transform = `scaleX(${max > 0 ? Math.min(1, window.scrollY / max) : 0})`;
      t = false;
    });
  }, { passive: true });
})();

/* ---------- Apparition au scroll ---------- */
const revealObserver = ('IntersectionObserver' in window)
  ? new IntersectionObserver(entries => {
      entries.forEach(en => { if (en.isIntersecting) { en.target.classList.add('in'); revealObserver.unobserve(en.target); } });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.05 })
  : null;
function observeReveals(root = document) {
  root.querySelectorAll('.reveal:not(.in)').forEach((el, i) => {
    if (!revealObserver) { el.classList.add('in'); return; }
    el.style.transitionDelay = Math.min(i % 6, 5) * 60 + 'ms';
    revealObserver.observe(el);
  });
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* silencieux si indisponible */ });
  });
}

// Suivi de visite anonyme (une fois par chargement de page).
// Ignoré côté serveur si la personne est connectée en admin.
(function trackVisit() {
  try {
    fetch('/api/track', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        path: location.pathname + (location.hash || ''),
        referrer: document.referrer || ''
      })
    }).catch(() => {});
  } catch (e) { /* ne bloque jamais l'affichage du site */ }
})();

const API = '/api';
let editingProjectId = null;
let activeFilter = 'Tous';
let uploadedPhoto = null;
let projectImages = [];
let siteContent = {};
let projects = [];
let reviews = [];
let futureProjects = [];
let editingFutureId = null;
let futureMedia = [];
let futurePollOptions = [];
let lightboxMedia = [];
let lightboxMediaIndex = 0;

let toastTimer = null;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
}

// Redimensionne et compresse une image côté navigateur avant l'envoi,
// pour éviter d'alourdir la base de données et de ralentir le site.
function compressImage(file, maxDim = 1600, quality = 0.82) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) { reject(new Error('Fichier non pris en charge.')); return; }
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) { height = Math.round(height * (maxDim / width)); width = maxDim; }
          else { width = Math.round(width * (maxDim / height)); height = maxDim; }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error("Impossible de lire cette image."));
      img.src = e.target.result;
    };
    reader.onerror = () => reject(new Error("Impossible de lire ce fichier."));
    reader.readAsDataURL(file);
  });
}
function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}
async function api(path, options = {}) {
  const res = await fetch(API + path, {
    ...options,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  let data = null;
  try { data = await res.json(); } catch (e) { /* no body */ }
  if (!res.ok) {
    const message = (data && data.error) || 'Une erreur est survenue.';
    const err = new Error(message);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

/* ---------- Rendering ---------- */
function renderSiteContent() {
  // Dernier mot du nom en contour, chaque mot s'anime à l'entrée (textContent : aucun HTML injecté).
  const heroName = document.getElementById('hero-name');
  const words = (siteContent.name || '').split(/\s+/).filter(Boolean);
  heroName.textContent = '';
  heroName.setAttribute('aria-label', siteContent.name || '');
  words.forEach((w, i) => {
    const span = document.createElement('span');
    span.className = 'w' + (words.length > 1 && i === words.length - 1 ? ' outline' : '');
    span.setAttribute('aria-hidden', 'true');
    span.textContent = w;
    heroName.appendChild(span);
    if (i < words.length - 1) heroName.appendChild(document.createTextNode(' '));
  });
  document.getElementById('hero-role').textContent = siteContent.role || '';
  document.getElementById('hero-bio').textContent = siteContent.bio || '';
  document.getElementById('about-title').textContent = siteContent.aboutTitle || '';
  document.getElementById('about-text').innerHTML = (siteContent.about || '').split(/\n\s*\n/).map(p => `<p>${escapeHtml(p.trim())}</p>`).join('');
  document.getElementById('about-badges').innerHTML = (siteContent.badges || '').split(',').map(b => b.trim()).filter(Boolean).map(b => `<span>${escapeHtml(b)}</span>`).join('');

  const displayName = (siteContent.name || '').split(' ').map(w => w.charAt(0) + w.slice(1).toLowerCase()).join(' ');
  document.getElementById('footer-name').textContent = displayName;
  document.getElementById('footer-copy-name').textContent = displayName;
  document.getElementById('footer-tagline').textContent = (siteContent.role || '') + ' — interfaces web modernes, rapides et responsives.';
  if (siteContent.name) document.title = displayName + (siteContent.role ? ' — ' + siteContent.role : '');

  const emailEl = document.getElementById('contact-email');
  emailEl.textContent = siteContent.email || '';
  emailEl.href = 'mailto:' + (siteContent.email || '');
  const waEl = document.getElementById('contact-whatsapp');
  waEl.textContent = siteContent.whatsapp ? '+' + siteContent.whatsapp : '';
  waEl.href = siteContent.whatsapp ? 'https://wa.me/' + siteContent.whatsapp : '#';
  document.getElementById('contact-location').textContent = siteContent.location || '';

  document.getElementById('chat-fab').href = siteContent.whatsapp ? 'https://wa.me/' + siteContent.whatsapp : 'mailto:' + (siteContent.email || '');
  document.getElementById('cta-whatsapp-link').href = siteContent.whatsapp ? 'https://wa.me/' + siteContent.whatsapp : 'mailto:' + (siteContent.email || '');

  const optionalSocials = [
    { key: 'youtube', label: 'YouTube', short: 'YouTube' },
    { key: 'instagram', label: 'Instagram', short: 'Instagram' },
    { key: 'tiktok', label: 'TikTok', short: 'TikTok' }
  ];
  const heroSocial = document.getElementById('social-inline');
  let heroLinks = [`<a href="mailto:${escapeHtml(siteContent.email || '')}">Email</a>`];
  if (siteContent.whatsapp) heroLinks.push(`<a href="https://wa.me/${escapeHtml(siteContent.whatsapp)}" target="_blank" rel="noopener">WhatsApp</a>`);
  // Un lien vide pointait vers "#" et ouvrait un onglet inutile : on le masque.
  if (siteContent.github) heroLinks.push(`<a href="${escapeHtml(siteContent.github)}" target="_blank" rel="noopener">GitHub</a>`);
  if (siteContent.linkedin) heroLinks.push(`<a href="${escapeHtml(siteContent.linkedin)}" target="_blank" rel="noopener">LinkedIn</a>`);
  optionalSocials.forEach(s => { if (siteContent[s.key]) heroLinks.push(`<a href="${escapeHtml(siteContent[s.key])}" target="_blank" rel="noopener">${s.label}</a>`); });
  heroSocial.innerHTML = heroLinks.join('');

  const footerRow = document.getElementById('footer-social-row');
  let footerLinks = [];
  if (siteContent.github) footerLinks.push(`<a href="${escapeHtml(siteContent.github)}" target="_blank" rel="noopener">GitHub</a>`);
  if (siteContent.whatsapp) footerLinks.push(`<a href="https://wa.me/${escapeHtml(siteContent.whatsapp)}" target="_blank" rel="noopener">WhatsApp</a>`);
  if (siteContent.linkedin) footerLinks.push(`<a href="${escapeHtml(siteContent.linkedin)}" target="_blank" rel="noopener">LinkedIn</a>`);
  optionalSocials.forEach(s => { if (siteContent[s.key]) footerLinks.push(`<a href="${escapeHtml(siteContent[s.key])}" target="_blank" rel="noopener">${s.short}</a>`); });
  footerRow.innerHTML = footerLinks.join('');

  // Une photo par emplacement ; un emplacement vide reprend la photo principale.
  const photoSrc = siteContent.photo || '';
  const slotPhoto = { 'hero-photo-frame': photoSrc, 'about-photo-frame': siteContent.photoAbout || photoSrc, 'cta-photo': siteContent.photoCta || photoSrc };
  Object.entries(slotPhoto).forEach(([id, src]) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.toggle('no-photo', !src);
    const img = el.querySelector('.profile-photo');
    if (img && src && img.getAttribute('src') !== src) img.src = src;
  });
  pendingPhotos = { photoAbout: siteContent.photoAbout || null, photoCta: siteContent.photoCta || null };
  renderPhotoSlots();
  const tag = document.getElementById('photo-tag');
  tag.textContent = siteContent.location || '';
  tag.style.display = siteContent.location ? '' : 'none';
  if (photoSrc) document.getElementById('avatar-preview').src = photoSrc;

  document.getElementById('pf-name').value = siteContent.name || '';
  document.getElementById('pf-role').value = siteContent.role || '';
  document.getElementById('pf-bio').value = siteContent.bio || '';
  document.getElementById('pf-about-title').value = siteContent.aboutTitle || '';
  document.getElementById('pf-about').value = siteContent.about || '';
  document.getElementById('pf-badges').value = siteContent.badges || '';
  document.getElementById('pf-email').value = siteContent.email || '';
  document.getElementById('pf-whatsapp').value = siteContent.whatsapp || '';
  document.getElementById('pf-location').value = siteContent.location || '';
  document.getElementById('pf-github').value = siteContent.github || '';
  document.getElementById('pf-linkedin').value = siteContent.linkedin || '';
  document.getElementById('pf-youtube').value = siteContent.youtube || '';
  document.getElementById('pf-instagram').value = siteContent.instagram || '';
  document.getElementById('pf-tiktok').value = siteContent.tiktok || '';
}

function renderHeroStats() {
  const el = document.getElementById('hero-stats');
  if (!el) return;
  const items = [];
  if (projects.length) items.push(`<div class="hero-stat"><b><span class="cnt" data-to="${projects.length}" data-dec="0">${projects.length}</span></b><span>projet${projects.length > 1 ? 's' : ''} publié${projects.length > 1 ? 's' : ''}</span></div>`);
  if (reviews.length) {
    const avg = reviews.reduce((t, r) => t + (r.rating || 0), 0) / reviews.length;
    items.push(`<div class="hero-stat"><b><span class="cnt" data-to="${avg.toFixed(1)}" data-dec="1">${avg.toFixed(1).replace('.', ',')}</span><small>/5</small></b><span>${reviews.length} avis visiteur${reviews.length > 1 ? 's' : ''}</span></div>`);
  }
  if (futureProjects.length) items.push(`<div class="hero-stat"><b><span class="cnt" data-to="${futureProjects.length}" data-dec="0">${futureProjects.length}</span></b><span>projet${futureProjects.length > 1 ? 's' : ''} à venir</span></div>`);
  el.innerHTML = items.join('');
  if (document.getElementById('preloader') && document.getElementById('preloader').style.display === 'none') animateStats();
}

function setCount(key, n) {
  [document.getElementById('nav-count-' + key), document.getElementById('m-count-' + key)].forEach(el => {
    if (!el || el.textContent === `[${n}]`) return;
    el.textContent = `[${n}]`;
    el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); // petit rebond quand le nombre change
  });
}

function renderFilterTabs() {
  const tags = Array.from(new Set(projects.map(p => p.category).filter(Boolean)));
  const tabs = ['Tous', ...tags];
  const el = document.getElementById('filter-tabs');
  el.innerHTML = tabs.map(t => `<button class="filter-tab ${t === activeFilter ? 'active' : ''}" data-filter="${escapeHtml(t)}">${escapeHtml(t)}</button>`).join('');
  el.querySelectorAll('.filter-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.filter;
      renderFilterTabs();
      renderProjects();
    });
  });
}

function renderProjects() {
  setCount('projets', projects.length);
  renderAdminOverview();
  renderHeroStats();
  const filtered = activeFilter === 'Tous' ? projects : projects.filter(p => p.category === activeFilter);
  const list = document.getElementById('projects-list');
  if (!filtered.length) {
    list.innerHTML = `<p class="empty-state">Aucun projet publié pour le moment.</p>`;
  } else {
    const slides = filtered.map((p, idx) => {
      const imgs = (p.images && p.images.length) ? p.images : (p.image ? [p.image] : []);
      const thumbContent = imgs.length
        ? `<img src="${imgs[0]}" alt="${escapeHtml(p.title)}" data-gallery-open="${p.id}" data-index="0" ${idx === 0 ? '' : 'loading="lazy"'} decoding="async" draggable="false">
           ${imgs.length > 1 ? `
             <button type="button" class="gallery-nav prev" data-gallery-prev="${p.id}" aria-label="Photo précédente">&#8249;</button>
             <button type="button" class="gallery-nav next" data-gallery-next="${p.id}" aria-label="Photo suivante">&#8250;</button>
             <span class="gallery-count" data-gallery-count="${p.id}">1/${imgs.length}</span>
           ` : ''}`
        : `<span class="proj-empty">${escapeHtml(p.title)}</span>`;
      return `
      <article class="proj-slide" aria-label="Projet ${idx + 1} sur ${filtered.length}">
        <div class="project-thumb ${imgs.length ? '' : 'empty'}" data-project-thumb="${p.id}" data-current="0">
          ${thumbContent}
        </div>
        <div class="proj-info">
          <div class="proj-top">
            <span class="proj-num">${String(idx + 1).padStart(2, '0')}</span>
            ${p.category ? `<span class="tag">${escapeHtml(p.category)}</span>` : ''}
            <span class="proj-date">${p.created_at ? new Date(p.created_at).toLocaleDateString('fr-FR') : ''}</span>
          </div>
          <h3 class="proj-title">${escapeHtml(p.title)}</h3>
          <p class="proj-desc">${escapeHtml(p.description)}</p>
          <div class="proj-bottom">
            ${p.technologies ? `<div class="tech-row">${p.technologies.split(',').map(t => `<span class="tech-chip">${escapeHtml(t.trim())}</span>`).join('')}</div>` : ''}
            <div class="project-links">
              ${p.link ? `<a class="project-link" href="${escapeHtml(p.link)}" target="_blank" rel="noopener">Voir le site</a>` : ''}
              ${p.github ? `<a class="project-link" href="${escapeHtml(p.github)}" target="_blank" rel="noopener">Code source</a>` : ''}
            </div>
          </div>
        </div>
      </article>`;
    }).join('');
    list.innerHTML = `
      <div class="proj-carousel" id="proj-carousel">
        <div class="proj-track" id="proj-track" tabindex="0" aria-label="Mes réalisations, faire défiler horizontalement">${slides}</div>
        <div class="wrap proj-controls">
          <div class="proj-progress"><span id="proj-progress-bar"></span></div>
          <span class="proj-counter mono" id="proj-counter">01 / ${String(filtered.length).padStart(2, '0')}</span>
          <div class="proj-arrows">
            <button type="button" class="icon-btn" id="proj-prev" aria-label="Projet précédent"><svg viewBox="0 0 24 24"><path d="M19 12H5M12 19l-7-7 7-7"/></svg></button>
            <button type="button" class="icon-btn" id="proj-next" aria-label="Projet suivant"><svg viewBox="0 0 24 24"><path d="M5 12h14M12 5l7 7-7 7"/></svg></button>
          </div>
        </div>
      </div>`;
    initProjectCarousel();
    observeReveals(list);

    // Navigation flèches (change juste l'image affichée dans la vignette)
    list.querySelectorAll('[data-gallery-prev]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        stepGalleryThumb(btn.dataset.galleryPrev, -1);
      });
    });
    list.querySelectorAll('[data-gallery-next]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        stepGalleryThumb(btn.dataset.galleryNext, 1);
      });
    });
    // Clic sur l'image = ouverture de la visionneuse plein écran
    list.querySelectorAll('[data-gallery-open]').forEach(img => {
      img.addEventListener('click', () => {
        const projectId = img.dataset.galleryOpen;
        const p = projects.find(x => String(x.id) === String(projectId));
        const imgs = (p.images && p.images.length) ? p.images : (p.image ? [p.image] : []);
        const thumb = list.querySelector(`[data-project-thumb="${projectId}"]`);
        const startIndex = parseInt(thumb.dataset.current || '0', 10);
        openLightbox(imgs, startIndex);
      });
    });
  }

  const adminList = document.getElementById('admin-projects-list');
  if (!projects.length) {
    adminList.innerHTML = `<p class="empty-state">Aucun projet pour l'instant.</p>`;
  } else {
    adminList.innerHTML = projects.map(p => `
      <div class="admin-list-item">
        ${(p.images && p.images[0]) ? `<img class="admin-thumb" src="${p.images[0]}" alt="">` : `<div class="admin-thumb ph">${escapeHtml((p.title || '?').charAt(0))}</div>`}
        <div class="info"><strong>${escapeHtml(p.title)}</strong><span>${escapeHtml(p.category || '')} · ${p.created_at ? new Date(p.created_at).toLocaleDateString('fr-FR') : ''}</span></div>
        <div class="admin-actions-inline">
          <button class="link-btn" data-edit="${p.id}">Modifier</button>
          <button class="link-btn danger" data-del="${p.id}">Supprimer</button>
        </div>
      </div>
    `).join('');
    adminList.querySelectorAll('[data-del]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Supprimer définitivement ce projet ?')) return;
        try {
          await api('/projects/' + btn.dataset.del, { method: 'DELETE' });
          projects = projects.filter(p => String(p.id) !== btn.dataset.del);
          renderFilterTabs();
          renderProjects();
          toast('Projet supprimé.');
        } catch (e) { toast(e.message); }
      });
    });
    adminList.querySelectorAll('[data-edit]').forEach(btn => {
      btn.addEventListener('click', () => {
        const p = projects.find(x => String(x.id) === btn.dataset.edit);
        if (!p) return;
        editingProjectId = p.id;
        projectImages = (p.images && p.images.length) ? [...p.images] : (p.image ? [p.image] : []);
        document.getElementById('np-title').value = p.title;
        document.getElementById('np-category').value = p.category || '';
        document.getElementById('np-desc').value = p.description;
        document.getElementById('np-tech').value = p.technologies || '';
        document.getElementById('np-link').value = p.link || '';
        document.getElementById('np-github').value = p.github || '';
        renderGalleryGrid();
        document.getElementById('project-form-heading').textContent = 'Modifier le projet';
        document.getElementById('add-project').textContent = 'Mettre à jour le projet';
        document.getElementById('cancel-edit').classList.remove('hidden');
        document.getElementById('tab-projets-admin').scrollIntoView({ behavior: 'smooth' });
      });
    });
  }
}


/* ---------- Carrousel des réalisations (paysage, défilement horizontal) ---------- */
let carouselTimer = null;
function initProjectCarousel() {
  clearInterval(carouselTimer);
  const track = document.getElementById('proj-track');
  if (!track) return;
  const slides = Array.from(track.querySelectorAll('.proj-slide'));
  const bar = document.getElementById('proj-progress-bar');
  const counter = document.getElementById('proj-counter');
  const prev = document.getElementById('proj-prev');
  const next = document.getElementById('proj-next');
  const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let userTouched = false, hovering = false, dragging = false;

  const step = () => (slides[1] ? slides[1].offsetLeft - slides[0].offsetLeft : slides[0].offsetWidth);
  function update() {
    const max = track.scrollWidth - track.clientWidth;
    bar.style.transform = `scaleX(${max > 0 ? Math.max(0.04, track.scrollLeft / max) : 1})`;
    let best = 0, bestDist = Infinity;
    slides.forEach((s, i) => {
      const d = Math.abs(s.offsetLeft - parseFloat(getComputedStyle(track).paddingLeft) - track.scrollLeft);
      if (d < bestDist) { bestDist = d; best = i; }
    });
    slides.forEach((s, i) => s.classList.toggle('is-active', i === best));
    counter.textContent = `${String(best + 1).padStart(2, '0')} / ${String(slides.length).padStart(2, '0')}`;
    prev.disabled = track.scrollLeft < 4;
    next.disabled = track.scrollLeft > max - 4;
    return best;
  }
  const go = (dir) => {
    userTouched = true;
    track.scrollBy({ left: dir * step(), behavior: 'smooth' });
  };
  prev.addEventListener('click', () => go(-1));
  next.addEventListener('click', () => go(1));
  track.addEventListener('scroll', () => requestAnimationFrame(update), { passive: true });
  track.addEventListener('keydown', e => {
    if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
  });

  // Glisser à la souris (le tactile utilise déjà le défilement natif)
  let startX = 0, startLeft = 0, moved = 0;
  track.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || e.target.closest('a,button')) return;
    dragging = true; moved = 0; startX = e.clientX; startLeft = track.scrollLeft;
    track.classList.add('dragging');
  });
  window.addEventListener('pointermove', e => {
    if (!dragging) return;
    moved = Math.abs(e.clientX - startX);
    track.scrollLeft = startLeft - (e.clientX - startX);
  });
  window.addEventListener('pointerup', () => {
    if (!dragging) return;
    dragging = false; userTouched = true;
    track.classList.remove('dragging');
    // recolle sur la diapositive la plus proche
    const target = slides[update()];
    if (target) track.scrollTo({ left: target.offsetLeft - parseFloat(getComputedStyle(track).paddingLeft), behavior: 'smooth' });
  });
  // un glissement ne doit pas ouvrir la visionneuse
  track.addEventListener('click', e => { if (moved > 6) { e.stopPropagation(); e.preventDefault(); moved = 0; } }, true);

  // Défilement automatique doux, jusqu'à la première interaction
  track.addEventListener('mouseenter', () => { hovering = true; });
  track.addEventListener('mouseleave', () => { hovering = false; });
  track.addEventListener('touchstart', () => { userTouched = true; }, { passive: true });
  if (!reduced && slides.length > 1) {
    carouselTimer = setInterval(() => {
      if (userTouched || hovering || dragging || document.hidden) return;
      const r = track.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) return;
      const max = track.scrollWidth - track.clientWidth;
      if (track.scrollLeft >= max - 4) track.scrollTo({ left: 0, behavior: 'smooth' });
      else track.scrollBy({ left: step(), behavior: 'smooth' });
    }, 4500);
  }
  update();
}

function stepGalleryThumb(projectId, delta) {
  const p = projects.find(x => String(x.id) === String(projectId));
  if (!p) return;
  const imgs = (p.images && p.images.length) ? p.images : (p.image ? [p.image] : []);
  if (imgs.length < 2) return;
  const thumb = document.querySelector(`[data-project-thumb="${projectId}"]`);
  let current = parseInt(thumb.dataset.current || '0', 10);
  current = (current + delta + imgs.length) % imgs.length;
  thumb.dataset.current = current;
  thumb.querySelector('img').src = imgs[current];
  thumb.querySelector('img').dataset.index = current;
  const countEl = thumb.querySelector('[data-gallery-count]');
  if (countEl) countEl.textContent = `${current + 1}/${imgs.length}`;
}

/* ---------- Visionneuse plein écran ---------- */
let lightboxImages = [];
let lightboxIndex = 0;

function openLightbox(imgs, startIndex) {
  if (!imgs.length) return;
  lightboxImages = imgs;
  lightboxIndex = startIndex || 0;
  renderLightbox();
  document.getElementById('lightbox').classList.remove('hidden');
}
function renderLightbox() {
  document.getElementById('lightbox-img').src = lightboxImages[lightboxIndex];
  document.getElementById('lightbox-count').textContent = `${lightboxIndex + 1} / ${lightboxImages.length}`;
  const multi = lightboxImages.length > 1;
  document.getElementById('lightbox-prev').style.display = multi ? 'flex' : 'none';
  document.getElementById('lightbox-next').style.display = multi ? 'flex' : 'none';
}
function closeLightbox() {
  document.getElementById('lightbox').classList.add('hidden');
}
document.getElementById('lightbox-close').addEventListener('click', closeLightbox);
document.getElementById('lightbox').addEventListener('click', (e) => {
  if (e.target.id === 'lightbox') closeLightbox();
});
document.getElementById('lightbox-prev').addEventListener('click', () => {
  lightboxIndex = (lightboxIndex - 1 + lightboxImages.length) % lightboxImages.length;
  renderLightbox();
});
document.getElementById('lightbox-next').addEventListener('click', () => {
  lightboxIndex = (lightboxIndex + 1) % lightboxImages.length;
  renderLightbox();
});
document.addEventListener('keydown', (e) => {
  if (document.getElementById('lightbox').classList.contains('hidden')) return;
  if (e.key === 'Escape') closeLightbox();
  if (e.key === 'ArrowLeft') document.getElementById('lightbox-prev').click();
  if (e.key === 'ArrowRight') document.getElementById('lightbox-next').click();
});

function starString(n) { n = Math.max(0, Math.min(5, n || 0)); return '★'.repeat(n) + '☆'.repeat(5 - n); }

function renderReviews() {
  setCount('avis', reviews.length);
  renderAdminOverview();
  renderHeroStats();
  const list = document.getElementById('reviews-list');
  if (!reviews.length) {
    list.innerHTML = `<p class="empty-state">Aucun avis pour le moment. Soyez le premier à en laisser un.</p>`;
  } else {
    list.innerHTML = reviews.map(r => `
      <div class="review-card">
        <div class="review-top"><span class="review-name" data-initial="${escapeHtml((r.name || '?').trim().charAt(0))}">${escapeHtml(r.name)}</span><span class="review-stars">${starString(r.rating)}</span></div>
        <p class="review-msg">${escapeHtml(r.message)}</p>
        <div class="review-date mono">${r.created_at ? new Date(r.created_at).toLocaleDateString('fr-FR') : ''}</div>
      </div>
    `).join('');
  }
  const adminList = document.getElementById('admin-reviews-list');
  if (!reviews.length) {
    adminList.innerHTML = `<p class="empty-state">Aucun avis pour l'instant.</p>`;
  } else {
    adminList.innerHTML = reviews.map(r => `
      <div class="admin-list-item">
        <div class="admin-avatar">${escapeHtml((r.name || '?').trim().charAt(0))}</div>
        <div class="info"><strong>${escapeHtml(r.name)} — ${starString(r.rating)}</strong><span>${escapeHtml(r.message)}</span></div>
        <div class="admin-actions-inline"><button class="link-btn danger" data-delrev="${r.id}">Supprimer</button></div>
      </div>
    `).join('');
    adminList.querySelectorAll('[data-delrev]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Supprimer cet avis ?')) return;
        try {
          await api('/reviews/' + btn.dataset.delrev, { method: 'DELETE' });
          reviews = reviews.filter(r => String(r.id) !== btn.dataset.delrev);
          renderReviews();
          toast('Avis supprimé.');
        } catch (e) { toast(e.message); }
      });
    });
  }
}

/* ---------- Prochains projets (À venir) ---------- */
function youtubeId(url) {
  try {
    const u = new URL(url);
    let id = null;
    if (u.hostname === 'youtu.be') id = u.pathname.slice(1);
    else if (/(^|\.)youtube\.com$/.test(u.hostname)) {
      id = u.searchParams.get('v');
      if (!id && u.pathname.includes('/embed/')) id = u.pathname.split('/embed/')[1];
      if (!id && u.pathname.includes('/shorts/')) id = u.pathname.split('/shorts/')[1];
    }
    id = id && id.split(/[/?&#]/)[0];
    return id && /^[\w-]{6,20}$/.test(id) ? id : null;
  } catch (e) { return null; }
}

function toEmbedUrl(url) {
  const yt = youtubeId(url);
  if (yt) return { iframe: true, url: `https://www.youtube.com/embed/${yt}?rel=0` };
  try {
    const u = new URL(url);
    if (/(^|\.)vimeo\.com$/.test(u.hostname)) {
      const id = u.pathname.split('/').filter(Boolean).pop();
      if (/^\d+$/.test(id)) return { iframe: true, url: `https://player.vimeo.com/video/${id}` };
    }
  } catch (e) { /* lien mal formé : traité comme vidéo directe ci-dessous */ }
  return { iframe: false, url };
}

function closeMediaLightbox() {
  document.getElementById('media-lightbox-content').innerHTML = '';
  document.getElementById('media-lightbox').classList.add('hidden');
}

function openMediaLightbox(media, index) {
  if (!media || !media.length) return;
  lightboxMedia = media;
  lightboxMediaIndex = index || 0;
  renderMediaLightbox();
  document.getElementById('media-lightbox').classList.remove('hidden');
}
function renderMediaLightbox() {
  const item = lightboxMedia[lightboxMediaIndex];
  const content = document.getElementById('media-lightbox-content');
  if (!item) return;
  if (item.type === 'video') {
    const embed = toEmbedUrl(item.src);
    content.innerHTML = embed.iframe
      ? `<iframe src="${escapeHtml(embed.url)}" allow="autoplay; fullscreen; encrypted-media" allowfullscreen></iframe>`
      : `<video src="${escapeHtml(item.src)}" controls autoplay></video>`;
  } else {
    content.innerHTML = `<img src="${escapeHtml(item.src)}" alt="Média du projet">`;
  }
}
document.getElementById('media-lightbox-close').addEventListener('click', closeMediaLightbox);
document.getElementById('media-lightbox').addEventListener('click', (e) => {
  if (e.target.id === 'media-lightbox') closeMediaLightbox();
});
document.addEventListener('keydown', (e) => {
  if (document.getElementById('media-lightbox').classList.contains('hidden')) return;
  if (e.key === 'Escape') closeMediaLightbox();
  const n = lightboxMedia.length;
  if (n > 1 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    lightboxMediaIndex = (lightboxMediaIndex + (e.key === 'ArrowRight' ? 1 : -1) + n) % n;
    renderMediaLightbox();
  }
});

function renderFutureProjects() {
  setCount('future', futureProjects.length);
  renderAdminOverview();
  const list = document.getElementById('future-projects-list');

  if (!futureProjects.length) {
    list.innerHTML = `<p class="empty-state">Aucun prochain projet publié pour le moment.</p>`;
  } else {
    list.innerHTML = futureProjects.map(p => {
      const mediaHtml = (p.media || []).map((m, i) => {
        const yt = m.type === 'video' ? youtubeId(m.src) : null;
        const inner = m.type === 'image'
          ? `<img src="${escapeHtml(m.src)}" alt="${escapeHtml(p.title)}" loading="lazy" decoding="async">`
          : (yt ? `<img src="https://i.ytimg.com/vi/${yt}/hqdefault.jpg" alt="Miniature vidéo" loading="lazy" decoding="async">` : '');
        return `
        <button type="button" class="future-media-item ${m.type === 'video' ? 'video-item' : ''}" data-media-open="${p.id}" data-media-index="${i}" aria-label="${m.type === 'video' ? 'Lire la vidéo' : 'Agrandir la photo'}">
          ${inner}
        </button>`;
      }).join('');

      let pollHtml = '';
      if (p.pollQuestion && p.pollOptions && p.pollOptions.length) {
        const votes = p.pollVotes && p.pollVotes.length === p.pollOptions.length ? p.pollVotes : p.pollOptions.map(() => 0);
        const total = votes.reduce((a, b) => a + b, 0);
        const hasVoted = p.userVotedOption != null;
        const optionsHtml = p.pollOptions.map((opt, i) => {
          const count = votes[i] || 0;
          const pct = total > 0 ? Math.round((count / total) * 100) : 0;
          return `
            <button type="button" class="poll-option ${p.userVotedOption === i ? 'voted' : ''}" data-vote="${p.id}" data-option="${i}">
              ${hasVoted ? `<span class="poll-fill" style="width:${pct}%;"></span>` : ''}
              <span class="poll-line"><span>${escapeHtml(opt)}</span>${hasVoted ? `<span>${pct}%</span>` : ''}</span>
            </button>
          `;
        }).join('');
        pollHtml = `
          <div class="poll-block">
            <p class="poll-question">${escapeHtml(p.pollQuestion)}</p>
            <div class="poll-options">${optionsHtml}</div>
            ${hasVoted ? `<p class="poll-total">${total} vote${total > 1 ? 's' : ''}</p>` : ''}
          </div>
        `;
      }

      return `
        <div class="future-card reveal">
          <h3 class="future-title">${escapeHtml(p.title)}</h3>
          <p class="future-desc">${escapeHtml(p.description)}</p>
          ${mediaHtml ? `<div class="future-media">${mediaHtml}</div>` : ''}
          <div class="reaction-row">
            <button type="button" class="reaction-btn like ${p.userReaction === 'like' ? 'active' : ''}" data-react="${p.id}" data-type="like">👍 <span>${p.likesCount || 0}</span></button>
            <button type="button" class="reaction-btn dislike ${p.userReaction === 'dislike' ? 'active' : ''}" data-react="${p.id}" data-type="dislike">👎 <span>${p.dislikesCount || 0}</span></button>
          </div>
          ${pollHtml}
        </div>
      `;
    }).join('');

    observeReveals(list);
    list.querySelectorAll('[data-media-open]').forEach(el => {
      el.addEventListener('click', () => {
        const p = futureProjects.find(x => String(x.id) === el.dataset.mediaOpen);
        if (p) openMediaLightbox(p.media, parseInt(el.dataset.mediaIndex, 10));
      });
    });
    list.querySelectorAll('[data-react]').forEach(btn => {
      btn.addEventListener('click', async () => {
        try {
          const data = await api(`/future-projects/${btn.dataset.react}/react`, { method: 'POST', body: JSON.stringify({ type: btn.dataset.type }) });
          const p = futureProjects.find(x => String(x.id) === btn.dataset.react);
          if (p) { p.likesCount = data.likesCount; p.dislikesCount = data.dislikesCount; p.userReaction = data.userReaction; }
          renderFutureProjects();
        } catch (e) { toast(e.message); }
      });
    });
    list.querySelectorAll('[data-vote]').forEach(btn => {
      btn.addEventListener('click', async () => {
        try {
          const data = await api(`/future-projects/${btn.dataset.vote}/vote`, { method: 'POST', body: JSON.stringify({ optionIndex: parseInt(btn.dataset.option, 10) }) });
          const p = futureProjects.find(x => String(x.id) === btn.dataset.vote);
          if (p) { p.pollVotes = data.pollVotes; p.userVotedOption = data.userVotedOption; }
          renderFutureProjects();
        } catch (e) { toast(e.message); }
      });
    });
  }

  const adminList = document.getElementById('admin-future-list');
  if (!futureProjects.length) {
    adminList.innerHTML = `<p class="empty-state">Aucun prochain projet pour l'instant.</p>`;
  } else {
    adminList.innerHTML = futureProjects.map(p => `
      <div class="admin-list-item">
        ${(p.media || []).find(m => m.type === 'image') ? `<img class="admin-thumb" src="${(p.media.find(m => m.type === 'image')).src}" alt="">` : `<div class="admin-thumb ph">${(p.media || []).length ? '▶' : escapeHtml((p.title || '?').charAt(0))}</div>`}
        <div class="info"><strong>${escapeHtml(p.title)}</strong><span>${p.likesCount || 0} 👍 · ${p.dislikesCount || 0} 👎${p.createdAt ? ' · ' + new Date(p.createdAt).toLocaleDateString('fr-FR') : ''}</span></div>
        <div class="admin-actions-inline">
          <button class="link-btn" data-edit-future="${p.id}">Modifier</button>
          <button class="link-btn danger" data-del-future="${p.id}">Supprimer</button>
        </div>
      </div>
    `).join('');
    adminList.querySelectorAll('[data-del-future]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Supprimer ce prochain projet (likes et sondage compris) ?')) return;
        try {
          await api('/future-projects/' + btn.dataset.delFuture, { method: 'DELETE' });
          futureProjects = futureProjects.filter(p => String(p.id) !== btn.dataset.delFuture);
          renderFutureProjects();
          toast('Prochain projet supprimé.');
        } catch (e) { toast(e.message); }
      });
    });
    adminList.querySelectorAll('[data-edit-future]').forEach(btn => {
      btn.addEventListener('click', () => {
        const p = futureProjects.find(x => String(x.id) === btn.dataset.editFuture);
        if (!p) return;
        editingFutureId = p.id;
        futureMedia = p.media ? [...p.media] : [];
        futurePollOptions = p.pollOptions ? [...p.pollOptions] : [];
        document.getElementById('future-title').value = p.title;
        document.getElementById('future-desc').value = p.description;
        document.getElementById('future-poll-question').value = p.pollQuestion || '';
        renderFutureGalleryGrid();
        renderFuturePollOptions();
        document.getElementById('future-form-heading').textContent = 'Modifier le prochain projet';
        document.getElementById('future-save-btn').textContent = 'Mettre à jour le projet';
        document.getElementById('future-cancel-edit').classList.remove('hidden');
        document.getElementById('tab-future-admin').scrollIntoView({ behavior: 'smooth' });
      });
    });
  }
}


/* ==========================================================================
   Effets d'animation
   ========================================================================== */
(function effects() {
  const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = window.matchMedia && matchMedia('(hover: hover) and (pointer: fine)').matches;

  // Titres de section : mot par mot (les titres dynamiques, avec id, sont ignorés)
  document.querySelectorAll('.section-title:not([id])').forEach(h => {
    const text = h.textContent.trim();
    h.setAttribute('aria-label', text);
    h.textContent = '';
    text.split(/\s+/).forEach((w, i, arr) => {
      const outer = document.createElement('span');
      outer.className = 'tw';
      outer.setAttribute('aria-hidden', 'true');
      const inner = document.createElement('span');
      inner.textContent = w;
      inner.style.transitionDelay = (i * 70) + 'ms';
      outer.appendChild(inner);
      h.appendChild(outer);
      if (i < arr.length - 1) h.appendChild(document.createTextNode(' '));
    });
  });

  if (reduced) return;

  // Halo lumineux qui suit le curseur (souris uniquement)
  if (finePointer) {
    const glow = document.createElement('div');
    glow.className = 'cursor-glow';
    glow.setAttribute('aria-hidden', 'true');
    document.body.appendChild(glow);
    let gx = innerWidth / 2, gy = innerHeight / 2, tx = gx, ty = gy;
    window.addEventListener('mousemove', e => { tx = e.clientX; ty = e.clientY; glow.style.opacity = '1'; }, { passive: true });
    (function loop() {
      gx += (tx - gx) * 0.12; gy += (ty - gy) * 0.12;
      glow.style.transform = `translate(${gx - 200}px, ${gy - 200}px)`;
      requestAnimationFrame(loop);
    })();

    // Boutons magnétiques
    const magnets = '.btn,.nav-cta,.chat-fab,.icon-btn,.filter-tab';
    document.addEventListener('mousemove', e => {
      const el = e.target.closest && e.target.closest(magnets);
      document.querySelectorAll('.magnet-on').forEach(m => { if (m !== el) { m.classList.remove('magnet-on'); m.style.setProperty('--tx', '0px'); m.style.setProperty('--ty', '0px'); } });
      if (!el || el.disabled) return;
      const r = el.getBoundingClientRect();
      el.classList.add('magnet-on');
      el.style.setProperty('--tx', ((e.clientX - r.left - r.width / 2) * 0.22).toFixed(1) + 'px');
      el.style.setProperty('--ty', ((e.clientY - r.top - r.height / 2) * 0.3).toFixed(1) + 'px');
    }, { passive: true });

    // Inclinaison 3D des diapositives
    document.addEventListener('mousemove', e => {
      const slide = e.target.closest && e.target.closest('.proj-slide');
      if (!slide) return;
      const r = slide.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
      slide.style.setProperty('--rx', (px * 5).toFixed(2) + 'deg');
      slide.style.setProperty('--ry', (-py * 4).toFixed(2) + 'deg');
    }, { passive: true });
    document.addEventListener('mouseout', e => {
      const slide = e.target.closest && e.target.closest('.proj-slide');
      if (slide && !slide.contains(e.relatedTarget)) { slide.style.setProperty('--rx', '0deg'); slide.style.setProperty('--ry', '0deg'); }
    });

    // Hero : parallaxe à la souris
    const hero = document.getElementById('accueil');
    hero.addEventListener('mousemove', e => {
      const r = hero.getBoundingClientRect();
      hero.style.setProperty('--px', (((e.clientX - r.left) / r.width - 0.5) * 40).toFixed(1) + 'px');
      hero.style.setProperty('--py', (((e.clientY - r.top) / r.height - 0.5) * 30).toFixed(1) + 'px');
    }, { passive: true });
  }

  // Parallaxe au scroll (photo du hero + photo « à propos »)
  const parallaxEls = Array.from(document.querySelectorAll('#hero-photo-frame,#about-photo-frame'));
  let ticking = false;
  window.addEventListener('scroll', () => {
    if (ticking) return; ticking = true;
    requestAnimationFrame(() => {
      parallaxEls.forEach(el => {
        const r = el.getBoundingClientRect();
        const offset = (r.top + r.height / 2 - innerHeight / 2) * -0.06;
        el.style.setProperty('--sy', offset.toFixed(1) + 'px');
      });
      ticking = false;
    });
  }, { passive: true });
})();

// Compteurs animés (hero)
let statsAnimated = false;
function animateStats() {
  if (statsAnimated) return;
  const els = document.querySelectorAll('#hero-stats .cnt');
  if (!els.length) return;
  statsAnimated = true;
  if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const t0 = performance.now();
  (function tick(now) {
    const k = Math.min(1, (now - t0) / 1400), e = 1 - Math.pow(1 - k, 3);
    els.forEach(el => {
      const to = parseFloat(el.dataset.to), dec = parseInt(el.dataset.dec, 10);
      el.textContent = (to * e).toFixed(dec).replace('.', ',');
    });
    if (k < 1) requestAnimationFrame(tick);
  })(t0);
}

/* ---------- Init ---------- */
function hidePreloader() {
  const p = document.getElementById('preloader');
  if (!p) return;
  p.classList.add('fade-out');
  setTimeout(() => { p.style.display = 'none'; animateStats(); }, 550);
}


/* ==========================================================================
   Bibliothèque : skins, ressources, compétences
   ========================================================================== */
let resources = [];
let skills = [];
let deals = [];
let shopState = null; // { open, unlocked } — bibliothèque fermée sans code = rien n'est affiché
let shopQuery = '';

const normalizeText = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function formatPrice(r) {
  if (r.price === null || r.price === undefined) return '';
  if (r.price === 0) return 'Gratuit';
  return new Intl.NumberFormat('fr-FR').format(r.price) + ' ' + (r.currency || 'FCFA');
}

function shopWhatsappLink(r) {
  const text = `Bonjour, je suis intéressé(e) par « ${r.title} »` + (formatPrice(r) && r.price > 0 ? ` (${formatPrice(r)})` : '') + '. Pouvez-vous m’en dire plus ?';
  if (siteContent.whatsapp) return `https://wa.me/${encodeURIComponent(siteContent.whatsapp)}?text=${encodeURIComponent(text)}`;
  return `mailto:${siteContent.email || ''}?subject=${encodeURIComponent(r.title)}&body=${encodeURIComponent(text)}`;
}

function renderShop() {
  const section = document.getElementById('boutique');
  // Bibliothèque fermée et pas de code saisi : on montre seulement le panneau « Fermée ».
  const locked = !!(shopState && !shopState.unlocked);
  const has = resources.length > 0;
  section.classList.toggle('hidden', !has && !locked);
  document.getElementById('nav-boutique').classList.toggle('hidden', !has && !locked);
  document.getElementById('m-boutique').classList.toggle('hidden', !has && !locked);
  const a = document.getElementById('nav-count-boutique'), b = document.getElementById('m-count-boutique');
  if (locked) { if (a) a.textContent = '[fermée]'; if (b) b.textContent = '[fermée]'; } else setCount('boutique', resources.length);
  document.getElementById('shop-locked').classList.toggle('hidden', !locked);
  ['shop-scene', 'shop-inside'].forEach(id => document.getElementById(id).classList.toggle('hidden', locked));
  document.querySelector('#boutique .shop-enter').classList.toggle('hidden', locked);
  if (locked) document.getElementById('shop-register').classList.add('hidden');
  if (!has || locked) return;

  // Mur de casiers : un casier par ressource, sans aucune inscription visible (ni titre, ni rayon).
  // Le visiteur cherche : les casiers qui correspondent « sortent » ; il peut aussi toucher un casier pour l'ouvrir.
  const grid = document.getElementById('shop-grid');
  // Chaque casier a son rangement propre (dérivé de l'id) : livres seuls, livre penché, ou dossiers à plat + livres.
  const hash = (id, k) => Math.abs((id * 2654435761 + k * 40503) % 1009);
  const book = (r, k) => {
    const hh = hash(r.id, k);
    const lean = k === 1 && hh % 3 === 0 ? -7 : 0;
    return `<i class="bk c${hh % 5}" style="--h:${36 + hh % 44}%;--w:${(1 + (hh % 5) * 0.22).toFixed(2)};--z:${(0.5 + (k % 4) * 0.45).toFixed(2)};--lean:${lean}deg"></i>`;
  };
  grid.innerHTML = resources.map((r, i) => {
    const v = hash(r.id, 9) % 3;
    const nBooks = v === 2 ? 3 : 4;
    return `
    <button type="button" class="casier v${v}" style="--i:${i}" data-res="${r.id}" aria-label="Casier ${i + 1}">
      <span class="casier-glow" aria-hidden="true"></span>
      ${v === 2 ? `<span class="casier-flat" aria-hidden="true"><b></b><b></b><b></b></span>` : ''}
      <span class="casier-books" aria-hidden="true">${Array.from({ length: nBooks }, (_, k) => book(r, k)).join('')}<i class="bk pick" style="--h:${60 + hash(r.id, 7) % 26}%;--z:1.6"></i></span>
    </button>`;
  }).join('');
  grid.querySelectorAll('[data-res]').forEach(c => c.addEventListener('click', () => openCasier(c)));
  applyShopSearch();
}

// Mouvement au pointeur : le mur s'éclaire sous la souris, les casiers proches s'inclinent vers elle,
// les livres glissent en parallaxe et le dossier du casier visé se soulève. Souris/stylet seulement.
(function () {
  const grid = document.getElementById('shop-grid');
  if (!grid || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  let px = 0, py = 0, active = false, raf = 0;
  function frame() {
    raf = 0;
    if (!active) return;
    const w = grid.getBoundingClientRect();
    grid.style.setProperty('--mx', (px - w.left) + 'px');
    grid.style.setProperty('--my', (py - w.top) + 'px');
    grid.classList.add('lit');
    grid.querySelectorAll('.casier').forEach(c => {
      const r = c.getBoundingClientRect();
      if (r.bottom < -200 || r.top > innerHeight + 200) return;
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const dx = px - cx, dy = py - cy;
      const near = clamp(1 - Math.hypot(dx, dy) / (r.width * 1.9), 0, 1);
      c.style.setProperty('--near', near.toFixed(3));
      c.style.setProperty('--tx', clamp(dx / r.width, -1, 1).toFixed(3));
      c.style.setProperty('--ty', clamp(dy / r.height, -1, 1).toFixed(3));
      c.style.setProperty('--gx', clamp((px - r.left) / r.width * 100, -20, 120).toFixed(1) + '%');
      c.style.setProperty('--gy', clamp((py - r.top) / r.height * 100, -20, 120).toFixed(1) + '%');
    });
  }
  const schedule = () => { if (!raf) raf = requestAnimationFrame(frame); };
  function reset() {
    active = false; grid.classList.remove('lit');
    grid.querySelectorAll('.casier').forEach(c => { c.style.setProperty('--near', 0); c.style.setProperty('--tx', 0); c.style.setProperty('--ty', 0); });
  }
  grid.addEventListener('pointermove', e => { if (e.pointerType === 'touch') return; px = e.clientX; py = e.clientY; active = true; schedule(); });
  grid.addEventListener('pointerleave', reset);
  addEventListener('scroll', () => { if (active) schedule(); }, { passive: true });
})();

// Ouvre un casier : le dossier sort, puis le contenu (détails, téléchargement ou commande) s'affiche.
function openCasier(el) {
  const id = parseInt(el.dataset.res, 10);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return openResource(id);
  el.classList.add('opening');
  setTimeout(() => { openResource(id); setTimeout(() => el.classList.remove('opening'), 400); }, 320);
}

// La recherche ne reconstruit pas le mur : elle fait sortir les casiers qui correspondent et estompe les autres.
function applyShopSearch() {
  const grid = document.getElementById('shop-grid');
  const status = document.getElementById('shop-status');
  const empty = document.getElementById('shop-empty');
  if (!grid || !status) return;
  const tokens = normalizeText(shopQuery).split(/\s+/).filter(Boolean);
  const wall = Array.from(grid.querySelectorAll('.casier'));
  const hit = (r) => { const hay = normalizeText([r.title, r.description, r.tags, r.category].join(' ')); return tokens.every(t => hay.includes(t)); };
  const byId = new Map(resources.map(r => [String(r.id), r]));
  let found = [];
  wall.forEach(c => {
    const ok = tokens.length > 0 && byId.has(c.dataset.res) && hit(byId.get(c.dataset.res));
    c.classList.toggle('found', ok);
    c.style.setProperty('--k', ok ? Math.min(found.length, 8) : 0);
    if (ok) found.push(c);
  });
  grid.classList.toggle('searching', tokens.length > 0);
  empty.classList.toggle('hidden', !(tokens.length > 0 && found.length === 0));
  status.textContent = !tokens.length
    ? 'Tape ce que tu cherches : le bon casier sortira. Tu peux aussi toucher un casier pour l’ouvrir.'
    : found.length ? `${found.length} casier${found.length > 1 ? 's' : ''} trouvé${found.length > 1 ? 's' : ''}` : '';
  // Si le premier casier trouvé est hors de l'écran, on l'amène doucement dans la vue.
  if (found.length) {
    const r = found[0].getBoundingClientRect();
    if (r.top < 70 || r.bottom > innerHeight - 20) found[0].scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
  }
}
// Visiteur inscrit (prénom + nom), mémorisé dans ce navigateur pour ne pas redemander à chaque visite.
const VISITOR_KEY = 'shop_visitor';
function getVisitor() {
  try { const v = JSON.parse(localStorage.getItem(VISITOR_KEY) || 'null'); return v && v.firstName && v.lastName ? v : null; } catch (e) { return null; }
}
function setVisitor(v) { try { if (v) localStorage.setItem(VISITOR_KEY, JSON.stringify(v)); else localStorage.removeItem(VISITOR_KEY); } catch (e) { /* stockage indisponible */ } }
let sessionVisitor = getVisitor(); // repli en mémoire si le stockage est bloqué

// Porte de la bibliothèque : inscription (prénom + nom) puis ouverture des rayons.
(function () {
  const scene = document.getElementById('shop-scene'), inside = document.getElementById('shop-inside'), btn = document.getElementById('shop-enter');
  const form = document.getElementById('shop-register'), welcome = document.getElementById('shop-welcome');
  if (!window.ShopScene || !scene || !inside || !btn || !form) { if (inside) { inside.classList.add('open'); inside.removeAttribute('aria-hidden'); } return; }
  const err = document.getElementById('reg-error'), first = document.getElementById('reg-first'), last = document.getElementById('reg-last'), submit = document.getElementById('reg-submit');

  function showWelcome() {
    const v = sessionVisitor;
    welcome.innerHTML = v ? `Bienvenue, <strong>${escapeHtml(v.firstName)}</strong> ! <button type="button" class="link-btn" id="reg-switch">Ce n’est pas toi ?</button>` : '';
    const sw = document.getElementById('reg-switch');
    if (sw) sw.addEventListener('click', () => { sessionVisitor = null; setVisitor(null); window.ShopScene.close(); showForm(); });
  }
  function showForm() {
    form.classList.remove('hidden'); err.classList.add('hidden');
    requestAnimationFrame(() => form.classList.add('show'));
    setTimeout(() => { first.focus(); form.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 120);
  }
  function hideForm() { form.classList.remove('show'); form.classList.add('hidden'); }

  // Garde : sans inscription, la porte ne s'ouvre pas et le formulaire apparaît.
  window.ShopScene.guard = () => { if (sessionVisitor) return true; showForm(); return false; };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.classList.add('hidden');
    const f = first.value.trim().replace(/\s+/g, ' '), l = last.value.trim().replace(/\s+/g, ' ');
    const fail = (m) => { err.textContent = m; err.classList.remove('hidden'); };
    if (f.length < 2) { first.focus(); return fail('Indique ton prénom.'); }
    if (l.length < 2) { last.focus(); return fail('Indique ton nom.'); }
    submit.disabled = true; submit.textContent = 'Un instant…';
    try {
      const out = await api('/visitors', { method: 'POST', body: JSON.stringify({ firstName: f, lastName: l }) });
      sessionVisitor = { id: out.id, firstName: out.firstName, lastName: out.lastName };
      setVisitor(sessionVisitor);
      hideForm(); showWelcome(); window.ShopScene.open();
    } catch (ex) { fail(ex.message); }
    finally { submit.disabled = false; submit.textContent = 'Entrer dans la bibliothèque'; }
  });
  document.getElementById('reg-cancel').addEventListener('click', hideForm);
  form.addEventListener('keydown', e => { if (e.key === 'Escape') hideForm(); });

  window.ShopScene.onChange(open => {
    inside.classList.toggle('open', open);
    { const g = document.getElementById('shop-grid'); if (open) setTimeout(() => g.classList.add('ready'), 1800); else g.classList.remove('ready'); }
    inside.setAttribute('aria-hidden', open ? 'false' : 'true');
    if ('inert' in inside) inside.inert = !open;
    scene.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.textContent = open ? 'Ressortir' : 'Entrer dans la bibliothèque';
    btn.classList.toggle('btn-ghost', open); btn.classList.toggle('btn-accent', !open);
    if (open) { showWelcome(); setTimeout(() => inside.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }), 650); }
  });
  if ('inert' in inside) inside.inert = true;
  btn.addEventListener('click', () => window.ShopScene.toggle());
})();
let shopSearchTimer = null;
document.getElementById('shop-search').addEventListener('input', e => { shopQuery = e.target.value; clearTimeout(shopSearchTimer); shopSearchTimer = setTimeout(applyShopSearch, 160); });

// Ordinateur portable : clic → inscription (prénom + nom, partagée avec la bibliothèque) → l'écran s'ouvre sur tous les projets.
(function () {
  const scene = document.getElementById('laptop-scene'), inside = document.getElementById('projects-inside'), btn = document.getElementById('laptop-enter');
  const form = document.getElementById('laptop-register'), welcome = document.getElementById('projects-welcome');
  if (!window.LaptopScene || !scene || !inside || !btn || !form) { if (inside) { inside.classList.add('open'); inside.removeAttribute('aria-hidden'); } return; }
  const err = document.getElementById('lp-error'), first = document.getElementById('lp-first'), last = document.getElementById('lp-last'), submit = document.getElementById('lp-submit');

  function showWelcome() {
    const v = sessionVisitor;
    welcome.innerHTML = v ? `Bienvenue, <strong>${escapeHtml(v.firstName)}</strong> ! <button type="button" class="link-btn" id="lp-switch">Ce n’est pas toi ?</button>` : '';
    const sw = document.getElementById('lp-switch');
    if (sw) sw.addEventListener('click', () => { sessionVisitor = null; setVisitor(null); window.LaptopScene.close(); showForm(); });
  }
  function showForm() {
    form.classList.remove('hidden'); err.classList.add('hidden');
    requestAnimationFrame(() => form.classList.add('show'));
    setTimeout(() => { first.focus(); form.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 120);
  }
  function hideForm() { form.classList.remove('show'); form.classList.add('hidden'); }

  // Garde : sans inscription, l'ordinateur ne s'ouvre pas et le formulaire apparaît.
  window.LaptopScene.guard = () => { if (sessionVisitor) return true; showForm(); return false; };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.classList.add('hidden');
    const f = first.value.trim().replace(/\s+/g, ' '), l = last.value.trim().replace(/\s+/g, ' ');
    const fail = (m) => { err.textContent = m; err.classList.remove('hidden'); };
    if (f.length < 2) { first.focus(); return fail('Indique ton prénom.'); }
    if (l.length < 2) { last.focus(); return fail('Indique ton nom.'); }
    submit.disabled = true; submit.textContent = 'Un instant…';
    try {
      const out = await api('/visitors', { method: 'POST', body: JSON.stringify({ firstName: f, lastName: l }) });
      sessionVisitor = { id: out.id, firstName: out.firstName, lastName: out.lastName };
      setVisitor(sessionVisitor);
      hideForm(); showWelcome(); window.LaptopScene.open();
    } catch (ex) { fail(ex.message); }
    finally { submit.disabled = false; submit.textContent = 'Ouvrir l’ordinateur'; }
  });
  document.getElementById('lp-cancel').addEventListener('click', hideForm);
  form.addEventListener('keydown', e => { if (e.key === 'Escape') hideForm(); });

  window.LaptopScene.onChange(open => {
    inside.classList.toggle('open', open);
    inside.setAttribute('aria-hidden', open ? 'false' : 'true');
    if ('inert' in inside) inside.inert = !open;
    scene.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.textContent = open ? 'Fermer l’ordinateur' : 'Ouvrir l’ordinateur';
    btn.classList.toggle('btn-ghost', open); btn.classList.toggle('btn-accent', !open);
    if (open) { showWelcome(); setTimeout(() => inside.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }), 800); }
  });
  if ('inert' in inside) inside.inert = true;
  btn.addEventListener('click', () => window.LaptopScene.toggle());
})();

let resModalLastFocus = null;
function openResource(id) {
  const r = resources.find(x => x.id === id);
  if (!r) return;
  const price = formatPrice(r);
  const imgs = r.images || [];
  const tags = (r.tags || '').split(',').map(t => t.trim()).filter(Boolean);
  let cta = '';
  if (r.payable) {
    // Gratuit + pourboire : le bouton ouvre la carte « Pay what you want » avant le téléchargement.
    cta += r.pricingType === 'FREE_WITH_TIP'
      ? `<button type="button" class="btn btn-accent" id="res-buy-now">Télécharger le guide</button>`
      : `<button type="button" class="btn btn-accent" id="res-buy-now">Acheter — ${escapeHtml(price)}</button>`;
    cta += `<a class="btn btn-ghost" href="${escapeHtml(shopWhatsappLink(r))}" target="_blank" rel="noopener">Poser une question</a>`;
  } else if (r.buyUrl) {
    cta += `<a class="btn btn-accent" href="${escapeHtml(r.buyUrl)}" target="_blank" rel="noopener noreferrer">${r.price === 0 ? 'Télécharger gratuitement' : (price ? 'Acheter — ' + escapeHtml(price) : 'Voir')}</a>`;
    cta += `<a class="btn btn-ghost" href="${escapeHtml(shopWhatsappLink(r))}" target="_blank" rel="noopener">Poser une question</a>`;
  } else {
    cta += `<a class="btn btn-accent" href="${escapeHtml(shopWhatsappLink(r))}" target="_blank" rel="noopener">${price && r.price > 0 ? 'Commander — ' + escapeHtml(price) : (r.price === 0 ? 'Demander l’accès' : 'Me contacter à ce sujet')}</a>`;
  }
  const videos = r.videos || [];
  const hasLocked = videos.some(v => v.locked);
  const lessonsHtml = videos.length ? `
    <div class="res-lessons">
      <h4>Programme <span>· ${videos.length} vidéo${videos.length > 1 ? 's' : ''}</span></h4>
      <ol>${videos.map((v, i) => v.locked
        ? `<li><div class="lesson locked"><span class="lesson-idx">🔒</span><span class="lesson-title">${escapeHtml(v.title)}</span><span class="lesson-dur">${escapeHtml(v.duration || '')}</span></div></li>`
        : `<li><button type="button" class="lesson" data-lesson="${i}"><span class="lesson-idx">▶</span><span class="lesson-title">${escapeHtml(v.title)}</span>${v.preview && r.price !== 0 ? '<span class="lesson-free">Aperçu</span>' : ''}<span class="lesson-dur">${escapeHtml(v.duration || '')}</span></button></li>`).join('')}</ol>
      ${hasLocked ? '<p class="lesson-note">🔒 Les leçons verrouillées te sont envoyées après l\u2019achat.</p>' : ''}
    </div>` : '';
  const box = document.getElementById('res-modal-box');
  box.innerHTML = `
    <button type="button" class="res-close" id="res-close" aria-label="Fermer">&times;</button>
    <div class="res-gallery">
      <div class="res-main">${imgs.length ? `<img id="res-main-img" src="${escapeHtml(imgs[0])}" alt="${escapeHtml(r.title)}">` : `<span class="shop-cover-ph">${escapeHtml((r.title || '?').charAt(0))}</span>`}</div>
      ${imgs.length > 1 ? `<div class="res-thumbs">${imgs.map((src, i) => `<button type="button" class="${i === 0 ? 'active' : ''}" data-res-thumb="${i}" aria-label="Image ${i + 1}"><img src="${escapeHtml(src)}" alt=""></button>`).join('')}</div>` : ''}
    </div>
    <div class="res-info">
      <div class="res-meta">${r.category ? `<span class="tag">${escapeHtml(r.category)}</span>` : ''}${r.featured ? '<span class="tag">★ Populaire</span>' : ''}</div>
      <h3>${escapeHtml(r.title)}</h3>
      ${price ? `<div class="res-price ${r.price === 0 ? 'free' : ''}">${escapeHtml(price)}</div>` : ''}
      <p class="res-desc">${escapeHtml(r.description)}</p>
      ${r.details ? `<div class="res-details">${escapeHtml(r.details)}</div>` : ''}
      ${tags.length ? `<div class="tech-row">${tags.map(t => `<span class="tech-chip">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
      ${lessonsHtml}
      <div class="res-cta">${cta}</div>
    </div>`;
  box.querySelectorAll('[data-res-thumb]').forEach(b => b.addEventListener('click', () => {
    const main = box.querySelector('.res-main');
    main.classList.remove('playing');
    main.innerHTML = `<img id="res-main-img" src="${escapeHtml(imgs[parseInt(b.dataset.resThumb, 10)])}" alt="${escapeHtml(r.title)}">`;
    box.querySelectorAll('[data-lesson]').forEach(x => x.classList.remove('active'));
    box.querySelectorAll('[data-res-thumb]').forEach(x => x.classList.toggle('active', x === b));
  }));
  box.querySelectorAll('[data-lesson]').forEach(btn => btn.addEventListener('click', () => {
    const v = videos[parseInt(btn.dataset.lesson, 10)];
    const e = toEmbedUrl(v.url);
    const main = box.querySelector('.res-main');
    const sep = e.url.includes('?') ? '&' : '?';
    main.classList.add('playing');
    main.innerHTML = e.iframe
      ? `<iframe src="${escapeHtml(e.url + sep + 'autoplay=1')}" title="${escapeHtml(v.title)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`
      : `<video src="${escapeHtml(e.url)}" controls autoplay playsinline controlsList="nodownload"></video>`;
    box.querySelectorAll('[data-lesson]').forEach(b => b.classList.toggle('active', b === btn));
    if (window.innerWidth <= 820) main.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }));
  const buyNow = document.getElementById('res-buy-now');
  if (buyNow) buyNow.addEventListener('click', () => (r.pricingType === 'FREE_WITH_TIP' ? showTipForm(r, box) : showCheckoutForm(r, box)));
  resModalLastFocus = document.activeElement;
  const modal = document.getElementById('res-modal');
  modal.dataset.order = '';
  box.classList.remove('order-view');
  modal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  document.getElementById('res-close').addEventListener('click', closeResource);
  document.getElementById('res-close').focus();
}
function closeResource() {
  const m = document.querySelector('#res-modal-box .res-main');
  if (m) m.innerHTML = ''; // arrête la lecture
  document.getElementById('res-modal').classList.add('hidden');
  document.body.style.overflow = '';
  if (resModalLastFocus && resModalLastFocus.focus) resModalLastFocus.focus();
}
document.getElementById('res-modal').addEventListener('click', e => { if (e.target.id === 'res-modal') (e.currentTarget.dataset.order === '1' ? closeOrderView() : closeResource()); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !document.getElementById('res-modal').classList.contains('hidden')) (document.getElementById('res-modal').dataset.order === '1' ? closeOrderView() : closeResource()); });


/* ==========================================================================
   Paiement SasPay : formulaire, retour de paiement, accès à l'achat
   ========================================================================== */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TIP_MIN = 100; // doit rester identique à MIN_PAID_AMOUNT dans routes/orders.js

// Commandes copiables (affichées uniquement à l'acheteur, après paiement).
function commandsHtml(cmds) {
  if (!cmds || !cmds.length) return '';
  return `<div class="res-lessons res-cmds"><h4>Tes commandes <span>· ${cmds.length}</span></h4>${cmds.map((c, i) => `
    <div class="cmd-item">
      ${c.label ? `<div class="cmd-label">${escapeHtml(c.label)}</div>` : ''}
      ${c.note ? `<div class="cmd-note">${escapeHtml(c.note)}</div>` : ''}
      <div class="cmd-box"><pre class="cmd-code" id="cmd-${i}">${escapeHtml(c.command)}</pre>
        <button type="button" class="cmd-copy" data-cmd="${i}">Copier</button></div>
    </div>`).join('')}</div>`;
}
function bindCommandCopy(root, cmds) {
  root.querySelectorAll('.cmd-copy').forEach(btn => btn.addEventListener('click', async () => {
    const text = (cmds[parseInt(btn.dataset.cmd, 10)] || {}).command || '';
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; }
    catch (e) {
      try { // repli : sélection + execCommand (anciens navigateurs / contexte non sécurisé)
        const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove();
      } catch (e2) { /* ignore */ }
    }
    if (!ok) { toast('Copie impossible : sélectionne la commande manuellement.'); return; }
    btn.textContent = 'Copié ✓'; btn.classList.add('done');
    setTimeout(() => { btn.textContent = 'Copier'; btn.classList.remove('done'); }, 2000);
  }));
}

// Mode FIXED : nom + e-mail + « Acheter maintenant — [Prix] ». Le prix n'est jamais envoyé : le serveur le lit en base.
function showCheckoutForm(r, box) {
  const cta = box.querySelector('.res-cta');
  const label = `Acheter maintenant — ${formatPrice(r)}`;
  cta.innerHTML = `
    <form class="res-checkout" id="res-checkout" novalidate>
      <p class="res-checkout-title">Paiement sécurisé — ${escapeHtml(formatPrice(r))}</p>
      ${r.commandsCount ? `<p class="form-note">🔒 Inclut ${r.commandsCount} commande${r.commandsCount > 1 ? 's' : ''} à copier, débloquée${r.commandsCount > 1 ? 's' : ''} après paiement.</p>` : ''}
      <div class="field"><label for="co-name">Nom complet</label><input id="co-name" type="text" autocomplete="name" maxlength="100" required value="${escapeHtml(sessionVisitor ? sessionVisitor.firstName + ' ' + sessionVisitor.lastName : '')}"></div>
      <div class="field"><label for="co-email">Email (tu y recevras ton accès)</label><input id="co-email" type="email" autocomplete="email" maxlength="200" required></div>
      <p class="form-error hidden" id="co-error"></p>
      <button class="btn btn-accent" type="submit" id="co-submit" style="width:100%;">${escapeHtml(label)}</button>
      <p class="form-note">Tu seras redirigé vers la page de paiement SasPay (Mobile Money, carte…). Le fichier t’est envoyé dès que le paiement est confirmé.</p>
    </form>`;
  document.getElementById('co-name').focus();
  document.getElementById('res-checkout').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = document.getElementById('co-error');
    const btn = document.getElementById('co-submit');
    err.classList.add('hidden');
    const name = document.getElementById('co-name').value.trim();
    const email = document.getElementById('co-email').value.trim();
    if (name.length < 2) { err.textContent = 'Indique ton nom.'; err.classList.remove('hidden'); return; }
    if (!EMAIL_RE.test(email)) { err.textContent = 'Entre une adresse e-mail valide.'; err.classList.remove('hidden'); return; }
    btn.disabled = true; btn.textContent = 'Redirection…';
    try {
      const out = await api('/orders', { method: 'POST', body: JSON.stringify({ resourceId: r.id, name, email }) });
      window.location.href = out.checkoutUrl;
    } catch (ex) {
      err.textContent = ex.message; err.classList.remove('hidden');
      btn.disabled = false; btn.textContent = label;
    }
  });
}

// Mode FREE_WITH_TIP : carte « Pay what you want » (0 = gratuit, sinon pourboire via SasPay).
function showTipForm(r, box) {
  const cta = box.querySelector('.res-cta');
  const cur = r.currency || 'FCFA';
  const nf = (n) => new Intl.NumberFormat('fr-FR').format(n);
  const tipsOn = !!r.tipsEnabled; // pas de SasPay configuré : seul le téléchargement gratuit est possible
  const presets = [[0, `0 ${cur} (Gratuit)`], [500, `500 ${cur} ☕`], [1000, `1 000 ${cur} ☕☕`], [2000, `2 000 ${cur} 🔥`]];
  let preset = tipsOn ? 500 : 0;

  cta.innerHTML = `
    <form class="res-checkout tip-card" id="res-checkout" novalidate>
      <p class="res-checkout-title">Ce guide est gratuit ☕</p>
      <p class="tip-lead">S’il t’aide, tu peux m’offrir un café pour soutenir mon travail. C’est entièrement optionnel.</p>
      <div class="tip-grid" role="group" aria-label="Montant du pourboire">
        ${presets.map(([v, l]) => `<button type="button" class="tip-btn" data-tip="${v}" aria-pressed="false"${!tipsOn && v > 0 ? ' disabled' : ''}>${escapeHtml(l)}</button>`).join('')}
      </div>
      <div class="field"><label for="co-amount">Montant libre (${escapeHtml(cur)})</label><input id="co-amount" type="number" min="0" step="1" inputmode="numeric" placeholder="ex : 1500"${tipsOn ? '' : ' disabled'}></div>
      <div class="field"><label for="co-name">Nom complet</label><input id="co-name" type="text" autocomplete="name" maxlength="100" required value="${escapeHtml(sessionVisitor ? sessionVisitor.firstName + ' ' + sessionVisitor.lastName : '')}"></div>
      <div class="field"><label for="co-email">Email (tu y recevras le PDF)</label><input id="co-email" type="email" autocomplete="email" maxlength="200" required></div>
      <p class="form-error hidden" id="co-error"></p>
      <button class="btn btn-accent" type="submit" id="co-submit" style="width:100%;"></button>
      <p class="form-note" id="co-note"></p>
    </form>`;

  const form = document.getElementById('res-checkout');
  const custom = document.getElementById('co-amount');
  const err = document.getElementById('co-error');
  const btn = document.getElementById('co-submit');
  const currentAmount = () => (custom.value.trim() !== '' ? Number(custom.value) : preset);
  const btnLabel = () => {
    const a = currentAmount();
    return a === 0 ? 'Télécharger gratuitement' : (Number.isFinite(a) ? `Offrir ${nf(a)} ${cur} et télécharger` : 'Télécharger');
  };
  function refresh() {
    form.querySelectorAll('.tip-btn').forEach(b => {
      const on = custom.value.trim() === '' && Number(b.dataset.tip) === preset;
      b.classList.toggle('active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    btn.textContent = btnLabel();
    document.getElementById('co-note').textContent = !tipsOn
      ? 'Les pourboires seront bientôt disponibles. Le téléchargement reste gratuit.'
      : currentAmount() > 0 ? 'Paiement sécurisé SasPay (Mobile Money, carte…). Le PDF t’est envoyé dès la confirmation.' : 'Aucun paiement requis : le PDF t’est envoyé par e-mail et téléchargeable tout de suite.';
  }
  form.querySelectorAll('.tip-btn').forEach(b => b.addEventListener('click', () => { preset = Number(b.dataset.tip); custom.value = ''; err.classList.add('hidden'); refresh(); }));
  custom.addEventListener('input', () => { err.classList.add('hidden'); refresh(); });
  refresh();
  document.getElementById('co-name').focus();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.classList.add('hidden');
    const name = document.getElementById('co-name').value.trim();
    const email = document.getElementById('co-email').value.trim();
    const amount = currentAmount();
    const fail = (m) => { err.textContent = m; err.classList.remove('hidden'); };
    if (name.length < 2) return fail('Indique ton nom.');
    if (!EMAIL_RE.test(email)) return fail('Entre une adresse e-mail valide.');
    if (!Number.isInteger(amount) || amount < 0) return fail('Montant invalide.');
    if (amount > 0 && amount < TIP_MIN) return fail(`Montant minimum : ${TIP_MIN} ${cur} (ou 0 pour gratuit).`);
    btn.disabled = true; btn.textContent = amount > 0 ? 'Redirection…' : 'Préparation…';
    try {
      const out = await api('/orders', { method: 'POST', body: JSON.stringify({ resourceId: r.id, name, email, amount }) });
      if (out.checkoutUrl) { window.location.href = out.checkoutUrl; return; }
      // Gratuit : commande déjà PAID → bouton de téléchargement sécurisé tout de suite.
      cta.innerHTML = `
        <div class="res-checkout tip-done">
          <p class="res-checkout-title">🎉 Merci !</p>
          <p class="tip-lead">${out.emailSent ? `Le PDF a aussi été envoyé à ${escapeHtml(email)}.` : 'Utilise le bouton ci-dessous pour récupérer ton PDF.'}</p>
          <a class="btn btn-accent" href="${API}/download/${encodeURIComponent(out.token)}" style="width:100%;">⬇ Télécharger le PDF</a>
          ${commandsHtml(out.commands)}
        </div>`;
      bindCommandCopy(cta, out.commands || []);
    } catch (ex) {
      fail(ex.message); btn.disabled = false; refresh();
    }
  });
}

function playInto(main, v) {
  const e = toEmbedUrl(v.url);
  const sep = e.url.includes('?') ? '&' : '?';
  main.classList.add('playing');
  main.innerHTML = e.iframe
    ? `<iframe src="${escapeHtml(e.url + sep + 'autoplay=1')}" title="${escapeHtml(v.title)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`
    : `<video src="${escapeHtml(e.url)}" controls autoplay playsinline controlsList="nodownload"></video>`;
}

let orderPollTimer = null;
function closeOrderView() {
  clearTimeout(orderPollTimer);
  const m = document.querySelector('#res-modal-box .res-main');
  if (m) m.innerHTML = '';
  document.getElementById('res-modal').classList.add('hidden');
  document.body.style.overflow = '';
  const u = new URL(window.location.href);
  u.searchParams.delete('commande');
  history.replaceState(null, '', u.pathname + u.search + u.hash);
}

async function openOrderView(token) {
  const modal = document.getElementById('res-modal');
  const box = document.getElementById('res-modal-box');
  let tries = 0;
  const shell = (inner) => {
    box.classList.add('order-view');
    box.innerHTML = `<button type="button" class="res-close" id="res-close" aria-label="Fermer">&times;</button>${inner}`;
    document.getElementById('res-close').addEventListener('click', closeOrderView);
  };
  modal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  // l'Échap / le clic sur le fond ferment la vue de commande aussi
  modal.dataset.order = '1';

  async function poll() {
    let o;
    try { o = await api('/orders/by-token/' + encodeURIComponent(token)); }
    catch (e) { shell(`<div class="order-msg"><h3>Commande introuvable</h3><p>${escapeHtml(e.message)}</p><button class="btn btn-ghost" id="order-ok">Fermer</button></div>`); document.getElementById('order-ok').addEventListener('click', closeOrderView); return; }

    if (o.status === 'PENDING') {
      shell(`<div class="order-msg"><div class="order-spinner" aria-hidden="true"></div><h3>Vérification de ton paiement…</h3>
        <p>Si tu as validé le paiement sur ton téléphone, cela prend quelques secondes. Cette page se met à jour toute seule.</p></div>`);
      if (++tries < 40) orderPollTimer = setTimeout(poll, 3000);
      else shell(`<div class="order-msg"><h3>Paiement non confirmé pour l'instant</h3><p>Si tu as été débité, ne t'inquiète pas : recharge cette page dans quelques minutes, ou garde ce lien et contacte-moi.</p><button class="btn btn-accent" id="order-reload">Vérifier à nouveau</button></div>`);
      const rl = document.getElementById('order-reload'); if (rl) rl.addEventListener('click', () => { tries = 0; poll(); });
      return;
    }
    if (o.status === 'FAILED') {
      shell(`<div class="order-msg"><h3>Le paiement n'a pas abouti</h3><p>Aucun montant n'a été débité pour « ${escapeHtml(o.title)} ». Tu peux réessayer depuis la bibliothèque.</p><button class="btn btn-accent" id="order-ok">Retour à la bibliothèque</button></div>`);
      document.getElementById('order-ok').addEventListener('click', () => { closeOrderView(); document.getElementById('boutique').scrollIntoView({ behavior: 'smooth' }); });
      return;
    }
    // PAYÉ
    const res = o.resource || { title: o.title, videos: [], description: '' };
    const videos = res.videos || [];
    shell(`
      <div class="res-gallery">
        <div class="res-main">${res.cover ? `<img src="${escapeHtml(res.cover)}" alt="">` : `<span class="shop-cover-ph">✓</span>`}</div>
      </div>
      <div class="res-info">
        <div class="res-meta"><span class="tag paid">✓ Paiement confirmé</span></div>
        <h3>${escapeHtml(res.title)}</h3>
        <p class="res-desc">Merci ${escapeHtml(o.buyerName || '')} ! Voici ton accès. <strong>Garde ce lien</strong> (il t'a aussi été envoyé par email) pour revenir quand tu veux.</p>
        ${res.details ? `<div class="res-details">${escapeHtml(res.details)}</div>` : ''}
        ${videos.length ? `<div class="res-lessons"><h4>Tes vidéos <span>· ${videos.length}</span></h4><ol>${videos.map((v, i) => `<li><button type="button" class="lesson" data-lesson="${i}"><span class="lesson-idx">▶</span><span class="lesson-title">${escapeHtml(v.title)}</span><span class="lesson-dur">${escapeHtml(v.duration || '')}</span></button></li>`).join('')}</ol></div>` : ''}
        ${commandsHtml(res.commands)}
        ${(res.files || []).length ? `<div class="res-lessons"><h4>Tes fichiers <span>· ${res.files.length}</span></h4><ol>${res.files.map(f => `<li><a class="lesson" href="${API}/orders/by-token/${encodeURIComponent(token)}/files/${f.id}" download><span class="lesson-idx">⬇</span><span class="lesson-title">${escapeHtml(f.name)}</span><span class="lesson-dur">${fmtSize(f.size)}</span></a></li>`).join('')}</ol></div>` : ''}
        <div class="res-cta">
          ${res.deliveryUrl ? `<a class="btn btn-accent" href="${escapeHtml(res.deliveryUrl)}" target="_blank" rel="noopener noreferrer">Télécharger mes fichiers</a>` : ''}
          <button type="button" class="btn btn-ghost" id="order-copy">Copier mon lien d'accès</button>
        </div>
      </div>`);
    bindCommandCopy(box, res.commands || []);
    box.querySelectorAll('[data-lesson]').forEach(btn => btn.addEventListener('click', () => {
      playInto(box.querySelector('.res-main'), videos[parseInt(btn.dataset.lesson, 10)]);
      box.querySelectorAll('[data-lesson]').forEach(b => b.classList.toggle('active', b === btn));
      if (window.innerWidth <= 820) box.querySelector('.res-main').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }));
    document.getElementById('order-copy').addEventListener('click', async () => {
      const url = window.location.origin + '/boutique?commande=' + encodeURIComponent(token);
      try { await navigator.clipboard.writeText(url); toast('Lien copié'); } catch (e) { toast(url); }
    });
  }
  poll();
}

// Retour depuis SasPay (ou lien d'accès ouvert plus tard) : ?commande=<token>
(function handleOrderReturn() {
  const token = new URL(window.location.href).searchParams.get('commande');
  if (token && /^[a-f0-9]{48}$/.test(token)) openOrderView(token);
})();


/* ---------- Admin : clés de paiement ---------- */
const PAY_FIELDS = [
  ['SASPAY_API_KEY', 'Clé secrète SasPay', 'sk_test_… ou sk_live_…', true],
  ['SASPAY_WEBHOOK_SECRET', 'Secret de signature du webhook', 'affiché une seule fois dans le dashboard SasPay', true],
  ['ORIGIN', 'URL du site (retour après paiement)', 'https://ton-site.com (sans slash final)', false],
  ['SASPAY_BASE_URL', 'URL de l\u2019API SasPay (avancé)', 'laisse vide : https://api.saspay.me/api/v1', false],
  ['RESEND_API_KEY', 'Clé Resend (emails d\u2019accès aux acheteurs)', 're_…', true],
  ['CONTACT_FROM_EMAIL', 'Expéditeur des emails', 'Adnel <contact@ton-domaine.com>', false]
];
const SRC_LABEL = { admin: 'enregistrée ici', env: 'variable d\u2019environnement', none: 'non définie' };
async function loadPaymentSettings() {
  const box = document.getElementById('pay-fields');
  try {
    const d = await api('/payment-settings');
    const mode = document.getElementById('pay-mode');
    mode.textContent = d.mode === 'live' ? 'MODE RÉEL' : d.mode === 'test' ? 'MODE TEST' : d.ready ? '' : 'NON CONFIGURÉ';
    mode.className = 'order-badge' + (d.mode === 'live' ? ' paid' : '');
    document.getElementById('pay-webhook').value = d.webhookUrl;
    box.innerHTML = PAY_FIELDS.map(([k, label, ph, secret]) => {
      const f = d.fields[k];
      return `<div class="admin-field"><label for="pay-${k}">${escapeHtml(label)} <small style="opacity:.7">— ${SRC_LABEL[f.source]}${f.set ? ' : ' + escapeHtml(f.preview) : ''}</small></label>
        <div style="display:flex;gap:8px;"><input id="pay-${k}" data-key="${k}" type="${secret ? 'password' : 'text'}" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(f.set ? 'Laisser vide = inchangé' : ph)}">
        ${f.source === 'admin' ? `<button type="button" class="exit-admin" data-clear="${k}">Supprimer</button>` : ''}</div></div>`;
    }).join('');
    box.querySelectorAll('[data-clear]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm('Supprimer cette valeur enregistrée ?')) return;
      try { await api('/payment-settings', { method: 'PUT', body: JSON.stringify({ [b.dataset.clear]: '' }) }); toast('Supprimée'); loadPaymentSettings(); resources = await api('/resources'); renderShop(); }
      catch (e) { toast(e.message); }
    }));
  } catch (e) { box.innerHTML = `<p class="admin-hint">${escapeHtml(e.message)}</p>`; }
}
document.getElementById('pay-copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(document.getElementById('pay-webhook').value); toast('URL copiée'); } catch (e) { toast('Copie impossible'); }
});
document.getElementById('pay-save').addEventListener('click', async () => {
  const err = document.getElementById('pay-error');
  err.classList.add('hidden');
  const body = {};
  document.querySelectorAll('#pay-fields input[data-key]').forEach(i => { if (i.value.trim()) body[i.dataset.key] = i.value.trim(); });
  if (!Object.keys(body).length) { toast('Rien à enregistrer.'); return; }
  const btn = document.getElementById('pay-save'); btn.disabled = true;
  try {
    await api('/payment-settings', { method: 'PUT', body: JSON.stringify(body) });
    toast('Clés enregistrées');
    await loadPaymentSettings();
    resources = await api('/resources'); renderShop(); renderAdminResources();
  } catch (e) { err.textContent = e.message; err.classList.remove('hidden'); }
  finally { btn.disabled = false; }
});

/* ---------- Admin : commandes ---------- */
async function loadVisitors() {
  const box = document.getElementById('admin-visitors-list');
  if (!box) return;
  try {
    const d = await api('/visitors');
    document.getElementById('visitors-count').textContent = d.total;
    box.innerHTML = d.visitors.length ? d.visitors.map(v => `
      <div class="admin-list-item">
        <div class="admin-avatar">${escapeHtml((v.first_name || '?').charAt(0))}</div>
        <div class="info"><strong>${escapeHtml(v.first_name)} ${escapeHtml(v.last_name)}</strong><span>${new Date(v.created_at).toLocaleString('fr-FR')}</span></div>
        <button type="button" class="link-btn danger" data-del-visitor="${v.id}" aria-label="Supprimer">×</button>
      </div>`).join('') : '<p class="empty-state">Personne ne s’est encore inscrit.</p>';
    box.querySelectorAll('[data-del-visitor]').forEach(b => b.addEventListener('click', async () => {
      try { await api('/visitors/' + b.dataset.delVisitor, { method: 'DELETE' }); loadVisitors(); } catch (e) { toast(e.message); }
    }));
  } catch (e) { box.innerHTML = `<p class="empty-state">${escapeHtml(e.message)}</p>`; }
}

async function loadOrders() {
  loadVisitors();
  const list = document.getElementById('admin-orders-list');
  try {
    const rows = await api('/orders');
    // Ventes = commandes payées > 0 ; les téléchargements gratuits (montant 0) sont comptés à part.
    const paid = rows.filter(o => o.status === 'PAID' && o.amount > 0);
    const freeDl = rows.filter(o => o.status === 'PAID' && o.amount === 0).length;
    const total = paid.reduce((t, o) => t + o.amount, 0);
    document.getElementById('orders-summary').innerHTML = `
      <div class="ov-card"><span class="ov-num">${paid.length}</span><span class="ov-label">Ventes &amp; pourboires</span></div>
      <div class="ov-card"><span class="ov-num">${freeDl}</span><span class="ov-label">Téléchargements gratuits</span></div>
      <div class="ov-card"><span class="ov-num">${new Intl.NumberFormat('fr-FR').format(total)}</span><span class="ov-label">Total encaissé (${escapeHtml(paid[0] ? paid[0].currency : 'FCFA')})</span></div>
      <div class="ov-card"><span class="ov-num">${rows.filter(o => o.status === 'PENDING').length}</span><span class="ov-label">En attente</span></div>
      <div class="ov-card"><span class="ov-num">${rows.filter(o => o.status === 'FAILED').length}</span><span class="ov-label">Échouées</span></div>`;
    const label = { PAID: 'Payée', PENDING: 'En attente', FAILED: 'Échouée' };
    list.innerHTML = rows.length ? rows.map(o => `
      <div class="admin-list-item">
        <div class="admin-avatar">${escapeHtml((o.buyer_name || '?').charAt(0))}</div>
        <div class="info"><strong>${escapeHtml(o.resource_title)} — ${o.amount === 0 ? 'Gratuit' : escapeHtml(new Intl.NumberFormat('fr-FR').format(o.amount)) + ' ' + escapeHtml(o.currency)}</strong>
          <span>${[o.buyer_name, o.buyer_email, o.buyer_phone].filter(Boolean).map(escapeHtml).join(' · ')} · ${new Date(o.created_at).toLocaleString('fr-FR')}</span></div>
        <span class="order-badge ${escapeHtml(o.status.toLowerCase())}">${escapeHtml(label[o.status] || o.status)}</span>
      </div>`).join('') : '<p class="empty-state">Aucune commande pour l’instant.</p>';
  } catch (e) { list.innerHTML = `<p class="empty-state">${escapeHtml(e.message)}</p>`; }
}

/* ---------- Admin : bibliothèque ---------- */
function renderResVideos() {
  const box = document.getElementById('res-videos-list');
  if (!box) return;
  box.innerHTML = resVideos.map((v, i) => `
    <div class="lesson-edit" data-i="${i}">
      <span class="lesson-n">${String(i + 1).padStart(2, '0')}</span>
      <div class="lesson-fields">
        <input data-f="title" value="${escapeHtml(v.title)}" placeholder="Titre de la leçon" maxlength="200" aria-label="Titre de la leçon ${i + 1}">
        <input data-f="url" value="${escapeHtml(v.url)}" placeholder="https://youtu.be/…" aria-label="Lien de la vidéo ${i + 1}">
        <div class="lesson-line">
          <input data-f="duration" value="${escapeHtml(v.duration)}" placeholder="Durée (ex: 12:30)" maxlength="20" aria-label="Durée">
          <label class="lesson-preview"><input type="checkbox" data-f="preview" ${v.preview ? 'checked' : ''}> Aperçu gratuit</label>
        </div>
      </div>
      <div class="lesson-tools">
        <button type="button" class="link-btn" data-move="-1" aria-label="Monter" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button type="button" class="link-btn" data-move="1" aria-label="Descendre" ${i === resVideos.length - 1 ? 'disabled' : ''}>↓</button>
        <button type="button" class="link-btn danger" data-rm aria-label="Retirer">×</button>
      </div>
    </div>`).join('');
  box.querySelectorAll('.lesson-edit').forEach(row => {
    const i = parseInt(row.dataset.i, 10);
    row.querySelectorAll('[data-f]').forEach(inp => inp.addEventListener('input', () => {
      resVideos[i][inp.dataset.f] = inp.type === 'checkbox' ? inp.checked : inp.value;
    }));
    row.querySelectorAll('[data-move]').forEach(b => b.addEventListener('click', () => {
      const j = i + parseInt(b.dataset.move, 10);
      if (j < 0 || j >= resVideos.length) return;
      [resVideos[i], resVideos[j]] = [resVideos[j], resVideos[i]];
      renderResVideos();
    }));
    row.querySelector('[data-rm]').addEventListener('click', () => { resVideos.splice(i, 1); renderResVideos(); });
  });
}
document.getElementById('res-add-video').addEventListener('click', () => {
  if (resVideos.length >= 40) { toast('Maximum 40 vidéos.'); return; }
  resVideos.push({ title: '', url: '', duration: '', preview: resVideos.length === 0 });
  renderResVideos();
  const last = document.querySelectorAll('#res-videos-list .lesson-edit input[data-f="title"]');
  if (last.length) last[last.length - 1].focus();
});

let resImages = [];
let resVideos = [];
let resCommands = [];
function renderResCommands() {
  const box = document.getElementById('res-commands-list');
  if (!box) return;
  box.innerHTML = resCommands.map((c, i) => `
    <div class="lesson-edit cmd-edit" data-i="${i}">
      <input type="text" data-f="label" placeholder="Titre (ex : Installer les dépendances)" maxlength="150" value="${escapeHtml(c.label)}">
      <textarea data-f="command" rows="3" placeholder="La commande à copier" maxlength="4000" spellcheck="false">${escapeHtml(c.command)}</textarea>
      <input type="text" data-f="note" placeholder="Note (optionnel)" maxlength="500" value="${escapeHtml(c.note)}">
      <button type="button" class="link-btn" data-rm>Supprimer</button>
    </div>`).join('');
  box.querySelectorAll('.cmd-edit').forEach(row => {
    const i = parseInt(row.dataset.i, 10);
    row.querySelectorAll('[data-f]').forEach(inp => inp.addEventListener('input', () => { resCommands[i][inp.dataset.f] = inp.value; }));
    row.querySelector('[data-rm]').addEventListener('click', () => { resCommands.splice(i, 1); renderResCommands(); });
  });
}
document.getElementById('res-add-command').addEventListener('click', () => {
  if (resCommands.length >= 50) { toast('Maximum 50 commandes.'); return; }
  resCommands.push({ label: '', command: '', note: '' });
  renderResCommands();
  const last = document.querySelectorAll('#res-commands-list .cmd-edit textarea');
  if (last.length) last[last.length - 1].focus();
});

let editingResourceId = null;
const resEl = (id) => document.getElementById(id);

function renderResGallery() {
  const grid = resEl('res-gallery-grid');
  grid.innerHTML = resImages.map((src, i) => `
    <div class="thumb-wrap"><img src="${src}" alt="Image ${i + 1}"><button type="button" class="thumb-remove" data-res-remove="${i}" aria-label="Retirer">&times;</button></div>`).join('')
    + (resImages.length < 5 ? '<button type="button" class="thumb-add" id="res-add-photo-btn">+ Ajouter<br>une image</button>' : '');
  grid.querySelectorAll('[data-res-remove]').forEach(b => b.addEventListener('click', () => { resImages.splice(parseInt(b.dataset.resRemove, 10), 1); renderResGallery(); }));
  const add = resEl('res-add-photo-btn');
  if (add) add.addEventListener('click', () => resEl('res-image-input').click());
}
resEl('res-image-input').addEventListener('change', async (e) => {
  const files = Array.from(e.target.files || []).slice(0, 5 - resImages.length);
  for (const f of files) {
    try { resImages.push(await compressImage(f, 1400, 0.82)); } catch (err) { toast('Image illisible : ' + f.name); }
  }
  e.target.value = '';
  renderResGallery();
});


/* ---------- Admin : fichiers vendus ---------- */
const fmtSize = (n) => n > 1048576 ? (n / 1048576).toFixed(1) + ' Mo' : Math.max(1, Math.round(n / 1024)) + ' Ko';
async function renderResFiles() {
  const box = document.getElementById('res-files-list');
  const add = document.getElementById('res-add-file');
  document.getElementById('res-files-hint').classList.toggle('hidden', !!editingResourceId);
  add.classList.toggle('hidden', !editingResourceId);
  if (!editingResourceId) { box.innerHTML = ''; return; }
  try {
    const files = await api('/resources/' + editingResourceId + '/files');
    box.innerHTML = files.map(f => `<div class="lesson-edit" style="display:flex;gap:10px;align-items:center;justify-content:space-between;">
      <span>📄 ${escapeHtml(f.name)} <small>· ${fmtSize(f.size)}</small></span>
      <button type="button" class="link-btn danger" data-file-del="${f.id}">Retirer</button></div>`).join('');
    box.querySelectorAll('[data-file-del]').forEach(b => b.addEventListener('click', async () => {
      if (!confirm('Retirer ce fichier ?')) return;
      try { await api('/resources/' + editingResourceId + '/files/' + b.dataset.fileDel, { method: 'DELETE' }); renderResFiles(); }
      catch (e) { toast(e.message); }
    }));
  } catch (e) { box.innerHTML = `<p class="admin-hint">${escapeHtml(e.message)}</p>`; }
}
document.getElementById('res-add-file').addEventListener('click', () => document.getElementById('res-file-input').click());
// Un envoi (une requête ou un morceau) vers Cloudinary, avec progression. Renvoie le JSON de la réponse.
function cloudinaryRequest(url, form, headers, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    for (const [k, v] of Object.entries(headers || {})) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (ev) => { if (ev.lengthComputable) onProgress(ev.loaded); };
    xhr.onload = () => {
      let data = null; try { data = JSON.parse(xhr.responseText); } catch (e) { /* pas du JSON */ }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(data);
      const err = new Error((data && data.error && data.error.message) || `Cloudinary a répondu ${xhr.status}.`);
      err.status = xhr.status; reject(err); // 4xx = refus définitif (taille, signature…) : pas de nouvel essai
    };
    const netFail = (msg) => () => { const err = new Error(msg); err.network = true; reject(err); }; // réessayable
    xhr.onerror = netFail('Connexion interrompue pendant l’envoi.');
    xhr.timeout = 10 * 60 * 1000; // un morceau bloqué plus de 10 min est abandonné puis réessayé
    xhr.ontimeout = netFail('L’envoi est trop lent ou bloqué.');
    xhr.send(form);
  });
}

// Envoi DIRECT navigateur → Cloudinary, sans limite de taille côté site. Au-delà de 20 Mo, le fichier est
// découpé en morceaux (chacun réessayé jusqu'à 3 fois). Lève une erreur avec status 501 si Cloudinary
// n'est pas configuré côté serveur : l'appelant bascule alors sur l'ancien envoi (40 Mo max).
const UPLOAD_CHUNK = 20 * 1024 * 1024;
async function uploadResourceFileDirect(f, resourceId, onPercent) {
  const s = await api('/resources/' + resourceId + '/files/sign', { method: 'POST', body: JSON.stringify({ name: f.name, size: f.size }) });
  const uploadId = Date.now().toString(36) + Math.random().toString(36).slice(2);
  for (let start = 0; start < f.size || start === 0; start += UPLOAD_CHUNK) {
    const end = Math.min(start + UPLOAD_CHUNK, f.size);
    const chunked = f.size > UPLOAD_CHUNK;
    for (let attempt = 1; ; attempt++) {
      const form = new FormData();
      form.append('api_key', s.apiKey); form.append('timestamp', s.timestamp); form.append('signature', s.signature);
      form.append('type', s.type); form.append('public_id', s.publicId);
      form.append('file', f.slice(start, end), f.name);
      const headers = chunked ? { 'X-Unique-Upload-Id': uploadId, 'Content-Range': `bytes ${start}-${end - 1}/${f.size}` } : {};
      try {
        await cloudinaryRequest(s.uploadUrl, form, headers, (loaded) => onPercent(Math.min(99, Math.floor(((start + loaded) / f.size) * 100))));
        break;
      } catch (err) { if (!err.network || attempt >= 3) throw err; }
    }
    if (f.size === 0) break;
  }
  onPercent(100);
  return api('/resources/' + resourceId + '/files/register', { method: 'POST', body: JSON.stringify({ publicId: s.publicId, name: f.name }) });
}

document.getElementById('res-file-input').addEventListener('change', async (e) => {
  const btn = document.getElementById('res-add-file');
  const id = editingResourceId;
  for (const f of Array.from(e.target.files)) {
    btn.disabled = true; btn.textContent = 'Envoi de ' + f.name + '…';
    try {
      try {
        await uploadResourceFileDirect(f, id, (p) => { btn.textContent = `Envoi de ${f.name}… ${p} %`; });
      } catch (err) {
        if (err.status !== 501) throw err;
        // Cloudinary non configuré : ancien mode, le fichier passe par le serveur et reste limité à 40 Mo.
        if (f.size > 40 * 1024 * 1024) throw new Error(f.name + ' dépasse 40 Mo (configure Cloudinary pour lever cette limite).');
        await api('/resources/' + id + '/files?name=' + encodeURIComponent(f.name), { method: 'POST', body: f, headers: { 'Content-Type': 'application/octet-stream' } });
      }
      toast(f.name + ' ajouté');
    } catch (err) { toast(err.message); }
  }
  e.target.value = ''; btn.disabled = false; btn.textContent = '+ Ajouter un fichier';
  renderResFiles();
});

function resetResourceForm() {
  editingResourceId = null;
  resImages = [];
  resVideos = [];
  renderResVideos();
  resCommands = [];
  renderResCommands();
  ['res-title', 'res-category', 'res-desc', 'res-details', 'res-price', 'res-buy', 'res-tags', 'res-delivery'].forEach(id => { resEl(id).value = ''; });
  resEl('res-currency').value = 'FCFA';
  resEl('res-pricing').value = 'FIXED';
  syncPricingUi();
  resEl('res-featured').checked = false;
  resEl('res-form-heading').textContent = 'Ajouter une ressource';
  resEl('res-save').textContent = 'Ajouter la ressource';
  resEl('res-cancel').classList.add('hidden');
  renderResGallery();
  renderResFiles();
}
resEl('res-cancel').addEventListener('click', resetResourceForm);

// Mode « gratuit + pourboire » : le prix de base est forcé à 0 (le visiteur choisit son montant).
function syncPricingUi() {
  const tip = resEl('res-pricing').value === 'FREE_WITH_TIP';
  const price = resEl('res-price');
  if (tip) price.value = '0';
  price.disabled = tip;
}
resEl('res-pricing').addEventListener('change', syncPricingUi);

resEl('res-save').addEventListener('click', async () => {
  const payload = {
    title: resEl('res-title').value.trim(),
    category: resEl('res-category').value.trim(),
    description: resEl('res-desc').value.trim(),
    details: resEl('res-details').value.trim(),
    price: resEl('res-price').value.trim() === '' ? null : Number(resEl('res-price').value),
    pricingType: resEl('res-pricing').value,
    currency: resEl('res-currency').value.trim() || 'FCFA',
    buyUrl: resEl('res-buy').value.trim(),
    deliveryUrl: resEl('res-delivery').value.trim(),
    tags: resEl('res-tags').value.trim(),
    featured: resEl('res-featured').checked,
    images: resImages,
    commands: resCommands.filter(c => c.command.trim()),
    videos: resVideos.filter(v => v.title.trim() || v.url.trim())
  };
  if (!payload.title || !payload.description) { toast('Titre et description requis.'); return; }
  const btn = resEl('res-save');
  btn.disabled = true;
  let justCreated = null;
  try {
    if (editingResourceId) {
      const updated = await api('/resources/' + editingResourceId, { method: 'PUT', body: JSON.stringify(payload) });
      resources = resources.map(r => r.id === updated.id ? updated : r);
      toast('Ressource modifiée');
    } else {
      const created = await api('/resources', { method: 'POST', body: JSON.stringify(payload) });
      resources.unshift(created);
      toast('Ressource ajoutée — tu peux maintenant y ajouter des fichiers');
      justCreated = created;
    }
    resources.sort((x, y) => (y.featured - x.featured) || (new Date(y.createdAt) - new Date(x.createdAt)));
    resetResourceForm();
    renderShop();
    renderAdminResources();
    if (justCreated) { const b = document.querySelector('[data-res-edit="' + justCreated.id + '"]'); if (b) b.click(); }
  } catch (e) { toast(e.message); }
  finally { btn.disabled = false; }
});

function renderAdminResources() {
  const list = resEl('admin-resources-list');
  if (!list) return;
  if (!resources.length) { list.innerHTML = '<p class="empty-state">Aucune ressource pour l’instant.</p>'; return; }
  list.innerHTML = resources.map(r => `
    <div class="admin-list-item">
      ${r.images && r.images[0] ? `<img class="admin-thumb" src="${r.images[0]}" alt="">` : `<div class="admin-thumb ph">${escapeHtml((r.title || '?').charAt(0))}</div>`}
      <div class="info"><strong>${escapeHtml(r.title)}${r.featured ? ' ★' : ''}</strong><span>${escapeHtml(r.category || 'Sans catégorie')} · ${escapeHtml(formatPrice(r) || 'Présentation')}</span></div>
      <div class="admin-actions-inline">
        <button class="link-btn" data-res-edit="${r.id}">Modifier</button>
        <button class="link-btn danger" data-res-del="${r.id}">Supprimer</button>
      </div>
    </div>`).join('');
  list.querySelectorAll('[data-res-edit]').forEach(b => b.addEventListener('click', () => {
    const r = resources.find(x => x.id === parseInt(b.dataset.resEdit, 10));
    if (!r) return;
    if ((r.videos || []).some(v => v.locked)) { toast('Données incomplètes : recharge la page puis réessaie.'); return; }
    editingResourceId = r.id;
    resImages = (r.images || []).slice();
    resCommands = (r.commands || []).map(c => ({ label: c.label || '', command: c.command || '', note: c.note || '' }));
    renderResCommands();
    resVideos = (r.videos || []).filter(v => !v.locked).map(v => ({ title: v.title || '', url: v.url || '', duration: v.duration || '', preview: !!v.preview }));
    renderResVideos();
    resEl('res-title').value = r.title; resEl('res-category').value = r.category;
    resEl('res-desc').value = r.description; resEl('res-details').value = r.details;
    resEl('res-price').value = r.price === null ? '' : r.price; resEl('res-currency').value = r.currency;
    resEl('res-pricing').value = r.pricingType || 'FIXED'; syncPricingUi();
    resEl('res-buy').value = r.buyUrl; resEl('res-delivery').value = r.deliveryUrl || ''; resEl('res-tags').value = r.tags; resEl('res-featured').checked = !!r.featured;
    resEl('res-form-heading').textContent = 'Modifier la ressource';
    resEl('res-save').textContent = 'Enregistrer les modifications';
    resEl('res-cancel').classList.remove('hidden');
    renderResGallery();
    renderResFiles();
    resEl('res-form-heading').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  list.querySelectorAll('[data-res-del]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('Supprimer cette ressource ?')) return;
    try {
      await api('/resources/' + b.dataset.resDel, { method: 'DELETE' });
      resources = resources.filter(r => r.id !== parseInt(b.dataset.resDel, 10));
      renderShop(); renderAdminResources(); toast('Ressource supprimée');
    } catch (e) { toast(e.message); }
  }));
}

async function init() {
  try {
    const [settingsData, projectsData, reviewsData, futureData, resourcesData, skillsData, shopData, dealsData] = await Promise.all([
      api('/settings'),
      api('/projects'),
      api('/reviews'),
      api('/future-projects'),
      api('/resources').catch(() => []),
      api('/skills').catch(() => []),
      api('/shop-access').catch(() => null),
      api('/deals').catch(() => [])
    ]);
    skills = skillsData || [];
    deals = dealsData || [];
    shopState = shopData;
    siteContent = settingsData || {};
    projects = projectsData || [];
    reviews = reviewsData || [];
    futureProjects = futureData || [];
    resources = resourcesData || [];
  } catch (e) {
    console.error(e);
    toast("Impossible de charger les données du serveur.");
  }
  renderSiteContent();
  renderFilterTabs();
  renderProjects();
  renderReviews();
  renderFutureProjects();
  renderShop();
  renderSkills();
  renderAdminSkills();
  renderDeals();
  renderAdminDeals();
  renderAdminResources();
  renderResGallery();
  renderResVideos();
  renderHeroStats();
  observeReveals();
  hidePreloader();
  try {
    await api('/auth/me');
    window.__adminLoggedOut = false;
    document.getElementById('admin-panel').classList.remove('hidden');
  } catch (e) { /* pas connecté, normal pour un visiteur */ }
}
init();
window.addEventListener('load', () => setTimeout(hidePreloader, 400));
setTimeout(hidePreloader, 5000);

/* ---------- Reviews form ---------- */
let selectedRating = 0;
document.querySelectorAll('.star-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    selectedRating = parseInt(btn.dataset.val);
    document.querySelectorAll('.star-btn').forEach(b => b.classList.toggle('active', parseInt(b.dataset.val) <= selectedRating));
  });
});
document.querySelectorAll('.star-btn').forEach(btn => {
  btn.addEventListener('mouseenter', () => {
    const v = parseInt(btn.dataset.val);
    document.querySelectorAll('.star-btn').forEach(b => b.classList.toggle('hover', parseInt(b.dataset.val) <= v));
  });
  btn.addEventListener('mouseleave', () => document.querySelectorAll('.star-btn').forEach(b => b.classList.remove('hover')));
});
document.getElementById('rv-submit').addEventListener('click', async () => {
  const name = document.getElementById('rv-name').value.trim();
  const message = document.getElementById('rv-message').value.trim();
  if (!name || !message) { toast('Merci de renseigner votre nom et votre avis.'); return; }
  if (!selectedRating) { toast('Choisis une note en cliquant sur les étoiles.'); return; }
  try {
    const review = await api('/reviews', { method: 'POST', body: JSON.stringify({ name, message, rating: selectedRating }) });
    reviews.unshift(review);
    renderReviews();
    document.getElementById('rv-name').value = '';
    document.getElementById('rv-message').value = '';
    selectedRating = 0;
    document.querySelectorAll('.star-btn').forEach(b => b.classList.remove('active'));
    toast('Merci, votre avis a été publié !');
  } catch (e) { toast(e.message); }
});

/* ---------- Contact form ---------- */
document.getElementById('cf-submit').addEventListener('click', async () => {
  const name = document.getElementById('cf-name').value.trim();
  const email = document.getElementById('cf-email').value.trim();
  const whatsapp = document.getElementById('cf-whatsapp').value.trim();
  const projectType = document.getElementById('cf-type').value;
  const budget = document.getElementById('cf-budget').value.trim();
  const description = document.getElementById('cf-desc').value.trim();

  if (!name || !email || !description) {
    toast('Merci de renseigner ton nom, ton email et une description.');
    return;
  }

  const btn = document.getElementById('cf-submit');
  const originalText = btn.textContent;
  btn.textContent = 'Envoi en cours…';
  btn.disabled = true;

  function openMailtoFallback() {
    const body = `Nom: ${name}\nEmail: ${email}\nWhatsApp: ${whatsapp}\nType de projet: ${projectType}\nBudget: ${budget}\n\n${description}`;
    window.location.href = `mailto:${siteContent.email || ''}?subject=${encodeURIComponent('Nouvelle demande de projet')}&body=${encodeURIComponent(body)}`;
  }

  try {
    await api('/contact', {
      method: 'POST',
      body: JSON.stringify({ name, email, whatsapp, projectType, budget, description })
    });
    toast('Message envoyé ! Je te réponds rapidement.');
    ['cf-name', 'cf-email', 'cf-whatsapp', 'cf-budget', 'cf-desc'].forEach(id => document.getElementById(id).value = '');
  } catch (e) {
    // Avant : toute erreur (email invalide, trop de messages…) ouvrait le client
    // mail. On ne bascule dessus que si l'envoi serveur est indisponible.
    if (e.data && e.data.fallbackToMailto) {
      toast("L'envoi a échoué, ouverture de ton client mail à la place…");
      openMailtoFallback();
    } else {
      toast(e.message);
    }
  } finally {
    btn.textContent = originalText;
    btn.disabled = false;
  }
});

/* ---------- Admin login ---------- */
function openLogin() {
  document.getElementById('login-overlay').classList.remove('hidden');
  checkPasskeyAvailable().then(avail => {
    document.getElementById('passkey-login-btn').classList.toggle('hidden', !avail);
  });
}
function closeLogin() {
  document.getElementById('login-overlay').classList.add('hidden');
  document.getElementById('login-pass').value = '';
  document.getElementById('login-error').style.display = 'none';
}
document.getElementById('login-cancel').addEventListener('click', closeLogin);
document.getElementById('login-submit').addEventListener('click', tryLogin);
document.addEventListener('keydown', e => {
  if (e.ctrlKey && e.altKey && (e.key === 'a' || e.key === 'A')) { e.preventDefault(); openLogin(); }
});

/* Déclencheur via URL secrète (ADMIN_ACCESS_PATH côté serveur) : si le
   serveur a déposé le cookie éphémère "open_admin", on ouvre la connexion
   puis on supprime immédiatement le cookie pour qu'un rechargement de page
   ne rouvre pas la fenêtre sans repasser par l'URL secrète. */
(() => {
  const match = document.cookie.match(/(?:^|; )open_admin=1(?:;|$)/);
  if (match) {
    document.cookie = 'open_admin=; Max-Age=0; SameSite=Strict; path=/';
    openLogin();
  }
})();

/* Déclencheur mobile : Ctrl+Alt+A est injoignable au doigt sur un téléphone
   (pas de clavier physique), donc on ajoute un déclencheur tactile équivalent :
   7 taps rapides (moins de 2s au total) sur la mention de copyright en pied de page. */
(() => {
  const copyrightEl = document.querySelector('.copyright');
  if (!copyrightEl) return;
  let tapCount = 0;
  let resetTimer = null;
  copyrightEl.addEventListener('click', () => {
    tapCount++;
    clearTimeout(resetTimer);
    resetTimer = setTimeout(() => { tapCount = 0; }, 2000);
    if (tapCount >= 7) {
      tapCount = 0;
      clearTimeout(resetTimer);
      openLogin();
    }
  });
})();
document.getElementById('login-pass').addEventListener('keydown', e => { if (e.key === 'Enter') tryLogin(); });

async function tryLogin() {
  const password = document.getElementById('login-pass').value;
  try {
    await api('/auth/login', { method: 'POST', body: JSON.stringify({ password }) });
    closeLogin();
    window.__adminLoggedOut = false;
    document.getElementById('admin-panel').classList.remove('hidden');
    toast("Connecté en tant qu'administrateur.");
  } catch (e) {
    document.getElementById('login-error').textContent = e.message;
    document.getElementById('login-error').style.display = 'block';
  }
}
document.getElementById('exit-admin').addEventListener('click', async () => {
  try { await api('/auth/logout', { method: 'POST' }); } catch (e) { /* ignore */ }
  window.__adminLoggedOut = true;
  refreshDeals(); // les bons plans non publiés disparaissent
  refreshShop(); // bibliothèque fermée : les produits disparaissent dès la déconnexion
  document.getElementById('admin-panel').classList.add('hidden');
  document.getElementById('admin-return').classList.add('hidden');
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

/* ---------- Admin : navigation du tableau de bord ---------- */
const ADMIN_TABS = {
  'apercu': ['Aperçu', 'Résumé de ton portfolio.'],
  'parametres': ['Profil', 'Photo, identité, contact et réseaux sociaux.'],
  'projets-admin': ['Projets', 'Ajoute et modifie tes réalisations.'],
  'competences-admin': ['Compétences', 'Tes compétences et leurs vidéos de démo.'],
  'boutique-admin': ['Bibliothèque', 'Skins, templates, formations et compétences à vendre ou présenter.'],
  'acces-boutique': ['Accès bibliothèque', 'Ouvre ou ferme la bibliothèque, et gère le code d’accès.'],
  'commandes-admin': ['Commandes', 'Les achats réglés via SasPay.'],
  'paiement-admin': ['Paiement', 'Clés et réglages de ton agrégateur de paiement.'],
  'future-admin': ['Projets à venir', 'Aperçus, likes et sondages pour tes visiteurs.'],
  'deals-admin': ['Bons plans', 'Formations et offres : infos, lien, prix ou gratuit, vidéos explicatives.'],
  'avis-admin': ['Avis', 'Modère les avis laissés sur le site.'],
  'stats': ['Statistiques', 'Qui visite ton portfolio, et d’où ils viennent.'],
  'securite': ['Sécurité', 'Mot de passe et connexion par Face ID / empreinte.']
};
let adminStats = null;
function setAdminTab(name) {
  if (!ADMIN_TABS[name]) return;
  document.querySelectorAll('.admin-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('.admin-section').forEach(s => s.classList.toggle('active', s.id === 'tab-' + name));
  document.getElementById('admin-title').textContent = ADMIN_TABS[name][0];
  document.getElementById('admin-subtitle').textContent = ADMIN_TABS[name][1];
  const content = document.querySelector('.admin-content');
  if (content) content.scrollTop = 0;
  if (name === 'stats') loadStats();
  if (name === 'securite') loadPasskeys();
  if (name === 'apercu') loadOverviewStats();
  if (name === 'commandes-admin') loadOrders();
  if (name === 'paiement-admin') loadPaymentSettings();
  if (name === 'acces-boutique') loadShopAdmin();
}
document.querySelectorAll('.admin-tab').forEach(tab => tab.addEventListener('click', () => setAdminTab(tab.dataset.tab)));
document.addEventListener('click', e => {
  const g = e.target.closest && e.target.closest('[data-goto]');
  if (g) setAdminTab(g.dataset.goto);
});

function renderAdminOverview() {
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set('ov-projects', projects.length);
  set('ov-future', futureProjects.length);
  set('ov-reviews', reviews.length);
  set('ov-views', adminStats ? adminStats.viewsToday : '–');
  const h = new Date().getHours();
  set('ov-greeting', (h < 18 ? 'Bonjour' : 'Bonsoir') + (siteContent.name ? ', ' + siteContent.name.split(' ').slice(-1)[0].charAt(0) + siteContent.name.split(' ').slice(-1)[0].slice(1).toLowerCase() : '') + ' 👋');
  const list = document.getElementById('ov-reviews-list');
  if (!list) return;
  list.innerHTML = reviews.length
    ? reviews.slice(0, 3).map(r => `
      <div class="admin-list-item">
        <div class="admin-avatar">${escapeHtml((r.name || '?').trim().charAt(0))}</div>
        <div class="info"><strong>${escapeHtml(r.name)} — ${starString(r.rating)}</strong><span>${escapeHtml(r.message)}</span></div>
      </div>`).join('')
    : '<p class="empty-state">Aucun avis pour l\'instant.</p>';
}
async function loadOverviewStats() {
  try { adminStats = await api('/stats'); } catch (e) { adminStats = null; }
  renderAdminOverview();
}

// Le panneau est une fenêtre plein écran : on bloque le défilement du site derrière,
// et un bouton flottant permet d'y revenir après "Voir le site".
(function adminPanelState() {
  const panel = document.getElementById('admin-panel');
  const back = document.getElementById('admin-return');
  let wasAuthed = false;
  new MutationObserver(() => {
    const open = !panel.classList.contains('hidden');
    if (open) {
      wasAuthed = true; setAdminTab('apercu');
      // L'admin connecté reçoit les liens des leçons verrouillées : on recharge la bibliothèque.
      refreshShop().then(renderAdminResources);
      refreshDeals(); // l'admin voit aussi les bons plans non publiés
    }
    document.body.style.overflow = open ? 'hidden' : (mobileMenu.classList.contains('open') ? 'hidden' : '');
    back.classList.toggle('hidden', open || !wasAuthed || window.__adminLoggedOut === true);
  }).observe(panel, { attributes: true, attributeFilter: ['class'] });
  const hide = () => panel.classList.add('hidden');
  document.getElementById('admin-view-site').addEventListener('click', hide);
  document.getElementById('admin-view-site-top').addEventListener('click', hide);
  back.addEventListener('click', () => panel.classList.remove('hidden'));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.classList.contains('hidden') && document.getElementById('lightbox').classList.contains('hidden')) { /* Échap ne ferme pas l'admin : évite de perdre un formulaire */ } });
})();

function barRow(label, count, max) {
  const pct = max > 0 ? Math.max(4, Math.round((count / max) * 100)) : 0;
  return `
    <div class="bar-row">
      <span class="bar-label" title="${escapeHtml(label)}">${escapeHtml(label)}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${pct}%;"></div></div>
      <span class="bar-count">${count}</span>
    </div>
  `;
}

async function loadStats() {
  ['stats-daily', 'stats-pages', 'stats-referrers', 'stats-devices'].forEach(id => {
    document.getElementById(id).innerHTML = '<p class="loading-inline">Chargement…</p>';
  });
  try {
    const data = await api('/stats');

    const overview = document.getElementById('stats-overview');
    overview.innerHTML = `
      <div class="stat-box"><span class="num">${data.totalViews}</span><span class="label">Vues totales</span></div>
      <div class="stat-box"><span class="num">${data.uniqueVisitors}</span><span class="label">Visiteurs uniques</span></div>
      <div class="stat-box"><span class="num">${data.viewsToday}</span><span class="label">Vues aujourd'hui</span></div>
    `;

    const dailyEl = document.getElementById('stats-daily');
    if (!data.daily.length) {
      dailyEl.innerHTML = '<p class="empty-state">Pas encore de données sur les 7 derniers jours.</p>';
    } else {
      const maxDaily = Math.max(...data.daily.map(d => d.count));
      dailyEl.innerHTML = data.daily.map(d => {
        const label = new Date(d.day).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
        return barRow(label, d.count, maxDaily);
      }).join('');
    }

    const pagesEl = document.getElementById('stats-pages');
    if (!data.topPages.length) {
      pagesEl.innerHTML = '<p class="empty-state">Aucune visite enregistrée pour le moment.</p>';
    } else {
      const maxPages = Math.max(...data.topPages.map(p => p.count));
      pagesEl.innerHTML = data.topPages.map(p => barRow(p.path || '/', p.count, maxPages)).join('');
    }

    const refEl = document.getElementById('stats-referrers');
    if (!data.topReferrers.length) {
      refEl.innerHTML = '<p class="empty-state">Pas encore de source de trafic identifiée (accès directs uniquement).</p>';
    } else {
      const maxRef = Math.max(...data.topReferrers.map(r => r.count));
      refEl.innerHTML = data.topReferrers.map(r => {
        let label = r.referrer;
        try { label = new URL(r.referrer).hostname; } catch (e) { /* garder tel quel si pas une URL valide */ }
        return barRow(label, r.count, maxRef);
      }).join('');
    }

    const devEl = document.getElementById('stats-devices');
    if (!data.devices.length) {
      devEl.innerHTML = '<p class="empty-state">Aucune donnée pour le moment.</p>';
    } else {
      const maxDev = Math.max(...data.devices.map(d => d.count));
      devEl.innerHTML = data.devices.map(d => barRow(d.device, d.count, maxDev)).join('');
    }
  } catch (e) {
    toast(e.message);
  }
}

/* ---------- Settings (Paramètres) ---------- */
// Photos secondaires en cours d'édition (null = reprend la photo principale).
let pendingPhotos = { photoAbout: null, photoCta: null };
function renderPhotoSlots() {
  const main = uploadedPhoto || siteContent.photo || '';
  [['photoAbout', 'about'], ['photoCta', 'cta']].forEach(([key, slug]) => {
    const own = pendingPhotos[key];
    const prev = document.getElementById(`pf-photo-${slug}-preview`);
    if (own || main) prev.src = own || main; else prev.removeAttribute('src');
    prev.classList.toggle('is-fallback', !own);
    document.getElementById(`pf-photo-${slug}-state`).textContent = own ? 'Photo dédiée' : 'Utilise la photo principale';
    document.getElementById(`pf-photo-${slug}-clear`).classList.toggle('hidden', !own);
  });
}
[['photoAbout', 'about'], ['photoCta', 'cta']].forEach(([key, slug]) => {
  document.getElementById(`pf-photo-${slug}-input`).addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      toast('Optimisation de la photo…');
      pendingPhotos[key] = await compressImage(file, 1000, 0.85);
      renderPhotoSlots();
    } catch (err) { toast(err.message); }
  });
  document.getElementById(`pf-photo-${slug}-clear`).addEventListener('click', () => { pendingPhotos[key] = null; renderPhotoSlots(); });
});
document.getElementById('pf-photo-input').addEventListener('change', async e => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    toast('Optimisation de la photo…');
    uploadedPhoto = await compressImage(file, 1000, 0.85);
    document.getElementById('avatar-preview').src = uploadedPhoto;
    renderPhotoSlots();
  } catch (err) {
    toast(err.message);
  }
});
document.getElementById('save-settings').addEventListener('click', async () => {
  const updated = {
    ...siteContent,
    name: document.getElementById('pf-name').value.trim() || siteContent.name,
    role: document.getElementById('pf-role').value.trim(),
    bio: document.getElementById('pf-bio').value.trim(),
    aboutTitle: document.getElementById('pf-about-title').value.trim(),
    about: document.getElementById('pf-about').value.trim(),
    badges: document.getElementById('pf-badges').value.trim(),
    email: document.getElementById('pf-email').value.trim(),
    whatsapp: document.getElementById('pf-whatsapp').value.trim().replace(/[^0-9]/g, ''),
    location: document.getElementById('pf-location').value.trim(),
    github: document.getElementById('pf-github').value.trim(),
    linkedin: document.getElementById('pf-linkedin').value.trim(),
    youtube: document.getElementById('pf-youtube').value.trim(),
    instagram: document.getElementById('pf-instagram').value.trim(),
    tiktok: document.getElementById('pf-tiktok').value.trim(),
    photo: uploadedPhoto || siteContent.photo || null,
    photoAbout: pendingPhotos.photoAbout,
    photoCta: pendingPhotos.photoCta
  };
  try {
    const data = await api('/settings', { method: 'PUT', body: JSON.stringify(updated) });
    siteContent = data.data;
    renderSiteContent();
    toast('Vos données ont été enregistrées.');
  } catch (e) { toast(e.message); }
});

/* ---------- Projects (add / edit / cancel) ---------- */
const MAX_PROJECT_IMAGES = 8;

function renderGalleryGrid() {
  const grid = document.getElementById('project-gallery-grid');
  const thumbs = projectImages.map((src, i) => `
    <div class="thumb-wrap">
      <img src="${src}" alt="Photo ${i + 1}">
      <button type="button" class="thumb-remove" data-remove-img="${i}" title="Retirer cette photo">&times;</button>
    </div>
  `).join('');
  const addBtn = projectImages.length < MAX_PROJECT_IMAGES
    ? `<button type="button" class="thumb-add" id="project-add-photo-btn">+ Ajouter<br>une photo</button>`
    : '';
  grid.innerHTML = thumbs + addBtn;

  const addBtnEl = document.getElementById('project-add-photo-btn');
  if (addBtnEl) addBtnEl.addEventListener('click', () => document.getElementById('np-image-input').click());
  grid.querySelectorAll('[data-remove-img]').forEach(btn => {
    btn.addEventListener('click', () => {
      projectImages.splice(parseInt(btn.dataset.removeImg, 10), 1);
      renderGalleryGrid();
    });
  });
}
renderGalleryGrid();

document.getElementById('np-image-input').addEventListener('change', async e => {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;
  const room = MAX_PROJECT_IMAGES - projectImages.length;
  if (room <= 0) {
    toast(`Maximum ${MAX_PROJECT_IMAGES} photos par projet.`);
    e.target.value = '';
    return;
  }
  const toProcess = files.slice(0, room);
  if (files.length > room) toast(`Seules les ${room} premières photos ont été ajoutées (maximum ${MAX_PROJECT_IMAGES}).`);
  toast('Optimisation des photos…');
  for (const file of toProcess) {
    try {
      const compressed = await compressImage(file, 1600, 0.82);
      projectImages.push(compressed);
    } catch (err) {
      toast(err.message);
    }
  }
  renderGalleryGrid();
  e.target.value = '';
});

function resetProjectForm() {
  editingProjectId = null;
  projectImages = [];
  document.getElementById('np-title').value = '';
  document.getElementById('np-category').value = '';
  document.getElementById('np-desc').value = '';
  document.getElementById('np-tech').value = '';
  document.getElementById('np-link').value = '';
  document.getElementById('np-github').value = '';
  renderGalleryGrid();
  document.getElementById('project-form-heading').textContent = 'Ajouter un projet';
  document.getElementById('add-project').textContent = 'Ajouter le projet';
  document.getElementById('cancel-edit').classList.add('hidden');
}

document.getElementById('add-project').addEventListener('click', async () => {
  const title = document.getElementById('np-title').value.trim();
  const description = document.getElementById('np-desc').value.trim();
  const category = document.getElementById('np-category').value.trim();
  const technologies = document.getElementById('np-tech').value.trim();
  const link = document.getElementById('np-link').value.trim();
  const github = document.getElementById('np-github').value.trim();
  if (!title || !description) { toast('Titre et description requis.'); return; }

  const payload = {
    title, description, category, technologies, link, github,
    images: projectImages
  };

  try {
    if (editingProjectId) {
      const updated = await api('/projects/' + editingProjectId, { method: 'PUT', body: JSON.stringify(payload) });
      projects = projects.map(p => p.id === updated.id ? updated : p);
      toast('Projet mis à jour.');
    } else {
      const created = await api('/projects', { method: 'POST', body: JSON.stringify(payload) });
      projects.unshift(created);
      toast('Projet ajouté.');
    }
    resetProjectForm();
    renderFilterTabs();
    renderProjects();
  } catch (e) { toast(e.message); }
});
document.getElementById('cancel-edit').addEventListener('click', resetProjectForm);

/* ---------- Security ---------- */
document.getElementById('change-pass').addEventListener('click', async () => {
  const val = document.getElementById('new-pass').value.trim();
  if (val.length < 8) { toast('Le mot de passe doit contenir au moins 8 caractères.'); return; }
  try {
    await api('/auth/password', { method: 'PUT', body: JSON.stringify({ newPassword: val }) });
    document.getElementById('new-pass').value = '';
    toast('Mot de passe mis à jour.');
  } catch (e) { toast(e.message); }
});

/* ---------- Passkeys (WebAuthn) : Face ID / Touch ID / Windows Hello ---------- */
// Implémenté directement avec les API natives du navigateur (pas de
// bibliothèque externe), pour rester compatible avec la politique de
// sécurité stricte du site (aucun script tiers autorisé).

function base64urlToBuffer(base64url) {
  const padding = '='.repeat((4 - (base64url.length % 4)) % 4);
  const base64 = (base64url + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const buffer = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) buffer[i] = raw.charCodeAt(i);
  return buffer.buffer;
}
function bufferToBase64url(buffer) {
  const bytes = new Uint8Array(buffer);
  let str = '';
  for (let i = 0; i < bytes.byteLength; i++) str += String.fromCharCode(bytes[i]);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const webauthnSupported = !!(window.PublicKeyCredential && navigator.credentials);

async function checkPasskeyAvailable() {
  if (!webauthnSupported) return false;
  try {
    const data = await api('/auth/passkey/available');
    return !!data.available;
  } catch (e) {
    return false;
  }
}

async function registerPasskey() {
  if (!webauthnSupported) { toast("Cet appareil ou ce navigateur ne prend pas en charge cette fonctionnalité."); return; }
  const errorEl = document.getElementById('passkey-error');
  errorEl.style.display = 'none';
  try {
    const { options } = await api('/auth/passkey/register-options', { method: 'POST' });
    const publicKey = {
      ...options,
      challenge: base64urlToBuffer(options.challenge),
      user: { ...options.user, id: base64urlToBuffer(options.user.id) },
      excludeCredentials: (options.excludeCredentials || []).map(c => ({ ...c, id: base64urlToBuffer(c.id) }))
    };
    const credential = await navigator.credentials.create({ publicKey });
    const attestationResponse = {
      id: credential.id,
      rawId: bufferToBase64url(credential.rawId),
      type: credential.type,
      response: {
        clientDataJSON: bufferToBase64url(credential.response.clientDataJSON),
        attestationObject: bufferToBase64url(credential.response.attestationObject),
        transports: credential.response.getTransports ? credential.response.getTransports() : []
      },
      clientExtensionResults: credential.getClientExtensionResults ? credential.getClientExtensionResults() : {}
    };
    const label = document.getElementById('passkey-label').value.trim();
    await api('/auth/passkey/register-verify', { method: 'POST', body: JSON.stringify({ response: attestationResponse, label }) });
    document.getElementById('passkey-label').value = '';
    toast('Appareil ajouté avec succès.');
    loadPasskeys();
  } catch (e) {
    if (e.name === 'NotAllowedError') {
      errorEl.textContent = 'Opération annulée.';
    } else {
      errorEl.textContent = e.message || "Impossible d'ajouter cet appareil.";
    }
    errorEl.style.display = 'block';
  }
}

async function loginWithPasskey() {
  if (!webauthnSupported) { toast("Cet appareil ou ce navigateur ne prend pas en charge cette fonctionnalité."); return; }
  try {
    const { options } = await api('/auth/passkey/login-options', { method: 'POST' });
    const publicKey = {
      ...options,
      challenge: base64urlToBuffer(options.challenge),
      allowCredentials: (options.allowCredentials || []).map(c => ({ ...c, id: base64urlToBuffer(c.id) }))
    };
    const assertion = await navigator.credentials.get({ publicKey });
    const authResponse = {
      id: assertion.id,
      rawId: bufferToBase64url(assertion.rawId),
      type: assertion.type,
      response: {
        clientDataJSON: bufferToBase64url(assertion.response.clientDataJSON),
        authenticatorData: bufferToBase64url(assertion.response.authenticatorData),
        signature: bufferToBase64url(assertion.response.signature),
        userHandle: assertion.response.userHandle ? bufferToBase64url(assertion.response.userHandle) : null
      },
      clientExtensionResults: assertion.getClientExtensionResults ? assertion.getClientExtensionResults() : {}
    };
    await api('/auth/passkey/login-verify', { method: 'POST', body: JSON.stringify({ response: authResponse }) });
    closeLogin();
    window.__adminLoggedOut = false;
    document.getElementById('admin-panel').classList.remove('hidden');
    toast('Connecté avec Face ID / empreinte.');
  } catch (e) {
    if (e.name === 'NotAllowedError') {
      toast('Connexion annulée.');
    } else {
      document.getElementById('login-error').textContent = e.message || 'Connexion par passkey échouée.';
      document.getElementById('login-error').style.display = 'block';
    }
  }
}

async function loadPasskeys() {
  try {
    const list = await api('/auth/passkey/list');
    const el = document.getElementById('passkey-list');
    if (!list.length) {
      el.innerHTML = '<p class="empty-state">Aucun appareil enregistré.</p>';
      return;
    }
    el.innerHTML = list.map(p => `
      <div class="admin-list-item">
        <div class="info"><strong>${escapeHtml(p.label || 'Appareil')}</strong><span>Ajouté le ${new Date(p.created_at).toLocaleDateString('fr-FR')}</span></div>
        <div class="admin-actions-inline"><button class="link-btn danger" data-delpk="${p.id}">Supprimer</button></div>
      </div>
    `).join('');
    el.querySelectorAll('[data-delpk]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!confirm('Supprimer cet appareil ?')) return;
        try {
          await api('/auth/passkey/' + btn.dataset.delpk, { method: 'DELETE' });
          toast('Appareil supprimé.');
          loadPasskeys();
        } catch (e) { toast(e.message); }
      });
    });
  } catch (e) { /* silencieux : pas grave si la liste ne charge pas immédiatement */ }
}

document.getElementById('passkey-register-btn').addEventListener('click', registerPasskey);
document.getElementById('passkey-login-btn').addEventListener('click', loginWithPasskey);

/* ---------- Prochains projets (add / edit / cancel) ---------- */
const MAX_FUTURE_MEDIA = 6;
const MAX_POLL_OPTIONS = 6;

function renderFutureGalleryGrid() {
  const grid = document.getElementById('future-gallery-grid');
  const thumbs = futureMedia.map((m, i) => `
    <div class="thumb-wrap">
      ${m.type === 'video'
        ? `<div class="thumb-video">▶ Vidéo</div>`
        : `<img src="${m.src}" alt="Média ${i + 1}">`}
      <button type="button" class="thumb-remove" data-remove-future-media="${i}" title="Retirer ce média">&times;</button>
    </div>
  `).join('');
  const addBtn = futureMedia.length < MAX_FUTURE_MEDIA
    ? `<button type="button" class="thumb-add" id="future-add-photo-btn">+ Ajouter<br>une photo</button>`
    : '';
  grid.innerHTML = thumbs + addBtn;

  const addBtnEl = document.getElementById('future-add-photo-btn');
  if (addBtnEl) addBtnEl.addEventListener('click', () => document.getElementById('future-image-input').click());
  grid.querySelectorAll('[data-remove-future-media]').forEach(btn => {
    btn.addEventListener('click', () => {
      futureMedia.splice(parseInt(btn.dataset.removeFutureMedia, 10), 1);
      renderFutureGalleryGrid();
    });
  });
}
renderFutureGalleryGrid();

document.getElementById('future-image-input').addEventListener('change', async e => {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;
  const room = MAX_FUTURE_MEDIA - futureMedia.length;
  if (room <= 0) { toast(`Maximum ${MAX_FUTURE_MEDIA} médias (photos + vidéos).`); e.target.value = ''; return; }
  const toProcess = files.slice(0, room);
  if (files.length > room) toast(`Seuls les ${room} premiers médias ont été ajoutés (maximum ${MAX_FUTURE_MEDIA}).`);
  toast('Optimisation des photos…');
  for (const file of toProcess) {
    try {
      const compressed = await compressImage(file, 1600, 0.82);
      futureMedia.push({ type: 'image', src: compressed });
    } catch (err) { toast(err.message); }
  }
  renderFutureGalleryGrid();
  e.target.value = '';
});

document.getElementById('future-add-video-btn').addEventListener('click', () => {
  const url = document.getElementById('future-video-url').value.trim();
  if (!url) { toast('Renseigne un lien vidéo.'); return; }
  if (!/^https?:\/\//i.test(url)) { toast('Le lien vidéo doit commencer par http:// ou https://.'); return; }
  if (futureMedia.length >= MAX_FUTURE_MEDIA) { toast(`Maximum ${MAX_FUTURE_MEDIA} médias (photos + vidéos).`); return; }
  futureMedia.push({ type: 'video', src: url });
  document.getElementById('future-video-url').value = '';
  renderFutureGalleryGrid();
});

function renderFuturePollOptions() {
  const container = document.getElementById('future-poll-options');
  container.innerHTML = futurePollOptions.map((opt, i) => `
    <div class="poll-edit-row">
      <input type="text" value="${escapeHtml(opt)}" data-poll-opt-input="${i}" placeholder="Option ${i + 1}">
      <button type="button" class="link-btn danger" data-remove-poll-opt="${i}">&times;</button>
    </div>
  `).join('');
  container.querySelectorAll('[data-poll-opt-input]').forEach(input => {
    input.addEventListener('input', () => {
      futurePollOptions[parseInt(input.dataset.pollOptInput, 10)] = input.value;
    });
  });
  container.querySelectorAll('[data-remove-poll-opt]').forEach(btn => {
    btn.addEventListener('click', () => {
      futurePollOptions.splice(parseInt(btn.dataset.removePollOpt, 10), 1);
      renderFuturePollOptions();
    });
  });
}
renderFuturePollOptions();

document.getElementById('future-add-option-btn').addEventListener('click', () => {
  if (futurePollOptions.length >= MAX_POLL_OPTIONS) { toast(`Maximum ${MAX_POLL_OPTIONS} options par sondage.`); return; }
  futurePollOptions.push('');
  renderFuturePollOptions();
});

function resetFutureForm() {
  editingFutureId = null;
  futureMedia = [];
  futurePollOptions = [];
  document.getElementById('future-title').value = '';
  document.getElementById('future-desc').value = '';
  document.getElementById('future-poll-question').value = '';
  document.getElementById('future-video-url').value = '';
  renderFutureGalleryGrid();
  renderFuturePollOptions();
  document.getElementById('future-form-heading').textContent = 'Ajouter un prochain projet';
  document.getElementById('future-save-btn').textContent = 'Ajouter le projet';
  document.getElementById('future-cancel-edit').classList.add('hidden');
  const errorEl = document.getElementById('future-error');
  errorEl.style.display = 'none';
  errorEl.textContent = '';
}

document.getElementById('future-save-btn').addEventListener('click', async () => {
  const title = document.getElementById('future-title').value.trim();
  const description = document.getElementById('future-desc').value.trim();
  const pollQuestion = document.getElementById('future-poll-question').value.trim();
  const errorEl = document.getElementById('future-error');
  errorEl.style.display = 'none';

  if (!title || !description) {
    errorEl.textContent = 'Titre et description requis.';
    errorEl.style.display = 'block';
    return;
  }
  const cleanPollOptions = futurePollOptions.map(o => o.trim()).filter(Boolean);
  if (pollQuestion && cleanPollOptions.length < 2) {
    errorEl.textContent = 'Un sondage doit avoir au moins 2 options.';
    errorEl.style.display = 'block';
    return;
  }

  const payload = {
    title, description,
    media: futureMedia,
    pollQuestion,
    pollOptions: pollQuestion ? cleanPollOptions : []
  };

  try {
    if (editingFutureId) {
      const updated = await api('/future-projects/' + editingFutureId, { method: 'PUT', body: JSON.stringify(payload) });
      futureProjects = futureProjects.map(p => p.id === updated.id ? updated : p);
      toast('Prochain projet mis à jour.');
    } else {
      const created = await api('/future-projects', { method: 'POST', body: JSON.stringify(payload) });
      futureProjects.unshift(created);
      toast('Prochain projet ajouté.');
    }
    resetFutureForm();
    renderFutureProjects();
  } catch (e) {
    errorEl.textContent = e.message;
    errorEl.style.display = 'block';
  }
});
document.getElementById('future-cancel-edit').addEventListener('click', resetFutureForm);


/* ---------- Compétences (section publique) ---------- */
const isCloudinaryVideo = (url) => /^https:\/\/res\.cloudinary\.com\/[\w-]+\/video\/upload\//.test(url || '');
// Image d'aperçu d'une vidéo Cloudinary : la 1re seconde, au format jpg (générée par Cloudinary).
const cloudinaryPoster = (url) => url.replace('/video/upload/', '/video/upload/so_1,w_800,c_limit/').replace(/\.(mp4|mov|webm|m4v)(\?.*)?$/i, '.jpg');

function skillVideoThumb(v) {
  const yt = youtubeId(v.url);
  if (yt) return `<img src="https://i.ytimg.com/vi/${yt}/hqdefault.jpg" alt="" loading="lazy" decoding="async">`;
  if (toEmbedUrl(v.url).iframe) return '<span class="skill-video-ph" aria-hidden="true"></span>'; // Vimeo : pas de miniature autorisée
  const poster = isCloudinaryVideo(v.url) ? ` poster="${escapeHtml(cloudinaryPoster(v.url))}"` : '';
  return `<video src="${escapeHtml(v.url)}#t=0.1" muted loop playsinline preload="metadata"${poster}></video>`;
}

function renderSkills() {
  setCount('competences', skills.length);
  const list = document.getElementById('skills-list');
  if (!list) return;
  if (!skills.length) { list.innerHTML = '<p class="empty-state">Aucune compétence publiée pour le moment.</p>'; return; }
  list.innerHTML = skills.map(sk => {
    const vids = sk.videos || [];
    const media = vids.length ? `
      <button type="button" class="skill-video" data-skill-video="${sk.id}" data-i="0" aria-label="Voir la démo vidéo : ${escapeHtml(vids[0].title || sk.title)}">
        ${skillVideoThumb(vids[0])}
        <span class="skill-play" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span>
        ${vids.length > 1 ? `<span class="skill-video-count">${vids.length} démos</span>` : ''}
      </button>
      ${vids.length > 1 ? `<div class="skill-video-more">${vids.slice(1).map((v, i) => `<button type="button" class="skill-chip" data-skill-video="${sk.id}" data-i="${i + 1}">▶ ${escapeHtml(v.title || 'Démo ' + (i + 2))}</button>`).join('')}</div>` : ''}` : '';
    return `
    <div class="skill-card reveal ${vids.length ? 'has-demo' : ''}">
      ${media}
      ${sk.category ? `<span class="tag">${escapeHtml(sk.category)}</span>` : ''}
      <h4>${escapeHtml(sk.title)}</h4>
      ${sk.description ? `<p>${escapeHtml(sk.description)}</p>` : ''}
    </div>`;
  }).join('');
  list.querySelectorAll('[data-skill-video]').forEach(b => b.addEventListener('click', () => {
    const sk = skills.find(x => x.id === parseInt(b.dataset.skillVideo, 10));
    if (sk) openMediaLightbox(sk.videos.map(v => ({ type: 'video', src: v.url })), parseInt(b.dataset.i, 10));
  }));
  // Aperçu animé au survol (vidéos directes uniquement ; rien ne se lance tout seul sur mobile).
  list.querySelectorAll('.skill-video video').forEach(vid => {
    const btn = vid.closest('.skill-video');
    btn.addEventListener('mouseenter', () => { vid.play().catch(() => {}); });
    btn.addEventListener('mouseleave', () => { vid.pause(); });
  });
  observeReveals(list);
}

/* ---------- Bibliothèque fermée : saisie du code ---------- */
async function refreshShop() {
  const [st, res] = await Promise.all([api('/shop-access').catch(() => shopState), api('/resources').catch(() => [])]);
  shopState = st; resources = res || [];
  renderShop();
}
document.getElementById('shop-code-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = document.getElementById('shop-code'), err = document.getElementById('shop-code-error'), btn = document.getElementById('shop-code-submit');
  err.classList.add('hidden');
  const code = input.value.trim();
  if (!code) { input.focus(); return; }
  btn.disabled = true; btn.textContent = 'Vérification…';
  try {
    await api('/shop-access/unlock', { method: 'POST', body: JSON.stringify({ code }) });
    input.value = '';
    await refreshShop();
    toast('Code accepté : la bibliothèque est ouverte pour toi.');
    document.getElementById('boutique').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (ex) {
    err.textContent = ex.message; err.classList.remove('hidden');
    input.select();
  } finally { btn.disabled = false; btn.textContent = 'Ouvrir'; }
});

/* ---------- Admin : compétences ---------- */
let editingSkillId = null;
let skVideos = [];
const skEl = (id) => document.getElementById(id);

function renderSkVideos() {
  const box = skEl('sk-videos-list');
  box.innerHTML = skVideos.length ? skVideos.map((v, i) => `
    <div class="lesson-edit" data-i="${i}">
      <span class="lesson-n">${String(i + 1).padStart(2, '0')}</span>
      <div class="lesson-fields">
        <input data-f="title" value="${escapeHtml(v.title)}" placeholder="Titre de la démo (ex: Logo animé — client X)" maxlength="200" aria-label="Titre de la vidéo ${i + 1}">
        ${v.publicId
          ? `<span class="sk-uploaded">✓ Fichier envoyé · <a href="${escapeHtml(v.url)}" target="_blank" rel="noopener">voir</a></span>`
          : `<input data-f="url" value="${escapeHtml(v.url)}" placeholder="https://youtu.be/… ou https://…/demo.mp4" aria-label="Lien de la vidéo ${i + 1}">`}
      </div>
      <div class="lesson-tools">
        <button type="button" class="link-btn" data-move="-1" aria-label="Monter" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button type="button" class="link-btn" data-move="1" aria-label="Descendre" ${i === skVideos.length - 1 ? 'disabled' : ''}>↓</button>
        <button type="button" class="link-btn danger" data-rm aria-label="Retirer">×</button>
      </div>
    </div>`).join('') : '<p class="admin-hint">Aucune vidéo pour cette compétence.</p>';
  box.querySelectorAll('.lesson-edit').forEach(row => {
    const i = parseInt(row.dataset.i, 10);
    row.querySelectorAll('[data-f]').forEach(inp => inp.addEventListener('input', () => { skVideos[i][inp.dataset.f] = inp.value; }));
    row.querySelectorAll('[data-move]').forEach(b => b.addEventListener('click', () => {
      const j = i + parseInt(b.dataset.move, 10);
      if (j < 0 || j >= skVideos.length) return;
      [skVideos[i], skVideos[j]] = [skVideos[j], skVideos[i]];
      renderSkVideos();
    }));
    row.querySelector('[data-rm]').addEventListener('click', () => { skVideos.splice(i, 1); renderSkVideos(); });
  });
}

function resetSkillForm() {
  editingSkillId = null; skVideos = [];
  ['sk-title', 'sk-category', 'sk-desc'].forEach(id => { skEl(id).value = ''; });
  skEl('sk-form-heading').textContent = 'Ajouter une compétence';
  skEl('sk-save').textContent = 'Ajouter la compétence';
  skEl('sk-cancel').classList.add('hidden');
  skEl('sk-error').classList.add('hidden');
  renderSkVideos();
}

function renderAdminSkills() {
  const list = skEl('admin-skills-list');
  if (!list) return;
  if (!skills.length) { list.innerHTML = '<p class="empty-state">Aucune compétence pour l’instant.</p>'; return; }
  list.innerHTML = skills.map((sk, i) => `
    <div class="admin-list-item">
      <div class="admin-thumb ph">${(sk.videos || []).length ? '▶' : escapeHtml((sk.title || '?').charAt(0))}</div>
      <div class="info"><strong>${escapeHtml(sk.title)}</strong><span>${escapeHtml(sk.category || 'Sans catégorie')} · ${(sk.videos || []).length} vidéo${(sk.videos || []).length > 1 ? 's' : ''}</span></div>
      <div class="admin-actions-inline">
        <button class="link-btn" data-sk-move="-1" data-i="${i}" aria-label="Monter" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button class="link-btn" data-sk-move="1" data-i="${i}" aria-label="Descendre" ${i === skills.length - 1 ? 'disabled' : ''}>↓</button>
        <button class="link-btn" data-sk-edit="${sk.id}">Modifier</button>
        <button class="link-btn danger" data-sk-del="${sk.id}">Supprimer</button>
      </div>
    </div>`).join('');
  list.querySelectorAll('[data-sk-move]').forEach(b => b.addEventListener('click', async () => {
    const i = parseInt(b.dataset.i, 10), j = i + parseInt(b.dataset.skMove, 10);
    if (j < 0 || j >= skills.length) return;
    [skills[i], skills[j]] = [skills[j], skills[i]];
    renderAdminSkills(); renderSkills();
    try { await api('/skills/order', { method: 'PUT', body: JSON.stringify({ ids: skills.map(s => s.id) }) }); }
    catch (e) { toast(e.message); }
  }));
  list.querySelectorAll('[data-sk-edit]').forEach(b => b.addEventListener('click', () => {
    const sk = skills.find(x => x.id === parseInt(b.dataset.skEdit, 10));
    if (!sk) return;
    editingSkillId = sk.id;
    skVideos = (sk.videos || []).map(v => ({ ...v }));
    skEl('sk-title').value = sk.title; skEl('sk-category').value = sk.category; skEl('sk-desc').value = sk.description;
    skEl('sk-form-heading').textContent = 'Modifier la compétence';
    skEl('sk-save').textContent = 'Enregistrer les modifications';
    skEl('sk-cancel').classList.remove('hidden');
    renderSkVideos();
    skEl('sk-form-heading').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  list.querySelectorAll('[data-sk-del]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('Supprimer cette compétence et ses vidéos ?')) return;
    try {
      await api('/skills/' + b.dataset.skDel, { method: 'DELETE' });
      skills = skills.filter(s => s.id !== parseInt(b.dataset.skDel, 10));
      if (editingSkillId === parseInt(b.dataset.skDel, 10)) resetSkillForm();
      renderSkills(); renderAdminSkills(); toast('Compétence supprimée');
    } catch (e) { toast(e.message); }
  }));
}

skEl('sk-add-link').addEventListener('click', () => {
  if (skVideos.length >= 8) { toast('Maximum 8 vidéos par compétence.'); return; }
  skVideos.push({ title: '', url: '' });
  renderSkVideos();
  const urls = document.querySelectorAll('#sk-videos-list input[data-f="url"]');
  if (urls.length) urls[urls.length - 1].focus();
});

// Envoi direct navigateur → Cloudinary (découpé en morceaux de 20 Mo au-delà, chacun réessayé 3 fois).
async function uploadSkillVideo(f, onPercent, signPath = '/skills/videos/sign') {
  const s = await api(signPath, { method: 'POST', body: JSON.stringify({ name: f.name, size: f.size }) });
  const uploadId = Date.now().toString(36) + Math.random().toString(36).slice(2);
  let last = null;
  for (let start = 0; start < f.size; start += UPLOAD_CHUNK) {
    const end = Math.min(start + UPLOAD_CHUNK, f.size);
    const chunked = f.size > UPLOAD_CHUNK;
    for (let attempt = 1; ; attempt++) {
      const form = new FormData();
      form.append('api_key', s.apiKey); form.append('timestamp', s.timestamp); form.append('signature', s.signature);
      form.append('type', s.type); form.append('public_id', s.publicId);
      form.append('file', f.slice(start, end), f.name);
      const headers = chunked ? { 'X-Unique-Upload-Id': uploadId, 'Content-Range': `bytes ${start}-${end - 1}/${f.size}` } : {};
      try {
        last = await cloudinaryRequest(s.uploadUrl, form, headers, (loaded) => onPercent(Math.min(99, Math.floor(((start + loaded) / f.size) * 100))));
        break;
      } catch (err) { if (!err.network || attempt >= 3) throw err; }
    }
  }
  if (!last || !last.secure_url) throw new Error('Cloudinary n’a pas confirmé l’envoi. Réessaie.');
  onPercent(100);
  return { url: last.secure_url, publicId: s.publicId };
}

skEl('sk-upload-btn').addEventListener('click', () => {
  if (skVideos.length >= 8) { toast('Maximum 8 vidéos par compétence.'); return; }
  skEl('sk-video-input').click();
});
skEl('sk-video-input').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  if (!f.size) { toast('Ce fichier est vide.'); return; }
  const btn = skEl('sk-upload-btn'), save = skEl('sk-save');
  btn.disabled = true; save.disabled = true;
  try {
    const out = await uploadSkillVideo(f, (p) => { btn.textContent = `Envoi… ${p} %`; });
    skVideos.push({ title: f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 200), url: out.url, publicId: out.publicId });
    renderSkVideos();
    toast('Vidéo envoyée. Pense à enregistrer la compétence.');
  } catch (err) { toast(err.message); }
  finally { btn.disabled = false; save.disabled = false; btn.textContent = '⇪ Envoyer une vidéo'; }
});

skEl('sk-cancel').addEventListener('click', resetSkillForm);
skEl('sk-save').addEventListener('click', async () => {
  const err = skEl('sk-error'), btn = skEl('sk-save');
  err.classList.add('hidden');
  const payload = {
    title: skEl('sk-title').value.trim(),
    category: skEl('sk-category').value.trim(),
    description: skEl('sk-desc').value.trim(),
    videos: skVideos.map(v => ({ title: (v.title || '').trim(), url: (v.url || '').trim(), ...(v.publicId ? { publicId: v.publicId } : {}) })).filter(v => v.url)
  };
  const fail = (m) => { err.textContent = m; err.classList.remove('hidden'); };
  if (!payload.title) { skEl('sk-title').focus(); return fail('Donne un nom à la compétence.'); }
  if (payload.videos.some(v => !/^https?:\/\//i.test(v.url))) return fail('Chaque lien vidéo doit commencer par https://');
  btn.disabled = true;
  try {
    const saved = editingSkillId
      ? await api('/skills/' + editingSkillId, { method: 'PUT', body: JSON.stringify(payload) })
      : await api('/skills', { method: 'POST', body: JSON.stringify(payload) });
    const i = skills.findIndex(s => s.id === saved.id);
    if (i >= 0) skills[i] = saved; else skills.push(saved);
    toast(editingSkillId ? 'Compétence mise à jour' : 'Compétence ajoutée');
    resetSkillForm(); renderSkills(); renderAdminSkills();
  } catch (e) { fail(e.message); }
  finally { btn.disabled = false; }
});
renderSkVideos();

/* ---------- Admin : accès bibliothèque ---------- */
function renderShopAdmin(d) {
  const box = skEl('shop-state');
  box.classList.toggle('is-open', d.open); box.classList.toggle('is-closed', !d.open);
  skEl('shop-state-label').textContent = d.open ? 'Bibliothèque ouverte' : 'Bibliothèque fermée';
  skEl('shop-state-sub').textContent = d.open ? 'Tout le monde peut voir les produits et acheter.' : 'Seuls ceux qui ont le code peuvent entrer et acheter.';
  const t = skEl('shop-toggle');
  t.textContent = d.open ? 'Fermer la bibliothèque' : 'Ouvrir la bibliothèque';
  t.dataset.open = d.open ? '1' : '0';
  t.dataset.codeSet = d.codeSet ? '1' : '0';
  const badge = skEl('shop-code-badge');
  badge.textContent = d.codeSet ? 'Défini' : 'Aucun code';
  badge.style.marginLeft = '8px';
  if (d.passHours) skEl('shop-pass-hours').value = String(d.passHours);
}
async function loadShopAdmin() {
  try { renderShopAdmin(await api('/shop-access/admin')); }
  catch (e) { toast(e.message); }
}
async function putShop(body) {
  const err = skEl('shop-admin-error');
  err.classList.add('hidden');
  try {
    const d = await api('/shop-access/admin', { method: 'PUT', body: JSON.stringify(body) });
    renderShopAdmin(d);
    refreshShop();
    return d;
  } catch (e) { err.textContent = e.message; err.classList.remove('hidden'); return null; }
}
function showNewCode(code) {
  skEl('shop-code-value').textContent = code;
  skEl('shop-code-new').classList.remove('hidden');
}
skEl('shop-toggle').addEventListener('click', async () => {
  const t = skEl('shop-toggle');
  const closing = t.dataset.open === '1';
  if (closing && t.dataset.codeSet !== '1') {
    if (!confirm('Aucun code d’accès n’est défini. En générer un maintenant puis fermer la bibliothèque ?')) return;
    const g = await putShop({ generate: true });
    if (!g) return;
    showNewCode(g.generatedCode);
  }
  t.disabled = true;
  const d = await putShop({ open: !closing });
  t.disabled = false;
  if (d) toast(d.open ? 'Bibliothèque ouverte' : 'Bibliothèque fermée');
});
skEl('shop-code-generate').addEventListener('click', async () => {
  if (skEl('shop-code-badge').textContent === 'Défini' && !confirm('L’ancien code ne marchera plus et ceux qui l’ont utilisé seront déconnectés. Continuer ?')) return;
  const d = await putShop({ generate: true });
  if (d) { showNewCode(d.generatedCode); toast('Nouveau code créé : note-le !'); }
});
skEl('shop-code-copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(skEl('shop-code-value').textContent); toast('Code copié'); }
  catch (e) { toast('Copie impossible : sélectionne le code à la main.'); }
});
skEl('shop-code-save').addEventListener('click', async () => {
  const inp = skEl('shop-code-custom');
  const code = inp.value.trim();
  if (!code) { inp.focus(); return; }
  const d = await putShop({ code });
  if (d) { inp.value = ''; showNewCode(code.toUpperCase()); toast('Code enregistré'); }
});
skEl('shop-pass-hours').addEventListener('change', (e) => { putShop({ passHours: Number(e.target.value) }).then(d => d && toast('Durée enregistrée')); });
skEl('shop-revoke').addEventListener('click', async () => {
  if (!confirm('Tous les visiteurs qui ont entré le code devront le saisir à nouveau. Continuer ?')) return;
  const d = await putShop({ revoke: true });
  if (d) toast('Tout le monde a été déconnecté de la bibliothèque');
});


/* ---------- Micro-interactions ---------- */
(function microInteractions() {
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = window.matchMedia && matchMedia('(hover: hover) and (pointer: fine)').matches;

  // 1. Images : apparition en fondu dès qu'elles sont chargées (plus de « pop » brutal).
  const markLoaded = (img) => { if (img.complete && img.naturalWidth) img.classList.add('loaded'); };
  document.addEventListener('load', (e) => { if (e.target.tagName === 'IMG') e.target.classList.add('loaded'); }, true);
  document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.classList.add('loaded'); }, true);
  new MutationObserver(muts => muts.forEach(m => m.addedNodes.forEach(n => {
    if (n.nodeType !== 1) return;
    if (n.tagName === 'IMG') markLoaded(n); else n.querySelectorAll && n.querySelectorAll('img').forEach(markLoaded);
  }))).observe(document.body, { childList: true, subtree: true });
  document.querySelectorAll('img').forEach(markLoaded);

  // 2. Onde au clic/toucher sur les boutons (fonctionne aussi sur mobile).
  if (!reduce) {
    document.addEventListener('pointerdown', (e) => {
      const el = e.target.closest && e.target.closest('.btn,.filter-tab,.skill-chip,.nav-cta');
      if (!el || el.disabled) return;
      const r = el.getBoundingClientRect();
      const size = Math.max(r.width, r.height) * 2;
      const dot = document.createElement('span');
      dot.className = 'ripple';
      dot.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`;
      el.appendChild(dot);
      dot.addEventListener('animationend', () => dot.remove());
    }, { passive: true });
  }

  // 3. Cartes qui s'inclinent légèrement en 3D vers la souris (ordinateur uniquement).
  if (fine && !reduce) {
    const CARDS = '.service-card,.skill-card,.why-card,.price-card,.future-card,.review-card,.shop-card';
    let current = null;
    const reset = (c) => { c.classList.remove('tilt-on'); c.style.removeProperty('--rx'); c.style.removeProperty('--ry'); };
    document.addEventListener('mousemove', (e) => {
      const card = e.target.closest && e.target.closest(CARDS);
      if (current && current !== card) { reset(current); current = null; }
      if (!card || (card.classList.contains('reveal') && !card.classList.contains('in'))) return;
      const r = card.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
      card.style.setProperty('--rx', (-py * 5).toFixed(2) + 'deg');
      card.style.setProperty('--ry', (px * 6).toFixed(2) + 'deg');
      card.classList.add('tilt-on');
      current = card;
    }, { passive: true });
    document.addEventListener('mouseleave', () => { if (current) { reset(current); current = null; } });
  }

  // 4. Menu : une pastille glisse sous le lien survolé, puis revient sur la section active.
  const links = document.getElementById('nav-links');
  if (links && fine && !reduce) {
    const pill = document.createElement('span');
    pill.className = 'nav-pill';
    pill.setAttribute('aria-hidden', 'true');
    links.prepend(pill);
    links.classList.add('has-pill');
    const moveTo = (a) => {
      if (!a || a.classList.contains('hidden')) { pill.style.opacity = '0'; return; }
      const lr = links.getBoundingClientRect(), r = a.getBoundingClientRect();
      pill.style.opacity = '1';
      pill.style.width = r.width + 'px';
      pill.style.transform = `translateX(${r.left - lr.left}px)`;
    };
    links.addEventListener('mouseover', (e) => { const a = e.target.closest('a'); if (a) moveTo(a); });
    links.addEventListener('mouseleave', () => moveTo(links.querySelector('a.active')));
    new MutationObserver(() => { if (!links.matches(':hover')) moveTo(links.querySelector('a.active')); })
      .observe(links, { subtree: true, attributes: true, attributeFilter: ['class'] });
    window.addEventListener('resize', () => moveTo(links.querySelector('a.active')));
  }

  // 5. Bouton « retour en haut » : anneau qui se remplit avec la lecture de la page.
  const back = document.getElementById('back-top');
  if (back) {
    let t = false;
    const upd = () => {
      const max = document.documentElement.scrollHeight - innerHeight;
      back.style.setProperty('--p', max > 0 ? Math.min(1, scrollY / max).toFixed(3) : 0);
      t = false;
    };
    window.addEventListener('scroll', () => { if (!t) { t = true; requestAnimationFrame(upd); } }, { passive: true });
    upd();
  }

  // 6. Code bibliothèque refusé : le champ tremble.
  const codeErr = document.getElementById('shop-code-error');
  if (codeErr && !reduce) {
    new MutationObserver(() => {
      if (codeErr.classList.contains('hidden')) return;
      const f = document.getElementById('shop-code-form');
      f.classList.remove('shake'); void f.offsetWidth; f.classList.add('shake');
    }).observe(codeErr, { attributes: true, attributeFilter: ['class'] });
  }
})();


/* ---------- Bons plans (section publique) ---------- */
function dealPriceHtml(d) {
  if (d.price === 0) return d.priceNote ? `<div class="deal-price"><small>${escapeHtml(d.priceNote)}</small></div>` : '';
  if (d.price === null || d.price === undefined) return d.priceNote ? `<div class="deal-price"><small>${escapeHtml(d.priceNote)}</small></div>` : '';
  return `<div class="deal-price"><b>${escapeHtml(new Intl.NumberFormat('fr-FR').format(d.price) + ' ' + (d.currency || 'FCFA'))}</b>${d.priceNote ? `<small>${escapeHtml(d.priceNote)}</small>` : ''}</div>`;
}

function renderDeals() {
  const list = document.getElementById('deals-list');
  if (!list) return;
  const shown = deals.filter(d => d.published);
  setCount('deals', shown.length);
  ['bons-plans', 'nav-deals', 'm-deals'].forEach(id => { const el = document.getElementById(id); if (el) el.classList.toggle('hidden', !shown.length); });
  list.innerHTML = shown.map(d => {
    const vids = d.videos || [];
    const media = vids.length ? `
      <button type="button" class="skill-video" data-deal-video="${d.id}" data-i="0" aria-label="Voir la vidéo : ${escapeHtml(vids[0].title || d.title)}">
        ${skillVideoThumb(vids[0])}
        <span class="skill-play" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span>
        ${vids.length > 1 ? `<span class="skill-video-count">${vids.length} vidéos</span>` : ''}
      </button>
      ${vids.length > 1 ? `<div class="skill-video-more">${vids.slice(1).map((v, i) => `<button type="button" class="skill-chip" data-deal-video="${d.id}" data-i="${i + 1}">▶ ${escapeHtml(v.title || 'Vidéo ' + (i + 2))}</button>`).join('')}</div>` : ''}` : '';
    const isFree = d.price === 0;
    return `
    <article class="deal-card reveal">
      ${media}
      <div class="deal-top">${d.category ? `<span class="tag">${escapeHtml(d.category)}</span>` : '<span></span>'}${isFree ? '<span class="deal-badge-free">Gratuit</span>' : ''}</div>
      <h4>${escapeHtml(d.title)}</h4>
      ${d.description ? `<p>${escapeHtml(d.description)}</p>` : ''}
      ${d.details ? `<details class="deal-more"><summary>Plus d’infos</summary><div>${escapeHtml(d.details)}</div></details>` : ''}
      ${dealPriceHtml(d)}
      ${d.linkUrl ? `<a class="btn btn-accent btn-small deal-cta" href="${escapeHtml(d.linkUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(d.linkLabel || (isFree ? 'Y accéder gratuitement' : 'Voir l’offre'))} →</a>` : ''}
    </article>`;
  }).join('');
  list.querySelectorAll('[data-deal-video]').forEach(b => b.addEventListener('click', () => {
    const d = deals.find(x => x.id === parseInt(b.dataset.dealVideo, 10));
    if (d) openMediaLightbox(d.videos.map(v => ({ type: 'video', src: v.url })), parseInt(b.dataset.i, 10));
  }));
  list.querySelectorAll('.skill-video video').forEach(vid => {
    const btn = vid.closest('.skill-video');
    btn.addEventListener('mouseenter', () => { vid.play().catch(() => {}); });
    btn.addEventListener('mouseleave', () => { vid.pause(); });
  });
  observeReveals(list);
}

async function refreshDeals() {
  try { deals = (await api('/deals')) || []; } catch (e) { /* on garde la liste actuelle */ }
  renderDeals(); renderAdminDeals();
}

/* ---------- Admin : bons plans ---------- */
let editingDealId = null;
let dlVideos = [];
const MAX_DEAL_VIDEOS = 10;

function renderDlVideos() {
  const box = skEl('dl-videos-list');
  box.innerHTML = dlVideos.length ? dlVideos.map((v, i) => `
    <div class="lesson-edit" data-i="${i}">
      <span class="lesson-n">${String(i + 1).padStart(2, '0')}</span>
      <div class="lesson-fields">
        <input data-f="title" value="${escapeHtml(v.title)}" placeholder="Titre de la vidéo (ex: Présentation de la formation)" maxlength="200" aria-label="Titre de la vidéo ${i + 1}">
        ${v.publicId
          ? `<span class="sk-uploaded">✓ Fichier envoyé · <a href="${escapeHtml(v.url)}" target="_blank" rel="noopener">voir</a></span>`
          : `<input data-f="url" value="${escapeHtml(v.url)}" placeholder="https://youtu.be/… ou https://…/video.mp4" aria-label="Lien de la vidéo ${i + 1}">`}
      </div>
      <div class="lesson-tools">
        <button type="button" class="link-btn" data-move="-1" aria-label="Monter" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button type="button" class="link-btn" data-move="1" aria-label="Descendre" ${i === dlVideos.length - 1 ? 'disabled' : ''}>↓</button>
        <button type="button" class="link-btn danger" data-rm aria-label="Retirer">×</button>
      </div>
    </div>`).join('') : '<p class="admin-hint">Aucune vidéo pour ce bon plan.</p>';
  box.querySelectorAll('.lesson-edit').forEach(row => {
    const i = parseInt(row.dataset.i, 10);
    row.querySelectorAll('[data-f]').forEach(inp => inp.addEventListener('input', () => { dlVideos[i][inp.dataset.f] = inp.value; }));
    row.querySelectorAll('[data-move]').forEach(b => b.addEventListener('click', () => {
      const j = i + parseInt(b.dataset.move, 10);
      if (j < 0 || j >= dlVideos.length) return;
      [dlVideos[i], dlVideos[j]] = [dlVideos[j], dlVideos[i]];
      renderDlVideos();
    }));
    row.querySelector('[data-rm]').addEventListener('click', () => { dlVideos.splice(i, 1); renderDlVideos(); });
  });
}

function syncDlFree() {
  const free = skEl('dl-free').checked;
  skEl('dl-price').disabled = free;
  if (free) skEl('dl-price').value = '';
}
skEl('dl-free').addEventListener('change', syncDlFree);

function resetDealForm() {
  editingDealId = null; dlVideos = [];
  ['dl-title', 'dl-category', 'dl-desc', 'dl-details', 'dl-price', 'dl-pricenote', 'dl-link', 'dl-linklabel'].forEach(id => { skEl(id).value = ''; });
  skEl('dl-currency').value = 'FCFA';
  skEl('dl-free').checked = false; skEl('dl-published').checked = true; syncDlFree();
  skEl('dl-form-heading').textContent = 'Ajouter un bon plan';
  skEl('dl-save').textContent = 'Ajouter le bon plan';
  skEl('dl-cancel').classList.add('hidden');
  skEl('dl-error').classList.add('hidden');
  renderDlVideos();
}

function renderAdminDeals() {
  const list = skEl('admin-deals-list');
  if (!list) return;
  if (!deals.length) { list.innerHTML = '<p class="empty-state">Aucun bon plan pour l’instant.</p>'; return; }
  list.innerHTML = deals.map((d, i) => {
    const price = d.price === 0 ? 'Gratuit' : (d.price == null ? 'Prix non précisé' : new Intl.NumberFormat('fr-FR').format(d.price) + ' ' + d.currency);
    const nv = (d.videos || []).length;
    return `
    <div class="admin-list-item">
      <div class="admin-thumb ph">${nv ? '▶' : escapeHtml((d.title || '?').charAt(0))}</div>
      <div class="info"><strong>${escapeHtml(d.title)}${d.published ? '' : ' (brouillon)'}</strong><span>${escapeHtml(price)} · ${nv} vidéo${nv > 1 ? 's' : ''}${d.linkUrl ? ' · lien ✓' : ''}</span></div>
      <div class="admin-actions-inline">
        <button class="link-btn" data-dl-move="-1" data-i="${i}" aria-label="Monter" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button class="link-btn" data-dl-move="1" data-i="${i}" aria-label="Descendre" ${i === deals.length - 1 ? 'disabled' : ''}>↓</button>
        <button class="link-btn" data-dl-edit="${d.id}">Modifier</button>
        <button class="link-btn danger" data-dl-del="${d.id}">Supprimer</button>
      </div>
    </div>`;
  }).join('');
  list.querySelectorAll('[data-dl-move]').forEach(b => b.addEventListener('click', async () => {
    const i = parseInt(b.dataset.i, 10), j = i + parseInt(b.dataset.dlMove, 10);
    if (j < 0 || j >= deals.length) return;
    [deals[i], deals[j]] = [deals[j], deals[i]];
    renderAdminDeals(); renderDeals();
    try { await api('/deals/order', { method: 'PUT', body: JSON.stringify({ ids: deals.map(x => x.id) }) }); }
    catch (e) { toast(e.message); }
  }));
  list.querySelectorAll('[data-dl-edit]').forEach(b => b.addEventListener('click', () => {
    const d = deals.find(x => x.id === parseInt(b.dataset.dlEdit, 10));
    if (!d) return;
    editingDealId = d.id;
    dlVideos = (d.videos || []).map(v => ({ ...v }));
    skEl('dl-title').value = d.title; skEl('dl-category').value = d.category; skEl('dl-desc').value = d.description;
    skEl('dl-details').value = d.details; skEl('dl-currency').value = d.currency || 'FCFA';
    skEl('dl-free').checked = d.price === 0;
    skEl('dl-price').value = d.price && d.price > 0 ? d.price : '';
    skEl('dl-pricenote').value = d.priceNote; skEl('dl-link').value = d.linkUrl; skEl('dl-linklabel').value = d.linkLabel;
    skEl('dl-published').checked = d.published; syncDlFree();
    skEl('dl-form-heading').textContent = 'Modifier le bon plan';
    skEl('dl-save').textContent = 'Enregistrer les modifications';
    skEl('dl-cancel').classList.remove('hidden');
    renderDlVideos();
    skEl('dl-form-heading').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  list.querySelectorAll('[data-dl-del]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('Supprimer ce bon plan et ses vidéos ?')) return;
    try {
      await api('/deals/' + b.dataset.dlDel, { method: 'DELETE' });
      deals = deals.filter(x => x.id !== parseInt(b.dataset.dlDel, 10));
      if (editingDealId === parseInt(b.dataset.dlDel, 10)) resetDealForm();
      renderDeals(); renderAdminDeals(); toast('Bon plan supprimé');
    } catch (e) { toast(e.message); }
  }));
}

skEl('dl-add-link').addEventListener('click', () => {
  if (dlVideos.length >= MAX_DEAL_VIDEOS) { toast(`Maximum ${MAX_DEAL_VIDEOS} vidéos par bon plan.`); return; }
  dlVideos.push({ title: '', url: '' });
  renderDlVideos();
  const urls = document.querySelectorAll('#dl-videos-list input[data-f="url"]');
  if (urls.length) urls[urls.length - 1].focus();
});
skEl('dl-upload-btn').addEventListener('click', () => {
  if (dlVideos.length >= MAX_DEAL_VIDEOS) { toast(`Maximum ${MAX_DEAL_VIDEOS} vidéos par bon plan.`); return; }
  skEl('dl-video-input').click();
});
skEl('dl-video-input').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  if (!f.size) { toast('Ce fichier est vide.'); return; }
  const btn = skEl('dl-upload-btn'), save = skEl('dl-save');
  btn.disabled = true; save.disabled = true;
  try {
    const out = await uploadSkillVideo(f, (p) => { btn.textContent = `Envoi… ${p} %`; }, '/deals/videos/sign');
    dlVideos.push({ title: f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 200), url: out.url, publicId: out.publicId });
    renderDlVideos();
    toast('Vidéo envoyée. Pense à enregistrer le bon plan.');
  } catch (err) { toast(err.message); }
  finally { btn.disabled = false; save.disabled = false; btn.textContent = '⇪ Envoyer une vidéo'; }
});

skEl('dl-cancel').addEventListener('click', resetDealForm);
skEl('dl-save').addEventListener('click', async () => {
  const err = skEl('dl-error'), btn = skEl('dl-save');
  err.classList.add('hidden');
  const free = skEl('dl-free').checked;
  const payload = {
    title: skEl('dl-title').value.trim(),
    category: skEl('dl-category').value.trim(),
    description: skEl('dl-desc').value.trim(),
    details: skEl('dl-details').value.trim(),
    price: free ? 0 : (skEl('dl-price').value.trim() === '' ? null : Number(skEl('dl-price').value)),
    currency: skEl('dl-currency').value.trim() || 'FCFA',
    priceNote: skEl('dl-pricenote').value.trim(),
    linkUrl: skEl('dl-link').value.trim(),
    linkLabel: skEl('dl-linklabel').value.trim(),
    published: skEl('dl-published').checked,
    videos: dlVideos.map(v => ({ title: (v.title || '').trim(), url: (v.url || '').trim(), ...(v.publicId ? { publicId: v.publicId } : {}) })).filter(v => v.url)
  };
  const fail = (m) => { err.textContent = m; err.classList.remove('hidden'); };
  if (!payload.title) { skEl('dl-title').focus(); return fail('Donne un titre au bon plan.'); }
  if (payload.price !== null && (!Number.isInteger(payload.price) || payload.price < 0)) return fail('Le prix doit être un nombre entier (ou coche « gratuit »).');
  if (payload.linkUrl && !/^https?:\/\//i.test(payload.linkUrl)) return fail('Le lien doit commencer par https://');
  if (payload.videos.some(v => !/^https?:\/\//i.test(v.url))) return fail('Chaque lien vidéo doit commencer par https://');
  btn.disabled = true;
  try {
    const saved = editingDealId
      ? await api('/deals/' + editingDealId, { method: 'PUT', body: JSON.stringify(payload) })
      : await api('/deals', { method: 'POST', body: JSON.stringify(payload) });
    const i = deals.findIndex(x => x.id === saved.id);
    if (i >= 0) deals[i] = saved; else deals.push(saved);
    toast(editingDealId ? 'Bon plan mis à jour' : 'Bon plan ajouté');
    resetDealForm(); renderDeals(); renderAdminDeals();
  } catch (e) { fail(e.message); }
  finally { btn.disabled = false; }
});
renderDlVideos();
