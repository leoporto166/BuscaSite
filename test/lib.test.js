import test from 'node:test';
import assert from 'node:assert/strict';
import { isSocialUrl, hasRealSite, computeScore, extractContacts, whatsappUrl, csvCell, toCsv, cleanHandle, cacheKey, templateMessage, looksLikeSecretKey } from '../public/js/lib.js';

test('isSocialUrl reconhece redes sociais e agregadores, não sites próprios', () => {
  for (const u of ['https://instagram.com/loja', 'www.facebook.com/loja', 'https://linktr.ee/loja', 'wa.me/5511999999999', 'https://m.facebook.com/x']) assert.equal(isSocialUrl(u), true, u);
  for (const u of ['https://minhaloja.com.br', 'www.padariadojoao.com', 'https://notinstagram.com']) assert.equal(isSocialUrl(u), false, u);
});

test('hasRealSite', () => {
  assert.equal(hasRealSite(null), false);
  assert.equal(hasRealSite('https://instagram.com/x'), false);
  assert.equal(hasRealSite('lojadaana.com.br'), true);
  assert.equal(hasRealSite('lixo sem ponto'), false);
});

test('computeScore soma os critérios e o máximo é 100', () => {
  assert.equal(computeScore({ hasSite: false, phone: '1', rating: 4.5, ratingCount: 80 }), 100);
  assert.equal(computeScore({ hasSite: true, phone: '1', rating: 4.5, ratingCount: 80 }), 60);
  assert.equal(computeScore({ hasSite: false }), 40);
});

test('extractContacts pega @, telefone e link', () => {
  const r = extractContacts('@doceria.da.ana Bolos 🍰 Pedidos (11) 91234-5678 https://linktr.ee/doceriadaana');
  assert.equal(r.instagram, 'doceria.da.ana');
  assert.match(r.phone, /91234-5678/);
  assert.equal(r.website, 'https://linktr.ee/doceriadaana');
  assert.equal(extractContacts('instagram.com/loja_x e www.loja.com.br.').website, 'www.loja.com.br');
  assert.equal(extractContacts('instagram.com/loja_x e www.loja.com.br.').instagram, 'loja_x');
  // domínio sem http, e-mail e @handle com ponto não podem virar "site"
  assert.equal(extractContacts('veja lojadaana.com.br/catalogo hoje').website, 'lojadaana.com.br/catalogo');
  assert.equal(extractContacts('contato: ana@gmail.com e @loja.com').website, null);
  assert.equal(extractContacts('https://instagram.com/loja_x').instagram, 'loja_x');
});

test('whatsappUrl adiciona 55 e codifica a mensagem', () => {
  assert.equal(whatsappUrl('(11) 91234-5678'), 'https://wa.me/5511912345678');
  assert.equal(whatsappUrl('+55 11 91234-5678', 'oi & tchau'), 'https://wa.me/5511912345678?text=oi%20%26%20tchau');
  assert.equal(whatsappUrl('123'), null);
});

test('CSV protege contra injeção de fórmula e escapa aspas', () => {
  assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvCell('+55'), `"'+55"`);
  assert.equal(csvCell(null), '""');
  assert.match(toCsv([{ a: 'x' }], ['a']), /^﻿"a"\r\n"x"\r\n$/);
});

test('cleanHandle, cacheKey e templateMessage', () => {
  assert.equal(cleanHandle('@loja.x'), 'loja.x');
  assert.equal(cleanHandle('https://instagram.com/loja.x/'), 'loja.x');
  assert.equal(cacheKey('osm', 'pet', '  São Paulo '), 'osm|pet|são paulo');
  assert.match(templateMessage({ name: 'Padaria X', city: 'Santos' }), /^Oi! Vi a Padaria X em Santos/);
  assert.match(templateMessage({ name: '@loja', instagram: 'loja' }), /^Oi! Vi o perfil @loja/);
});

test('looksLikeSecretKey barra chave secret e JWT service_role, aceita publishable e anon', () => {
  const jwt = (role) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.assinatura1234`;
  assert.equal(looksLikeSecretKey(`sb_${'secret'}_abcdefghijklmnop`), true);
  assert.equal(looksLikeSecretKey(jwt('service_role')), true);
  assert.equal(looksLikeSecretKey(jwt('anon')), false);
  assert.equal(looksLikeSecretKey('sb_publishable_abcdefghijklmnop'), false);
  assert.equal(looksLikeSecretKey(''), false);
});

import { checkLinks } from '../public/js/lib.js';

test('checkLinks: gera buscas do Google com o nome codificado', () => {
  const l = checkLinks({ name: 'Divina Pizzaria & Cia', city: 'Goiânia' });
  assert.ok(!l.google.includes('&Cia'));
  assert.match(decodeURIComponent(l.instagram), /site:instagram\.com Divina/);
});

import { isClosed, isChain } from '../public/js/lib.js';

test('sem contato: vai e volta sem perder as notas', async () => {
  const { viewStatus, statusPatch, isActive, cleanNotes } = await import('../public/js/lib.js');
  const lead = { status: 'novo', notes: 'ligar de tarde' };
  const semContato = { ...lead, ...statusPatch('sem_contato', null, lead.notes) };
  assert.equal(semContato.status, 'novo');
  assert.equal(viewStatus(semContato), 'sem_contato');
  assert.equal(isActive(semContato), false);
  assert.equal(cleanNotes(semContato.notes), 'ligar de tarde');
  const volta = { ...semContato, ...statusPatch('contatado', 'whatsapp', semContato.notes) };
  assert.deepEqual(volta, { status: 'contatado', channel: 'whatsapp', notes: 'ligar de tarde' });
  assert.equal(statusPatch('novo', null, '#sem-contato').notes, null);
});

test('isClosed: reconhece fechados e não descarta abertos', () => {
  assert.equal(isClosed({ name: 'X', opening_hours: 'off' }), true);
  assert.equal(isClosed({ name: 'X', 'disused:amenity': 'restaurant' }), true);
  assert.equal(isClosed({ name: 'Pizzaria (fechada)' }), true);
  assert.equal(isClosed({ name: 'Loja', end_date: '2023-05' }, new Date('2026-12-01')), true);
  assert.equal(isClosed({ name: 'Padaria Central', opening_hours: 'Mo-Su 06:00-20:00' }), false);
  assert.equal(isClosed({ name: 'Fechadura & Cia' }), false);
});

test('isChain: barra redes e preserva comércio local', () => {
  for (const n of ['IZU', 'SUBWAY', 'SPOLLETO', 'LIFE BOX', 'MCDONALDS', 'MADERO', 'GIRAFAS', 'BURGERKING', 'BURKING', 'BOBS', 'HABIBIS', "McDonald's"]) assert.equal(isChain({ name: n }), true, n);
  assert.equal(isChain({ name: 'Q', brand: 'X' }), true);
  for (const n of ['Divina Pizzaria Bueno', 'Padaria Central', 'Extração de Ouro Lanches', 'Bar do Zé']) assert.equal(isChain({ name: n }), false, n);
});
