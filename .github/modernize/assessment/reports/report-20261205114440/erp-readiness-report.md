# Rapport de maturité ERP

Date d'analyse: 2026-12-05

## Verdict

Le projet est déjà une application métier complète de type ERP commercial léger / logiciel de gestion. Les fonctions de stock, ventes, achats, caisses, fournisseurs, clients, vendeurs, facture, TVA, retours et postes multi-dépôts sont largement présentes. Il n'est cependant pas encore prêt pour un ERP critique ou multi-sites sans travaux sur la fiabilité des données, les sauvegardes, la traçabilité avancée, la comptabilité et les opérations de production.

## Forces constatées

- Gestion centralisée des produits, clients, fournisseurs, devis, ventes, achats, factures, retours et versements.
- Gestion de plusieurs dépôts, transferts de stock, caisses et sessions de caisse.
- Suivi des vendeurs, chargements, déchargements, tournées, pointages et retours vendeurs.
- Portail client avec commandes, ventes et factures.
- RBAC pour les rôles administrateur, gestionnaire, comptable, vendeur, caissier et lecture seule.
- Protection des mots de passe avec bcrypt, jetons JWT, cookies HttpOnly, contrôle CSRF et révocation.
- Journal d'audit existant et contrôle de marge côté serveur.
- Numérotation séquentielle sans trou avec compteurs et index uniques.
- Tests automatisés couvrant stock, TVA, prix, caisse, dépôts, numérotation et sécurité.
- PostgreSQL supporté avec Docker Compose.

## Points bloquants avant mise en production

### 1. Sauvegarde, restauration et reprise après incident

- Une procédure automatisée de sauvegarde PostgreSQL n'est pas visible dans le processus de démarrage.
- Les fichiers de sauvegarde présents doivent être considérés comme manuels tant qu'une rotation, chiffrement, test de restauration et conservation externe ne sont pas configurés.
- Ajouter restauration testée, sauvegardes hors serveur, rétention, chiffrement et alertes de succès/échec.

### 2. Cohérence, concurrence et transactions

- Plusieurs flux métier sont sensibles: vente, achat, transfert, caisse, versement et annulation.
- Il manque une démonstration explicite de gestion des transactions SQL avec verrouillage et rollback pour toutes les opérations simultanées.
- Une architecture fondée principalement sur un état mémoire synchronisé vers PostgreSQL peut perdre ou écraser des modifications dans plusieurs instances.
- Cible recommandée: source de vérité PostgreSQL unique, transactions ACID, contraintes de clés étrangères et identité centrale pour toutes les écritures.

### 3. Sécurité de production

- La révocation JWT et les compteurs de tentatives sont en mémoire; ils ne survivent pas à un redémarrage et ne sont pas distribués.
- La clé JWT de secours peut être aléatoire si aucun secret n'est configuré hors Docker; cela invaliderait les sessions après redémarrage.
- Ajouter Redis ou une table persistante pour la révocation, limiter les tentatives globalement, surveiller les tentatives de connexion et centraliser les secrets.
- Ajouter headers CSP, HSTS derrière HTTPS, protection contre les abus, validation centralisée des entrées et logs immuables.

### 4. Base comptable et fiscale incomplète

- Le module comptabilité existe, mais il manque au rapport des éléments nécessaires à un ERP comptable complet:
  - plan comptable configurable;
  - journal général et écriture de débit/crédit;
  - lettrage des pièces;
  - grand livre, balance générale et rapports fiscaux configurables;
  - rapprochement bancaire;
  - exercice, période comptable verrouillée, pièces clôturées;
  - immobilisations et amortissements;
  - export comptable pour les experts externes.
- Vérifier la conformité des taux de TVA, avoirs, retenues, timbre, frais annexes et réglementations locales avec un expert comptable algérien.

### 5. Exploitation et observabilité

