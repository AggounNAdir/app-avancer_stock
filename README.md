<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/9eb7a5ff-7a3b-4e67-8a0b-0754e05fb857

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Portail vendeur

Ouvrez `/vendeur` pour accéder à l’espace vendeur. Le bureau crée le compte dans
**Vendeurs** et lui attribue un mot de passe personnel d’au moins 8 caractères.
Les anciens mots de passe de démonstration (`vendeur123`) doivent être remplacés
depuis le bureau avant la première connexion.

Les ventes sont enregistrées immédiatement et décrémentent le stock du camion.
Les demandes de chargement, les retours et les remises de recette restent en
attente jusqu’à leur validation par le bureau.
Pour un chargement, les produits avec un facteur de conversion supérieur à 1
peuvent être demandés en colis ou en unités de base; les autres utilisent
l’unité configurée sur la fiche produit (par exemple pièce, kg ou gramme).
