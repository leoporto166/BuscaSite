// Confere o repositório ANTES de publicar: procura chaves/segredos nos arquivos que iriam para o GitHub.
// Uso: npm run check   (sai com código 1 se achar algo). Nunca imprime o segredo inteiro.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const RULES = [
  { name: 'Chave secret do Supabase (sb_secret_)', re: /sb_secret_[A-Za-z0-9_-]{10,}/ },
  { name: 'Chave de API do Google (AIza...)', re: /AIza[0-9A-Za-z_-]{30,}/ },
  { name: 'Chave privada (PEM)', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'URL de banco com senha', re: /postgres(?:ql)?:\/\/[^\s:@/]+:[^\s@/]+@/i },
];
const JWT = /eyJ[A-Za-z0-9_-]{10,}\.(eyJ[A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]{10,}/g;

const mask = (s) => `${s.slice(0, 6)}…(${s.length} caracteres)`;

export function scanText(file, text) {
  const found = [];
  text.split('\n').forEach((line, i) => {
    for (const r of RULES) {
      const m = line.match(r.re);
      if (m) found.push({ file, line: i + 1, rule: r.name, sample: mask(m[0]) });
    }
    for (const m of line.matchAll(JWT)) {
      try {
        const role = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')).role;
        if (role === 'service_role') found.push({ file, line: i + 1, rule: 'JWT service_role (chave secreta legada)', sample: mask(m[0]) });
      } catch { /* não é JWT de verdade */ }
    }
  });
  return found;
}

export function isForbiddenEnvFile(file) {
  const base = file.split('/').pop();
  return /^\.env(\..+)?$/.test(base) && base !== '.env.example';
}

function main() {
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
    .split('\0').filter(Boolean);
  const problems = [];
  for (const f of files) {
    if (isForbiddenEnvFile(f)) problems.push({ file: f, line: 0, rule: 'Arquivo .env não pode ser publicado', sample: '' });
    let size = 0;
    try { size = fs.statSync(f).size; } catch { continue; }
    if (size > 2_000_000) continue;
    const buf = fs.readFileSync(f);
    if (buf.includes(0)) continue; // binário
    problems.push(...scanText(f, buf.toString('utf8')));
  }
  if (problems.length) {
    console.error('POSSÍVEL SEGREDO NO REPOSITÓRIO. Não publique. Remova e TROQUE a chave no serviço de origem:\n');
    for (const p of problems) console.error(`- ${p.file}${p.line ? `:${p.line}` : ''}  ${p.rule} ${p.sample}`);
    process.exit(1);
  }
  console.log(`OK: ${files.length} arquivos verificados, nenhum segredo encontrado.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
