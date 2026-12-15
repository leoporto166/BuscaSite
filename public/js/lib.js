// Funções puras e sem dependências externas (fáceis de testar).

export const STATUSES = ['novo', 'contatado', 'respondeu', 'fechado', 'descartado'];

// Por onde o lead foi abordado. Obrigatório em qualquer status diferente de "novo".
export const CHANNELS = { whatsapp: 'WhatsApp', instagram: 'Instagram', email: 'E-mail' };
export const needsChannel = (status) => status !== 'novo';

// Nichos: tags do OpenStreetMap.
export const NICHES = {
  restaurante: { label: 'Restaurante / lanchonete', osm: [['amenity', 'restaurant'], ['amenity', 'fast_food']] },
  cafe_bar: { label: 'Café / bar / sorveteria', osm: [['amenity', 'cafe'], ['amenity', 'bar'], ['amenity', 'pub'], ['amenity', 'ice_cream']] },
  roupas: { label: 'Loja de roupas', osm: [['shop', 'clothes'], ['shop', 'boutique'], ['shop', 'fashion']] },
  calcados: { label: 'Calçados / bolsas / joias', osm: [['shop', 'shoes'], ['shop', 'bag'], ['shop', 'jewelry']] },
  barbearia_salao: { label: 'Barbearia / salão', osm: [['shop', 'hairdresser'], ['shop', 'beauty']] },
  estetica: { label: 'Estética / massagem / tatuagem', osm: [['shop', 'massage'], ['shop', 'tattoo'], ['shop', 'cosmetics']] },
  mercado: { label: 'Mercado / mercearia', osm: [['shop', 'supermarket'], ['shop', 'convenience']] },
  acougue: { label: 'Açougue / hortifrúti', osm: [['shop', 'butcher'], ['shop', 'greengrocer']] },
  padaria: { label: 'Padaria / confeitaria', osm: [['shop', 'bakery'], ['shop', 'pastry']] },
  farmacia: { label: 'Farmácia', osm: [['amenity', 'pharmacy']] },
  saude: { label: 'Clínica / dentista', osm: [['amenity', 'dentist'], ['amenity', 'clinic'], ['amenity', 'doctors']] },
  academia: { label: 'Academia', osm: [['leisure', 'fitness_centre']] },
  pet: { label: 'Pet shop / veterinário', osm: [['shop', 'pet'], ['amenity', 'veterinary']] },
  oficina: { label: 'Oficina mecânica', osm: [['shop', 'car_repair']] },
  eletronicos: { label: 'Eletrônicos / celulares', osm: [['shop', 'electronics'], ['shop', 'mobile_phone'], ['shop', 'computer']] },
  construcao: { label: 'Material de construção', osm: [['shop', 'hardware'], ['shop', 'doityourself']] },
  floricultura: { label: 'Floricultura / presentes', osm: [['shop', 'florist'], ['shop', 'gift']] },
  escola: { label: 'Escola de cursos / idiomas', osm: [['amenity', 'language_school'], ['amenity', 'driving_school'], ['amenity', 'music_school']] },
  imobiliaria: { label: 'Imobiliária', osm: [['office', 'estate_agent']] },
  escritorio: { label: 'Advocacia / contabilidade', osm: [['office', 'lawyer'], ['office', 'accountant']] },
  hotel: { label: 'Hotel / pousada', osm: [['tourism', 'hotel'], ['tourism', 'guest_house'], ['tourism', 'hostel']] },
};

const SOCIAL_HOSTS = [
  'instagram.com', 'facebook.com', 'fb.com', 'fb.me', 'linktr.ee', 'wa.me', 'whatsapp.com',
  'tiktok.com', 'bio.link', 'beacons.ai', 'taplink.cc', 'linkin.bio', 'lnk.bio', 'campsite.bio',
  'twitter.com', 'x.com', 'youtube.com', 'youtu.be', 'ifood.com.br', 'goo.gl', 'g.page',
];

export function normalizeUrl(value) {
  if (!value || typeof value !== 'string') return null;
  const v = value.trim();
  if (!v) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    if (!u.hostname.includes('.')) return null;
    return u.toString();
  } catch {
    return null;
  }
}

