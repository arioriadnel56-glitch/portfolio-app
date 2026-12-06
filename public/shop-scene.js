// Scène isométrique de la bibliothèque (traits fins) : enseigne qui s'allume au survol, porte qui s'ouvre au clic.
// Expose window.ShopScene { open, close, toggle, isOpen, onChange }.
(() => {
  const host = document.getElementById('shop-scene');
  if (!host) return;
  /* ---------- Géométrie isométrique ---------- */
  const K = 34, C = Math.cos(Math.PI / 6) * K, S = 0.5 * K;      // 1 unité monde = K px
  const W = 8, D = 6, H = 5, HP = 5.35;                          // largeur, profondeur, hauteur, hauteur avec acrotère
  const OX = 350 - ((W - D) / 2) * C, OY = 62 + (HP + 0.9) * K;
  const P = (x, y, z) => [OX + (x - y) * C, OY + (x + y) * S - z * K];
  const f = n => n.toFixed(1);
  const pts = a => a.map(p => f(p[0]) + ',' + f(p[1])).join(' ');
  const poly = (a, cls = '', extra = '') => `<polygon points="${pts(a)}" class="${cls}" ${extra}/>`;
  const seg = (a, b, cls = '') => `<path d="M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}" class="${cls}"/>`;
  const path = (d, cls = '') => `<path d="${d}" class="${cls}"/>`;
  let seed = 7; const rnd = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

  // Parallélépipède : seules les 3 faces visibles (opaques pour cacher ce qui est derrière)
  function box(x0, y0, z0, dx, dy, dz, cls = 'o1') {
    const x1 = x0 + dx, y1 = y0 + dy, z1 = z0 + dz;
    return poly([P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1)], 'occ ' + cls)
         + poly([P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1)], 'occ ' + cls)
         + poly([P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], 'occ ' + cls);
  }

  /* ---------- Éléments de la scène ---------- */
  const XH = 4.7, DW = 1.6, DH = 3.0;                            // porte : charnière, largeur, hauteur
  const doorPt = (u, z, th) => P(XH + u * DW * Math.cos(th), D - u * DW * Math.sin(th), z);   // la porte s'entrouvre vers l'intérieur
  const aperture = [P(XH, D, 0), P(XH + DW, D, 0), P(XH + DW, D, DH), P(XH, D, DH)];

  let s = '';
  s += `<defs>
    <filter id="hs-blur" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="3.2"/></filter>
    <filter id="hs-blur2" x="-40%" y="-80%" width="180%" height="260%"><feGaussianBlur stdDeviation="9"/></filter>
    <radialGradient id="hs-rg" gradientUnits="userSpaceOnUse" cx="${f(P(W/2,D/2,0)[0])}" cy="${f(P(W/2,D/2,0)[1] + 20)}" r="290">
      <stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#000"/>
    </radialGradient>
    <mask id="hs-fade" maskUnits="userSpaceOnUse" x="-100" y="-100" width="900" height="800"><rect x="-100" y="-100" width="900" height="800" fill="url(#hs-rg)" stroke="none"/></mask>
    <clipPath id="hs-clipDoor"><polygon points="${pts(aperture)}"/></clipPath>`;

  // Fenêtre (face droite de l'écran, plan x = W)
  const WY0 = 1.0, WY1 = 5.0, WZ0 = 1.1, WZ1 = 3.9, IN = 0.13;
  const glassR = [P(W, WY0 + IN, WZ0 + IN), P(W, WY1 - IN, WZ0 + IN), P(W, WY1 - IN, WZ1 - IN), P(W, WY0 + IN, WZ1 - IN)];
  s += `<clipPath id="hs-clipGlass"><polygon points="${pts(glassR)}"/></clipPath>`;

  // Enseigne (face gauche de l'écran, plan y = D + 0.22) — définie une fois, réutilisée en 3 versions
  const SX0 = 3.3, SX1 = 7.5, SZ0 = 3.4, SZ1 = 4.7, SY = D + 0.22, SIN = 0.12;
  const sc = P((SX0 + SX1) / 2, SY, (SZ0 + SZ1) / 2);
  const signArt =
      poly([P(SX0, SY, SZ0), P(SX1, SY, SZ0), P(SX1, SY, SZ1), P(SX0, SY, SZ1)])
    + poly([P(SX0 + SIN, SY, SZ0 + SIN), P(SX1 - SIN, SY, SZ0 + SIN), P(SX1 - SIN, SY, SZ1 - SIN), P(SX0 + SIN, SY, SZ1 - SIN)])
    + `<g transform="matrix(0.866 0.5 0 1 ${f(sc[0])} ${f(sc[1])})"><text x="0" y="1" text-anchor="middle" dominant-baseline="central" font-size="11.5" letter-spacing="1.4">BIBLIOTHÈQUE</text></g>`;
  s += `<g id="hs-signArt">${signArt}</g></defs>`;

  // 1. Sol : quadrillage fin qui s'estompe
  let grid = '';
  for (let i = -4; i <= W + 4; i++) grid += seg(P(i, -4, 0), P(i, D + 4, 0));
  for (let j = -4; j <= D + 4; j++) grid += seg(P(-4, j, 0), P(W + 4, j, 0));
  s += `<g mask="url(#hs-fade)" class="o3">${grid}</g>`;

  // 2. Lumière qui s'étale devant la porte (hachures, visibles seulement ouverte)
  let spill = '';
  const xc = XH + DW / 2;
  for (let x = XH + 0.12; x <= XH + DW - 0.1; x += 0.2) spill += seg(P(x, D + 0.55, 0), P(xc + (x - xc) * 1.9, D + 2.7, 0));
  s += `<g id="hs-spill" class="spill o2" style="opacity:calc(var(--a,0) * .6 + var(--e,0) * .3)">${spill}</g>`;

  // 3. Bâtiment : corps + acrotère
  s += box(0, 0, 0, W, D, HP, 'o1');
  const CORN = HP - 0.55, PLINTH = 0.32;
  s += seg(P(0, D, CORN), P(W, D, CORN), 'o3') + seg(P(W, D, CORN), P(W, 0, CORN), 'o3');
  s += seg(P(0, D, PLINTH), P(W, D, PLINTH), 'o3') + seg(P(W, D, PLINTH), P(W, 0, PLINTH), 'o3');
  const R = 0.3; // rebord intérieur de l'acrotère
  s += poly([P(R, R, HP), P(W - R, R, HP), P(W - R, D - R, HP), P(R, D - R, HP)], 'o2');
  // ombre propre (hachures verticales) sur la face droite de l'écran, hors fenêtre
  let hatch = '';
  for (let y = 0.35; y < D; y += 0.4) hatch += seg(P(W, y, PLINTH + 0.1), P(W, y, CORN - 0.1));
  s += `<g class="o4">${hatch}</g>`;

  // Toit : bouche d'aération + mât et fanion
  s += box(3.4, 1.0, H, 1.6, 1.2, 0.75, 'o2');
  s += seg(P(3.6, 1.0 + 1.2 + 0.001, H + 0.75), P(3.6, 2.2, H + 0.75), 'o3');
  const pole0 = P(0.9, D - 0.9, H), pole1 = P(0.9, D - 0.9, H + 1.9);
  s += seg(pole0, pole1, 'o1');
  s += poly([pole1, P(0.9 + 1.0, D - 0.9, H + 1.75), P(0.9, D - 0.9, H + 1.45)], 'o1');

  // 4. Face droite de l'écran (plan x = W) : vitrine pleine de livres
  s += poly([P(W, WY0, WZ0), P(W, WY1, WZ0), P(W, WY1, WZ1), P(W, WY0, WZ1)], 'occ o1');
  s += poly(glassR, 'occ o2');
  let shelves = '';
  const WX = W - 0.35;
  [[1.55, .58], [2.45, .58], [3.25, .5]].forEach(([z, mh]) => {
    shelves += seg(P(WX, WY0 + IN, z), P(WX, WY1 - IN, z), 'o2');
    for (let y = WY0 + IN + 0.12; y < WY1 - IN - 0.2; y += 0.17 + rnd() * 0.09) {
      const h = 0.3 + rnd() * (mh - 0.3), w = 0.1 + rnd() * 0.05;
      shelves += poly([P(WX, y, z), P(WX, y + w, z), P(WX, y + w, z + h), P(WX, y, z + h)], 'o2');
    }
  });
  s += `<g id="hs-books" clip-path="url(#hs-clipGlass)">${shelves}</g>`;
  s += seg(P(W, (WY0 + WY1) / 2, WZ0 + IN), P(W, (WY0 + WY1) / 2, WZ1 - IN), 'o1');          // meneau
  s += seg(P(W, WY0 - 0.15, WZ0 - 0.1), P(W, WY1 + 0.15, WZ0 - 0.1), 'o2');                  // appui
  s += seg(P(W, WY0 + 0.2, WZ1 - IN - 0.02), P(W, WY0 + 1.1, WZ1 - IN - 0.02), 'o4');        // reflet
  s += seg(P(W, WY0 + 0.45, WZ1 - IN - 0.02), P(W, WY0 + 1.9, WZ1 - IN - 0.02 - 0.0), 'o4');

  // 5. Face gauche de l'écran (plan y = D) : vitrine liseuse
  const TX0 = 0.9, TX1 = 3.2, TZ0 = 1.1, TZ1 = 3.5;
  s += poly([P(TX0, D, TZ0), P(TX1, D, TZ0), P(TX1, D, TZ1), P(TX0, D, TZ1)], 'occ o1');
  s += poly([P(TX0 + IN, D, TZ0 + IN), P(TX1 - IN, D, TZ0 + IN), P(TX1 - IN, D, TZ1 - IN), P(TX0 + IN, D, TZ1 - IN)], 'o3');
  s += seg(P(TX0 - 0.15, D, TZ0 - 0.1), P(TX1 + 0.15, D, TZ0 - 0.1), 'o2');
  // liseuse posée sur son pied
  const dy = D - 0.35;
  s += poly([P(1.75, dy, 1.75), P(2.45, dy, 1.75), P(2.45, dy, 3.05), P(1.75, dy, 3.05)], 'occ o1');
  s += poly([P(1.83, dy, 1.95), P(2.37, dy, 1.95), P(2.37, dy, 2.97), P(1.83, dy, 2.97)], 'o3');
  [2.78, 2.6, 2.42, 2.24].forEach((z, i) => { s += seg(P(1.92, dy, z), P(i === 3 ? 2.1 : 2.28, dy, z), 'o2'); });
  s += seg(P(1.97, dy, 1.75), P(1.97, dy, 1.5), 'o2') + seg(P(2.23, dy, 1.75), P(2.23, dy, 1.5), 'o2') + seg(P(1.8, dy, 1.5), P(2.4, dy, 1.5), 'o2');
  s += seg(P(TX0 + 0.3, D, TZ1 - IN - 0.02), P(TX0 + 0.9, D, TZ1 - IN - 0.02), 'o4');

  // 6. Porte : cadre, intérieur (visible quand elle s'ouvre), vantail animé
  s += poly([P(XH - 0.12, D, 0), P(XH + DW + 0.12, D, 0), P(XH + DW + 0.12, D, DH + 0.12), P(XH - 0.12, D, DH + 0.12)], 'occ o1');
  s += poly(aperture, 'occ o2');
  s += `<polygon points="${pts(aperture)}" style="fill:var(--accent);stroke:none;opacity:calc(var(--a,0) * .13 + var(--e,0) * .14)"/>`;
  let inner = '';
  const IY = D - 1.5;
  [0.65, 1.45, 2.25].forEach(z => {
    inner += seg(P(XH, IY, z), P(XH + DW, IY, z), 'o2');
    for (let x = XH + 0.08; x < XH + DW - 0.1; x += 0.12 + rnd() * 0.07) {
      const h = 0.26 + rnd() * 0.3, w = 0.08 + rnd() * 0.04;
      inner += poly([P(x, IY, z), P(x + w, IY, z), P(x + w, IY, z + h), P(x, IY, z + h)], 'o3');
    }
  });
  inner += seg(P(XH, IY, 0), P(XH + DW, IY, 0), 'o3') + seg(P(XH, IY, DH), P(XH + DW, IY, DH), 'o3');
  s += `<g clip-path="url(#hs-clipDoor)" style="opacity:calc(.35 + var(--a,0) * .65)">${inner}</g>`;
  s += seg(P(XH - 0.25, D, DH + 0.2), P(XH + DW + 0.25, D, DH + 0.2), 'o2');                // linteau
  s += `<g id="hs-leaf" clip-path="url(#hs-clipDoor)"></g>`;

  // 7. Enseigne : support + 3 couches (base / halo / flamme chaude)
  [[SX0 + 0.35, SZ1], [SX1 - 0.35, SZ1], [SX0 + 0.35, SZ0], [SX1 - 0.35, SZ0]].forEach(([x, z]) => { s += seg(P(x, D, z), P(x, SY, z), 'o2'); });
  s += poly([P(SX0, SY, SZ0), P(SX1, SY, SZ0), P(SX1, SY, SZ1), P(SX0, SY, SZ1)], 'occ o1', 'stroke="none"');
  s += `<polygon class="bloom" points="${pts([P(SX0, SY, SZ0), P(SX1, SY, SZ0), P(SX1, SY, SZ1), P(SX0, SY, SZ1)])}"/>`;
  s += `<use href="#hs-signArt" style="color:var(--ink)" class="o1"/>`;
  s += `<use href="#hs-signArt" class="halo"/>`;
  s += `<use href="#hs-signArt" class="warm"/>`;

  // 8. Devant : marche, pile de livres, plante en pot
  s += box(XH - 0.3, D, 0, DW + 0.6, 0.55, 0.14, 'o1');
  s += box(2.3, D + 0.7, 0, 1.0, 0.72, 0.13, 'o1') + box(2.38, D + 0.74, 0.13, 0.9, 0.66, 0.12, 'o1') + box(2.28, D + 0.72, 0.25, 0.95, 0.7, 0.11, 'o1');
  s += seg(P(3.3, D + 0.9, 0.06), P(3.3, D + 1.42, 0.06), 'o3');
  const px = 0.5, py = D + 0.45;
  s += box(px, py, 0, 0.6, 0.6, 0.55, 'o1');
  const top = P(px + 0.3, py + 0.3, 0.55);
  [[-34, -62, .9], [-8, -78, .8], [22, -66, 1.0], [40, -40, .8], [-46, -30, .7], [6, -48, .9]].forEach(([dx, dyy, k]) => {
    const ex = top[0] + dx * k, ey = top[1] + dyy * k;
    s += path(`M${f(top[0])} ${f(top[1])}Q${f(top[0] + dx * 0.15)} ${f(top[1] + dyy * 0.7)} ${f(ex)} ${f(ey)}Q${f(top[0] + dx * 0.75)} ${f(top[1] + dyy * 0.3)} ${f(top[0])} ${f(top[1])}`, 'o1');
  });

  // 9. Lampadaire discret, côté droit
  const LX = W + 1.3, LY = 1.2;
  s += seg(P(LX, LY, 0.12), P(LX, LY, 4.2), 'o2') + box(LX - 0.2, LY - 0.2, 0, 0.4, 0.4, 0.12, 'o2') + box(LX - 0.18, LY - 0.18, 4.2, 0.36, 0.36, 0.42, 'o1');
  s += seg(P(LX, LY, 4.62), P(LX, LY, 4.8), 'o2');

  // 10. Zone sensible (invisible) : silhouette de la bibliothèque + marche + enseigne
  const doorZone = [P(XH - 0.15, D, 0), P(XH + DW + 0.15, D, 0), P(XH + DW + 0.15, D, DH + 0.15), P(XH - 0.15, D, DH + 0.15)];
  const hull = [P(0, 0, HP + 0.8), P(W, 0, HP), P(W, 0, 0), P(W, D, 0), P(XH + DW + 0.3, D + 0.6, 0), P(XH - 0.3, D + 0.6, 0), P(0, D, 0), P(0, D, HP)];
  s += `<polygon id="hs-hit" points="${pts(hull)}" style="fill:transparent;stroke:none;pointer-events:all"/>`;
  s += `<polygon id="hs-door" points="${pts(doorZone)}" style="fill:transparent;stroke:none;pointer-events:all;cursor:pointer"/>`;

  host.innerHTML = '<svg viewBox="0 0 700 590" aria-hidden="true" focusable="false"></svg>';
  const svg = host.firstChild;
  svg.innerHTML = s;
  const leaf = document.getElementById('hs-leaf');

  /* ---------- Vantail de porte (recalculé à chaque image) ---------- */
  const THAJAR = 30 * Math.PI / 180, THFULL = 84 * Math.PI / 180;
  function drawLeaf(th) {
    const q = (u, z) => doorPt(u, z, th);
    const rect = (u0, z0, u1, z1) => [q(u0, z0), q(u1, z0), q(u1, z1), q(u0, z1)];
    const kn = q(0.86, 1.4);
    leaf.innerHTML =
        poly(rect(0, 0, 1, DH), 'occ o1')
      + poly(rect(0.16, 0.28, 0.84, 1.25), 'o2')
      + poly(rect(0.16, 1.55, 0.84, 2.72), 'o2')
      + seg(q(0.26, 1.7), q(0.52, 2.62), 'o4') + seg(q(0.4, 1.7), q(0.66, 2.62), 'o4')
      + `<ellipse cx="${f(kn[0])}" cy="${f(kn[1])}" rx="2.2" ry="2.2" class="o1"/>`;
  }

  /* ---------- Animation : v = entrouverte (0..1), e = entrée complète (0..1), lissées ---------- */
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const T = { v: 0, e: 0 }, cur = { v: 0, e: 0 };
  let raf = 0, last = 0;
  const ease = t => t * t * (3 - 2 * t);
  function render() {
    const glow = cur.v * (2 - cur.v);
    svg.style.setProperty('--a', glow.toFixed(3));
    svg.style.setProperty('--e', cur.e.toFixed(3));
    drawLeaf(THAJAR * ease(cur.v) + (THFULL - THAJAR) * ease(cur.e));
  }
  function tick(t) {
    const dt = Math.min(0.05, last ? (t - last) / 1000 : 0.016); last = t;
    let moving = false;
    for (const k of ['v', 'e']) {
      const tau = reduce.matches ? 0.02 : (T[k] > cur[k] ? 0.22 : 0.3);
      cur[k] += (T[k] - cur[k]) * (1 - Math.exp(-dt / tau));
      if (Math.abs(T[k] - cur[k]) < 0.002) cur[k] = T[k]; else moving = true;
    }
    render();
    if (moving) raf = requestAnimationFrame(tick); else { raf = 0; last = 0; }
  }
  function kick() { if (!raf) { last = 0; raf = requestAnimationFrame(tick); } }

  /* ---------- État + interactions ---------- */
  let hover = false, entered = false; const listeners = [];
  const sync = () => { T.e = entered ? 1 : 0; T.v = (hover || entered) ? 1 : 0; host.classList.toggle('is-entered', entered); kick(); };
  const api = {
    isOpen: () => entered,
    open() { if (entered) return; if (api.guard && !api.guard()) return; entered = true; sync(); listeners.forEach(f => f(true)); },
    close() { if (!entered) return; entered = false; sync(); listeners.forEach(f => f(false)); },
    toggle() { entered ? api.close() : api.open(); },
    onChange(f) { listeners.push(f); }
  };
  window.ShopScene = api;

  const hit = document.getElementById('hs-hit'), door = document.getElementById('hs-door');
  let touchAjar = false;
  const zone = [hit, door];
  zone.forEach(el => {
    el.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') { hover = true; sync(); } });
    el.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') { hover = false; sync(); } });
  });
  door.addEventListener('click', e => { e.stopPropagation(); api.toggle(); });
  hit.addEventListener('click', e => { if (e.pointerType === 'touch') { touchAjar = !touchAjar; hover = touchAjar; sync(); } });
  document.addEventListener('pointerdown', e => { if (e.pointerType === 'touch' && !host.contains(e.target) && touchAjar) { touchAjar = false; hover = false; sync(); } });
  host.addEventListener('focus', () => { hover = true; sync(); });
  host.addEventListener('blur', () => { hover = false; sync(); });
  host.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); api.toggle(); } });

  render();
})();
