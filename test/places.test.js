import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { NICHES } from '../public/js/niches.js';
import { UFS, tileKey, tilesFor, inPlace, findPlace, searchOverture } from '../public/js/places.js';

test('todo nicho tem rótulo único, categorias do Overture, tags do OSM e frase do plano B', () => {
  const all = Object.values(NICHES);
  assert.equal(new Set(all.map((n) => n.label)).size, all.length);
  for (const n of all) {
    assert.ok(n.ov.length && n.frases.length, n.label);
    for (const c of n.ov) assert.match(c, /^[a-z0-9_]+$/);
    for (const t of n.osm) assert.equal(t.length, 2, n.label);
  }
  assert.equal(Object.keys(UFS).length, 27);
});

test('tilesFor cobre a caixa inteira, inclusive com coordenadas negativas', () => {
  assert.equal(tileKey(-16.68, -49.25), '-34_-99');
  assert.deepEqual(tilesFor([-16.8, -49.4, -16.4, -49.1]), ['-34_-99', '-33_-99']);
});

const square = { bbox: [-17, -50, -16, -49], geojson: { type: 'Polygon', coordinates: [[[-50, -17], [-49, -17], [-49, -16], [-50, -17]]] } };

test('inPlace usa o contorno da cidade, não só a caixa', () => {
  assert.equal(inPlace(-49.1, -16.8, square), true);
  assert.equal(inPlace(-49.9, -16.1, square), false); // dentro da caixa, fora do triângulo
  assert.equal(inPlace(-49.9, -16.1, { bbox: square.bbox, geojson: { type: 'Point' } }), true);
});

test('findPlace: cidade usa city+state; em branco busca o estado', async () => {
  const urls = [];
  const fetchFn = async (u) => { urls.push(new URL(u)); return { ok: true, json: async () => [{ boundingbox: ['-24', '-23', '-47', '-46'], geojson: square.geojson }] }; };
  await findPlace({ city: 'São Paulo', uf: 'SP' }, fetchFn);
  await findPlace({ city: '', uf: 'GO' }, fetchFn);
  assert.equal(urls[0].searchParams.get('city'), 'São Paulo');
  assert.equal(urls[0].searchParams.get('state'), 'São Paulo');
  assert.equal(urls[1].searchParams.get('city'), null);
  assert.equal(urls[1].searchParams.get('state'), 'Goiás');
  await assert.rejects(findPlace({ city: 'X', uf: '' }, fetchFn), /Escolha o estado/);
});

test('searchOverture baixa os quadrados, filtra pelo contorno, tira duplicados e ordena por contato', async () => {
  const tile = [
    ['a', 'Sem Contato', 'Rua 1', null, null, -49.1, -16.8],
    ['b', 'Com Tudo', 'Rua 2', '+5562999990000', 'comtudo', -49.1, -16.8],
    ['c', 'Com Tudo Ltda', 'Rua 2', '(62) 99999-0000', null, -49.1, -16.8],
    ['d', 'Outra Cidade', 'Rua 3', '+5562988880000', null, -49.9, -16.1],
  ];
  const fetchFn = async (url) => url.endsWith('index.json')
    ? new Response(JSON.stringify({ version: 't', tiles: { dentista: [tileKey(-16.8, -49.1)] } }))
    : new Response(zlib.gzipSync(JSON.stringify(tile)));
  const out = await searchOverture({ niche: 'dentista', place: square, city: 'Teste, GO', fetchFn });
  assert.deepEqual(out.map((l) => l.source_id), ['b', 'a']);
  assert.equal(out[0].score, 70);
  assert.equal(out[0].category, NICHES.dentista.label);
});

test('searchOverture devolve null quando a base não foi publicada', async () => {
  assert.equal(await searchOverture({ niche: 'dentista', place: square, city: 'X', fetchFn: async () => new Response('', { status: 404 }) }), null);
});
