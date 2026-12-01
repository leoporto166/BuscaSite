import test from 'node:test';
import assert from 'node:assert/strict';
import { scanText, isForbiddenEnvFile } from '../scripts/check-secrets.mjs';

// Os "segredos" abaixo são montados em pedaços para este arquivo não disparar o próprio scanner.
const secretKey = `sb_${'secret'}_${'a'.repeat(24)}`;
const googleKey = `AI${'za'}${'B'.repeat(35)}`;
const jwt = (role) => `eyJ${'h'.repeat(12)}.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.${'s'.repeat(20)}`;

test('encontra chaves secretas e mascara o valor', () => {
  const f = scanText('x.js', `a\nconst k = "${secretKey}";\nconst g = '${googleKey}'`);
  assert.equal(f.length, 2);
  assert.equal(f[0].line, 2);
  assert.ok(!f[0].sample.includes(secretKey));
});

test('JWT: só acusa service_role; a chave anon/publishable é pública e passa', () => {
  assert.equal(scanText('x', `k="${jwt('service_role')}"`).length, 1);
  assert.equal(scanText('x', `k="${jwt('anon')}"`).length, 0);
  assert.equal(scanText('x', 'SUPABASE_PUBLISHABLE_KEY: "sb_publishable_abcdefghijklmnop"').length, 0);
});

test('acusa URL de banco com senha e chave privada', () => {
  assert.equal(scanText('x', `postgres${'ql'}://postgres:${'minhasenha'}@db.exemplo.supabase.co:5432/postgres`).length, 1);
  assert.equal(scanText('x', `-----BEGIN ${'RSA'} PRIVATE KEY-----`).length, 1);
  assert.equal(scanText('x', 'texto normal, sem nada').length, 0);
});

test('bloqueia .env mas libera .env.example', () => {
  assert.equal(isForbiddenEnvFile('.env'), true);
  assert.equal(isForbiddenEnvFile('pasta/.env.local'), true);
  assert.equal(isForbiddenEnvFile('.env.example'), false);
});
