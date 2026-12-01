import { NICHES, computeScore, hasRealSite, isClosed, isChain, repeatedNames, nameKey } from './lib.js';

const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
// Servidores públicos do Overpass: se um estiver lento/ocupado, tenta o próximo.
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];
const OVERPASS_TIMEOUT_MS = 20000;

const isTimeout = (e) => e?.name === 'TimeoutError' || e?.name === 'AbortError';

// Roda no navegador. Navegadores não permitem definir User-Agent; o Referer do site já identifica a origem.
export async function geocode(city, fetchFn = fetch) {
  const url = `${NOMINATIM}?${new URLSearchParams({ q: city, format: 'jsonv2', limit: '1', countrycodes: 'br' })}`;
  let res;
  try {
    res = await fetchFn(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
  } catch (e) {
    throw new Error(isTimeout(e) ? 'O serviço que localiza a cidade (Nominatim) demorou demais. Tente de novo em instantes.' : `Não consegui acessar o Nominatim: ${e.message}`);
  }
  if (!res.ok) throw new Error(`Nominatim respondeu ${res.status}`);
  const p = (await res.json())[0];
  if (!p) return null;
  let [south, north, west, east] = p.boundingbox.map(Number);
  // Bairros costumam vir como um ponto (caixa quase zero): amplia para ~2 km ao redor, senão a busca não acha nada.
  const MIN_HALF = 0.02;
  const lat = Number(p.lat) || (south + north) / 2; const lon = Number(p.lon) || (west + east) / 2;
  if (north - south < MIN_HALF * 2) { south = lat - MIN_HALF; north = lat + MIN_HALF; }
  if (east - west < MIN_HALF * 2) { west = lon - MIN_HALF; east = lon + MIN_HALF; }
  return { osmType: p.osm_type, osmId: Number(p.osm_id), bbox: [south, west, north, east] };
}

// Consulta Overpass: negócios COM nome. O filtro de site é feito depois, no navegador
// (assim entram também os que só têm Instagram/Facebook/Linktree cadastrados como "site").
export function buildQuery(nicheKey, place, limit = 300) {
  const niche = NICHES[nicheKey];
  if (!niche) throw new Error('Nicho inválido');
  const useArea = place.osmType === 'relation';
  const scope = useArea ? '(area.a)' : `(${place.bbox.join(',')})`;
  const parts = niche.osm
    .map(([k, v]) => `  nwr["${k}"="${v}"]["name"]${scope};`)
    .join('\n');
  const area = useArea ? `area(id:${3600000000 + place.osmId})->.a;\n` : '';
  return `[out:json][timeout:25];\n${area}(\n${parts}\n);\nout center tags ${limit};`;
}

const clip = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);

export function normalize(elements, nicheKey, city) {
  const label = NICHES[nicheKey].label;
  const repeated = repeatedNames(elements);
  return elements
    .filter((e) => e.tags?.name && !isClosed(e.tags) && !isChain(e.tags) && !repeated.has(nameKey(e.tags.name)))
    .filter((e) => !hasRealSite(e.tags.website || e.tags['contact:website'] || e.tags.url)) // site próprio => não é lead
    .map((e) => {
      const t = e.tags;
      const phone = clip(t.phone || t['contact:phone'] || t['contact:mobile'] || t['contact:whatsapp'], 30);
      const street = [t['addr:street'], t['addr:housenumber']].filter(Boolean).join(', ');
      const address = clip([street, t['addr:suburb'], t['addr:city']].filter(Boolean).join(' - '), 200);
      const social = [t['contact:instagram'], t.instagram, t.website, t['contact:website'], t.url].find((v) => /instagram\.com\//i.test(v || '') || /^@?[A-Za-z0-9._]{2,30}$/.test(v || '')) || '';
      const ig = String(social).replace(/^.*instagram\.com\//i, '').replace(/^@/, '').replace(/[/?#].*$/, '');
      return {
        name: clip(t.name, 120), category: label, address, city, phone,
        website: null, instagram: /^[A-Za-z0-9._]{2,30}$/.test(ig) ? ig : null,
        source: 'osm', source_id: `${e.type}/${e.id}`, has_site: false,
        score: computeScore({ hasSite: false, phone }),
      };
    });
}

// Consulta todos os servidores ao mesmo tempo e usa o primeiro que responder bem
// (os públicos ficam sobrecarregados com frequência), cancelando os demais.
async function overpass(query, fetchFn) {
  const ctrl = new AbortController();
  const signal = AbortSignal.any([ctrl.signal, AbortSignal.timeout(OVERPASS_TIMEOUT_MS)]);
  const one = async (url) => {
    const res = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ data: query }).toString(),
      signal,
    });
    if (!res.ok) throw new Error(`Overpass respondeu ${res.status}`);
    const data = await res.json();
    // Overpass devolve 200 com "remark" quando estoura o tempo/memória no servidor.
    if (/timed out|out of memory/i.test(data.remark || '') && !(data.elements || []).length) throw new Error('timeout no servidor');
    return data;
  };
  try {
    const data = await Promise.any(OVERPASS_ENDPOINTS.map(one));
    ctrl.abort();
    return data;
  } catch (agg) {
    ctrl.abort();
    const errs = agg.errors || [agg];
    const slow = errs.some((e) => isTimeout(e) || /timeout|respondeu 5\d\d/i.test(e?.message || ''));
    throw new Error(slow
      ? 'Os servidores públicos do OpenStreetMap estão sobrecarregados agora. Tente de novo em alguns minutos ou use uma área menor (ex.: "Setor Bueno, Goiânia").'
      : `Não consegui consultar o OpenStreetMap (${errs[0]?.message || 'erro desconhecido'}). Tente de novo em instantes.`);
  }
}

