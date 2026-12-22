'use strict';
const { Modele } = window.Envers;
const $ = id => document.getElementById(id);

/** Petit constructeur DOM : le texte passe toujours par des nœuds texte, jamais par innerHTML. */
function h(balise, attributs = {}, ...enfants) {
  const e = document.createElement(balise);
  for (const [k, v] of Object.entries(attributs)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...enfants.flat().filter(x => x != null));
  return e;
}

const EXEMPLES = {
  'Un café': {
    source: `# Mon café : combien me reste-t-il à la fin du mois ?

prix_moyen = 4,20 ± 0,30 entre 2 et 7 en €
clients_par_jour = 85 ± 12 entre 20 et 160 entier
jours_ouverts = 25 entre 20 et 30 entier
matières = 28 % ± 3 % entre 20 % et 45 %
loyer = 1900 fixe en €
salaires = 2600 ± 150 en €

recettes = prix_moyen * clients_par_jour * jours_ouverts en €
marge = recettes * (1 - matières) en €
bénéfice = marge - loyer - salaires en €`,
    buts: [{ nom: 'bénéfice', cible: 3000 }],
  },
  'Freelance': {
    source: `# Quel tarif pour vivre de mon activité ?

tarif_jour = 350 ± 20 entre 150 et 900 en €
jours_facturés = 120 ± 20 entre 40 et 215 entier
frais = 4200 ± 600 en €
cotisations = 24 % fixe
semaines_vacances = 6 entre 2 et 12 entier

chiffre_affaires = tarif_jour * jours_facturés en €
net_mensuel = (chiffre_affaires * (1 - cotisations) - frais) / 12 en €
occupation = jours_facturés / ((52 - semaines_vacances) * 5) en %`,
    buts: [{ nom: 'net_mensuel', cible: 2800 }, { nom: 'occupation', cible: 0.5 }],
  },
  'Prêt immobilier': {
    source: `# Quelle maison pour quelle mensualité ?

prix = 260000 en €
apport = 40000 entre 10000 et 70000 en €
taux = 3,4 % ± 0,3 % entre 2 % et 6 %
années = 20 entre 10 et 25 entier
revenus = 4300 fixe en €

capital = prix * 1,08 - apport en €
i = taux / 12
mensualité = capital * i / (1 - (1 + i)^(-12 * années)) en €
coût_crédit = mensualité * 12 * années - capital en €
endettement = mensualité / revenus en %`,
    buts: [{ nom: 'endettement', cible: 0.3 }],
  },
  'Tir au but': {
    source: `# Mécanique : où retombe le ballon ?

vitesse = 24 ± 1 entre 5 et 35 en m/s
angle = 30 ± 2 entre 5 et 85 en °
g = 9,81 fixe
radians = angle * 3,14159265 / 180

portée = vitesse^2 * sin(2 * radians) / g en m
hauteur = (vitesse * sin(radians))^2 / (2 * g) en m
durée = 2 * vitesse * sin(radians) / g en s`,
    buts: [{ nom: 'portée', cible: 60 }, { nom: 'hauteur', cible: 12 }],
  },
};

// ───────────── État : le texte est la seule source de vérité ─────────────
let modele, buts = [];
const historique = [];
const CLE = 'envers.v1';

const joli = nom => nom.replace(/_/g, ' ');
const def = nom => modele.defs.get(nom);
const estPct = nom => def(nom)?.unite === '%';
function format(v, nom, unite = true) {
  if (!Number.isFinite(v)) return 'indéfini';
  const u = nom ? def(nom)?.unite || '' : '';
  if (u === '%') v *= 100;
  const a = Math.abs(v);
  const dec = a >= 1000 ? 0 : a >= 100 ? 1 : a >= 1 || a === 0 ? 2 : 4;
  let s = a !== 0 && (a < 1e-4 || a >= 1e13) ? v.toExponential(2).replace('.', ',')
    : v.toLocaleString('fr-FR', { maximumFractionDigits: dec, minimumFractionDigits: u === '€' && dec === 2 ? 2 : 0 });
  if (s === '-0') s = '0';
  return unite && u ? `${s} ${u}` : s;
}
const signe = (v, nom) => (v > 0 ? '+' : '') + format(v, nom);
const saisie = b => String(Number((b.cible * (estPct(b.nom) ? 100 : 1)).toPrecision(8))).replace('.', ',');

