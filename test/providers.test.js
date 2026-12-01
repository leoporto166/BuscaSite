import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQuery, normalize, searchOsm } from '../public/js/osm.js';
import { analyzeText, describe } from '../public/js/analyze.js';

test('Overpass: usa área para relation e exige ausência de website', () => {
  const q = buildQuery('restaurante', { osmType: 'relation', osmId: 298285, bbox: [0, 0, 1, 1] });
  assert.match(q, /area\(id:3600298285\)->\.a;/);
  assert.match(q, /\["amenity"="restaurant"\]\["name"\]\[!"website"\]\[!"contact:website"\]\(area\.a\)/);
  assert.match(q, /"amenity"="fast_food"/);
  assert.match(q, /out center tags 100;/);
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
  assert.equal(urls.length, 2);
  await assert.rejects(searchOsm({ niche: 'padaria', city: 'Nada', fetchFn: async () => ({ ok: true, json: async () => [] }) }), /Não encontrei/);
  await assert.rejects(searchOsm({ niche: 'padaria', city: 'X', fetchFn: async () => ({ ok: false, status: 429 }) }), /429/);
});

test('analyzeText extrai contatos e trata link social como "sem site"', () => {
  const r = analyzeText('@doceria.da.ana Bolos sob encomenda\n(11) 91234-5678 linktr.ee/doceriadaana', 'Santos');
  assert.equal(r.name, '@doceria.da.ana');
  assert.equal(r.has_site, false);
  assert.equal(r.score, 60);
  assert.match(r.ai_summary, /rede social ou agregador/);
  assert.match(r.ai_message, /Santos/);
  assert.throws(() => analyzeText('   '), /Cole/);
});

test('analyzeText reconhece site próprio e describe ajusta a oferta', () => {
  const r = analyzeText('Padaria do João https://padariadojoao.com.br (11) 91234-5678');
  assert.equal(r.has_site, true);
  assert.equal(r.ai_offer, null);
  assert.match(describe({ name: 'X', has_site: false, phone: null }).ai_summary, /Sem telefone/);
});
