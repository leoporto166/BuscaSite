import { computeScore, extractContacts, hasRealSite, normalizeUrl, templateMessage } from './lib.js';

// Análise 100% local (sem IA e sem rede): extrai @, telefone e link do texto colado.
// Nunca acessa o Instagram: só lê o que a pessoa colou.
export function analyzeText(text, city = '') {
  const input = String(text || '').trim().slice(0, 4000);
  if (!input) throw new Error('Cole algum texto para analisar');
  const c = extractContacts(input);
  const website = normalizeUrl(c.website);
  const hasSite = hasRealSite(website);
  const firstLine = input.split('\n')[0].replace(/\s+/g, ' ').trim();
  const name = c.instagram ? `@${c.instagram}` : (firstLine.slice(0, 60) || 'Sem nome');
  const base = { name, city: city || null, instagram: c.instagram, phone: c.phone, website, has_site: hasSite };
  return {
    ...base,
    category: null,
    score: computeScore({ hasSite, phone: c.phone }),
    ...describe(base),
  };
}

// Resumo, oferta e mensagem-modelo para um lead (novo ou já salvo).
export function describe(lead) {
  const social = lead.website && !lead.has_site;
  let ai_summary;
  if (lead.has_site) ai_summary = 'Já parece ter um site próprio; prioridade menor.';
  else if (social) ai_summary = 'Sem site próprio: o link é só uma rede social ou agregador.';
  else ai_summary = 'Nenhum site próprio encontrado.';
  ai_summary += lead.phone ? ' Telefone disponível para contato.' : ' Sem telefone: contato só por rede social.';
  return {
    ai_summary,
    ai_offer: lead.has_site ? null : 'Site simples com botão de WhatsApp',
    ai_message: templateMessage(lead),
  };
}
