/* Représentations spatiales — « À toi de tourner » : l'étudiant fait tourner la molécule (doigt ou souris)
   jusqu'à la placer sur le calque de la projection de Fischer (chaîne vers l'arrière, substituants vers l'avant). */
(() => {
  const $ = id => document.getElementById(id);
  const SC = 62, SEUIL = 28 * Math.PI / 180;
  let D = null, Q = null, anim = null, fini = false, minuteur = null;

  // petites opérations sur les matrices 3×3
  const mm = (A, B) => A.map((r, i) => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
  const tr = A => [0, 1, 2].map(i => [0, 1, 2].map(j => A[j][i]));
  const mv = (A, v) => A.map(r => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
  const Ry = a => [[Math.cos(a), 0, Math.sin(a)], [0, 1, 0], [-Math.sin(a), 0, Math.cos(a)]];
  const Rx = a => [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]];
  function axeAng(E) {
    const a = Math.acos(Math.max(-1, Math.min(1, (E[0][0] + E[1][1] + E[2][2] - 1) / 2)));
    const v = [E[2][1] - E[1][2], E[0][2] - E[2][0], E[1][0] - E[0][1]], n = Math.hypot(...v);
    return { a, u: n > 1e-9 ? v.map(x => x / n) : [0, 1, 0] };
  }
  function Raa(u, a) {
    const [x, y, z] = u, c = Math.cos(a), s = Math.sin(a), C = 1 - c;
    return [[c + x * x * C, x * y * C - z * s, x * z * C + y * s], [y * x * C + z * s, c + y * y * C, y * z * C - x * s], [z * x * C - y * s, z * y * C + x * s, c + z * z * C]];
  }
  const positions = M => D.P0.map(p => { const v = mv(M, [p[0] - D.cG[0], p[1] - D.cG[1], p[2] - D.cG[2]]); return [v[0] + D.cG[0], v[1] + D.cG[1], v[2] + D.cG[2]]; });

  // calque : positions de la croix de Fischer (orientation cible)
  function calque(box) {
    const fr = Anim.projeter(D.M, positions(D.T), {}), N = fr.noeuds, c = N[D.centre], ok = fini ? ' ok' : '';
    let s = `<g class="calque${ok}">`;
    const marque = (k, txt) => {
      const p = N[k], dx = p.x - c.x, dy = p.y - c.y, l = Math.hypot(dx, dy) || 1;
      const lx = p.x + dx / l * 44, ly = p.y + dy / l * 28 + 4;
      s += `<line x1="${c.x}" y1="${c.y}" x2="${p.x}" y2="${p.y}"/><circle cx="${p.x}" cy="${p.y}" r="17"/><text x="${lx}" y="${ly}" text-anchor="middle">${txt}</text>`;
    };
    marque(D.haut, 'arrière'); marque(D.bas, 'arrière'); D.subs.forEach(k => marque(k, 'avant'));
    return s + `<circle class="centre" cx="${c.x}" cy="${c.y}" r="4"/></g>`;
  }
  function boite() {
    const r = Math.max(...D.P0.map(p => Math.hypot(p[0] - D.cG[0], p[1] - D.cG[1], p[2] - D.cG[2]))) * SC + 46;
    return [D.cG[0] * SC - r, -D.cG[1] * SC - r, D.cG[0] * SC + r, -D.cG[1] * SC + r];
  }
  function rendre() {
    const box = boite(), fr = Anim.projeter(D.M, positions(Q), { chaine: true });
    let svg = Anim.dessiner(fr, box);
    svg = svg.replace(/(<svg[^>]*>)/, '$1' + calque(box));
    $('manip-dessin').innerHTML = svg;
    conseil();
  }
  // écart à l'orientation cible et conseil donné à l'étudiant
  function ecart() { return axeAng(mm(D.T, tr(Q))).a; }
  function conseil() {
    if (fini) return;
    const P = positions(Q), c = P[D.centre], h = P[D.haut], b = P[D.bas], m = $('manip-msg');
    const vers = (p) => { const v = [p[0] - c[0], p[1] - c[1], p[2] - c[2]], n = Math.hypot(...v); return v.map(x => x / n); };
    const vh = vers(h), vb = vers(b), nomH = D.M.noeuds[D.haut].t.replace(/<[^>]+>/g, '');
    let t;
    if (vh[1] < 0.35) t = `Amène le groupe ${nomH} (atome de carbone le plus oxydé) vers le haut.`;
    else if (vh[2] > -0.15 || vb[2] > -0.15) t = 'La chaîne carbonée doit partir vers l’arrière (traits hachurés en haut et en bas).';
    else if (D.subs.some(k => vers(P[k])[2] < 0.15)) t = 'Les deux substituants doivent pointer vers l’avant (traits gras à gauche et à droite).';
    else t = 'Presque ! Ajuste encore un peu pour te caler sur le calque.';
    m.textContent = t;
  }

  // glisser pour tourner (« boule virtuelle ») : le point attrapé suit le doigt ; près du bord, la molécule tourne dans le plan de l'écran
  let dern = null, geo = null;
  function surBoule(e) {
    const r = geo.r, x = (e.clientX - geo.cx) / r, y = -(e.clientY - geo.cy) / r, d2 = x * x + y * y;
    if (d2 <= 1) return [x, y, Math.sqrt(1 - d2)];
    const n = Math.sqrt(d2); return [x / n, y / n, 0];
  }
  function debut(e) {
    if (fini || anim || !D) return;
    const svg = $('manip-dessin').querySelector('svg'); if (!svg) return;
    // coordonnées réelles du dessin à l'écran (le SVG peut être centré avec des marges)
    const M = svg.getScreenCTM(), pt = svg.createSVGPoint(); pt.x = D.cG[0] * SC; pt.y = -D.cG[1] * SC;
    const c = pt.matrixTransform(M), rayon = Math.max(...D.P0.map(p => Math.hypot(p[0] - D.cG[0], p[1] - D.cG[1], p[2] - D.cG[2]))) * SC;
    geo = { cx: c.x, cy: c.y, r: rayon * 1.15 * M.a };
    dern = surBoule(e); e.target.setPointerCapture && e.target.setPointerCapture(e.pointerId);
  }
  function bouge(e) {
    if (!dern) return;
    const v = surBoule(e), c = [dern[1] * v[2] - dern[2] * v[1], dern[2] * v[0] - dern[0] * v[2], dern[0] * v[1] - dern[1] * v[0]];
    const sn = Math.hypot(...c), cs = dern[0] * v[0] + dern[1] * v[1] + dern[2] * v[2];
    if (sn > 1e-6) { Q = mm(Raa(c.map(x => x / sn), Math.atan2(sn, cs)), Q); rendre(); }
    dern = v;
  }
  function finGeste() {
    if (!dern) return; dern = null;
    if (ecart() < SEUIL) caler();
  }
  function caler() {
    const { u, a } = axeAng(mm(D.T, tr(Q))), Q0 = Q, t0 = performance.now();
    const pas = ts => {
      const t = Math.min(1, (ts - t0) / 450);
      Q = mm(Raa(u, a * t), Q0); rendre();
      if (t < 1) anim = requestAnimationFrame(pas); else { anim = null; Q = D.T; reussite(); }
    };
    anim = requestAnimationFrame(pas);
  }
  // une fois calée, la molécule se transforme doucement en projection de Fischer, au même endroit
  function reussite() {
    fini = true; rendre();
    $('manip-msg').innerHTML = '<b>Bravo !</b> La chaîne carbonée part vers l’arrière, les substituants pointent vers toi. On écrase maintenant la molécule sur la feuille…';
    const A = Anim.cramFischer(StereoApp.etat.mol);
    if (A.erreur) return;
    const i0 = A.etapes.findIndex(e => /^Projection sur le plan/.test(e.legende)), et = A.etapes.slice(i0 < 0 ? A.etapes.length - 1 : i0);
    const box = boite(); let k = 0, t0 = null;
    const pas = ts => {
      if (t0 === null) t0 = ts;
      const e = et[k], d = (e.duree || 2) * 1000, t = Math.min(1, (ts - t0) / d);
      $('manip-dessin').innerHTML = Anim.dessiner(e.f(t), box);
      if (t < 1) { anim = requestAnimationFrame(pas); return; }
      k++; t0 = null;
      if (k < et.length) { anim = requestAnimationFrame(pas); return; }
      anim = null;
      $('manip-msg').innerHTML = '<b>Bravo !</b> ' + et[et.length - 1].legende;
    };
    minuteur = setTimeout(() => { anim = requestAnimationFrame(pas); }, 600);
  }

  // le mode n'est proposé que pour les molécules dont la projection de Fischer est d'usage : acides α-aminés et glycéraldéhyde
  const brut = t => String(t || '').replace(/<[^>]+>/g, '').replace(/[₀-₉0-9]/g, '');
  function eligible(mol) {
    if (!mol) return false;
    const r = Anim.preparerManip(mol); if (r.erreur) return false;
    const h = brut(r.M.noeuds[r.haut].t), b = brut(r.M.noeuds[r.bas].t), subs = r.subs.map(k => brut(r.M.noeuds[k].t));
    const amine = h === 'COOH' && subs.some(x => x === 'NH' || x === 'HN');
    const ose = h === 'CHO' && /^(CHOH|HOCH)$/.test(b) && subs.some(x => x === 'OH' || x === 'HO');
    return amine || ose;
  }
  function majBouton() {
    const ok = eligible(StereoApp.etat.mol);
    $('manip-go').hidden = !ok; if (!ok) $('manip').hidden = true;
  }
  ['change', 'input'].forEach(ev => $('mol').addEventListener(ev, () => setTimeout(majBouton, 60)));
  $('construire').addEventListener('click', () => setTimeout(majBouton, 60));
  document.addEventListener('click', e => { if (e.target.closest('[data-inv], .st-inverser, #inverser')) setTimeout(majBouton, 60); });
  setTimeout(majBouton, 300);

  function ouvrir() {
    const mol = StereoApp.etat.mol;
    $('manip').hidden = false; $('manip-fischer').hidden = true; fini = false;
    clearTimeout(minuteur); if (anim) cancelAnimationFrame(anim); anim = null;
    const r = mol ? Anim.preparerManip(mol) : { erreur: 'Choisis d’abord une molécule.' };
    if (r.erreur) { D = null; $('manip-dessin').innerHTML = ''; $('manip-msg').textContent = r.erreur; return; }
    D = r; Q = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    rendre();
    $('manip').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  $('manip-go').addEventListener('click', ouvrir);
  $('manip-recom').addEventListener('click', ouvrir);
  $('manip-sol').addEventListener('click', () => { if (D && !fini && !anim) caler(); });
  $('manip-fermer').addEventListener('click', () => { $('manip').hidden = true; });
  const zone = $('manip-dessin');
  zone.addEventListener('pointerdown', debut);
  zone.addEventListener('pointermove', bouge);
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => zone.addEventListener(ev, finGeste));
})();
