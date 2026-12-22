# Envers

Un langage de calcul qui s'exécute dans les deux sens.

Un tableur répond à « si je fais ceci, qu'est-ce que j'obtiens ? ». Envers répond aussi à
« j'aimerais obtenir ceci, que dois-je changer ? », pour n'importe quel modèle et sans rien écrire de plus.

**Essayer en ligne : https://aleex-le-dev.github.io/envers/**

## Lancer

En ligne à l'adresse ci-dessus, ou en local : ouvrir `index.html` dans un navigateur. Aucune installation, aucune connexion, aucune dépendance.
Le modèle en cours est conservé dans le navigateur.

## Exemple

```
prix = 4,20 ± 0,30 entre 2 et 7 en €
clients = 85 ± 12 entre 20 et 160 entier
loyer = 1900 fixe en €
bénéfice = prix * clients * 25 - loyer en €
```

- `±` : incertitude (écart-type), absolue ou en `%`
- `entre … et …` : bornes. Sans bornes, une valeur garde simplement son signe
- `entier` : uniquement des nombres entiers
- `fixe` : interdit d'y toucher en calculant à l'envers
- `en` : unité affichée, en fin de ligne (pas de conversion ni de contrôle d'unités)
- Fonctions : `si`, `min`, `max`, `racine`, `abs`, `exp`, `ln`, `sin`, `cos` ; arguments séparés par `;`

## Fonctionnement

| Question | Méthode |
|---|---|
| Quel résultat ? | Tri des dépendances, puis évaluation |
| Que changer ? | Dérivation automatique et Gauss-Newton : plus petit changement relatif, sous bornes, plusieurs buts possibles |
| Quelle confiance ? | Monte-Carlo, 4 000 tirages à graine fixe |
| Qu'est-ce qui pèse ? | Gradient, et parts de variance au premier ordre |

## Limites

- La recherche est numérique et locale, avec plusieurs points de départ : sur un modèle très irrégulier,
  elle peut manquer une solution ou ne pas trouver la plus proche.
- Avec `entier`, la recherche est limitée en nombre d'essais. Si l'égalité exacte n'est pas trouvée, Envers affiche
  la combinaison la plus proche trouvée et le résultat qu'elle donne.
- Les hypothèses incertaines sont tirées indépendamment les unes des autres.

## Enregistrer et partager

- **Enregistrer** (ou Ctrl+S) produit un fichier `.envers`, du texte simple que **Ouvrir** relit.
- **Copier le lien** place tout le modèle dans l'adresse. Le lien n'est utile à d'autres que si la page est hébergée.
- `envers.html` est l'application entière en un seul fichier, à envoyer ou à déposer sur n'importe quel hébergement.
  La régénérer après une modification : `node construire.js`.

## Utiliser le moteur seul

```js
const { Modele } = require('./envers.js');
const m = new Modele('prix = 4\nventes = 100\nca = prix * ventes');
m.inverser([{ nom: 'ca', cible: 500 }]).entrees;
```

Tests : `node --test` (Node 18 ou plus récent).

## Licence

[MIT](LICENSE)
