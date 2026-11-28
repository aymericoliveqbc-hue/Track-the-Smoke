# Audit de précision — comptage, santé, argent, prévisions

Point de départ : l'enregistrement de bouffées de puff par petites touches (+1, +3…) comptait chaque touche comme une consommation, au même titre qu'une cigarette ou un joint. L'audit a passé en revue tout ce qui additionne, compare ou extrapole des données.

Principes conservés : ne rien inventer, distinguer ce qui est mesuré de ce qui est estimé, signaler ce qui ne peut pas être calculé, ne jamais réécrire l'historique.

## 1. Comptage

| # | Constat | Impact | Correction | Statut |
|---|---|---|---|---|
| C1 | Chaque touche du pavé puff créait une consommation | 3 touches = 3 consommations, comme 3 cigarettes | Notion de **moment de consommation** : des bouffées de la même puff notées à moins de 20 min d'intervalle forment un seul moment (`domain/occasions.js`). Le regroupement est calculé à la lecture, donc l'historique existant est corrigé sans être modifié. | ✅ |
| C2 | Le pavé puff multipliait les lignes du journal | Journal illisible | Une nouvelle touche à moins de 20 min **prolonge** le moment en cours (nombre de bouffées et heure de fin) : une ligne avec sa durée | ✅ |
| C3 | Comptes par jour, par méthode, par heure, semaine / week-end, intervalles, sommeil, analyse IA : tous comptaient les saisies brutes | Statistiques gonflées pour les puffs | Tous ces calculs utilisent les moments (`countOccasions`, `occasionStarts`). Les saisies brutes restent disponibles (`counts.entries`). | ✅ |
| C4 | La puce de la puff sur l'accueil comptait des « puffs » | Peu parlant | Elle affiche le nombre de **bouffées** | ✅ |
| C5 | « Depuis la dernière » partait de l'heure d'allumage | Un joint fini à 18 h 06 affichait le temps depuis 16 h 52 | Le compteur part de la **fin** (si elle est renseignée), affiche « en cours » pendant une session, et s'applique aussi aux Objectifs | ✅ (version précédente) |

## 2. Santé (nicotine, exposition)

| # | Constat | Impact | Correction | Statut |
|---|---|---|---|---|
| S1 | Additionner joints, cigarettes, bouffées et sessions de vape n'a pas de sens | Impossible de suivre une réduction quand on change de méthode | **Équivalent cigarette** (`domain/equivalence.js`), orienté tabac et nicotine : cigarette = 1 (une moitié = 0,5) ; roulée, joint et pipe selon les grammes de tabac (0,7 g = 1) ; puff selon les bouffées (12 = 1) ; CBD et THC = 0 (pas de nicotine) | ✅ |
| S2 | Cigares, chicha et e-liquide n'ont pas d'équivalence fiable | Risque d'inventer | **Non convertis par défaut**, signalés avec leur raison, jusqu'à ce que l'utilisateur renseigne sa propre équivalence | ✅ |
| S3 | Les hypothèses de conversion étaient implicites | Opacité | Toutes visibles et modifiables dans Réglages › Mes moyennes › Équivalences, présentées comme des ordres de grandeur, jamais comme des mesures médicales | ✅ |
| S4 | Aucune distinction entre fumée et vapeur | Exposition à la combustion invisible | Répartition des moments **fumée (combustion) / vapeur / autre** dans Progrès › Conso | ✅ |
| S5 | La nicotine contenue ignorait les puffs | Nicotine sous-estimée | Nicotine par bouffée = nicotine totale (ou ml × mg/ml) ÷ bouffées annoncées, seulement si ces données existent | ✅ |
| S6 | Nicotine du tabac à rouler ou à pipe | Pas d'étiquetage fiable en Europe | **Non estimée** (rien d'inventé) ; l'équivalent cigarette couvre le besoin de comparaison | ⏸ volontaire |
| S7 | Nicotine contenue ≠ nicotine absorbée | Confusion possible | Libellé « contenue, pas absorbée » conservé ; aucune estimation d'absorption | ⏸ volontaire |
| S8 | Objectifs limités au tabac, au CBD, aux joints et aux roulées | Pas d'objectif commun à plusieurs méthodes | Nouvel objectif **« Équivalent cigarette / jour »**, avec une valeur de référence | ✅ |

## 3. Quantités

