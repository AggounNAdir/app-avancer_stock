# Interface d'Administration des Clés d'Activation - GestStock

Interface web standalone pour visualiser et gérer toutes les clés d'activation de votre application GestStock.

## 🚀 Démarrage Rapide

### Option 1: Via npm (recommandé)
```bash
npm run license:admin
# Par défaut sur http://localhost:3001
```

### Option 2: Port personnalisé
```bash
npm run license:admin 3002
# Ou directement avec node
node license-admin-server.js 3002
```

### Option 3: Configuration via URL (pour partage)
```
http://localhost:3001?url=https://votre-app.com&token=VOTRE_ADMIN_TOKEN
```

## 📋 Fonctionnalités

### 📊 Tableau de Bord
- **Statistiques globales** : Total clés, actives, expirant bientôt (< 30 jours), révoquées
- **Liste paginée** (25 par page) avec tri intelligent (actives en premier)
- **Recherche temps réel** par nom client, ID licence
- **Filtres par statut** : Actives, Expirées, Révoquées, En attente

### 🔑 Gestion des Clés
- **Voir détails** : Client, expiration, installations, fonctionnalités, dates
- **Copier ID** : Copie l'identifiant de licence dans le presse-papiers
- **Révoquer** : Désactive une clé (confirmation requise)

### ➕ Émission de Nouvelles Clés
- Formulaire complet : nom client, expiration, max installations, fonctionnalités
- **Affichage unique de la clé** générée (copier immédiatement !)
- Sélection multiple des fonctionnalités (Ctrl/Cmd + clic)

### ⚙️ Configuration
- URL du service de licences (votre app GestStock)
- Token admin (`LICENSE_ADMIN_TOKEN` de votre `.env`)
- Test de connexion avant sauvegarde
- Sauvegarde locale dans `localStorage` (persistante)

## 🔐 Sécurité

- **Aucune donnée stockée côté serveur** : tout passe par votre navigateur vers votre API
- **Token admin jamais exposé** : stocké seulement dans `localStorage` de votre navigateur
- **HTTPS requis** en production pour protéger le token
- **Pas d'authentification intégrée** : l'interface fait confiance à votre token admin

## 📡 Endpoints API Requis

Votre service de licences (GestStock) doit exposer :

| Méthode | Endpoint | Description |
|---------|----------|-------------|
| `GET` | `/api/licenses/admin/keys` | Lister toutes les clés (auth: Bearer token) |
| `POST` | `/api/licenses/admin/issue` | Émettre une nouvelle clé |
| `GET` | `/api/licenses/:licenseId/status` | Statut détaillé d'une clé |

> Ces endpoints existent déjà dans `src/server/routes/licenseServiceApi.ts`

## 🌐 Déploiement

### En local (développement)
```bash
npm run license:admin
```

### Sur un serveur (production)
```bash
# 1. Copiez license-admin.html et license-admin-server.js sur le serveur
# 2. Installez Node.js si absent
# 3. Lancez avec PM2 ou systemd
pm2 start license-admin-server.js --name license-admin -- 3001

# 4. Configurez un reverse proxy (nginx) avec HTTPS
```

### Configuration nginx (exemple)
```nginx
server {
    listen 443 ssl;
    server_name license-admin.votre-domaine.com;

    ssl_certificate /etc/letsencrypt/live/votre-domaine.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/votre-domaine.com/privkey.pem;

    location / {
        proxy_pass http://localhost:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
```

## 🔧 Personnalisation

### Modifier le port par défaut
Éditez `license-admin-server.js` ligne 7 :
```javascript
const PORT = parseInt(process.argv[2] || '3001', 10);
```

### Modifier la taille de page
Éditez `license-admin.html` ligne ~324 :
```javascript
const pageSize = 25; // Changez à 50, 100, etc.
```

### Ajouter des fonctionnalités
La liste des features est dans le `<select id="issueFeatures">` (lignes ~1240-1255 du HTML). Ajoutez des `<option>` selon vos besoins.

## 🐛 Dépannage

| Problème | Solution |
|----------|----------|
| "Configuration manquante" | Vérifiez que l'URL et le token sont saisis et sauvegardés |
| Erreur 401/403 | Token admin invalide ou expiré - régénérez `LICENSE_ADMIN_TOKEN` |
| Erreur CORS | Votre app GestStock doit autoriser l'origine de l'admin (ou utilisez le même domaine) |
| Clé non affichée après génération | **Normal !** La clé n'est affichée qu'une seule fois pour sécurité |
| "Endpoint de révocation non disponible" | L'API actuelle n'a pas d'endpoint `POST /admin/revoke` - à implémenter côté serveur |

## 📝 Notes Importantes

1. **La clé d'activation n'est affichée qu'une seule fois** lors de la génération - copiez-la immédiatement !
2. **Le hash stocké en base (SHA256) ne permet pas de retrouver la clé** - pas de récupération possible
3. **Révocation** : nécessite un endpoint additionnel dans `licenseServiceApi.ts` (voir code commenté)
4. **Installations détaillées** : l'API `/status` ne retourne que le compte, pas la liste complète

## 🔗 Liens Utiles

- **Générer clés de signature** : `npm run license:keys`
- **Émettre une clé en CLI** : `npm run license:issue -- --customer "Client" --expires 2025-12-31`
- **Code source API** : `src/server/routes/licenseServiceApi.ts`
- **Migrations DB** : `migrations/0014_license_service.sql`