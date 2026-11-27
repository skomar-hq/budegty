<<<<<<< HEAD
# Budget à deux — V2

Application de budget pour un foyer d'une ou deux personnes, en
français et en $ CAD. V2 = **front statique sur GitHub Pages +
backend Supabase (Postgres + Auth + Realtime)**.

**Projet Supabase :** https://tjyjhchucfmwdtptwdcg.supabase.co
**Dépôt GitHub :** https://github.com/skomar-hq/budegty
**Site GitHub Pages (une fois déployé) :** https://skomar-hq.github.io/budegty/

## Contenu du dossier

```
v2/
├── README.md                 # ce fichier
├── frontend/
│   ├── index.html            # les 5 onglets + vues Budget
│   ├── styles.css            # accent doré #c9a227, barre iOS 27
│   ├── app.js                # logique : 50/50, payes, cartes, graphiques
│   └── config.js             # SUPABASE_URL / SUPABASE_ANON_KEY
│                               # (clé publishable uniquement, jamais de secret)
├── supabase/
│   └── schema.sql            # tables Postgres + RLS
├── .github/workflows/
│   └── deploy-pages.yml      # déploiement GitHub Pages (Actions)
└── docs/
    └── VIEWS.md              # chaque vue et ce qui y est réglable
```

## Fonctionnalités

- **5 onglets :** Revenus (aux deux semaines), Dépenses fixes,
  Enveloppes, Carte, Budget.
- **Revenus :** montant par paye, liste des payes du mois, alerte
  « mois à 3 payes », bouton **Ajuster** sur chaque paye pour saisir
  son montant réel (le salaire régulier reste la valeur par défaut).
- **Dépenses fixes :** montant, jour 1 à 31 (report en fin de mois).
- **Enveloppes :** palette de 41 couleurs + couleur personnalisée,
  barre de progression, reste ou dépassement, saisie rapide.
- **Carte, max 3 :** solde, limite, % utilisé, relevé, échéance,
  achats / paiements, **Ajuster le solde** manuellement.
  Notifications intelligentes dans l'app : à 18, 10 et 5 jours de
  la date limite (à 18 et 10 jours, seulement s'il reste un montant
  à payer ; à 5 jours, toujours — montant restant, ou confirmation
  « le solde exigé est déjà payé »), et alerte quand le solde
  atteint un % réglable de la limite. Pas de push en V2.
- **Budget :** trois vues — **Vue foyer, Budget de la personne 1, Budget de
  la personne 2** — reste à vivre prévu et réel, tableau prévisionnel
  prévu vs réel, camemberts par pôle et par personne, section
  « Cartes — qui paie quoi », objectif d'épargne **Cartagena**
  (1 500 $ par personne, départ 5-11 février 2027).
- **Foyer à 1 ou 2 personnes (défaut 2) :** revenus, fixes,
  enveloppes et cartes isolés par utilisateur ; une carte, des
  fixes et des enveloppes peuvent être marqués **communs** et sont
  alors visibles par les deux. Chaque utilisateur ne compte que
  **la moitié** d'un poste commun dans son budget ; le montant dû
  d'une carte commune est partagé **50/50**. En mode 1 personne,
  les sélecteurs de personne disparaissent.
- **Navigation :** glissement horizontal entre onglets, barre de
  navigation flottante style iOS 27 (pilule en verre dépoli).
- **Sauvegarde :** export / import JSON (filet de sécurité, et
  future migration vers un NAS).

## Connexion

Avec une configuration Supabase remplie, l'app demande une
connexion (courriel / mot de passe) au démarrage ; les données
sont ensuite synchronisées entre les deux membres du foyer, en
temps réel. Sans configuration, l'app fonctionne en mode démo
local, sans aucune donnée envoyée.
=======
# budegty
>>>>>>> aece80443e67d499725f2a30286720c2ffd34567
