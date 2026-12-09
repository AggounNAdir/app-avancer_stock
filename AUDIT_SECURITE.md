# Audit de sécurité — `src/server`

Périmètre : routes Express (`src/server/routes/*`), authentification (`security.ts`, `portalApi.ts`, `rbac.ts`), accès PostgreSQL (`db/postgres.ts`, `db/migrate.ts`), sauvegardes (`backup.ts`), configuration (`config.ts`). Fichiers de tests exclus.

## 1. Critique

### 1.1 Injection de commande shell — `src/server/backup.ts:153-160`
`copieHorsServeur` construit une commande shell à partir de `BACKUP_OFFSITE_CMD` avec substitution de `{file}`/`{checksum}` entourée de guillemets simples, puis exécute `sh -c`. Un chemin de sauvegarde contenant une apostrophe (ou une variable d’environnement contrôlée) permet une injection de commande. L’utilisateur qui contrôle `BACKUP_OFFSITE_CMD` est déjà privilégié, mais le chemin du fichier est dérivé d’un horodatage et d’un label sanitisé ; le risque reste une injection si le label contient des apostrophes (le sanitisant `[^a-z0-9_-]+` les supprime, mais `BACKUP_OFFSITE_CMD` lui-même est arbitraire). Recommandation : éviter `sh -c`, utiliser `execFile` avec tableau d’arguments, valider le chemin.

### 1.2 Création/suppression de base de données avec identifiant interpolé — `src/server/backup.ts:266,284`
`verifierRestauration` exécute `CREATE DATABASE ${nom}` / `DROP DATABASE IF EXISTS ${nom}` avec `nom = restore_check_${Date.now()}`. La valeur est numérique (timestamp), donc pas injectable aujourd’hui, mais le pattern est fragile et contredit les requêtes paramétrées utilisées ailleurs. À refactoriser avec un identifiant validé (whitelist `^[a-z0-9_]+$`).

### 1.3 Clé JWT de faible entropie acceptée en développement — `src/server/config.ts:12-39`
Si `API_SECRET_KEY` est courte (< 32) et l’environnement n’est pas `production`, la clé est dérivée par SHA-256 d’un secret court → entropie faible, signatures JWT prédictibles. En mode `development` sans clé, une clé éphémère aléatoire est générée (acceptable), mais aucune erreur n’est levée pour les environnements non-`production`/non-`development` (ex. `staging`) : une clé éphémère y est générée silencieusement, invalidant toutes les sessions à chaque redémarrage. Recommandation : exiger une clé forte pour tout environnement non-development.

## 2. Élevé

### 2.1 Comparaison de token métriques non résistante au timing — `server.ts:105-116`
`req.headers.authorization !== \`Bearer ${token}\`` utilise une comparaison de chaînes non constante en temps. Faible impact (token haute entropie), mais à remplacer par `crypto.timingSafeEqual`.

### 2.2 Confiance aveugle dans `X-Forwarded-Proto` / `X-Forwarded-Host` — `server.ts:42`, `portalApi.ts:60-68,126-130`
`trust proxy = 1` et lecture directe de `x-forwarded-proto`/`x-forwarded-host` sans validation de l’origine du proxy. Un client qui envoie ces en-têtes peut forcer le mode HTTPS (cookies `Secure`/`SameSite=None`) ou tromper la vérification CSRF basée sur le host. En déploiement derrière un proxy de confiance c’est acceptable ; sinon, restreindre `trust proxy` à l’IP du proxy et ignorer les en-têtes non fiables.

### 2.3 CSRF basé sur un en-tête custom optionnel — `portalApi.ts:124-150`
`hasValidCookieCsrf` accepte la requête si `X-Requested-With` est présent **ou** l’Origin correspond. Le premier critère est contournable : un attaquant peut envoyer `X-Requested-With: GestStock` depuis un formulaire cross-site ? Les en-têtes custom déclenchent une pré-vol CORS ; sans allowlist d’origine, un site tiers ne peut pas les fixer arbitrairement, mais la défense en profondeur est faible. Recommandation : exiger systématiquement la vérification Origin/Referer pour les mutations cookie.

### 2.4 Rate limiting en mémoire, non distribué — `security.ts:232-262`
Les tentatives de connexion sont limitées par instance. Plusieurs instances derrière un load balancer contournent la limite ; un redémarrage réinitialise les compteurs (sauf rechargement depuis PostgreSQL au démarrage, déjà prévu). Acceptable pour une instance unique ; à documenter.

