// Busca na base do Overture pré-processada (public/data/): baixa só os quadrados da cidade,
// guarda no computador (Cache API) e filtra pelo contorno real da cidade ou do estado.
import { NICHES } from './niches.js';
import { computeScore, repeatedNames, nameKey } from './lib.js';

export const UFS = {
  AC: 'Acre', AL: 'Alagoas', AP: 'Amapá', AM: 'Amazonas', BA: 'Bahia', CE: 'Ceará', DF: 'Distrito Federal', ES: 'Espírito Santo',
  GO: 'Goiás', MA: 'Maranhão', MT: 'Mato Grosso', MS: 'Mato Grosso do Sul', MG: 'Minas Gerais', PA: 'Pará', PB: 'Paraíba',
  PR: 'Paraná', PE: 'Pernambuco', PI: 'Piauí', RJ: 'Rio de Janeiro', RN: 'Rio Grande do Norte', RS: 'Rio Grande do Sul',
  RO: 'Rondônia', RR: 'Roraima', SC: 'Santa Catarina', SP: 'São Paulo', SE: 'Sergipe', TO: 'Tocantins',
};

// Quadrados de 0,5 grau (~55 km).
export const tileKey = (lat, lon) => `${Math.floor(lat * 2)}_${Math.floor(lon * 2)}`;

export function tilesFor([south, west, north, east]) {
  const keys = [];
  for (let y = Math.floor(south * 2); y <= Math.floor(north * 2); y++) {
    for (let x = Math.floor(west * 2); x <= Math.floor(east * 2); x++) keys.push(`${y}_${x}`);
  }
  return keys;
}

function inRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]; const [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function inPlace(lon, lat, place) {
  const [south, west, north, east] = place.bbox;
  if (lat < south || lat > north || lon < west || lon > east) return false;
  const g = place.geojson;
  const polys = g?.type === 'Polygon' ? [g.coordinates] : g?.type === 'MultiPolygon' ? g.coordinates : null;
  if (!polys) return true; // bairro que veio como ponto/linha: vale a caixa
  return polys.some(([outer, ...holes]) => inRing(lon, lat, outer) && !holes.some((h) => inRing(lon, lat, h)));
}

// Localiza cidade (ou bairro), ou o estado inteiro quando a cidade fica em branco.
export async function findPlace({ city, uf }, fetchFn = fetch) {
  const state = UFS[uf];
  if (!state) throw new Error('Escolha o estado.');
  const base = { format: 'jsonv2', limit: '1', countrycodes: 'br', polygon_geojson: '1', polygon_threshold: city ? '0.001' : '0.01' };
  const tries = city
    ? [{ city, state, country: 'Brasil' }, { q: `${city}, ${state}, Brasil` }]
    : [{ state, country: 'Brasil' }];
  for (const t of tries) {
    let res;
    try {
      res = await fetchFn(`https://nominatim.openstreetmap.org/search?${new URLSearchParams({ ...base, ...t })}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
    } catch { throw new Error('O serviço que localiza a cidade (OpenStreetMap) não respondeu. Tente de novo em instantes.'); }
    if (!res.ok) throw new Error(`O serviço que localiza a cidade respondeu ${res.status}. Tente de novo em instantes.`);
    const p = (await res.json())[0];
    if (!p) continue;
    let [south, north, west, east] = p.boundingbox.map(Number);
    if (north - south < 0.04) { const c = (south + north) / 2; south = c - 0.02; north = c + 0.02; }
    if (east - west < 0.04) { const c = (west + east) / 2; west = c - 0.02; east = c + 0.02; }
    return { bbox: [south, west, north, east], geojson: p.geojson || null };
  }
  return null;
}

const CACHE_PREFIX = 'buscasite-dados-';

async function openCache(version) {
  if (typeof caches === 'undefined') return null;
  try {
    const name = CACHE_PREFIX + version;
    for (const k of await caches.keys()) if (k.startsWith(CACHE_PREFIX) && k !== name) await caches.delete(k); // apaga a base do mês anterior
    return await caches.open(name);
  } catch { return null; }
}

async function loadTile(url, cache, fetchFn) {
  let res = cache ? await cache.match(url) : null;
  if (!res) {
    res = await fetchFn(url);
    if (!res.ok) throw new Error(`Não consegui baixar os dados (${res.status}).`);
    if (cache) { try { await cache.put(url, res.clone()); } catch { /* sem espaço: segue sem guardar */ } }
  }
  const stream = res.body.pipeThrough(new DecompressionStream('gzip'));
  return JSON.parse(await new Response(stream).text());
}

// Devolve os leads do Overture dentro do lugar, ou null se a base não foi publicada/gerada.
export async function searchOverture({ niche, place, city, fetchFn = (...a) => fetch(...a), base = 'data/' }) {
  let res;
  try { res = await fetchFn(`${base}index.json`, { cache: 'no-cache' }); } catch { return null; }
  if (!res.ok) return null;
  const index = await res.json();
  const available = new Set(index.tiles[niche] || []);
  const keys = tilesFor(place.bbox).filter((k) => available.has(k));
  const cache = await openCache(index.version);
  const rows = [];
  for (let i = 0; i < keys.length; i += 6) {
    const parts = await Promise.all(keys.slice(i, i + 6).map((k) => loadTile(`${base}${niche}/${k}.bin`, cache, fetchFn)));
    for (const part of parts) for (const r of part) if (inPlace(r[5], r[6], place)) rows.push(r);
  }
  const repeated = repeatedNames(rows.map((r) => ({ tags: { name: r[1] } })), 4);
  const seen = new Set();
  const leads = [];
  for (const [id, name, address, phone, instagram] of rows) {
    if (repeated.has(nameKey(name))) continue;
    const key = phone ? `p:${String(phone).replace(/\D/g, '').slice(-8)}` : `n:${nameKey(name)}|a:${nameKey(address)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    leads.push({
      name, category: NICHES[niche].label, address, city, phone, website: null, instagram,
      source: 'overture', source_id: id, has_site: false, score: computeScore({ hasSite: false, phone }) + (instagram ? 10 : 0),
    });
  }
  // Primeiro os que dão para contatar.
  return leads.sort((a, b) => b.score - a.score);
}
