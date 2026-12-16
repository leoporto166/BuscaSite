import test from 'node:test';
import assert from 'node:assert/strict';
import { instagramHandle, whatsappPhone, contactsFromOverture, overtureLead, dedupeLeads, categorySql } from '../public/js/overture.js';
import { parseArgs } from '../scripts/import-overture.mjs';

test('instagramHandle extrai o perfil e ignora posts e páginas do app', () => {
  assert.equal(instagramHandle('https://www.instagram.com/odontopremiumsaude/'), 'odontopremiumsaude');
  assert.equal(instagramHandle('http://instagram.com/faxe_odonto'), 'faxe_odonto');
  assert.equal(instagramHandle('https://instagram.com/p/ABC123/'), null);
  assert.equal(instagramHandle('https://instagram.com/explore/tags/dentista'), null);
  assert.equal(instagramHandle('https://facebook.com/clinica'), null);
  assert.equal(instagramHandle(null), null);
});

test('whatsappPhone lê o número de links wa.me e api.whatsapp', () => {
  assert.equal(whatsappPhone('https://wa.me/5562991854419'), '5562991854419');
  assert.equal(whatsappPhone('https://api.whatsapp.com/send/?phone=5562981850368&text=Oi'), '5562981850368');
  assert.equal(whatsappPhone('https://wa.me/123'), null);
  assert.equal(whatsappPhone('https://clinica.com.br'), null);
});

test('contactsFromOverture separa site próprio, Instagram e telefone', () => {
  const sem = contactsFromOverture({ websites: ['https://instagram.com/odontopremiumsaude'], socials: ['https://www.facebook.com/1'], phones: ['+5562981976379'] });
  assert.deepEqual(sem, { website: null, instagram: 'odontopremiumsaude', phone: '+5562981976379', hasSite: false });

  const com = contactsFromOverture({ websites: ['http://www.qualydentodontologia.com.br/'], socials: [], phones: [] });
  assert.equal(com.hasSite, true);
  assert.equal(com.website, 'http://www.qualydentodontologia.com.br/');
  assert.equal(com.phone, null);
});

test('contactsFromOverture usa o WhatsApp como telefone quando a lista vem vazia', () => {
  const c = contactsFromOverture({ websites: ['https://wa.me/556291854419'], phones: null });
  assert.equal(c.phone, '556291854419');
  assert.equal(c.hasSite, false);
});

test('overtureLead descarta fechados, baixa confiança, redes e quem já tem site', () => {
  const base = { id: 'x1', name: 'Clínica Teste', addr: 'Rua A, 1', phones: ['+5562999999999'], websites: [], socials: [], confidence: 0.9, operating_status: 'open' };
  assert.equal(overtureLead({ ...base, operating_status: 'permanently_closed' }).skip, 'fechado');
  assert.equal(overtureLead({ ...base, confidence: 0.2 }).skip, 'baixa_confianca');
  assert.equal(overtureLead({ ...base, name: 'Petz Odonto Pet' }).skip, 'rede');
  assert.equal(overtureLead({ ...base, websites: ['https://clinicateste.com.br'] }).skip, 'tem_site');
  assert.equal(overtureLead({ ...base, name: '  ' }).skip, 'sem_nome');
});

test('overtureLead monta o lead com fonte overture e pontuação', () => {
  const r = overtureLead({ id: 'abc', name: 'Odonto Premium Saúde', addr: 'Av. Central,\\n QD 06', phones: ['+5562981976379'], websites: ['https://instagram.com/odontopremiumsaude'], socials: [], confidence: 0.8 }, { label: 'Clínica / dentista', city: 'Goiânia, Goiás' });
  assert.deepEqual(r.lead, {
    name: 'Odonto Premium Saúde', category: 'Clínica / dentista', address: 'Av. Central, QD 06', city: 'Goiânia, Goiás',
    phone: '+5562981976379', website: null, instagram: 'odontopremiumsaude', source: 'overture', source_id: 'abc', has_site: false, score: 60,
  });
});

test('dedupeLeads remove o mesmo negócio com telefone igual ou nome e endereço iguais', () => {
  const out = dedupeLeads([
    { name: 'Sorrir Clin', phone: '+5562981757996', address: 'Av. da Igualdade' },
    { name: 'Sorrir Clin Saúde', phone: '(62) 98175-7996', address: 'Av. da Igualdade, 160' },
    { name: 'Dr Sorriso', phone: null, address: 'Av. X' },
    { name: 'Dr Sorriso', phone: null, address: 'Av. X' },
  ]);
  assert.equal(out.length, 2);
  assert.equal(out[0].name, 'Sorrir Clin');
});

test('categorySql só aceita nichos conhecidos', () => {
  assert.match(categorySql('saude'), /taxonomy\.primary ILIKE '%dentist%'/);
  assert.throws(() => categorySql('drogas'), /sem categoria/);
});

test('parseArgs valida as opções', () => {
  const a = parseArgs(['--cidade', 'Goiânia, Goiás', '--nicho', 'saude', '--dry-run']);
  assert.deepEqual([a.cidade, a.nicho, a.dryRun, a.minConfianca], ['Goiânia, Goiás', 'saude', true, 0.5]);
  assert.throws(() => parseArgs(['--nicho', 'saude']), /--cidade/);
  assert.throws(() => parseArgs(['--cidade', 'X', '--nicho', 'drogas']), /--nicho/);
  assert.throws(() => parseArgs(['--cidade', 'X', '--nicho', 'saude', '--min-confianca', '2']), /entre 0 e 1/);
});