| # | Constat | Impact | Correction | Statut |
|---|---|---|---|---|
| Q1 | Joint par défaut : 0,20 g de tabac + 0,20 g de CBD, sans explication | Valeur arbitraire prise pour une norme | Réglages › Mes moyennes › **Mon joint habituel** : proportion (surtout du tabac, moitié-moitié, surtout du CBD) et taille (≈ 0,3 / 0,45 / 0,6 g). La valeur reste « provisoire » jusqu'à la déclaration d'un paquet ou d'un sachet, après quoi les vraies quantités sont calculées. | ✅ |

## 4. Argent

| # | Constat | Impact | Correction | Statut |
|---|---|---|---|---|
| A1 | « Maintenant (tendance) » affiché dès le 1er jour (ex. 118 €/mois sur une seule journée) | Projection trompeuse | Rythme actuel, pourcentage d'économie et projection annuelle affichés **après 7 jours de suivi** (« dans N j » avant) | ✅ |
| A2 | « Avant l'app » ne connaissait que le tabac à rouler, le CBD et les feuilles | Dépense d'avant sous-estimée pour qui achetait des cigarettes, des puffs ou de l'e-liquide | Champs ajoutés : paquets de cigarettes, puffs, e-liquide (ml et prix) | ✅ |
| A3 | La date d'atteinte d'un projet était extrapolée dès le 1er jour | Date fantaisiste | Calculée après 7 jours de suivi (« Date estimée après 7 jours » avant) | ✅ |
| A4 | Aucune vision de la fin du mois | Pas d'anticipation | **Prévision de fin de mois** dans Progrès › Argent : dépensé depuis le 1er + rythme des 14 derniers jours × jours restants, après 7 jours de suivi | ✅ |
| A5 | Coût par bouffée | Le nombre annoncé est souvent optimiste | Déjà en place : prix annoncé tant que la puff n'est pas terminée, puis prix réel (prix ÷ bouffées réellement notées) | ✅ (existant) |
| A6 | Appareils de vape et résistances | Coût d'équipement non réparti par session | Comptés comme achats, pas répartis par consommation | ⏸ à étudier |

## 5. Prévisions et stock

| # | Constat | Impact | Correction | Statut |
|---|---|---|---|---|
| P1 | Aucune idée de la durée de vie d'une puff | Rachat imprévu | **Durée restante** : bouffées annoncées − bouffées notées depuis l'ouverture, et jours restants au rythme des 7 derniers jours. Visible sur l'accueil et dans le pavé puff ; signalée comme indicative si le rythme a moins de 3 jours. | ✅ |
| P2 | Une référence (phase d'observation) pouvait reposer sur 1 seul jour | Objectifs et comparaisons faussés | Avertissement sous 7 jours, avec invitation à recalculer ; la référence inclut maintenant les moments et l'équivalent cigarette par jour | ✅ |

## 6. Tests ajoutés

`tests/precision.test.js` couvre :
- le regroupement des bouffées, mesuré depuis la fin d'un moment et puff par puff ;
- le prolongement d'un moment dans le pavé ;
- l'équivalent cigarette de chaque méthode, y compris les cas non convertis et les quantités inconnues ;
- la nicotine par bouffée ;
- « avant l'app » complet ;
- la prévision de fin de mois, refusée avant 7 jours ;
- la durée de vie d'une puff.

`tests/sessions.test.js` couvre le compteur depuis la fin de la dernière consommation.

## 7. Paquets adaptatifs (suite)

| # | Constat | Correction | Statut |
|---|---|---|---|
| P3 | Un paquet de tabac pouvait être annoncé vide alors qu'il en restait (l'app appliquait la moyenne des paquets précédents) | **Ajustement en direct** : si le calcul dépasse le contenu d'un paquet non terminé, la quantité par roulée / joint est réduite pour que le paquet garde ~10 % (« presque vide »), avec explication et invitation à indiquer ce qu'il reste | ✅ |
| P4 | Les vieux paquets pesaient autant que le dernier | Moyenne pondérée par la récence (×0,6 par paquet plus ancien) | ✅ |
| P5 | Fin de paquet muette | **Bilan** : nombre de roulées / joints du paquet, quantité réelle par roulée, comparaison avec l'estimation, puis « J'en ouvre un pareil » en une touche | ✅ |
| P6 | Pas de paquets de cigarettes | Paquets de **cigarettes** (blondes ou brunes) : décompte exact, écart signalé à la fin du paquet sans rien ajouter | ✅ |

Tests : `tests/packs-adaptive.test.js`.
