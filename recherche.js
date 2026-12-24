/* Recherche dans le site : index public (recherche-index.json) + index des rubriques protégées
   (recherche-protege.enc), déchiffré avec la clé déjà mémorisée par coffre.js si l'étudiant est connecté. */
(function () {
  var champ = document.getElementById('rech-champ'), zone = document.getElementById('rech-res'),
      info = document.getElementById('rech-info'), note = document.getElementById('rech-note');
  var INDEX = [], protegeCharge = false;
  var ICO = { page: '📄', section: '§', lien: '🔗', PDF: 'PDF', Word: 'DOC', Excel: 'XLS', PowerPoint: 'PPT', ZIP: 'ZIP', 'Vidéo': '▶' };
  function norm(s) { return (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, ' '); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function surligner(txt, mots) {
    var n = norm(txt), marques = new Array(txt.length + 1).fill(0);
    mots.forEach(function (m) { var i = 0; while ((i = n.indexOf(m, i)) >= 0) { marques[i]++; marques[i + m.length]--; i += m.length; } });
    var out = '', ouvert = 0;
    for (var i = 0; i < txt.length; i++) {
      var avant = ouvert; ouvert += marques[i];
      if (!avant && ouvert) out += '<mark>'; if (avant && !ouvert) out += '</mark>';
      out += esc(txt[i]);
    }
    return out + (ouvert ? '</mark>' : '');
  }
  function extrait(x, mots) {
    if (!x) return '';
    var n = norm(x), i = -1;
    mots.some(function (m) { i = n.indexOf(m); return i >= 0; });
    if (i < 0) return x.length > 160 ? x.slice(0, 157) + '…' : x;
    var d = Math.max(0, i - 60), f = Math.min(x.length, d + 170);
    return (d ? '…' : '') + x.slice(d, f) + (f < x.length ? '…' : '');
  }
  function chercher() {
    var q = champ.value.trim();
    try { history.replaceState(null, '', q ? '?q=' + encodeURIComponent(q) : location.pathname); } catch (e) {}
    if (q.length < 2) { zone.innerHTML = ''; info.textContent = INDEX.length ? 'Tapez au moins 2 lettres.' : ''; return; }
    var VIDES = { de: 1, du: 1, des: 1, la: 1, le: 1, les: 1, et: 1, d: 1, l: 1, a: 1, au: 1, aux: 1, en: 1, un: 1, une: 1 };
    var mots = norm(q).split(/\s+/).filter(Boolean), pleins = mots.filter(function (m) { return !VIDES[m]; });
    if (pleins.length) mots = pleins;
    var res = [];
    INDEX.forEach(function (e) {
      e._doc = false;
      var t = e._t, tout = e._all, score = 0;
      for (var i = 0; i < mots.length; i++) {
        var m = mots[i];
        var dansDoc = false;
        if (tout.indexOf(m) < 0) { if (e._m.indexOf(m) < 0) return; dansDoc = true; }
        if (dansDoc) { score += 0.5; e._doc = true; } else if (t.indexOf(m) === 0) score += 6; else if (t.indexOf(' ' + m) >= 0) score += 4; else if (t.indexOf(m) >= 0) score += 3;
        else if (e._p.indexOf(m) >= 0) score += 2; else score += 1;
      }
      if (e.k === 'page') score += 1.5; else if (e.k === 'section') score += 1;
      res.push([score, e]);
    });
    res.sort(function (a, b) { return b[0] - a[0] || a[1].t.length - b[1].t.length; });
    var vus = {}, liste = [];
    res.forEach(function (r) { var c = r[1].u + '|' + r[1].t; if (!vus[c]) { vus[c] = 1; liste.push(r[1]); } });
    info.textContent = liste.length ? liste.length + ' résultat' + (liste.length > 1 ? 's' : '') + (liste.length > 80 ? ' (80 premiers affichés)' : '') : 'Aucun résultat. Essayez un autre mot, ou une orthographe plus courte (ex. « recrist »).';
    zone.innerHTML = liste.slice(0, 80).map(function (e) {
      var ext = /^https?:/.test(e.u), doc = !/^(page|section|lien)$/.test(e.k);
      return '<a class="rech-item" href="' + esc(e.u) + '"' + (ext || doc ? ' target="_blank" rel="noopener"' : '') + '>' +
        '<span class="rech-ico rech-' + esc(e.k.toLowerCase()) + '">' + esc(ICO[e.k] || '•') + '</span>' +
        '<span class="rech-corps"><span class="rech-titre">' + surligner(e.t, mots) + (e.z ? ' <span class="rech-cadenas" title="Rubrique protégée">🔒</span>' : '') + '</span>' +
        (e.p ? '<span class="rech-chemin">' + surligner(e.p, mots) + '</span>' : '') +
        (e.x ? '<span class="rech-extrait">' + surligner(extrait(e.x, mots), mots) + '</span>' : (e._doc ? '<span class="rech-extrait">Mot trouvé dans le contenu du document</span>' : '')) + '</span></a>';
    }).join('');
  }
  function ajouter(liste) {
    liste.forEach(function (e) { e._t = norm(e.t); e._p = norm(e.p); e._all = norm(e.t + ' ' + e.p + ' ' + e.x); e._m = norm(e.m || ''); e.m = null; });
    INDEX = INDEX.concat(liste);
  }
  function b64(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function chargerProtege() {
    var bits = null;
    try { bits = localStorage.getItem('coffre-cours') || sessionStorage.getItem('coffre-cours'); } catch (e) {}
    if (!bits || !window.crypto || !crypto.subtle) { note.hidden = false; return Promise.resolve(); }
    return Promise.all([fetch('recherche-protege.enc', { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw 0; return r.arrayBuffer(); }),
      crypto.subtle.importKey('raw', b64(bits), 'AES-GCM', false, ['decrypt'])])
      .then(function (v) { var u = new Uint8Array(v[0]); return crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12) }, v[1], u.slice(12)); })
      .then(function (buf) { ajouter(JSON.parse(new TextDecoder().decode(buf))); protegeCharge = true; })
      .catch(function () { note.hidden = false; });
  }
  info.textContent = 'Chargement de l’index…';
  Promise.all([fetch('recherche-index.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(ajouter), chargerProtege()])
    .then(function () {
      var q = new URLSearchParams(location.search).get('q'); if (q) champ.value = q;
      info.textContent = ''; chercher();
    }).catch(function () { info.textContent = 'Impossible de charger l’index de recherche.'; });
  var t; champ.addEventListener('input', function () { clearTimeout(t); t = setTimeout(chercher, 120); });
  document.getElementById('rech-form').addEventListener('submit', function (e) { e.preventDefault(); chercher(); });
})();