function memoriser() {
  if (historique.at(-1)?.source !== modele.source) historique.push({ source: modele.source, buts: structuredClone(buts) });
  if (historique.length > 200) historique.shift();
  $('annuler').disabled = false;
}
function changerSource(texte) { $('source').value = texte; actualiser(); }

let attente;
function actualiser({ rapide = false } = {}) {
  modele = new Modele($('source').value);
  colorer();
  $('erreurs').replaceChildren(...modele.erreurs.map(e => h('li', {}, `Ligne ${e.ligne + 1} : ${e.message}`)));
  afficherValeurs();
  clearTimeout(attente);
  if (rapide) attente = setTimeout(afficherEnvers, 60); else afficherEnvers();
  try { localStorage.setItem(CLE, JSON.stringify({ source: modele.source, buts })); } catch { /* stockage indisponible */ }
}

// ───────────── Éditeur ─────────────
function colorer() {
  const ko = new Set(modele.erreurs.map(e => e.ligne));
  const re = /(#.*$)|((?<![\p{L}\p{N}_])\d[\d.,]*(?:\s*%)?)|(±|\+-|(?<![\p{L}\p{N}_])(?:entre|et|fixe|entier|en)(?![\p{L}\p{N}_]))/gu;
  const morceaux = [];
  modele.source.split('\n').forEach((l, i) => {
    const s = h('span', { class: ko.has(i) && 'c-ko' });
    let p = 0;
    for (const m of l.matchAll(re)) {
      s.append(l.slice(p, m.index), h('span', { class: m[1] ? 'c-com' : m[2] ? 'c-nb' : 'c-mot' }, m[0]));
      p = m.index + m[0].length;
    }
    s.append(l.slice(p));
    morceaux.push(s, '\n');
  });
  $('couleur').replaceChildren(...morceaux);
  defiler();
}
function defiler() { $('couleur').scrollTop = $('source').scrollTop; $('couleur').scrollLeft = $('source').scrollLeft; }

// ───────────── Valeurs que l'on tire ─────────────
let structure = '';
function afficherValeurs() {
  const cle = JSON.stringify([...modele.entrees, ...modele.sorties].map(d => [d.nom, d.entree, d.fixe]));
  if (cle !== structure) {
    structure = cle;
    $('entrees').replaceChildren(...modele.entrees.map(ligne));
    $('sorties').replaceChildren(...modele.sorties.slice().sort((a, b) => b.ligne - a.ligne).map(ligne));
  }
  document.querySelectorAll('.tire').forEach(e => {
    const { nom } = e.dataset;
    e.textContent = format(modele.valeurs.get(nom), nom);
    e.setAttribute('aria-valuenow', modele.valeurs.get(nom));
    e.setAttribute('aria-valuetext', e.textContent);
  });
  document.querySelectorAll('.marge').forEach(e => {
    const s = def(e.dataset.nom).sigma;
    e.textContent = s ? `± ${format(s, e.dataset.nom)}` : '';
  });
}

function ligne(d) {
  const t = h('span', {
    class: `tire${d.entree ? '' : ' sortie'}${d.fixe ? ' fige' : ''}`, 'data-nom': d.nom,
    role: 'slider', tabindex: 0, 'aria-label': joli(d.nom), 'aria-disabled': d.fixe ? 'true' : null,
  });
  if (!d.fixe) rendreTirable(t, d.nom);
  const verrou = d.entree && h('button', {
    class: 'verrou', 'aria-pressed': String(d.fixe), 'aria-label': `Verrouiller ${joli(d.nom)}`,
    title: d.fixe ? 'Déverrouiller' : 'Verrouiller',
    onclick: () => {
      memoriser(); changerSource(modele.basculerFixe(d.nom));
      document.querySelector(`[data-verrou="${CSS.escape(d.nom)}"]`)?.focus();
    },
    'data-verrou': d.nom,
  });
  if (verrou) verrou.innerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="9" width="12" height="8" rx="1"/><path d="${d.fixe ? 'M6.5 9V6a3.5 3.5 0 0 1 7 0v3' : 'M6.5 9V6a3.5 3.5 0 0 1 6.8-1.2'}"/></svg>`;
  return h('div', { class: 'ligne' },
    h('span', { class: 'nom' }, joli(d.nom), d.entree ? h('span', { class: 'marge', 'data-nom': d.nom }) : null), t, verrou || h('span'));
}

/** Tirer une hypothèse la change ; tirer un résultat résout le modèle à l'envers, en direct. */
function tirer(base, nom, crans) {
  const d = base.defs.get(nom), v0 = base.valeurs.get(nom);
  if (!d || !Number.isFinite(v0)) return;
  const pas = Math.abs(v0) * 0.01 || (Number.isFinite(d.max - d.min) ? (d.max - d.min) / 100 : 0.01);
  const v = d.entier ? Math.round(v0 + crans * Math.max(1, pas))
    : Number((v0 + crans * pas).toPrecision(3 + (Math.abs(v0) >= 1000)));
  let nouveau;
  if (d.entree) nouveau = { [nom]: Math.min(d.max, Math.max(d.min, v)) };
  else {
    const r = base.inverser([{ nom, cible: v }]);
    if (!r.trouve && !r.approche) return; // butée : aucune combinaison autorisée ne va plus loin
    nouveau = Object.fromEntries(r.entrees.filter(e => e.apres !== e.avant).map(e => [e.nom, e.apres]));
  }
  $('source').value = base.ecrire(nouveau);
  actualiser({ rapide: true });
}

function rendreTirable(e, nom) {
  let base, x0, dernier;
  e.addEventListener('pointerdown', ev => {
    if (ev.button) return;
    base = modele; x0 = ev.clientX; dernier = 0;
    e.setPointerCapture(ev.pointerId); e.classList.add('actif');
  });
  e.addEventListener('pointermove', ev => {
    if (!base) return;
    const crans = Math.round((ev.clientX - x0) / 4);
    if (crans === dernier) return;
    if (modele === base) memoriser();
    dernier = crans;
    tirer(base, nom, crans);
  });
  const fin = () => { base = null; e.classList.remove('actif'); };
  e.addEventListener('pointerup', fin);
  e.addEventListener('pointercancel', fin);
  e.addEventListener('keydown', ev => {
    const c = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[ev.key];
    if (!c) return;
    ev.preventDefault(); memoriser(); tirer(modele, nom, c);
  });
}

// ───────────── La question ─────────────
let structureButs = '';
function afficherButs() {
  const noms = modele.sorties.map(d => d.nom);
  const actifs = buts.filter(b => noms.includes(b.nom));
  // Pendant une erreur de frappe, on garde les buts en mémoire plutôt que de les perdre.
  if (!actifs.length && noms.length && !modele.erreurs.length) {
    buts = [butParDefaut(modele.sorties.reduce((a, b) => (b.ligne > a.ligne ? b : a)).nom)];
    return afficherButs();
  }
  const cle = JSON.stringify([noms.map(n => [n, def(n).unite]), actifs.map(b => b.nom)]);
  if (cle !== structureButs) {
    structureButs = cle;
    $('buts').replaceChildren(...actifs.map((b, i) => h('div', { class: 'but' },
      i ? 'et que' : 'Je veux que',
      h('select', {
        'aria-label': 'Résultat visé',
        onchange: e => { Object.assign(b, butParDefaut(e.target.value)); afficherEnvers(); },
      }, noms.filter(n => n === b.nom || !actifs.some(a => a.nom === n)).map(n => h('option', { value: n, selected: n === b.nom }, joli(n)))),
      'atteigne',
      h('span', {}, h('input', {
        value: saisie(b), inputmode: 'decimal', 'aria-label': `Cible pour ${joli(b.nom)}`,
        oninput: e => {
          const v = Number(e.target.value.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.'));
          const ok = e.target.value.trim() !== '' && Number.isFinite(v);
          e.target.setAttribute('aria-invalid', String(!ok));
          if (!ok) return;
          b.cible = estPct(b.nom) ? v / 100 : v;
          clearTimeout(attente); attente = setTimeout(afficherEnvers, 120);
        },
      }), ' ', def(b.nom).unite),
      i ? h('button', { class: 'retirer', onclick: () => { buts.splice(buts.indexOf(b), 1); afficherEnvers(); } }, 'retirer') : null)));
  }
  $('ajouter').hidden = !actifs.length || actifs.length >= noms.length;
  return actifs;
}
function butParDefaut(nom) {
  const v = modele.valeurs.get(nom);
  return { nom, cible: Number.isFinite(v) && v ? Number((v + Math.abs(v) * 0.2).toPrecision(2)) : 1 };
}

function afficherEnvers() {
  const actifs = afficherButs() || [];
  const zones = [$('solution'), $('risque'), $('leviers')];
  if (!actifs.length) {
    zones.forEach(z => z.replaceChildren());
    $('solution').append(h('p', { class: 'verdict' }, 'Écrivez une formule à gauche pour pouvoir la calculer à l\'envers.'));
    return;
  }
  const r = modele.inverser(actifs);
  const apres = r.trouve || r.approche ? new Modele(modele.ecrire(Object.fromEntries(r.entrees.map(e => [e.nom, e.apres])))) : null;
  afficherSolution(actifs, r);
  afficherRisque(actifs[0], apres);
  afficherLeviers(actifs[0].nom);
  try { localStorage.setItem(CLE, JSON.stringify({ source: modele.source, buts })); } catch { /* stockage indisponible */ }
}

function appliquer(changements) { memoriser(); changerSource(modele.ecrire(changements)); }

function afficherSolution(actifs, r) {
  const z = $('solution');
  if (!r.trouve && !r.approche) {
    z.replaceChildren(h('p', { class: 'verdict ko' },
      'Aucune solution trouvée avec les bornes et les verrous actuels. Au plus près : ',
      r.obtenu.map(o => `${joli(o.nom)} à ${format(o.valeur, o.nom)}`).join(', '), '. Élargissez une borne ou ouvrez un cadenas.'));
    return;
  }
  const bouge = r.entrees.filter(e => Math.abs(e.apres - e.avant) > 1e-6 * Math.max(Math.abs(e.avant), 1e-9));
  if (!bouge.length) { z.replaceChildren(h('p', { class: 'verdict' }, r.approche
    ? 'Impossible de tomber juste avec des nombres entiers : les valeurs actuelles sont déjà les plus proches trouvées.'
    : 'C\'est déjà le cas, rien à changer.')); return; }
  const variation = e => (e.avant ? `${((e.apres / e.avant - 1) * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1, signDisplay: 'exceptZero' })} %` : '');
  const seuls = modele.leviersSeuls(actifs);
  const donne = o => o.map(b => `${joli(b.nom)} à ${format(b.valeur, b.nom)}`).join(', ');
  z.replaceChildren(
    h('p', { class: 'verdict' }, r.approche
      ? `Les nombres entiers empêchent de tomber juste. Au plus près, ${donne(r.obtenu)} :`
      : 'Le plus petit changement qui y mène :'),
    h('table', {},
      h('thead', {}, h('tr', {}, h('th', {}, 'Hypothèse'), h('th', {}, 'Avant'), h('th', {}, 'Après'), h('th', {}, 'Écart'))),
      h('tbody', {}, bouge.map(e => h('tr', {}, h('td', {}, joli(e.nom)), h('td', { class: 'avant' }, format(e.avant, e.nom)),
        h('td', { class: 'apres' }, format(e.apres, e.nom)), h('td', {}, variation(e)))))),
    h('button', { class: 'appliquer', onclick: () => appliquer(Object.fromEntries(bouge.map(e => [e.nom, e.apres]))) }, 'Appliquer au modèle'),
    h('h2', {}, 'Ou une seule hypothèse à la fois'),
    seuls.length
      ? h('table', {}, h('tbody', {}, seuls.map(e => h('tr', {}, h('td', {}, joli(e.nom), e.approche ? h('small', {}, donne(e.obtenu)) : null), h('td', { class: 'avant' }, format(e.avant, e.nom)),
        h('td', { class: 'apres' }, format(e.apres, e.nom)), h('td', {}, variation(e)),
        h('td', {}, h('button', { 'aria-label': `Appliquer ${joli(e.nom)}`, onclick: () => appliquer({ [e.nom]: e.apres }) }, 'Appliquer'))))))
      : h('p', { class: 'aide' }, 'Aucune hypothèse ne suffit à elle seule.'));
}

function afficherRisque(but, apres) {
  const z = $('risque'), { nom, cible } = but;
  const s = modele.simuler([nom]).get(nom).filter(Number.isFinite);
  const titre = h('h2', {}, `Incertitude sur ${joli(nom)}`);
  if (!s.length || s[0] === s.at(-1)) {
    z.replaceChildren(titre, h('p', { class: 'aide' }, 'Ajoutez « ± » à une hypothèse pour voir la dispersion du résultat.'));
    return;
  }
  const q = p => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  const chance = t => t.filter(v => v >= cible).length / t.length;
  const pct = p => (p > 0 && p < 0.01 ? 'moins de 1 %' : p > 0.99 && p < 1 ? 'plus de 99 %' : `${Math.round(p * 100)} %`);
  let phrase = `Chances d'atteindre au moins ${format(cible, nom)} : ${pct(chance(s))} aujourd'hui`;
  if (apres) phrase += `, ${pct(chance(apres.simuler([nom]).get(nom).filter(Number.isFinite)))} après le changement proposé`;

  let a = q(0.002), b = q(0.998);
  if (cible < a && a - cible < b - a) a = cible - (b - a) * 0.02;
  if (cible > b && cible - b < b - a) b = cible + (b - a) * 0.02;
  const N = 44, pas = (b - a) / N, bacs = new Array(N).fill(0);
  for (const v of s) { const i = Math.floor((v - a) / pas); if (i >= 0 && i < N) bacs[i]++; }
  const maxi = Math.max(...bacs), SVG = 'http://www.w3.org/2000/svg';
  const el = (t, at) => { const e = document.createElementNS(SVG, t); for (const k in at) e.setAttribute(k, at[k]); return e; };
  const svg = el('svg', { viewBox: '0 0 440 130', preserveAspectRatio: 'none', role: 'img', 'aria-label': `Répartition simulée de ${joli(nom)}` });
  const barres = bacs.map((n, i) => { const t = (n / maxi) * 122; return el('rect', { x: i * 10 + 1, width: 8, y: 130 - t, height: t }); });
  svg.append(...barres);
  if (cible >= a && cible <= b) { const x = ((cible - a) / (b - a)) * 440; svg.append(el('line', { class: 'cible', x1: x, x2: x, y1: 0, y2: 130 })); }
  const repos = `9 fois sur 10 entre ${format(q(0.05), nom)} et ${format(q(0.95), nom)}. Trait orangé : la cible.`;
  const lecture = h('p', { class: 'lecture' }, repos);
  const survol = i => {
    barres.forEach((r, k) => r.classList.toggle('vu', k === i));
    lecture.textContent = i < 0 ? repos
      : `De ${format(a + i * pas, nom)} à ${format(a + (i + 1) * pas, nom)} : ${format((bacs[i] / s.length) * 100)} % des cas`;
  };
  svg.addEventListener('pointermove', e => {
    const c = svg.getBoundingClientRect();
    survol(Math.max(0, Math.min(N - 1, Math.floor(((e.clientX - c.left) / c.width) * N))));
  });
  svg.addEventListener('pointerleave', () => survol(-1));
  z.replaceChildren(titre, h('p', {}, phrase, '.'),
    h('div', { class: 'histo' }, svg, h('div', { class: 'axe' }, h('span', {}, format(a, nom)), h('span', {}, format(b, nom)))), lecture);
}

function afficherLeviers(nom) {
  const l = modele.expliquer(nom).filter(x => Number.isFinite(x.effet));
  const maxi = Math.max(...l.map(x => Math.abs(x.effet)), 1e-300);
  $('leviers').replaceChildren(h('h2', {}, `Ce qui pèse sur ${joli(nom)}`),
    h('p', { class: 'aide' }, 'Effet d\'une hausse de 1 % de chaque hypothèse, et sa part (approchée) dans l\'incertitude.'),
    h('div', { class: 'levier tete' }, h('span', {}, 'Hypothèse'), h('span'), h('span', {}, 'Effet'), h('span', {}, 'Part')),
    ...l.map(x => {
      const barre = h('i', { class: x.effet < 0 ? 'moins' : 'plus' });
      barre.style.width = `${(Math.abs(x.effet) / maxi) * 49}%`;
      return h('div', { class: 'levier' }, h('span', {}, joli(x.nom)), h('div', { class: 'piste' }, barre),
        h('span', {}, signe(x.effet, nom)), h('span', {}, x.part ? `${Math.round(x.part * 100)} %` : '0 %'));
    }));
}

// ───────────── Démarrage ─────────────
function charger(nom) {
  if (modele) memoriser();
  buts = structuredClone(EXEMPLES[nom].buts);
  structureButs = '';
  changerSource(EXEMPLES[nom].source);
}
$('exemples').append(h('option', { value: '' }, 'Exemples'), ...Object.keys(EXEMPLES).map(n => h('option', { value: n }, n)));
$('exemples').addEventListener('change', e => { if (e.target.value) charger(e.target.value); e.target.value = ''; });
$('source').addEventListener('input', () => actualiser({ rapide: true }));
$('source').addEventListener('focus', () => memoriser());
$('source').addEventListener('scroll', defiler);
$('annuler').addEventListener('click', () => {
  let s = historique.pop();
  if (s?.source === modele.source) s = historique.pop();
  $('annuler').disabled = !historique.length;
  if (s) { buts = s.buts; structureButs = ''; changerSource(s.source); }
});
$('ajouter').addEventListener('click', () => {
  const libre = modele.sorties.find(d => !buts.some(b => b.nom === d.nom));
  // Par défaut, « ne change pas » : la condition la plus utile à ajouter.
  if (libre) { buts.push({ nom: libre.nom, cible: Number(modele.valeurs.get(libre.nom).toPrecision(4)) || 0 }); afficherEnvers(); }
});

// ───────────── Fichiers et partage ─────────────
/** Un fichier .envers est le texte du modèle, suivi des buts en commentaires. */
const RE_BUT = /^# but : (\S+) = (\S+)$/;
const versFichier = () => [modele.source.trimEnd(), '', ...buts.map(b => `# but : ${b.nom} = ${b.cible}`), ''].join('\n');
function depuisFichier(texte) {
  const lus = [], lignes = [];
  for (const l of texte.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const m = RE_BUT.exec(l);
    if (m) lus.push({ nom: m[1], cible: Number(m[2]) }); else lignes.push(l);
  }
  return { source: lignes.join('\n').trimEnd(), buts: lus };
}
const butsValides = l => (Array.isArray(l) ? l : [])
  .filter((b, i, t) => b && typeof b.nom === 'string' && Number.isFinite(b.cible) && t.findIndex(a => a?.nom === b.nom) === i)
  .map(b => ({ nom: b.nom, cible: b.cible }));
function ouvrir(m) {
  if (modele) memoriser();
  buts = butsValides(m.buts);
  structureButs = '';
  changerSource(m.source);
}
function coder(texte) {
  let s = '';
  for (const o of new TextEncoder().encode(texte)) s += String.fromCharCode(o);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const decoder = c => new TextDecoder('utf-8', { fatal: true })
  .decode(Uint8Array.from(atob(c.replace(/-/g, '+').replace(/_/g, '/')), x => x.charCodeAt(0)));
const lienPartage = () => `${location.href.split('#')[0]}#m=${coder(versFichier())}`;
function lireLien() {
  const m = /^#m=([\w-]+)$/.exec(location.hash);
  if (!m) return;
  try { ouvrir(depuisFichier(decoder(m[1]))); } catch { informer('Ce lien est incomplet ou abîmé : le modèle n\'a pas pu être lu.'); }
  history.replaceState(null, '', location.href.split('#')[0]);
}
let effacement;
function informer(texte) {
  $('message').textContent = texte;
  clearTimeout(effacement);
  effacement = setTimeout(() => { $('message').textContent = ''; }, 6000);
}
function enregistrer() {
  const url = URL.createObjectURL(new Blob([versFichier()], { type: 'text/plain;charset=utf-8' }));
  const titre = /^#\s*(.+)/.exec(modele.source)?.[1] || 'modele';
  const nom = titre.split(':')[0].trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40) || 'modele';
  h('a', { href: url, download: `${nom}.envers` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$('enregistrer').addEventListener('click', enregistrer);
$('ouvrir').addEventListener('click', () => $('fichier').click());
$('fichier').addEventListener('change', async e => {
  const [f] = e.target.files;
  e.target.value = '';
  if (!f) return;
  if (f.size > 1e6) { informer('Ce fichier est trop gros pour être un modèle Envers.'); return; }
  ouvrir(depuisFichier(await f.text()));
});
$('partager').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(lienPartage());
    informer(location.protocol === 'file:' ? 'Lien copié. Il ne s\'ouvre que sur cet ordinateur : pour l\'envoyer, utilisez Enregistrer.' : 'Lien copié.');
  } catch { informer('Le navigateur a refusé la copie. Utilisez Enregistrer.'); }
});
addEventListener('hashchange', lireLien);
addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); enregistrer(); }
});

let sauve = null;
try { sauve = JSON.parse(localStorage.getItem(CLE)); } catch { /* premier lancement */ }
if (typeof sauve?.source === 'string' && sauve.source.trim()) ouvrir(sauve);
else charger('Un café');
lireLien();
