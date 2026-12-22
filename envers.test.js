const test = require('node:test');
const assert = require('node:assert/strict');
const { Modele } = require('./envers.js');

const proche = (a, b, tol = 1e-6) =>
  assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} ≠ ${b}`);
const val = (src, nom) => new Modele(src).valeurs.get(nom);

test('nombres, priorités et pourcentages', () => {
  proche(val('a = 1 800\nb = a + 3,5 * 2', 'b'), 1807);
  proche(val('y = -2^2', 'y'), -4);
  proche(val('y = 2^3^2', 'y'), 512);
  proche(val('y = 2^-1', 'y'), 0.5);
  proche(val('t = 20 %\ny = 50 * (1 - t)', 'y'), 40);
  proche(val('y = 10 - 3 - 2', 'y'), 5);
  proche(val('y = si(2 > 1; min(4; 3); 9)', 'y'), 3);
});

test("l'ordre des lignes est libre", () => proche(val('c = b * 2\nb = a + 1\na = 4', 'c'), 10));

test('erreurs localisées, le reste du modèle continue de vivre', () => {
  const m = new Modele('a = 2\nb = a * inconnu\nc = d\nd = c\ne = a * 3\nf = (1 +');
  assert.deepEqual([...new Set(m.erreurs.map(e => e.ligne))].sort(), [1, 2, 5]);
  proche(m.valeurs.get('e'), 6);
  assert.ok(!m.valeurs.has('b'));
});

test('noms hérités de Object ne sont pas des fonctions', () =>
  assert.equal(new Modele('y = toString(1)').erreurs.length, 1));

test('gradient automatique = différences finies', () => {
  const m = new Modele('a = 2\nb = 3\nc = 0,7\ny = a^b / racine(c) + ln(a*b) * sin(c) - exp(-c) * max(a; b) + abs(c - b) + c^a');
  const g = m.deriver(m.x0)[m.index.get('y')][1];
  m.x0.forEach((_, i) => {
    const h = 1e-6, p = m.x0.slice(), q = m.x0.slice();
    p[i] += h; q[i] -= h;
    const iy = m.index.get('y');
    proche(g[i], (m.evaluer(p)[iy] - m.evaluer(q)[iy]) / (2 * h), 1e-5);
  });
});

test('inverse : changement minimal (solution analytique)', () => {
  // y = a + b, a = b = 10 → 24 : le partage équitable minimise le changement.
  const r = new Modele('a = 10\nb = 10\ny = a + b').inverser([{ nom: 'y', cible: 24 }]);
  assert.ok(r.trouve);
  proche(r.entrees[0].apres, 12); proche(r.entrees[1].apres, 12);
});

test('inverse non linéaire : optimal face à une recherche exhaustive', () => {
  const r = new Modele('a = 2\nb = 5\ny = a^2 * b').inverser([{ nom: 'y', cible: 40 }]);
  assert.ok(r.trouve);
  let mini = Infinity;
  for (let a = 1; a < 5; a += 1e-4) mini = Math.min(mini, Math.hypot(a / 2 - 1, 40 / a ** 2 / 5 - 1));
  proche(r.effort, mini, 1e-4);
});

test('inverse : respecte fixe et bornes', () => {
  const m = new Modele('a = 10 entre 5 et 11\nb = 10\nc = 4 fixe\ny = a + b + c');
  const r = m.inverser([{ nom: 'y', cible: 34 }]);
  assert.ok(r.trouve);
  assert.ok(!r.entrees.some(e => e.nom === 'c'));
  proche(r.entrees[0].apres, 11); proche(r.entrees[1].apres, 19);
});

test('inverse : plusieurs buts à la fois', () => {
  const r = new Modele('a = 1\nb = 1\ns = a + b\np = a * b')
    .inverser([{ nom: 's', cible: 7 }, { nom: 'p', cible: 12 }]);
  // a = b au départ : jacobienne singulière, il faut changer de point de départ.
  assert.ok(r.trouve);
  assert.deepEqual(r.entrees.map(e => Math.round(e.apres)).sort(), [3, 4]);
});

test('inverse : quitte un palier au gradient nul', () => {
  const r = new Modele('a = 1\ny = max(0; a - 5)').inverser([{ nom: 'y', cible: 3 }]);
  assert.ok(r.trouve); proche(r.entrees[0].apres, 8);
});

test("inverse : avoue quand c'est impossible", () => {
  const r = new Modele('a = 2\ny = 10 - a^2').inverser([{ nom: 'y', cible: 50 }]);
  assert.equal(r.trouve, false);
  proche(r.obtenu[0].valeur, 10, 1e-3);
});

test('prêt : retrouve le capital finançable', () => {
  const m = new Modele('capital = 200000\ntaux = 3,6 % fixe\nmois = 240 fixe\ni = taux / 12\nmens = capital * i / (1 - (1 + i)^(-mois))');
  proche(m.valeurs.get('mens'), 1170.22, 1e-4);
  const r = m.inverser([{ nom: 'mens', cible: 1000 }]);
  proche(r.entrees[0].apres, 200000 * 1000 / m.valeurs.get('mens'));
});

test('incertitude : moyenne et écart-type théoriques', () => {
  const m = new Modele('a = 100 ± 3\nb = 50 ± 8 %\ny = a + b');
  const s = m.simuler(['y'], 20000).get('y');
  const moy = s.reduce((a, b) => a + b) / s.length;
  const et = Math.sqrt(s.reduce((a, b) => a + (b - moy) ** 2, 0) / s.length);
  proche(moy, 150, 0.002); proche(et, 5, 0.02);
  proche(m.expliquer('y').find(l => l.nom === 'b').part, 16 / 25);
});

test('réécriture du source : ne touche que le nombre', () => {
  const src = '# titre\nprix = 3,50 ± 0,2 entre 2 et 6 en € # par tasse\nt = 20 %\ny = prix * t';
  const m = new Modele(src);
  assert.equal(m.ecrire({ prix: 4.25, t: 0.1 }), src.replace('3,50', '4,25').replace('20 %', '10 %'));
  const verrou = m.basculerFixe('prix');
  assert.ok(new Modele(verrou).defs.get('prix').fixe);
  assert.equal(new Modele(verrou).basculerFixe('prix'), src);
});

test('entier : solution exacte et optimale face à une énumération', () => {
  const m = new Modele('prix = 4\nclients = 85 entre 20 et 160 entier\njours = 25 entre 20 et 30 entier\nca = prix * clients * jours');
  const r = m.inverser([{ nom: 'ca', cible: 10000 }]);
  assert.ok(r.trouve);
  let mini = Infinity;
  for (let c = 20; c <= 160; c++) for (let j = 20; j <= 30; j++)
    mini = Math.min(mini, Math.hypot(10000 / c / j / 4 - 1, c / 85 - 1, j / 25 - 1));
  proche(r.effort, mini);
  for (const n of ['clients', 'jours']) assert.ok(Number.isInteger(r.entrees.find(e => e.nom === n).apres));
});

test('entier : plusieurs buts, égalité exacte entre entiers', () => {
  const r = new Modele('tarif = 350\njours = 120 entier\nconges = 6 entre 2 et 12 entier\nca = tarif * jours\nocc = jours / ((52 - conges) * 5)')
    .inverser([{ nom: 'ca', cible: 50000 }, { nom: 'occ', cible: 0.5 }]);
  assert.ok(r.trouve);
  assert.deepEqual(r.entrees.slice(1).map(e => e.apres), [115, 6]);
});

test("entier : annonce une approximation quand l'égalité est impossible", () => {
  const r = new Modele('n = 10 entier\ny = n * 7').inverser([{ nom: 'y', cible: 100 }]);
  assert.equal(r.trouve, false); assert.equal(r.approche, true);
  assert.equal(r.entrees[0].apres, 14); assert.equal(r.obtenu[0].valeur, 98);
});

test('entier : validation, simulation et réécriture', () => {
  assert.equal(new Modele('n = 2,5 entier').erreurs.length, 1);
  assert.equal(new Modele('n = 20 % entier').erreurs.length, 1);
  const m = new Modele('n = 12345678 ± 3 entier\ny = n');
  assert.ok(m.simuler(['y'], 200).get('y').every(Number.isInteger));
  assert.match(m.ecrire({ n: 12345679 }), /n = 12345679 ±/);
});