### 2.5 `express.json({ limit: '25mb' })` — `server.ts:154`
Limite de corps très élevée pour une API métier ; vecteur de DoS mémoire (JSON géant). À réduire (ex. 1-2 Mo) sauf pour l’upload de logos/sauvegardes qui nécessite plus (à isoler).

### 2.6 Interpolation d’identifiants SQL (tables/colonnes) — `src/server/db/postgres.ts`
De nombreuses requêtes construisent `DELETE FROM ${table}`, `INSERT INTO ${table} (${colList})` à partir de noms de tables internes (`buildTableData`). Les valeurs sont paramétrées, mais les noms de tables/colonnes sont interpolés. Aujourd’hui les sources sont constantes internes ; tout ajout futur d’entrée utilisateur dans ces chemins serait critique. À durcir par whitelist.

### 2.7 Backup offsite via `sh -c` avec secret dans l’environnement — `backup.ts:153-160`
`copieHorsServeur` passe `process.env` entier à la commande, exposant `API_SECRET_KEY`, `PGPASSWORD`, etc. à la commande externe. À restreindre à un sous-ensemble d’env.

## 3. Moyen

### 3.1 Masquage incomplet des hashes — `src/server/routes/bureauApi.ts:168`
`/store` mappe `clients` en retirant `password_hash`, mais d’autres entités (utilisateurs) sont renvoyés tels quels via d’autres endpoints ; vérifier que `password_hash` n’apparaît jamais (tests E4/E7 couvrent bureau). À auditer régulièrement.

### 3.2 Logs d’erreur avec messages bruts — `server.ts:259-275`
Les erreurs inattendues loggent `err?.message` (peut contenir des données sensibles) et renvoient un `requestId`. Pas de fuite directe au client, mais les logs peuvent contenir des PII.

### 3.3 `bcrypt` cost 10 — `security.ts:10`
Facteur de coût 10, acceptable mais à augmenter à 12 pour les nouveaux hashes.

### 3.4 Absence de rotation/expiration des jetons révoqués en mémoire — `security.ts:76`
La Map `revokedTokens` est purgée à la lecture ; correct, mais la persistance PostgreSQL est asynchrone (file différée 100 ms) : une révocation peut être perdue en cas de crash immédiat. Impact faible.

### 3.5 `resetOperationalData` / `wipeTestEntities` exposés via API admin — `bureauExtrasApi.ts`
Endpoints de vidage de données protégés par mot de passe admin + rôle admin. Risque opérationnel élevé (perte de données) mais contrôlé. À ajouter un double contrôle (confirmation + audit immuable).

### 3.6 CORS `origin: true` pour origines autorisées — `server.ts:130-153`
Pour les origines autorisées, `origin: true` renvoie l’origin demandé dans `Access-Control-Allow-Origin`. Combiné à `credentials: true`, cela reflète l’origin ; acceptable car filtré par allowlist, mais à durcir en renvoyant l’origin exact plutôt que `true`.

## 4. Faible / Bonnes pratiques

- CSP stricte en production (`server.ts`), X-Frame-Options DENY, nosniff, COOP, Referrer-Policy : OK.
- Paramétrage SQL systématique (`$1`, …) dans `postgres.ts`/`securityPersistence.ts` : OK.
- Hachage bcrypt + sel automatique : OK.
- JWT vérifié avec secret + type check : OK.
- Rate limit global par IP sur `/api` : OK.
- Masquage `password_hash` côté client : OK.
- Verrou consultatif PostgreSQL empêchant deux instances d’écrire : OK.

## 5. Recommandations prioritaires

1. Remplacer `sh -c` dans `copieHorsServeur` par `execFile` + tableau d’arguments ; passer un env filtré.
2. Valider les identifiants SQL (tables/bases) par whitelist stricte.
3. Durcir `trust proxy` et la validation CSRF (Origin obligatoire).
4. Réduire `express.json` limit et isoler les uploads.
5. Comparaison timing-safe pour le token métriques.
6. Exiger `API_SECRET_KEY` forte hors développement.

---

*Analyse statique manuelle, sans exécution de tests. Fichiers tests (`*.test.ts`) exclus du périmètre.*
