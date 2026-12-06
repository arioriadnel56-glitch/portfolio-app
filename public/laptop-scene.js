// Scène isométrique de l'ordinateur portable (traits fins) : l'écran s'ouvre progressivement au survol,
// s'ouvre en grand au clic et laisse apparaître la grille de projets.
// Expose window.LaptopScene { open, close, toggle, isOpen, onChange, guard }.
(() => {
  const host = document.getElementById('laptop-scene');
  if (!host) return;

  /* ---------- Géométrie isométrique (1 unité monde = K px) ---------- */
  const K = 34, C = Math.cos(Math.PI / 6) * K, S = 0.5 * K;
  const W = 8, D = 5.4, H0 = 0.42;            // largeur, profondeur et épaisseur de la base
  const L = 5.0, T = 0.14, HY = 0.08;         // hauteur de l'écran, épaisseur du capot, retrait de la charnière
  const OX = 262, OY = 232;
  const P = (x, y, z) => [OX + (x - y) * C, OY + (x + y) * S - z * K];
  const f = n => n.toFixed(1);
  const pts = a => a.map(p => f(p[0]) + ',' + f(p[1])).join(' ');
  const poly = (a, cls = '', extra = '') => `<polygon points="${pts(a)}" class="${cls}" ${extra}/>`;
  const seg = (a, b, cls = '') => `<path d="M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}" class="${cls}"/>`;
  function box(x0, y0, z0, dx, dy, dz, cls = 'o1') {
    const x1 = x0 + dx, y1 = y0 + dy, z1 = z0 + dz;
    return poly([P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1)], 'occ ' + cls)
         + poly([P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1)], 'occ ' + cls)
         + poly([P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], 'occ ' + cls);
  }
  // rectangle posé sur la face supérieure de la base (z = H0)
  const flat = (x0, y0, x1, y1, z = H0) => [P(x0, y0, z), P(x1, y0, z), P(x1, y1, z), P(x0, y1, z)];

  /* ---------- Partie fixe : sol, base, clavier, pavé tactile, décor ---------- */
  let s = `<defs>
    <radialGradient id="lp-rg" gradientUnits="userSpaceOnUse" cx="${f(P(W / 2, D / 2, 0)[0])}" cy="${f(P(W / 2, D / 2, 0)[1] + 10)}" r="300">
      <stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#fff" stop-opacity=".5"/><stop offset="1" stop-color="#000"/>
    </radialGradient>
    <mask id="lp-fade" maskUnits="userSpaceOnUse" x="-100" y="-100" width="900" height="800"><rect x="-100" y="-100" width="900" height="800" fill="url(#lp-rg)" stroke="none"/></mask>
    <filter id="lp-blur" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="14"/></filter>
  </defs>`;

  let grid = '';
  for (let i = -3; i <= W + 3; i++) grid += seg(P(i, -3, 0), P(i, D + 3, 0));
  for (let j = -3; j <= D + 3; j++) grid += seg(P(-3, j, 0), P(W + 3, j, 0));
  s += `<g mask="url(#lp-fade)" class="o3">${grid}</g>`;

  // Tasse de café à droite (petit détail de bureau)
  s += box(W + 1.1, 1.3, 0, 0.75, 0.75, 0.85, 'o1');
  s += seg(P(W + 1.85, 1.55, 0.6), P(W + 2.2, 1.55, 0.6), 'o2') + seg(P(W + 2.2, 1.55, 0.6), P(W + 2.2, 1.55, 0.25), 'o2') + seg(P(W + 2.2, 1.55, 0.25), P(W + 1.85, 1.55, 0.25), 'o2');
  s += seg(P(W + 1.2, 1.4, 0.85), P(W + 1.75, 1.4, 0.85), 'o3');

  // Base : corps + dessus
  s += box(0, 0, 0, W, D, H0, 'o1');
  s += seg(P(0.15, D, 0.12), P(W - 0.15, D, 0.12), 'o4');                       // ligne de pied
  s += seg(P(W / 2 - 0.8, D, H0), P(W / 2 + 0.8, D, H0 - 0.07), 'o3');          // encoche d'ouverture
  s += poly(flat(0.18, 0.18, W - 0.18, D - 0.18), 'o3');                        // liseré du dessus

  // Clavier : 5 rangées de touches
  let keys = '';
  const KX0 = 0.62, KX1 = W - 0.62, KY0 = 0.55, rows = 5, rowH = 0.56;
  for (let r = 0; r < rows; r++) {
    const y0 = KY0 + r * rowH, y1 = y0 + rowH - 0.14;
    if (r < rows - 1) {
      const n = r === 0 ? 14 : 13;
      const kw = (KX1 - KX0) / n;
      for (let c = 0; c < n; c++) keys += poly(flat(KX0 + c * kw + 0.05, y0, KX0 + (c + 1) * kw - 0.05, y1), 'o3');
    } else {
      const kw = (KX1 - KX0) / 13;
      [[0, 1.4], [1.45, 2.4], [2.45, 8.5], [8.55, 9.5], [9.55, 10.5]].forEach(([a, b]) => {
        keys += poly(flat(KX0 + a * kw + 0.05, y0, KX0 + b * kw - 0.05, y1), 'o3');
      });
    }
  }
  s += `<g>${keys}</g>`;
  s += poly(flat(W / 2 - 1.3, 3.75, W / 2 + 1.3, D - 0.55), 'o2');               // pavé tactile
  // lueur de l'écran sur la base (visible quand l'écran s'allume)
  s += `<polygon id="lp-bloom" points="${pts(flat(0, 0, W, D))}" class="bloom"/>`;

  s += `<g id="lp-lid"></g>`;

  // Zone sensible (invisible) : silhouette de l'ordinateur ouvert
  const hull = [P(0, -1.0, H0 + L + 0.3), P(W, -1.0, H0 + L + 0.3), P(W, D + 0.2, 0), P(0, D + 0.2, 0)];
  s += `<polygon id="lp-hit" points="${pts(hull)}" style="fill:transparent;stroke:none;pointer-events:all;cursor:pointer"/>`;

  host.innerHTML = '<svg viewBox="0 0 640 540" aria-hidden="true" focusable="false"></svg>';
  const svg = host.firstChild;
  svg.innerHTML = s;
  const lid = document.getElementById('lp-lid');

  /* ---------- Capot + écran (recalculés à chaque image) ---------- */
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const PHI_AJAR = 64 * Math.PI / 180, PHI_FULL = 106 * Math.PI / 180;

  // Point du capot : x le long de la charnière, u le long de l'écran, off = épaisseur (vers l'extérieur)
  function lidPt(phi, x, u, off) {
    const c = Math.cos(phi), sn = Math.sin(phi);
    return P(x, HY + u * c - off * sn, H0 + 0.04 + u * sn + off * c);
  }

  // Mini-interface : barre de titre + 2 rangées de 3 cartes de projets (image + deux lignes)
  function screenContent(phi, k) {
    const Q = (x, u) => lidPt(phi, x, u, 0);
    const rect = (x0, u0, x1, u1, cls = 'o2', extra = '') => poly([Q(x0, u0), Q(x1, u0), Q(x1, u1), Q(x0, u1)], cls, extra);
    const line = (x0, x1, u, cls = 'o3') => seg(Q(x0, u), Q(x1, u), cls);
    let g = '';
    const X0 = 0.55, X1 = W - 0.55, U1 = L - 0.5;
    // barre supérieure : pastilles + champ
    [0.18, 0.4, 0.62].forEach(dx => { g += rect(X0 + dx - 0.07, U1 - 0.07, X0 + dx + 0.07, U1 + 0.07 - 0.0, 'o3'); });
    g += rect(X0 + 1.1, U1 - 0.1, X1, U1 + 0.1, 'o3');
    // cartes
    const cols = 3, gap = 0.32, cw = (X1 - X0 - gap * (cols - 1)) / cols;
    const rowsU = [[2.35, 4.05], [0.55, 2.2]];
    let n = 0;
    rowsU.forEach(([ua, ub]) => {
      for (let c = 0; c < cols; c++) {
        const xa = X0 + c * (cw + gap), xb = xa + cw;
        const imgTop = ub, imgBot = ua + (ub - ua) * 0.42;
        g += rect(xa, ua, xb, ub, 'o2');
        g += rect(xa + 0.1, imgBot, xb - 0.1, imgTop - 0.1, n % 2 ? 'o3' : 'o2', n === 0 ? 'style="fill:var(--accent);fill-opacity:.22"' : '');
        // petit relief dans l'image
        g += seg(Q(xa + 0.1, imgBot), Q(xa + cw * 0.38, imgBot + (imgTop - imgBot) * 0.55), 'o3') + seg(Q(xa + cw * 0.38, imgBot + (imgTop - imgBot) * 0.55), Q(xa + cw * 0.62, imgBot + (imgTop - imgBot) * 0.3), 'o3') + seg(Q(xa + cw * 0.62, imgBot + (imgTop - imgBot) * 0.3), Q(xb - 0.1, imgBot + (imgTop - imgBot) * 0.62), 'o3');
        g += line(xa + 0.12, xb - 0.35, imgBot - 0.2, 'o2') + line(xa + 0.12, xb - 0.7, imgBot - 0.4, 'o4');
        n++;
      }
    });
    return `<g style="opacity:${k.toFixed(3)}">${g}</g>`;
  }

  function drawLid(phi, a) {
    const A = (u, x, off) => lidPt(phi, x, u, off);
    const innerQ = [A(0, 0, 0), A(0, W, 0), A(L, W, 0), A(L, 0, 0)];
    const outerQ = [A(0, 0, T), A(0, W, T), A(L, W, T), A(L, 0, T)];
    const right = [A(0, W, 0), A(L, W, 0), A(L, W, T), A(0, W, T)];
    const topE = [A(L, 0, 0), A(L, W, 0), A(L, W, T), A(L, 0, T)];
    const innerVisible = Math.sin(phi) - Math.cos(phi) > 0.04;
    let out = '';
    if (innerVisible) {
      out += poly(outerQ, 'occ o2') + poly(topE, 'occ o1') + poly(right, 'occ o1') + poly(innerQ, 'occ o1');
      const b = 0.3;
      const scr = [A(b, b, 0), A(b, W - b, 0), A(L - b, W - b, 0), A(L - b, b, 0)];
      // écran : éteint (fond) → allumé (halo orange)
      out += poly(scr, 'occ screen o2');
      out += `<polygon points="${pts(scr)}" style="fill:var(--accent);stroke:none;opacity:${(a * 0.12).toFixed(3)}"/>`;
      out += screenContent(phi, smooth(0.5, 0.95, a));
      out += seg(A(0.15, W / 2 - 0.2, 0), A(0.15, W / 2 + 0.2, 0), 'o3');          // caméra
    } else {
      out += poly(innerQ, 'occ o2') + poly(topE, 'occ o1') + poly(right, 'occ o1') + poly(outerQ, 'occ o1');
      // capot fermé : liseré + pastille ronde au centre
      const b = 0.25;
      out += poly([A(b, b, T), A(b, W - b, T), A(L - b, W - b, T), A(L - b, b, T)], 'o4');
      const c = A(L / 2, W / 2, T);
      out += `<ellipse cx="${f(c[0])}" cy="${f(c[1])}" rx="11" ry="6.4" class="o2"/><ellipse cx="${f(c[0])}" cy="${f(c[1])}" rx="4.4" ry="2.5" class="o3"/>`;
    }
    lid.innerHTML = out;
  }

  /* ---------- Animation : v = entrouvert (survol), e = ouvert en grand (clic) ---------- */
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const Tg = { v: 0, e: 0 }, cur = { v: 0, e: 0 };
  let raf = 0, last = 0;
  const ease = t => t * t * (3 - 2 * t);
  const bloom = document.getElementById('lp-bloom');
  function render() {
    const phi = PHI_AJAR * ease(cur.v) + (PHI_FULL - PHI_AJAR) * ease(cur.e);
    const a = clamp(phi / PHI_FULL, 0, 1);
    svg.style.setProperty('--a', a.toFixed(3));
    bloom.style.opacity = (a * a * 0.12).toFixed(3);
    drawLid(phi, a);
  }
  function tick(t) {
    const dt = Math.min(0.05, last ? (t - last) / 1000 : 0.016); last = t;
    let moving = false;
    for (const k of ['v', 'e']) {
      // ouverture lente (progressive), fermeture un peu plus vive
      const tau = reduce.matches ? 0.02 : (Tg[k] > cur[k] ? 0.4 : 0.26);
      cur[k] += (Tg[k] - cur[k]) * (1 - Math.exp(-dt / tau));
      if (Math.abs(Tg[k] - cur[k]) < 0.002) cur[k] = Tg[k]; else moving = true;
    }
    render();
    if (moving) raf = requestAnimationFrame(tick); else { raf = 0; last = 0; }
  }
  function kick() { if (!raf) { last = 0; raf = requestAnimationFrame(tick); } }

  /* ---------- État + interactions ---------- */
  let hover = false, entered = false; const listeners = [];
  const sync = () => { Tg.e = entered ? 1 : 0; Tg.v = (hover || entered) ? 1 : 0; host.classList.toggle('is-entered', entered); kick(); };
  const api = {
    isOpen: () => entered,
    open() { if (entered) return; if (api.guard && !api.guard()) return; entered = true; sync(); listeners.forEach(fn => fn(true)); },
    close() { if (!entered) return; entered = false; sync(); listeners.forEach(fn => fn(false)); },
    toggle() { entered ? api.close() : api.open(); },
    onChange(fn) { listeners.push(fn); }
  };
  window.LaptopScene = api;

  const hit = document.getElementById('lp-hit');
  let touchAjar = false;
  hit.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') { hover = true; sync(); } });
  hit.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') { hover = false; sync(); } });
  hit.addEventListener('click', e => {
    if (e.pointerType === 'touch' && !touchAjar && !entered) { touchAjar = true; hover = true; sync(); return; } // 1er toucher : entrouvre
    api.toggle();
  });
  document.addEventListener('pointerdown', e => { if (e.pointerType === 'touch' && !host.contains(e.target) && touchAjar && !entered) { touchAjar = false; hover = false; sync(); } });
  host.addEventListener('focus', () => { hover = true; sync(); });
  host.addEventListener('blur', () => { hover = false; sync(); });
  host.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); api.toggle(); } });

  render();
})();
