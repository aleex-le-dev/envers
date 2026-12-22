// Assemble index.html, envers.js et app.js en un seul fichier : envers.html
const fs = require('node:fs');
const path = require('node:path');
const lire = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const page = lire('index.html').replace(/<script src="([^"]+)"><\/script>/g, (_, f) => {
  const code = lire(f);
  if (/<\/script/i.test(code)) throw new Error(`${f} contient </script>`);
  return `<script>\n${code}</script>`;
});
fs.writeFileSync(path.join(__dirname, 'envers.html'), page);
console.log(`envers.html : ${Math.round(Buffer.byteLength(page) / 1024)} Ko`);
