# Budget à deux — V2 — Vues et réglages

Ce document liste chaque vue de l'app V2 (plateforme cible : front
GitHub Pages + backend Supabase) et ce qui est réglable dans chaque
vue, pour demander des ajustements vue par vue.

Conventions : montants en $ CAD, interface en français, accent doré
`#c9a227`. Partage 50/50 : un poste commun compte pour moitié dans le
budget de chaque personne ; le montant dû d'une carte commune est
partagé 50/50. En mode foyer à 1 personne, les sélecteurs de personne
et les vues par personne sont masqués.

## Vues Budget (onglet Budget)

### Vue foyer
- **Ce qu'on voit :** revenus totaux des deux, fixes totaux (communs
  en entier), enveloppes totales, montant dû total des cartes, reste
  à vivre prévu et réel du foyer, tableau prévisionnel prévu vs réel,
  camembert par pôle de dépense, camembert par personne, section
  « Cartes — qui paie quoi », objectif Cartagena.
- **Réglable :** mois affiché (flèches ‹ ›), taille du foyer (1 ou 2),
  prénoms, export / import JSON, réinitialisation de la démo.

### Budget de la personne 1
- **Ce qu'on voit :** seulement ses revenus, ses fixes et enveloppes
  personnelles en entier, la moitié des fixes et enveloppes
  communes, la moitié du montant dû des cartes communes, l'intégralité
  du montant dû de ses cartes personnelles, son reste à vivre prévu
  et réel, avec la mention « communs comptés à 50 % ».
- **Réglable :** mêmes réglages que la vue foyer ; les montants ne
  s'éditent pas ici, ils s'éditent dans leurs onglets d'origine.

### Budget de la personne 2
- **Ce qu'on voit :** le miroir de la vue de la personne 1, avec ses revenus,
  ses postes personnels, sa moitié des communs et sa moitié des
  cartes communes.
- **Réglable :** idem. Si les prénoms sont changés dans les réglages,
  le libellé de cette vue change aussi.

## Onglet Revenus

- **Ce qu'on voit :** par personne, le salaire par paye, la liste des
  payes du mois affiché avec leur montant, le total du mois, et une
  mention « Mois à 3 payes » quand il y en a 3.
- **Réglable :** ajouter un revenu (personne, libellé, montant par
  paye, première paye connue) ; bouton **Ajuster** sur chaque paye
  pour saisir son montant réel — la ligne montre juste la date, le
  montant réel et le bouton Ajuster à droite, sans tag « ajustée »
  (décision du 26 nov 2026, comme en V1) ; supprimer un
  revenu (ses ajustements sont supprimés avec).
- **À vérifier :** la date de la première paye détermine toutes les
  payes suivantes, aux 14 jours.

## Onglet Dépenses fixes

- **Ce qu'on voit :** la liste des dépenses fixes, avec montant, jour
  du mois (1 à 31), propriétaire ou badge « Commune », et pour une
  commune, la mention « X $ dans le budget de chacun ».
- **Réglable :** filtre Toutes / Communes / Personne 1 / Personne 2 ;
  ajouter une dépense fixe (libellé, montant, jour, personne,
  case « commune ») ; supprimer une dépense fixe.
- **Point d'attention V1 :** en V1, l'édition se fait en place, la
  carte de la dépense s'agrandit pour afficher le formulaire. C'est
  désormais aussi le cas en V2 (porté le 26 nov 2026) : « Modifier »
  agrandit la carte (bordure dorée, badge « En cours d'édition »),
  « Fermer » la replie ; le formulaire d'ajout reste en bas de page
  pour les nouvelles dépenses.

## Onglet Enveloppes

- **Ce qu'on voit :** par enveloppe, la couleur, le budget, le montant
  dépensé dans le mois, le reste, la barre de progression (rouge en
  dépassement), le badge personnel ou « Commune », et pour une
  commune, la part de chacun en budget et en dépensé.
- **Réglable :** filtre Toutes / Communes / Personne 1 / Personne 2 ;
  ajouter une enveloppe (nom, budget, personne, case « commune »,
  couleur parmi les 41 de la palette ou couleur personnalisée) ;
  ajouter une dépense dans une enveloppe (montant, saisie rapide) ;
  supprimer une enveloppe.
- **Couleurs :** palette de 41 couleurs + sélecteur libre. La couleur
  d'une enveloppe existante se change dans son formulaire d'édition
  (à ajouter, comme pour les fixes).

## Onglet Carte (max 3 cartes)

- **Ce qu'on voit :** pastilles de sélection des cartes (nom, commune
  ou propriétaire, solde), la fiche de la carte sélectionnée : solde
  actuel à rembourser, limite, % utilisé, disponible, prochain
  relevé, date limite de paiement, montant dû et, pour une carte
  commune, la part 50/50 de chacun. Badge compteur sur l'onglet
  Carte quand une notification est active.
- **Notifications (dans l'app) :** à 18, 10 et 5 jours de la date
  limite — à 18 et 10 jours, seulement s'il reste un montant à
  payer ; à 5 jours, toujours : montant restant, ou confirmation
  « le solde exigé est déjà payé ». Alerte quand le solde atteint
  le % réglable de la limite. Aucune notification push en V2
  (il faudrait des fonctions serveur).
- **Réglable :** ajouter une carte (nom, limite, jour de relevé 1-31,
  jour de paiement 1-31, personne, case « commune », % d'alerte) ;
  nouvel achat ou paiement ; **Ajuster le solde** manuellement
  (le solde repart de cet ajustement, seuls les mouvements
  postérieurs s'y ajoutent) ; supprimer une carte.
- **Point d'attention :** les jours 29, 30, 31 sont reportés au
  dernier jour du mois quand le mois est plus court.

## Réglages du foyer (bas de l'onglet Budget)

- Taille du foyer : 1 ou 2 personnes. En mode 1 personne, les
  sélecteurs de personne disparaissent des formulaires et les vues
  par personne sont masquées ; les mêmes 5 onglets restent.
- Prénoms des deux personnes (utilisés partout : vues, pastilles,
  camembert par personne).
- Export JSON (sauvegarde, future migration Synology) et import JSON.
- Connexion Supabase (écran de connexion à ajouter à la mise en
  place — en mode démo, un message l'indique).

## Ce qui n'est pas encore dans ce squelette (à valider)

1. Édition en place des enveloppes et des cartes
   (formulaires d'ajout seuls pour l'instant ; les dépenses fixes
   l'ont depuis le 26 nov 2026).
2. Écran de connexion Supabase (email / mot de passe).
3. Historique mois par mois (données déjà datées, la vue reste à
   construire) et comparaison prévu vs réel par mois passé.
4. Saisie rapide d'une dépense depuis n'importe quel onglet
   (aujourd'hui : depuis l'enveloppe concernée).
5. Notifications push (reportées, demandent un forfait payant).
