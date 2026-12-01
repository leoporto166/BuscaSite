import { NICHES, computeScore } from './lib.js';

const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const OVERPASS = 'https://overpass-api.de/api/interpreter';

// Roda no navegador. Navegadores não permitem definir User-Agent; o Referer do site já identifica a origem.
export async function geocode(city, fetchFn = fetch) {
  const url = `${NOMINATIM}?${new URLSearchParams({ q: city, format: 'jsonv2', limit: '1', countrycodes: 'br' })}`;
  const res = await fetchFn(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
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

export async function searchOsm({ niche, city, fetchFn = fetch }) {
  const place = await geocode(city, fetchFn);
  if (!place) throw new Error(`Não encontrei "${city}" no OpenStreetMap. Tente "Cidade, Estado".`);
  const res = await fetchFn(OVERPASS, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ data: buildQuery(niche, place) }).toString(),
    signal: AbortSignal.timeout(40000),
  });
  if (!res.ok) throw new Error(`Overpass respondeu ${res.status} (servidor ocupado; tente de novo em instantes)`);
  const data = await res.json();
  return normalize(data.elements || [], niche, city);
}
