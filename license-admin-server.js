/**
 * Serveur local pour l'interface d'administration des licences
 * Usage: node license-admin-server.js [port]
 * Par défaut sur le port 3001
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = parseInt(process.argv[2] || '3001', 10);
const HTML_FILE = path.join(__dirname, 'license-admin.html');

const server = http.createServer((req, res) => {
  // CORS headers for local development
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.url === '/' || req.url === '/index.html') {
    fs.readFile(HTML_FILE, (err, content) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Erreur de lecture du fichier HTML');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(content);
    });
  } else if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', service: 'license-admin' }));
  } else {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🔑 Interface d'administration des licences démarrée`);
  console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
  console.log(`📍 URL locale    : http://localhost:${PORT}`);
  console.log(`📍 URL réseau    : http://<votre-ip>:${PORT}`);
  console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
  console.log(`\n📋 Configuration requise :`);
  console.log(`   1. Ouvrez l'URL dans votre navigateur`);
  console.log(`   2. Entrez l'URL de votre service de licences (ex: https://votre-app.com)`);
  console.log(`   3. Entrez votre LICENSE_ADMIN_TOKEN`);
  console.log(`   4. Cliquez sur "Tester" puis "Enregistrer"`);
  console.log(`\n🔗 Ou passez les paramètres en URL :`);
  console.log(`   http://localhost:${PORT}?url=https://votre-app.com&token=VOTRE_TOKEN`);
  console.log(`\n⏹  Ctrl+C pour arrêter\n`);
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\n👋 Arrêt du serveur...');
  server.close(() => process.exit(0));
});

process.on('SIGTERM', () => {
  server.close(() => process.exit(0));
});