import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQuery, normalize, searchOsm, geocode } from '../public/js/osm.js';
import { analyzeText, describe } from '../public/js/analyze.js';

test('Overpass: usa área para relation (o filtro de site é feito depois, no navegador)', () => {
  const q = buildQuery('restaurante', { osmType: 'relation', osmId: 298285, bbox: [0, 0, 1, 1] });
  assert.match(q, /area\(id:3600298285\)->\.a;/);
  assert.match(q, /\["amenity"="restaurant"\]\["name"\]\[!"brand"\]\[!"network"\]\(area\.a\)/);
  assert.match(q, /"amenity"="fast_food"/);
  assert.doesNotMatch(q, /!"website"/);
  assert.match(q, /out center tags 2000;/);
});

test('Overpass: usa bbox quando não é relation; nicho inválido é rejeitado', () => {
  const q = buildQuery('pet', { osmType: 'node', osmId: 1, bbox: [-23.6, -46.7, -23.5, -46.6] });
  assert.match(q, /\(-23\.6,-46\.7,-23\.5,-46\.6\)/);
  assert.doesNotMatch(q, /area\(id/);
  assert.throws(() => buildQuery('drogas', { osmType: 'node', osmId: 1, bbox: [0, 0, 0, 0] }), /Nicho/);
});

test('OSM normalize: ignora sem nome, monta endereço e valida instagram', () => {
  const out = normalize([
    { type: 'node', id: 1, tags: { name: 'Loja A', phone: '+55 11 99999-0000', 'addr:street': 'Rua X', 'addr:housenumber': '10', 'contact:instagram': 'https://instagram.com/lojaa/' } },
    { type: 'way', id: 2, tags: { shop: 'clothes' } },
    { type: 'node', id: 3, tags: { name: 'Loja B', instagram: '<script>alert(1)</script>' } },
  ], 'roupas', 'Sampa');
  assert.equal(out.length, 2);
  assert.deepEqual([out[0].source_id, out[0].instagram, out[0].address, out[0].score], ['node/1', 'lojaa', 'Rua X, 10', 60]);
  assert.equal(out[1].instagram, null);
});

test('searchOsm: geocodifica, consulta Overpass e normaliza (fetch simulado)', async () => {
  const urls = [];
  const fetchFn = async (url, init) => {
    urls.push(String(url));
    const ok = (body) => ({ ok: true, status: 200, json: async () => body });
    if (String(url).includes('nominatim')) return ok([{ osm_type: 'relation', osm_id: 1, boundingbox: ['-23.6', '-23.5', '-46.7', '-46.6'] }]);
    assert.match(init.body, /data=/);
    return ok({ elements: [{ type: 'node', id: 5, tags: { name: 'Loja A' } }] });
  };
  const leads = await searchOsm({ niche: 'padaria', city: 'Santos', fetchFn });
  assert.equal(leads.length, 1);
  assert.ok(urls[0].includes("nominatim") && urls.length >= 2);
  await assert.rejects(searchOsm({ niche: 'padaria', city: 'Nada', fetchFn: async () => ({ ok: true, json: async () => [] }) }), /Não encontrei/);
  await assert.rejects(searchOsm({ niche: 'padaria', city: 'X', fetchFn: async () => ({ ok: false, status: 429 }) }), /429/);
});

const geo = { ok: true, status: 200, json: async () => [{ osm_type: 'relation', osm_id: 1, boundingbox: ['-23.6', '-23.5', '-46.7', '-46.6'] }] };
const timeoutErr = () => Object.assign(new Error('signal timed out'), { name: 'TimeoutError' });

test('Overpass: um servidor lento/caído não impede o resultado (usa o que responder)', async () => {
  const fetchFn = async (url) => {
    const u = String(url);
    if (u.includes('nominatim')) return geo;
    if (u.includes('overpass-api.de')) return { ok: false, status: 502 };
    if (u.includes('kumi')) throw timeoutErr();
    return { ok: true, status: 200, json: async () => ({ elements: [{ type: 'node', id: 7, tags: { name: 'Barbearia X' } }] }) };
  };
  const leads = await searchOsm({ niche: 'barbearia_salao', city: 'Goiânia, Goiás', fetchFn });
  assert.equal(leads.length, 1);
});

test('Overpass: remark de timeout no servidor é ignorado se outro responde', async () => {
  const fetchFn = async (url) => {
    const u = String(url);
    if (u.includes('nominatim')) return geo;
    if (u.includes('overpass-api.de')) return { ok: true, status: 200, json: async () => ({ elements: [], remark: 'runtime error: Query timed out in "query" at line 3' }) };
    return { ok: true, status: 200, json: async () => ({ elements: [{ type: 'node', id: 8, tags: { name: 'Salão Y' } }] }) };
  };
  assert.equal((await searchOsm({ niche: 'barbearia_salao', city: 'Goiânia', fetchFn })).length, 1);
});

test('Todos os servidores falham: mensagem clara em português', async () => {
  const fetchFn = async (url) => { if (String(url).includes('limit=1&')) return geo; return { ok: false, status: 502 }; };
  await assert.rejects(searchOsm({ niche: 'padaria', city: 'Goiânia', fetchFn, pause: 0 }), /sobrecarregados.*área menor/);
  const slowGeo = async () => { throw timeoutErr(); };
  await assert.rejects(searchOsm({ niche: 'padaria', city: 'Goiânia', fetchFn: slowGeo }), /Nominatim\) demorou demais/);
});

