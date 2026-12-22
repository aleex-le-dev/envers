/* Envers : un langage de calcul qui s'exécute dans les deux sens.
 * Fonctionne tel quel dans un navigateur (window.Envers) et dans Node (require). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Envers = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  class ErreurEnvers extends Error {
    constructor(message, ligne) { super(message); this.ligne = ligne; }
  }

  // ───────────────────────── Analyse lexicale ─────────────────────────
  // Nombres : 1800 · 1 800 · 3,5 · 3.5 · 1e-6
  const RE_NOMBRE = /(?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?!\d)|\d+)(?:[.,]\d+)?(?:[eE][+-]?\d+)?/y;
  const RE_NOM = /[\p{L}_][\p{L}\p{N}_]*/uy;
  const RE_OP = /\+-|±|<=|>=|≤|≥|[-+*/^()=;<>%×÷−]/y;
  const ALIAS = { '+-': '±', '×': '*', '÷': '/', '−': '-', '≤': '<=', '≥': '>=' };
  const RESERVES = new Set(['entre', 'et', 'fixe', 'entier', 'en']);

  function lexer(texte, ligne) {
    const jetons = [];
    let i = 0;
    const essaie = re => { re.lastIndex = i; const m = re.exec(texte); return m && m[0]; };
    while (i < texte.length) {
      if (/\s/.test(texte[i])) { i++; continue; }
      let s, type, val;
      if ((s = essaie(RE_NOMBRE))) { type = 'nombre'; val = Number(s.replace(/[ \u00a0\u202f]/g, '').replace(',', '.')); }
      else if ((s = essaie(RE_NOM))) { type = 'nom'; val = s; }
      else if ((s = essaie(RE_OP))) { type = 'op'; val = ALIAS[s] || s; }
      else throw new ErreurEnvers(`Caractère inattendu « ${texte[i]} »`, ligne);
      jetons.push({ type, val, debut: i, fin: i + s.length });
      i += s.length;
    }
    return jetons;
  }

  // ───────────────────────── Analyse syntaxique ─────────────────────────
  const FONCTIONS = {
    racine: 1, abs: 1, exp: 1, ln: 1, sin: 1, cos: 1, min: [1, Infinity], max: [1, Infinity], si: 3,
  };

  function analyseExpression(j, pos, ligne) {
    const voir = v => j[pos] && j[pos].type === 'op' && j[pos].val === v;
    const attendre = v => { if (!voir(v)) throw new ErreurEnvers(`« ${v} » attendu`, ligne); pos++; };
    const binaire = (ops, suivant) => () => {
      let a = suivant();
      while (j[pos] && j[pos].type === 'op' && ops.includes(j[pos].val)) {
        const op = j[pos++].val;
        a = { t: 'bin', op, a, b: suivant() };
      }
      return a;
    };
    function atome() {
      const x = j[pos];
      if (!x) throw new ErreurEnvers('Expression incomplète', ligne);
      if (x.type === 'nombre') { pos++; return { t: 'num', v: x.val }; }
      if (voir('(')) { pos++; const e = comparaison(); attendre(')'); return e; }
      if (x.type === 'nom' && !RESERVES.has(x.val)) {
        pos++;
        if (!voir('(')) return { t: 'ref', nom: x.val };
        const arite = Object.hasOwn(FONCTIONS, x.val) ? FONCTIONS[x.val] : null;
        if (!arite) throw new ErreurEnvers(`Fonction inconnue « ${x.val} »`, ligne);
        pos++;
        const args = [comparaison()];
        while (voir(';')) { pos++; args.push(comparaison()); }
        attendre(')');
        const [mini, maxi] = Array.isArray(arite) ? arite : [arite, arite];
        if (args.length < mini || args.length > maxi)
          throw new ErreurEnvers(`${x.val} attend ${mini} argument(s), séparés par « ; »`, ligne);
        return { t: 'fn', nom: x.val, args };
      }
      throw new ErreurEnvers(`« ${x.val} » inattendu`, ligne);
    }
    function postfixe() {
      let e = atome();
      while (voir('%')) { pos++; e = { t: 'bin', op: '/', a: e, b: { t: 'num', v: 100 } }; }
      return e;
    }
    function puissance() {
      const a = postfixe();
      if (!voir('^')) return a;
      pos++;
      return { t: 'bin', op: '^', a, b: unaire() };
    }
    function unaire() {
      if (voir('-')) { pos++; return { t: 'neg', a: unaire() }; }
      if (voir('+')) { pos++; return unaire(); }
      return puissance();
    }
    const produit = binaire(['*', '/'], unaire);
    const somme = binaire(['+', '-'], produit);
    const comparaison = binaire(['<', '>', '<=', '>='], somme);
    return { ast: comparaison(), pos };
  }

  /** Lit un littéral signé, éventuellement en %, à la position donnée. */
  function litteral(j, pos) {
    const d = pos;
    let signe = 1;
    if (j[pos] && j[pos].type === 'op' && j[pos].val === '-') { signe = -1; pos++; }
    if (!j[pos] || j[pos].type !== 'nombre') return null;
    const r = { v: signe * j[pos].val, debut: j[d].debut, fin: j[pos].fin, pct: false };
    pos++;
    if (j[pos] && j[pos].type === 'op' && j[pos].val === '%') { r.pct = true; r.v /= 100; pos++; }
    r.pos = pos;
    return r;
  }

  function analyseLigne(brut, ligne) {
    let texte = brut.replace(/#.*$/, '');
    if (!texte.trim()) return null;
    let unite = '';
    const mu = /\sen\s+(\S+)\s*$/.exec(texte);
    if (mu) { unite = mu[1]; texte = texte.slice(0, mu.index); }

    const j = lexer(texte, ligne);
    if (!j[0] || j[0].type !== 'nom' || !j[1] || j[1].val !== '=')
      throw new ErreurEnvers('Écrivez « nom = valeur » ou « nom = formule »', ligne);
    const nom = j[0].val;
    if (RESERVES.has(nom) || Object.hasOwn(FONCTIONS, nom)) throw new ErreurEnvers(`« ${nom} » est un mot réservé`, ligne);

    const d = { nom, ligne, unite, sigma: 0, min: -Infinity, max: Infinity, fixe: false, entier: false };
    const finOuSuffixe = p => !j[p] || j[p].val === '±' || ['entre', 'fixe', 'entier'].includes(j[p].val);
    const lit = litteral(j, 2);
    let pos;
    if (lit && finOuSuffixe(lit.pos)) {
      d.entree = true;
      d.valeur = lit.v;
      d.pct = lit.pct;
      d.plage = [lit.debut, lit.fin];
      if (lit.pct && !unite) d.unite = '%';
      pos = lit.pos;
    } else {
      const r = analyseExpression(j, 2, ligne);
      d.entree = false;
      d.ast = r.ast;
      pos = r.pos;
    }
    let borne = false;
    while (j[pos]) {
      if (!d.entree) throw new ErreurEnvers(`« ${j[pos].val} » inattendu dans une formule`, ligne);
      const mot = j[pos++].val;
      if (mot === '±') {
        const s = litteral(j, pos);
        if (!s || s.v < 0) throw new ErreurEnvers('« ± » doit être suivi d\'un nombre positif', ligne);
        // 120 ± 10 % : relatif. 20 % ± 2 % : en points.
        d.sigma = s.pct && !d.pct ? Math.abs(d.valeur) * s.v : (d.pct && !s.pct ? s.v / 100 : s.v);
        pos = s.pos;
      } else if (mot === 'entre') {
        const a = litteral(j, pos);
        const b = a && j[a.pos] && j[a.pos].val === 'et' ? litteral(j, a.pos + 1) : null;
        if (!b) throw new ErreurEnvers('Écrivez « entre 2 et 6 »', ligne);
        const u = x => (d.pct && !x.pct ? x.v / 100 : x.v);
        d.min = Math.min(u(a), u(b)); d.max = Math.max(u(a), u(b));
        borne = true;
        pos = b.pos;
      } else if (mot === 'fixe') d.fixe = true;
      else if (mot === 'entier') d.entier = true;
      else throw new ErreurEnvers(`« ${mot} » inattendu`, ligne);
    }
    if (d.entree) {
      if (borne && (d.valeur < d.min || d.valeur > d.max))
        throw new ErreurEnvers(`La valeur de ${nom} sort de ses bornes`, ligne);
      if (d.entier) {
        if (d.pct) throw new ErreurEnvers('« entier » ne s\'applique pas à un pourcentage', ligne);
        if (!Number.isInteger(d.valeur)) throw new ErreurEnvers(`${nom} est déclaré entier : sa valeur doit l'être aussi`, ligne);
        d.min = Math.ceil(d.min); d.max = Math.floor(d.max);
      }
      // Sans bornes explicites, une grandeur garde son signe : pas de prix négatif.
      if (!borne && d.valeur > 0) d.min = 0;
      if (!borne && d.valeur < 0) d.max = 0;
    }
    return d;
  }

  // ───────────────────────── Évaluation ─────────────────────────
  const OPS = {
    '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => a / b,
    '^': (a, b) => Math.pow(a, b),
    '<': (a, b) => +(a < b), '>': (a, b) => +(a > b), '<=': (a, b) => +(a <= b), '>=': (a, b) => +(a >= b),
  };
  const FN = {
    racine: Math.sqrt, abs: Math.abs, exp: Math.exp, ln: Math.log, sin: Math.sin, cos: Math.cos,
  };
  const DFN = {
    racine: (x, y) => 0.5 / y, abs: x => Math.sign(x), exp: (x, y) => y, ln: x => 1 / x,
    sin: x => Math.cos(x), cos: x => -Math.sin(x),
  };

  /** Compile l'arbre en fonction numérique rapide (utilisée par la simulation). */
  function compile(n, index) {
    switch (n.t) {
      case 'num': { const v = n.v; return () => v; }
      case 'ref': { const i = index.get(n.nom); return m => m[i]; }
      case 'neg': { const a = compile(n.a, index); return m => -a(m); }
      case 'bin': { const f = OPS[n.op], a = compile(n.a, index), b = compile(n.b, index); return m => f(a(m), b(m)); }
      default: {
        const args = n.args.map(x => compile(x, index));
        if (n.nom === 'si') return m => (args[0](m) ? args[1](m) : args[2](m));
        if (n.nom === 'min' || n.nom === 'max') { const f = Math[n.nom]; return m => f(...args.map(a => a(m))); }
        const f = FN[n.nom]; return m => f(args[0](m));
      }
    }
  }

  const combine = (n, a, ka, b, kb) => {
    if (!a && !b) return null;
    const g = new Float64Array(n);
    if (a) for (let i = 0; i < n; i++) if (a[i]) g[i] += ka * a[i];
    if (b) for (let i = 0; i < n; i++) if (b[i]) g[i] += kb * b[i];
    return g;
  };

  /** Dérivation automatique : renvoie [valeur, gradient par rapport aux entrées]. */
  function dual(n, mem, index, N) {
    switch (n.t) {
      case 'num': return [n.v, null];
      case 'ref': return mem[index.get(n.nom)];
      case 'neg': { const [v, g] = dual(n.a, mem, index, N); return [-v, combine(N, g, -1)]; }
      case 'bin': {
        const [a, ga] = dual(n.a, mem, index, N), [b, gb] = dual(n.b, mem, index, N);
        const v = OPS[n.op](a, b);
        switch (n.op) {
          case '+': return [v, combine(N, ga, 1, gb, 1)];
          case '-': return [v, combine(N, ga, 1, gb, -1)];
          case '*': return [v, combine(N, ga, b, gb, a)];
          case '/': return [v, combine(N, ga, 1 / b, gb, -a / (b * b))];
          case '^': return [v, combine(N, ga, b === 0 ? 0 : b * Math.pow(a, b - 1), gb, a === 0 ? 0 : v * Math.log(a))];
          default: return [v, null];
        }
      }
      default: {
        if (n.nom === 'si') return dual(n.args[dual(n.args[0], mem, index, N)[0] ? 1 : 2], mem, index, N);
        const args = n.args.map(x => dual(x, mem, index, N));
        if (n.nom === 'min' || n.nom === 'max')
          return args.reduce((p, q) => ((n.nom === 'min' ? q[0] < p[0] : q[0] > p[0]) ? q : p));
        const x = args[0][0], y = FN[n.nom](x);
        return [y, combine(N, args[0][1], DFN[n.nom](x, y))];
      }
    }
  }

  function references(n, s = new Set()) {
    if (n.t === 'ref') s.add(n.nom);
    for (const x of [n.a, n.b, ...(n.args || [])]) if (x) references(x, s);
    return s;
  }

  // ───────────────────────── Modèle ─────────────────────────
  class Modele {
    constructor(source) {
      this.source = source;
      this.defs = new Map();
      this.erreurs = [];
      source.split('\n').forEach((l, i) => {
        try {
          const d = analyseLigne(l, i);
          if (!d) return;
          if (this.defs.has(d.nom)) throw new ErreurEnvers(`« ${d.nom} » est déjà défini`, i);
          this.defs.set(d.nom, d);
        } catch (e) {
          if (!(e instanceof ErreurEnvers)) throw e;
          this.erreurs.push(e);
        }
      });
      this._ordonner();
      this.index = new Map([...this.entrees, ...this.sorties].map((d, i) => [d.nom, i]));
      this.programme = this.sorties.map(d => compile(d.ast, this.index));
      this.x0 = this.entrees.map(d => d.valeur);
      const m = this.evaluer(this.x0);
      this.valeurs = new Map([...this.index].map(([nom, i]) => [nom, m[i]]));
    }

    /** Tri topologique : l'ordre des lignes n'a pas d'importance. */
    _ordonner() {
      this.entrees = [...this.defs.values()].filter(d => d.entree);
      this.sorties = [];
      const etat = new Map(this.entrees.map(d => [d.nom, 'ok']));
      const visite = d => {
        const e = etat.get(d.nom);
        if (e === 'ok') return true;
        if (e === 'ko') return false;
        const echec = msg => { etat.set(d.nom, 'ko'); if (msg) this.erreurs.push(new ErreurEnvers(msg, d.ligne)); return false; };
        if (e === 'encours') return echec(`« ${d.nom} » dépend de lui-même`);
        etat.set(d.nom, 'encours');
        for (const r of references(d.ast)) {
          const cible = this.defs.get(r);
          if (!cible) return echec(`« ${r} » n'est pas défini`);
          if (!visite(cible)) return etat.get(d.nom) === 'ko' ? false : echec(null);
        }
        etat.set(d.nom, 'ok');
        this.sorties.push(d);
        return true;
      };
      for (const d of this.defs.values()) visite(d);
    }

    evaluer(x) {
      const n = x.length, m = new Float64Array(n + this.programme.length);
      m.set(x);
      for (let i = 0; i < this.programme.length; i++) m[n + i] = this.programme[i](m);
      return m;
    }

    deriver(x) {
      const N = x.length;
      const m = Array.from(x, (v, i) => { const g = new Float64Array(N); g[i] = 1; return [v, g]; });
      for (const d of this.sorties) m.push(dual(d.ast, m, this.index, N));
      return m;
    }

    /** Leviers d'une sortie : effet de +1 % sur chaque entrée, et part de l'incertitude. */
    expliquer(nom) {
      const g = this.deriver(this.x0)[this.index.get(nom)][1] || new Float64Array(this.x0.length);
      const variance = this.entrees.map((d, i) => (g[i] * d.sigma) ** 2);
      const total = variance.reduce((a, b) => a + b, 0);
      return this.entrees
        .map((d, i) => ({ nom: d.nom, effet: g[i] * d.valeur * 0.01, part: total ? variance[i] / total : 0 }))
        .filter(l => l.effet !== 0 || l.part !== 0)
        .sort((a, b) => Math.abs(b.effet) - Math.abs(a.effet));
    }

    /** Monte-Carlo à graine fixe : mêmes hypothèses, mêmes résultats. */
    simuler(noms, tirages = 4000) {
      const alea = generateur(20240229);
      const res = new Map(noms.map(n => [n, new Float64Array(tirages)]));
      const x = this.x0.slice();
      for (let t = 0; t < tirages; t++) {
        this.entrees.forEach((d, i) => {
          if (!d.sigma) { x[i] = d.valeur; return; }
          const v = d.valeur + d.sigma * normale(alea);
          x[i] = Math.min(d.max, Math.max(d.min, d.entier ? Math.round(v) : v));
        });
        const m = this.evaluer(x);
        for (const n of noms) res.get(n)[t] = m[this.index.get(n)];
      }
      for (const s of res.values()) s.sort();
      return res;
    }

    /**
     * Exécution à l'envers. Trouve le plus petit changement relatif des entrées
     * libres tel que chaque but { nom, cible } soit atteint, dans les bornes.
     * `trouve` : buts atteints exactement. `approche` : des hypothèses entières
     * empêchent l'égalité, le résultat est la combinaison la plus proche trouvée.
     */
    inverser(buts, options = {}) {
      const relache = { ...this._resoudre(buts, options), approche: false };
      const fraction = v => Math.abs(v - Math.round(v));
      const entiers = r => r.entrees.filter(e => this.defs.get(e.nom).entier);
      if (!relache.trouve || !entiers(relache).length) return relache;

      const resoudre = bornes => this._resoudre(buts, { ...options, bornes, rapide: true });
      const figer = (r, choix) => resoudre(Object.fromEntries(entiers(r).map((e, i) => [e.nom, [choix(e, i), choix(e, i)]])));
      const meilleur = (a, b) => {
        if (!a) return b;
        if (a.trouve !== b.trouve) return a.trouve ? a : b;
        const gain = a.trouve ? a.effort - b.effort : a.err - b.err;
        return gain > 0 ? b : a;
      };

      // 1. Arrondis voisins de la solution continue : un premier candidat, toujours entier.
      const flous = entiers(relache).filter(e => fraction(e.apres) > 1e-6)
        .sort((a, b) => fraction(b.apres) - fraction(a.apres)).slice(0, 5).map(e => e.nom);
      let mieux = null;
      for (let c = 0; c < 2 ** flous.length; c++) {
        mieux = meilleur(mieux, figer(relache, e => {
          const k = flous.indexOf(e.nom);
          return k < 0 ? Math.round(e.apres) : Math.floor(e.apres) + ((c >> k) & 1);
        }));
      }
      // 2. Séparation et évaluation : écarte les branches qui ne peuvent pas faire mieux.
      const pile = [{ r: relache, bornes: {} }];
      for (let k = 0; pile.length && k < 60; k++) {
        const { r, bornes } = pile.pop();
        if (mieux.trouve && r.effort >= mieux.effort - 1e-9) continue;
        const e = entiers(r).reduce((a, b) => (fraction(b.apres) > fraction(a.apres) ? b : a));
        if (fraction(e.apres) <= 1e-6) { mieux = meilleur(mieux, figer(r, x => Math.round(x.apres))); continue; }
        const d = this.defs.get(e.nom), [lo, hi] = bornes[e.nom] || [d.min, d.max];
        const f = Math.floor(e.apres);
        [[lo, f], [f + 1, hi]].filter(([a, b]) => a <= b)
          .map(b => { const n = { ...bornes, [e.nom]: b }; return { r: resoudre(n), bornes: n }; })
          .filter(n => n.r.trouve)
          .sort((a, b) => b.r.effort - a.r.effort)
          .forEach(n => pile.push(n));
      }
      return { ...mieux, approche: !mieux.trouve };
    }

    /** Résolution continue ; `options.bornes` resserre les bornes de certaines entrées. */
    _resoudre(buts, options = {}) {
      const libres = [];
      this.entrees.forEach((d, i) => {
        if (options.libres ? options.libres.includes(d.nom) : !d.fixe) libres.push(i);
      });
      const x0 = this.x0;
      const echelle = this.entrees.map(d =>
        Math.abs(d.valeur) || (Number.isFinite(d.max - d.min) && d.max - d.min) || 1);
      const ib = buts.map(b => this.index.get(b.nom));
      const depart = this.evaluer(x0);
      const norme = buts.map((b, k) => Math.max(Math.abs(b.cible), Math.abs(depart[ib[k]]) || 0) || 1);
      const residus = m => buts.map((b, k) => (b.cible - m[ib[k]]) / norme[k]);
      const taille = r => { const t = Math.hypot(...r); return Number.isFinite(t) ? t : Infinity; };
      const enX = u => { const x = x0.slice(); libres.forEach((i, q) => { x[i] = x0[i] + u[q] * echelle[i]; }); return x; };
      const limites = libres.map(i => (options.bornes || {})[this.entrees[i].nom] || [this.entrees[i].min, this.entrees[i].max]);
      const bas = libres.map((i, q) => (limites[q][0] - x0[i]) / echelle[i]);
      const haut = libres.map((i, q) => (limites[q][1] - x0[i]) / echelle[i]);
      const borner = u => u.map((v, q) => Math.min(haut[q], Math.max(bas[q], v)));

      /** Point le plus proche de `ancre` vérifiant les buts linéarisés en u, bornes comprises. */
      const projeter = (u, ancre) => {
        const m = this.deriver(enX(u));
        const J = ib.map((i, k) => libres.map(l => ((m[i][1] ? m[i][1][l] : 0) * echelle[l]) / norme[k]));
        const r = residus(m.map(z => z[0]));
        if (J.flat().some(v => !Number.isFinite(v)) || !Number.isFinite(taille(r))) return null;
        const actif = libres.map((_, q) => bas[q] < haut[q]);
        const v = ancre.map((a, q) => (actif[q] ? a : bas[q]));
        for (let tour = 0; tour <= libres.length; tour++) {
          const second = r.map((rk, k) => rk + J[k].reduce((s, c, q) => s + c * (u[q] - v[q]), 0));
          const A = J.map(a => J.map(b => a.reduce((s, c, q) => s + (actif[q] ? c * b[q] : 0), 0)));
          const trace = A.reduce((s, l, k) => s + l[k], 0);
          if (!(trace > 0)) break;
          A.forEach((l, k) => { l[k] += trace * 1e-12; });
          const mult = gauss(A, second);
          const essai = v.map((w, q) => (actif[q] ? w + J.reduce((s, l, k) => s + l[q] * mult[k], 0) : w));
          const hors = essai.map((w, q) => actif[q] && (w < bas[q] || w > haut[q]));
          if (!hors.some(Boolean)) return essai;
          hors.forEach((h, q) => { if (h) { actif[q] = false; v[q] = essai[q] < bas[q] ? bas[q] : haut[q]; } });
        }
        return borner(v);
      };

      const chercher = u => {
        u = borner(u);
        let err = taille(residus(this.evaluer(enX(u))));
        const zero = libres.map(() => 0);
        const avancer = (ancre, tolerance) => {
          const v = projeter(u, ancre);
          if (!v) return 0;
          for (let pas = 1; pas > 1e-7; pas /= 2) {
            const w = u.map((a, q) => a + pas * (v[q] - a));
            const e = taille(residus(this.evaluer(enX(w))));
            if (e < err || e <= tolerance) {
              const d = Math.hypot(...w.map((a, q) => a - u[q]));
              u = w; err = e;
              return d;
            }
          }
          return 0;
        };
        // 1. minimise le changement ; 2. affine jusqu'à atteindre exactement les buts.
        for (let k = 0; k < 80 && avancer(zero, 0.02 / (k + 1)) > 1e-10; k++);
        for (let k = 0; k < 40 && err > 1e-12 && avancer(u, 0) > 0; k++);
        return { u, err };
      };

      const cout = s => Math.hypot(...s.u);
      let mieux = chercher(libres.map(() => 0));
      if (mieux.err > 1e-8 && libres.length && !options.rapide) {
        // Départ bloqué (palier, optimum local) : autres points de départ, déterministes.
        const alea = generateur(7);
        const departs = [-0.9, -0.5, -0.2, 0.3, 1, 3, 9].map(f => libres.map(() => f));
        for (let k = 0; k < 9; k++) departs.push(libres.map(() => normale(alea) * (k < 5 ? 0.6 : 3)));
        for (const d of departs) {
          const s = chercher(d);
          const ok = s.err <= 1e-8, okM = mieux.err <= 1e-8;
          if (ok && okM ? cout(s) < cout(mieux) : s.err < mieux.err) mieux = s;
        }
      }
      const x = enX(mieux.u);
      libres.forEach((i, q) => { if (limites[q][0] === limites[q][1]) x[i] = limites[q][0]; });
      const m = this.evaluer(x);
      return {
        trouve: mieux.err <= 1e-8,
        obtenu: buts.map((b, k) => ({ nom: b.nom, cible: b.cible, valeur: m[ib[k]] })),
        entrees: libres.map(i => ({ nom: this.entrees[i].nom, avant: x0[i], apres: x[i] })),
        effort: cout(mieux),
        err: mieux.err,
      };
    }

    /** Pour chaque entrée libre : la valeur qui suffirait, toutes choses égales par ailleurs. */
    leviersSeuls(buts) {
      return this.entrees.filter(d => !d.fixe)
        .map(d => this.inverser(buts, { libres: [d.nom] }))
        .filter(r => r.trouve || (r.approche && r.entrees[0].apres !== r.entrees[0].avant))
        .sort((a, b) => a.effort - b.effort)
        .map(r => ({ ...r.entrees[0], approche: r.approche, obtenu: r.obtenu }));
    }

    /** Réécrit une valeur dans le texte source, sans toucher au reste. */
    ecrire(changements) {
      const lignes = this.source.split('\n');
      for (const [nom, v] of Object.entries(changements)) {
        const d = this.defs.get(nom);
        if (!d || !d.entree || !Number.isFinite(v)) continue;
        const l = lignes[d.ligne];
        lignes[d.ligne] = l.slice(0, d.plage[0]) + (d.entier ? String(Math.round(v)) : nombreSource(d.pct ? v * 100 : v)) + l.slice(d.plage[1]);
      }
      return lignes.join('\n');
    }

    /** Ajoute ou retire « fixe » sur la ligne d'une entrée. */
    basculerFixe(nom) {
      const d = this.defs.get(nom), lignes = this.source.split('\n');
      const m = /^([^#]*?)(\s*#.*)?$/.exec(lignes[d.ligne]);
      let corps = m[1];
      if (d.fixe) corps = corps.replace(/\s+fixe(?=\s|$)/, '');
      else {
        const u = /\sen\s+\S+\s*$/.exec(corps);
        const p = u ? u.index : corps.trimEnd().length;
        corps = corps.slice(0, p) + ' fixe' + corps.slice(p);
      }
      lignes[d.ligne] = corps + (m[2] || '');
      return lignes.join('\n');
    }
  }

  // ───────────────────────── Outils numériques ─────────────────────────
  const nombreSource = v => String(Number(v.toPrecision(7))).replace('.', ',');

  function gauss(A, b) {
    const n = b.length, M = A.map((l, i) => [...l, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let i = c + 1; i < n; i++) if (Math.abs(M[i][c]) > Math.abs(M[p][c])) p = i;
      [M[c], M[p]] = [M[p], M[c]];
      if (!M[c][c]) continue;
      for (let i = c + 1; i < n; i++) {
        const f = M[i][c] / M[c][c];
        for (let k = c; k <= n; k++) M[i][k] -= f * M[c][k];
      }
    }
    const x = new Array(n).fill(0);
    for (let i = n - 1; i >= 0; i--) {
      let s = M[i][n];
      for (let k = i + 1; k < n; k++) s -= M[i][k] * x[k];
      x[i] = M[i][i] ? s / M[i][i] : 0;
    }
    return x;
  }

  function generateur(a) { // mulberry32
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const normale = r => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

  return { Modele, ErreurEnvers, FONCTIONS: Object.keys(FONCTIONS) };
});
