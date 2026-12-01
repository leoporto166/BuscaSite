// Copia o supabase-js (build UMD) para public/vendor, para o site não depender de CDN.
import fs from 'node:fs';

const from = 'node_modules/@supabase/supabase-js/dist/umd/supabase.js';
if (!fs.existsSync(from)) {
  console.error('Rode "npm install" antes.');
  process.exit(1);
}
fs.mkdirSync('public/vendor', { recursive: true });
fs.copyFileSync(from, 'public/vendor/supabase.js');
console.log('public/vendor/supabase.js atualizado.');