// true se o link é rede social / agregador / WhatsApp (ou seja, NÃO é site próprio)
export function isSocialUrl(value) {
  const url = normalizeUrl(value);
  if (!url) return false;
  const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  return SOCIAL_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

// "Tem site de verdade?" = há URL e ela não é rede social.
export function hasRealSite(website) {
  const url = normalizeUrl(website);
  return Boolean(url) && !isSocialUrl(url);
}

export function computeScore({ hasSite, phone, rating, ratingCount }) {
  let s = 0;
  if (!hasSite) s += 40;
  if (phone) s += 20;
  if (typeof rating === 'number' && rating >= 4.0) s += 20;
  if (typeof ratingCount === 'number' && ratingCount >= 50) s += 20;
  return s;
}

export function cleanHandle(value) {
  if (!value || typeof value !== 'string') return null;
  const m = value.trim().match(/(?:instagram\.com\/)?@?([A-Za-z0-9._]{2,30})\/?$/);
  return m ? m[1] : null;
}

// Extrai @, links e telefones (BR) de um texto colado (bio, descrição etc.)
const BARE_DOMAIN = /(?:^|[\s(])((?:[a-z0-9-]+\.)+(?:com\.br|com|net|org|br|app|site|shop|store|bio|link|cc|ly|me|io|ee)(?:\/[^\s<>"')]*)?)/gi;

export function extractContacts(text) {
  const t = String(text || '');
  const trim = (u) => u.replace(/[.,;!?]+$/, '');
  const withScheme = [...t.matchAll(/(?:https?:\/\/|www\.)[^\s<>"')]+/gi)].map((m) => trim(m[0]));
  // Domínios "pelados" (ex.: linktr.ee/loja, loja.com.br), fora e-mails e @handles.
  const bare = [...t.matchAll(BARE_DOMAIN)].map((m) => trim(m[1])).filter((d) => !withScheme.some((u) => u.includes(d)));
  const urls = [...withScheme, ...bare];
  const igFromUrl = urls.map((u) => u.match(/instagram\.com\/([A-Za-z0-9._]{2,30})/i)?.[1]).find(Boolean);
  const igFromAt = t.match(/(?:^|[\s(])@([A-Za-z0-9._]{2,30})/)?.[1];
  const phoneMatch = t.match(/(?:\+?55\s?)?\(?\d{2}\)?\s?9?\d{4}[-\s]?\d{4}/);
  const website = urls.find((u) => !/instagram\.com|wa\.me|api\.whatsapp/i.test(u)) || null;
  return {
    instagram: igFromUrl || igFromAt || null,
    phone: phoneMatch ? phoneMatch[0].trim() : null,
    website,
    urls,
  };
}

export function whatsappUrl(phone, message) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 10) return null;
  const full = digits.startsWith('55') && digits.length >= 12 ? digits : `55${digits}`;
  const base = `https://wa.me/${full}`;
  return message ? `${base}?text=${encodeURIComponent(message)}` : base;
}

// Evita "CSV injection" no Excel/Sheets (células iniciadas por = + - @).
export function csvCell(value) {
  let s = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function toCsv(rows, columns) {
  const header = columns.map(csvCell).join(',');
  const lines = rows.map((r) => columns.map((c) => csvCell(r[c])).join(','));
  return `﻿${[header, ...lines].join('\r\n')}\r\n`;
}

export function cacheKey(source, niche, city) {
  return `${source}|${niche}|${String(city).trim().toLowerCase()}`;
}

// Mensagem-modelo de primeira abordagem (sem IA). Curta, humana e sem pressão.
export function templateMessage({ name, city, instagram } = {}) {
  const who = name && !name.startsWith('@') ? `a ${name}` : instagram ? `o perfil @${instagram}` : 'o trabalho de vocês';
  return `Oi! Vi ${who}${city ? ` em ${city}` : ''} e gostei bastante do trabalho. Percebi que ainda não há um site próprio. Posso te mostrar como um site simples ajudaria a atrair mais clientes? Se não fizer sentido agora, sem problema!`;
}

// Defesa: recusa iniciar o site se alguém colocar uma chave SECRETA do Supabase no config.js.
export function looksLikeSecretKey(key) {
  const k = String(key || '').trim();
  if (k.startsWith('sb_secret_')) return true;
  const parts = k.split('.');
  if (parts.length === 3) {
    try {
      const json = atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'));
      return JSON.parse(json).role === 'service_role';
    } catch { return false; }
  }
  return false;
}

// Links para o usuário conferir rápido se o negócio realmente não tem site.
export function checkLinks(l) {
  const q = (t) => `https://www.google.com/search?q=${encodeURIComponent(t)}`;
  const base = [l.name, l.city].filter(Boolean).join(' ');
  return { google: q(`"${l.name}" ${l.city || ''} site`.trim()), instagram: q(`site:instagram.com ${base}`) };
}

// Detecta cadastros do OpenStreetMap que indicam negócio fechado/abandonado.
const CLOSED_PREFIXES = ['disused:', 'abandoned:', 'was:', 'removed:', 'demolished:', 'closed:'];
const CLOSED_NAME = /\b(fechad[oa]s?|encerrad[oa]s?|desativad[oa]s?|extint[oa]s?|closed)\b/i;

export function isClosed(tags = {}, today = new Date()) {
  if (String(tags.opening_hours || '').trim().toLowerCase() === 'off') return true;
  for (const k of ['disused', 'abandoned', 'closed', 'demolished', 'removed']) if (/^(yes|true|1)$/i.test(tags[k] || '')) return true;
  if (/^(closed|disused|abandoned|permanently[ _]closed|out[ _]of[ _]business)$/i.test(tags.operational_status || tags.status || tags['business:status'] || '')) return true;
  if (Object.keys(tags).some((k) => CLOSED_PREFIXES.some((p) => k.startsWith(p)))) return true;
  if (CLOSED_NAME.test(tags.name || '')) return true;
  const end = String(tags.end_date || '').match(/^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/);
  if (end) {
    const d = new Date(Number(end[1]), Number(end[2] || 12) - 1, Number(end[3] || 28));
    if (d <= today) return true;
  }
  return false;
}

// Grandes redes: já têm site, app e marketing; não são clientes para o seu serviço.
const CHAINS = [
  'mcdonald', 'burger king', 'burguer king', 'burgerking', 'burking', 'bobs', "bob's", 'subway', 'habibs', 'habibis', "habib's", 'giraffas', 'girafas', 'madero', 'spoleto', 'spolleto',
  'izu', 'life box', 'lifebox', 'outback', 'coco bambu', 'china in box', 'chinainbox', 'pizza hut', "domino's", 'dominos', 'kfc', 'popeyes', 'wendy',
  'starbucks', 'cacau show', 'kopenhagen', 'havanna', 'rascal', 'vivenda do camarao', 'camarada camarao', 'applebee', 'texas de brazil', 'fogo de chao', 'montana grill',
  'divino fogao', 'sushi loko', 'sushiloko', 'gendai', 'jeronimo', 'ragazzo', 'mania de churrasco', 'ben & jerry', 'dunkin', 'burger shack', 'pizza express',
  'drogasil', 'droga raia', 'raia', 'pacheco', 'pague menos', 'drogaria sao paulo', 'panvel', 'ultrafarma', 'drogal', 'farmacia popular',
  'carrefour', 'atacadao', 'assai', 'pao de acucar', 'walmart', 'extra', "sam's club", 'makro', 'supermercados bh', 'big bompreco',
  'renner', 'c&a', 'riachuelo', 'marisa', 'zara', 'hering', 'lojas americanas', 'havaianas', 'arezzo', 'dafiti', 'centauro', 'netshoes', 'pernambucanas', 'colcci', 'vivara', 'lojas cem', 'insinuante',
  'smart fit', 'smartfit', 'bluefit', 'bodytech', 'selfit', 'bio ritmo', 'total pass',
  'petz', 'cobasi', 'petlove', 'petland',
  'o boticario', 'natura', 'goodyear', 'cinemark', 'fast shop', 'magazine luiza', 'casas bahia', 'leroy merlin', 'telhanorte', 'tumelero', 'kalunga', 'ibyte',
];
export const nameKey = (n) => String(n || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9& ]+/g, ' ').replace(/\s+/g, ' ').trim();
const CHAIN_KEYS = [...new Set(CHAINS.map(nameKey))].filter(Boolean);

// brand/brand:wikidata/network indicam rede no OSM; também compara com uma lista de redes conhecidas.
export function isChain(tags = {}) {
  if (tags.brand || tags['brand:wikidata'] || tags.network || tags['operator:wikidata']) return true;
  const n = ` ${nameKey(tags.name)} `;
  return CHAIN_KEYS.some((k) => (k.length <= 5 ? n.includes(` ${k} `) : n.includes(k)));
}

// Mesmo nome aparecendo 3+ vezes na busca = rede (mesmo sem estar na lista).
export function repeatedNames(elements, min = 3) {
  const c = new Map();
  for (const e of elements) { const k = nameKey(e.tags?.name); if (k) c.set(k, (c.get(k) || 0) + 1); }
  return new Set([...c].filter(([, v]) => v >= min).map(([k]) => k));
}