// Plano B: o Nominatim (mais estável) entende "tipo de lugar in cidade", mas devolve no máximo 40 por consulta.
const NOMINATIM_PHRASES = {
  restaurante: ['restaurant', 'fast food'], cafe_bar: ['cafe', 'bar', 'ice cream'], roupas: ['clothes shop', 'boutique'],
  calcados: ['shoe shop', 'jewelry shop'], barbearia_salao: ['hairdresser', 'beauty salon'], estetica: ['massage', 'tattoo'],
  mercado: ['supermarket', 'convenience store'], acougue: ['butcher', 'greengrocer'], padaria: ['bakery'], farmacia: ['pharmacy'],
  saude: ['dentist', 'clinic'], academia: ['gym'], pet: ['pet shop', 'veterinary'], oficina: ['car repair'],
  eletronicos: ['electronics shop', 'mobile phone shop'], construcao: ['hardware store'], floricultura: ['florist', 'gift shop'],
  escola: ['language school', 'driving school'], imobiliaria: ['estate agent'], escritorio: ['lawyer', 'accountant'], hotel: ['hotel', 'guest house'],
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function searchNominatim({ niche, city, fetchFn = fetch, pause = 1100 }) {
  const seen = new Map();
  let i = 0;
  for (const phrase of NOMINATIM_PHRASES[niche] || []) {
    if (i++) await sleep(pause); // política do Nominatim: no máx. 1 consulta por segundo
    const url = `${NOMINATIM}?${new URLSearchParams({ q: `${phrase} in ${city}`, format: 'jsonv2', limit: '40', countrycodes: 'br', extratags: '1', addressdetails: '1' })}`;
    let res;
    try { res = await fetchFn(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) }); } catch (e) { throw new Error(isTimeout(e) ? 'O OpenStreetMap demorou demais para responder.' : `Não consegui acessar o Nominatim: ${e.message}`); }
    if (!res.ok) throw new Error(`Nominatim respondeu ${res.status}`);
    for (const p of await res.json()) {
      const a = p.address || {};
      const tags = { ...(p.extratags || {}), name: p.name, 'addr:street': a.road, 'addr:housenumber': a.house_number, 'addr:suburb': a.suburb || a.neighbourhood, 'addr:city': a.city || a.town };
      seen.set(`${p.osm_type}/${p.osm_id}`, { type: p.osm_type, id: p.osm_id, tags });
    }
  }
  return normalize([...seen.values()], niche, city);
}

export async function searchOsm({ niche, city, fetchFn = fetch, pause }) {
  const place = await geocode(city, fetchFn);
  if (!place) throw new Error(`Não encontrei "${city}" no OpenStreetMap. Confira a grafia e use "Cidade, Estado".`);
  try {
    const data = await overpass(buildQuery(niche, place), fetchFn);
    const found = normalize(data.elements || [], niche, city);
    if (found.length) return found;
    // Overpass respondeu, mas sem nada: tenta o Nominatim antes de desistir.
    try { return await searchNominatim({ niche, city, fetchFn, pause: pause ?? 1100 }); } catch { return found; }
  } catch (e) {
    // Overpass sobrecarregado: usa o Plano B (até 40 resultados por tipo).
    try { return await searchNominatim({ niche, city, fetchFn, pause: pause ?? 1100 }); } catch { throw e; }
  }
}