- Pas de stratégie visible pour le monitoring, les métriques, l'alerting, les traces ni la corrélation des requêtes.
- Pas de sauvegarde visible des logs applicatifs et d'audit hors base.
- Ajouter Prometheus/OpenTelemetry ou équivalent, erreurs centralisées, alertes, santé PostgreSQL, taux d'échec, latence et capacité disque.

## Modules ERP importants absents ou incomplets

- Ressources humaines: employés, contrats, paie, congés, absences, indemnités.
- Achats avancés: appels d'offres, demandes d'achat, réception qualité, facturation fournisseur et rapprochement achat/réception/facture.
- Production/transformations: nomenclatures, ordres de fabrication, consommation matières, sous-traitance.
- Lots/DLC: beaucoup de stock est modélisé, mais pas de garantie complète sur lot, série, traçabilité FIFO/FEFO, périssabilité et rappels.
- CRM avancé: pipeline, activités commerciales, campagnes, répartition des territoires et prévisions.
- Workflow: validations configurables, délégations, seuils d'approbation et états métier modifiés par plusieurs acteurs.
- E-commerce / intégrations: API publique documentée, webhooks, EDI, fournisseurs de paiement, SMS/e-mail et ERP externe.
- Rapports décisionnels: tableaux de bord dynamiques, rapports planifiés, export Excel/PDF, comparaison et consolidation multi-entités.
- Qualité: non-conformités, contrôles entrants/sortants, actions correctives.
- Actifs: immobilisations, maintenance, affectation et amortissement.

## Mises à niveau techniques recommandées

- Répartition de l'API en modules transactionnels avec tests d'intégration PostgreSQL.
- Migration des mises à jour en mémoire vers des migrations PostgreSQL versionnées.
- Ajout de contraintes SQL, clés étrangères, index analytiques et politiques de suppression.
- Démarrage uniquement après une migration réussie, pas via `ALTER TABLE` implicite.
- Ajout de CI: lint, tests, build, migrations en environnement éphémère, audit des dépendances.
- Versionnement stable des dépendances et remplacement des mises à niveau majeures par étapes.
- Réduction du bundle principal de près de 1,9 Mo non compressé; découpage par route/module.
- Ajout d'environnement de staging, migration automatisée, sauvegarde avant déploiement et rollback.

## Priorités proposées

### P0 - Avant utilisation réelle

1. Sauvegardes PostgreSQL automatisées, testées et hors serveur.
2. Transactions ACID et verrouillage pour vente, achat, stock, caisse et annulation.
3. Persistance de la révocation JWT et du rate limiting.
4. Sauvegarde/restauration documentée et procédure de reprise.
5. HTTPS, secrets uniques, rotation des clés et CSP/HSTS.
6. Validation comptable par un expert et verrouillage des périodes.

### P1 - Pour fiabilité professionnelle

1. Audit immuable avec utilisateur, heure, entité, ancienne valeur, nouvelle valeur et contexte.
2. Monitoring, alerting, logs centralisés et health checks.
3. CI/CD avec migrations, tests E2E et déploiements contrôlés.
4. Clés étrangères, contraintes métier, index et politique de conservation des données.
5. Gestion des travaux planifiés: relances, rappels, rapprochements et sauvegardes.

### P2 - Pour devenir un ERP complet

1. Modules RH/paie et immobilisations.
2. Production et nomenclatures.
3. Workflow d'approbations configurables.
4. CRM avancé, prévisions et automatisations.
5. Intégrations comptables, bancaire, SMS/e-mail, paiements et API partenaires.
6. Multi-sociétés, consolidation et gestion de devises si nécessaire.

## Résultats des contrôles

- TypeScript sans erreur: OK.
- Build Vite de production: OK.
- Tests: 51 tests réussis, 0 échec.
- Audit npm production: 0 vulnérabilité déclarée.
- Bundles: avertissement de taille du bundle principal supérieur à 500 Ko.
- Mise à jour des dépendances: consultez le rapport adjacent `js-assessment-report.md`.
