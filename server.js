/**
 * Simple HTTP server.
 * Usage: node server.js  →  http://localhost:3300
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 3300;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

const server = http.createServer((req, res) => {
  let filePath = req.url === '/' ? '/index.html' : req.url;
  filePath = path.join(__dirname, filePath);
  const ext = path.extname(filePath);

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('404 Not Found');
      return;
    }

    // COOP/COEP — required for SharedArrayBuffer (FFmpeg.wasm MKV transcoding).
    // YouTube iframe uses the 'credentialless' attribute so it's exempt.
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');

    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

server.listen(PORT, () => {
  console.log(`\n  🎬 Vidaur Player Server running at:`);
  console.log(`  http://localhost:${PORT}\n`);
  console.log(`  COOP/COEP + credentialless iframe enables both MKV & YouTube.\n`);
});