test('Overpass fora do ar: usa o Nominatim e descarta quem já tem site', async () => {
  const urls = [];
  const fetchFn = async (url) => {
    const u = String(url); urls.push(u);
    if (u.includes('overpass') || u.includes('mail.ru')) return { ok: false, status: 502 };
    if (u.includes('limit=1&')) return geo;
    return { ok: true, status: 200, json: async () => [
      { osm_type: 'node', osm_id: 1, name: 'Loja Sem Site', extratags: { phone: '+55 62 99999-0000' }, address: { road: 'Rua 9', suburb: 'Setor Campinas' } },
      { osm_type: 'node', osm_id: 2, name: 'Loja Com Site', extratags: { website: 'https://x.com.br' }, address: {} },
    ] };
  };
  const leads = await searchOsm({ niche: 'roupas', city: 'Campinas, Goiânia', fetchFn, pause: 0 });
  assert.equal(leads.length, 1);
  assert.equal(leads[0].name, 'Loja Sem Site');
  assert.equal(leads[0].source_id, 'node/1');
  assert.ok(urls.some((u) => /q=clothes\+shop\+in\+Campinas/.test(u)));
});

test('geocode: bairro que vem como ponto ganha uma caixa de ~2 km', async () => {
  const pt = { ok: true, status: 200, json: async () => [{ osm_type: 'node', osm_id: 9, lat: '-16.70', lon: '-49.27', boundingbox: ['-16.7001', '-16.6999', '-49.2701', '-49.2699'] }] };
  const place = await geocode('Campinas, Goiânia', async () => pt);
  const [s, w, n, e] = place.bbox;
  assert.ok(n - s > 0.039 && e - w > 0.039);
  assert.ok(s < -16.70 && n > -16.70);
});

test('Overpass sem resultados: cai no Nominatim', async () => {
  const fetchFn = async (url) => {
    const u = String(url);
    if (u.includes('limit=1&')) return geo;
    if (u.includes('nominatim')) return { ok: true, status: 200, json: async () => [{ osm_type: 'node', osm_id: 3, name: 'Loja Nova', extratags: {}, address: {} }] };
    return { ok: true, status: 200, json: async () => ({ elements: [] }) };
  };
  const leads = await searchOsm({ niche: 'roupas', city: 'Campinas, Goiânia', fetchFn, pause: 0 });
  assert.equal(leads.length, 1);
});

test('normalize: ignora quem tem site próprio, mas mantém quem só tem Instagram/Facebook', () => {
  const out = normalize([
    { type: 'node', id: 1, tags: { name: 'Com Site', website: 'https://comsite.com.br' } },
    { type: 'node', id: 2, tags: { name: 'So Insta', website: 'https://www.instagram.com/soinsta/' } },
    { type: 'node', id: 3, tags: { name: 'So Face', 'contact:website': 'https://facebook.com/soface' } },
    { type: 'node', id: 4, tags: { name: 'Sem Nada' } },
  ], 'roupas', 'X');
  assert.deepEqual(out.map((l) => l.name), ['So Insta', 'So Face', 'Sem Nada']);
  assert.equal(out[0].instagram, 'soinsta');
});

test('normalize: barra redes grandes, fechados e nomes repetidos', () => {
  const els = [
    ...['BURKING', 'GIRAFAS', 'Habibs', 'SUBWAY', 'McDonalds', 'MADERO', 'Spolleto', 'IZU', 'LIFE BOX', 'BOBS'].map((n, i) => ({ type: 'node', id: 100 + i, tags: { name: n } })),
    { type: 'node', id: 1, tags: { name: 'Pizzaria Local', phone: '1' } },
    { type: 'node', id: 2, tags: { name: 'Bar Fechado', opening_hours: 'off' } },
    { type: 'node', id: 3, tags: { name: 'Lanches X', brand: 'Lanches X' } },
    ...[7, 8, 9].map((i) => ({ type: 'node', id: i, tags: { name: 'Rede Desconhecida' } })),
  ];
  assert.deepEqual(normalize(els, 'restaurante', 'X').map((l) => l.name), ['Pizzaria Local']);
});
