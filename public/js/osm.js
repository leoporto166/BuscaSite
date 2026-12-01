import { NICHES, computeScore } from './lib.js';

const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
// Servidores públicos do Overpass: se um estiver lento/ocupado, tenta o próximo.
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];
const OVERPASS_TIMEOUT_MS = 40000;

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
  const [south, north, west, east] = p.boundingbox.map(Number);
  return { osmType: p.osm_type, osmId: Number(p.osm_id), bbox: [south, west, north, east] };
}

// Consulta Overpass: só negócios COM nome e SEM website/contact:website.
export function buildQuery(nicheKey, place, limit = 100) {
  const niche = NICHES[nicheKey];
  if (!niche) throw new Error('Nicho inválido');
  const useArea = place.osmType === 'relation';
  const scope = useArea ? '(area.a)' : `(${place.bbox.join(',')})`;
  const parts = niche.osm
    .map(([k, v]) => `  nwr["${k}"="${v}"]["name"][!"website"][!"contact:website"]${scope};`)
    .join('\n');
  const area = useArea ? `area(id:${3600000000 + place.osmId})->.a;\n` : '';
  return `[out:json][timeout:25];\n${area}(\n${parts}\n);\nout center tags ${limit};`;
}

const clip = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);

export function normalize(elements, nicheKey, city) {
  const label = NICHES[nicheKey].label;
  return elements
    .filter((e) => e.tags?.name)
    .map((e) => {
      const t = e.tags;
      const phone = clip(t.phone || t['contact:phone'], 30);
      const street = [t['addr:street'], t['addr:housenumber']].filter(Boolean).join(', ');
      const address = clip([street, t['addr:suburb'], t['addr:city']].filter(Boolean).join(' - '), 200);
      const ig = (t['contact:instagram'] || t.instagram || '').replace(/^.*instagram\.com\//i, '').replace(/^@/, '').replace(/\/$/, '');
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Plano B: quando todos os servidores Overpass falham, busca direto no Nominatim
// (ex.: "clothes shop in Campinas, Goiânia"). Menos completo, mas funciona com o Overpass fora do ar.
// Respeita o limite do Nominatim (1 requisição/segundo) com `pause` entre as buscas.
async function nominatimFallback({ niche, city, place, fetchFn, pause }) {
  const [south, west, north, east] = place.bbox;
  const out = [];
  for (const [k, v] of NICHES[niche].osm) {
    const term = k === 'shop' ? `${v.replace(/_/g, ' ')} shop` : v.replace(/_/g, ' ');
    const url = `${NOMINATIM}?${new URLSearchParams({
      q: `${term} in ${city}`, format: 'jsonv2', limit: '40', addressdetails: '1', extratags: '1',
      viewbox: `${west},${north},${east},${south}`, bounded: '1', countrycodes: 'br',
    })}`;
    const res = await fetchFn(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`Nominatim respondeu ${res.status}`);
    for (const r of await res.json()) {
      const x = r.extratags || {};
      if (x.website || x['contact:website']) continue; // já tem site: não é lead
      const a = r.address || {};
      out.push({
        type: r.osm_type, id: r.osm_id,
        tags: {
          name: r.name,
          phone: x.phone || x['contact:phone'],
          'contact:instagram': x['contact:instagram'] || x.instagram,
          'addr:street': a.road, 'addr:housenumber': a.house_number,
          'addr:suburb': a.suburb || a.neighbourhood, 'addr:city': a.city || a.town || a.village,
        },
      });
    }
    if (pause) await sleep(pause);
  }
  const seen = new Set();
  return out.filter((e) => !seen.has(`${e.type}/${e.id}`) && seen.add(`${e.type}/${e.id}`));
}

export async function searchOsm({ niche, city, fetchFn = fetch, pause = 1100 }) {
  const place = await geocode(city, fetchFn);
  if (!place) throw new Error(`Não encontrei "${city}" no OpenStreetMap. Confira a grafia e use "Cidade, Estado".`);
  let elements;
  try {
    elements = (await overpass(buildQuery(niche, place), fetchFn)).elements || [];
  } catch (overpassErr) {
    try {
      elements = await nominatimFallback({ niche, city, place, fetchFn, pause });
    } catch {
      throw overpassErr; // plano B também falhou: mostra a mensagem original
    }
  }
  return normalize(elements, niche, city);
}
