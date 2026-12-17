import { NICHES, VIEW_STATUSES, viewStatus, isActive, statusPatch, cleanNotes, CHANNELS, needsChannel, whatsappUrl, toCsv, cacheKey, cleanHandle, normalizeUrl, hasRealSite, computeScore, looksLikeSecretKey, checkLinks } from './js/lib.js';
import { createApi } from './js/api.js';
import { searchOsm } from './js/osm.js';
import { UFS, findPlace, searchOverture } from './js/places.js';
import { analyzeText, describe } from './js/analyze.js';

const $ = (s, r = document) => r.querySelector(s);
const OSM_CACHE_DAYS = 7;
const SEARCH_BATCH = 1000; // máximo de leads novos salvos por clique em Buscar
const ROWS_STEP = 200; // linhas desenhadas por vez na tabela (milhares de uma vez travam o celular)
const num = (n) => n.toLocaleString('pt-BR');

// Cria elementos sem innerHTML: dados de terceiros nunca viram HTML.
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((x) => x != null && x !== false));
  return el;
}
const say = (el, text, kind = '') => { el.textContent = text; el.className = `msg ${kind}`; };
const safeHttp = (u) => (/^https?:\/\//i.test(u || '') ? u : null);
const errText = (e) => (e instanceof Error ? e.message : String(e));
async function copy(text, el) {
  try { await navigator.clipboard.writeText(text); say(el, 'Copiado!'); } catch { say(el, 'Não consegui copiar. Selecione e copie manualmente.', 'err'); }
}

// ---------- Inicialização ----------
const cfg = window.BUSCASITE_CONFIG || {};
function fatal(msg) {
  $('#view-config').hidden = false;
  $('#config-msg').textContent = msg;
}

if (!window.supabase?.createClient) {
  fatal('Não consegui carregar a biblioteca do Supabase (vendor/supabase.js).');
} else if (!cfg.SUPABASE_URL || !cfg.SUPABASE_PUBLISHABLE_KEY) {
  fatal('Configuração incompleta: cole a chave publishable em public/config.js.');
} else if (looksLikeSecretKey(cfg.SUPABASE_PUBLISHABLE_KEY)) {
  fatal('ATENÇÃO: o config.js contém uma chave SECRETA. Remova-a agora, troque a chave no Supabase (Settings > API Keys) e use só a publishable.');
} else {
  start(window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: true, autoRefreshToken: true } }));
}

function start(sb) {
  const api = createApi(sb);
  let session = null;

  // ----- Sessão e rotas -----
  function render() {
    $('#view-login').hidden = Boolean(session);
    $('#view-app').hidden = !session;
    if (!session) return;
    $('#user-email').textContent = session.user.email || '';
    const route = ['leads', 'buscar', 'manual'].includes(location.hash.slice(2)) ? location.hash.slice(2) : 'leads';
    for (const r of ['leads', 'buscar', 'manual']) $(`#route-${r}`).hidden = r !== route;
    for (const a of document.querySelectorAll('#nav a')) a.classList.toggle('active', a.dataset.route === route);
    if (route === 'leads') loadLeads();
  }
  window.addEventListener('hashchange', render);
  api.onAuth((s) => { session = s; render(); });
  api.getSession().then((s) => { session = s; render(); }).catch((e) => fatal(errText(e)));

  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const btn = $('button[type=submit]', e.target);
    btn.disabled = true; say($('#login-msg'), 'Entrando...');
    try { await api.signIn(String(f.get('email')), String(f.get('password'))); say($('#login-msg'), ''); e.target.reset(); } catch (err) { say($('#login-msg'), errText(err), 'err'); } finally { btn.disabled = false; }
  });
  $('#logout').addEventListener('click', () => api.signOut());

  // ----- Leads -----
  let tab = 'ativos';
  let cat = 'Todos';
  $('#niche').append(...Object.entries(NICHES).sort((a, b) => a[1].label.localeCompare(b[1].label, 'pt-BR')).map(([k, n]) => h('option', { value: k }, n.label)));
  $('#uf').append(...Object.entries(UFS).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR')).map(([k, name]) => h('option', { value: k }, name)));
  let shown = ROWS_STEP;
  let shownFor = '';
  $('#leads-more').addEventListener('click', () => { shown += ROWS_STEP; loadLeads(); });

  const TAB_LABEL = { ativos: 'Ativos', novo: 'Novo', sem_contato: 'Sem contato', contatado: 'Contatado', respondeu: 'Respondeu', fechado: 'Fechado', descartado: 'Descartado' };
  const SORTS = {
    score: (x, y) => y.score - x.score || y.id - x.id,
    recent: (x, y) => y.id - x.id,
    name: (x, y) => String(x.name).localeCompare(String(y.name), 'pt-BR'),
  };

  function paintTabs(all, scope) {
    const count = (list, k) => (k === 'ativos' ? list.filter(isActive).length : list.filter((l) => viewStatus(l) === k).length);
    const cats = ['Todos', ...[...new Set(all.map((l) => l.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'))];
    $('#cat-tabs').replaceChildren(...cats.map((c) => h('button', {
      type: 'button', role: 'tab', class: `cat${c === cat ? ' on' : ''}`, 'aria-selected': String(c === cat),
      onclick: () => { cat = c; tab = 'ativos'; loadLeads(); },
    }, c, h('span', { class: 'n' }, String(c === 'Todos' ? count(all, 'ativos') : count(all.filter((l) => l.category === c), 'ativos'))))));
    $('#status-tabs').replaceChildren(...Object.keys(TAB_LABEL).map((k) => h('button', {
      type: 'button', role: 'tab', class: `tab${k === tab ? ' on' : ''}`, 'aria-selected': String(k === tab),
      onclick: () => { tab = k; loadLeads(); },
    }, TAB_LABEL[k], h('span', { class: 'n' }, String(count(scope, k))))));
    $('#leads-summary').textContent = `${cat} · ${count(scope, 'ativos')} leads ativos · ${count(scope, 'novo')} novos para abordar`;
  }

  async function loadLeads() {
    const filters = { q: $('#f-q').value };
    let all;
    try { all = await api.listLeads(filters); } catch (e) { say($('#leads-msg'), errText(e), 'err'); return; }
    say($('#leads-msg'), '');
    if (cat !== 'Todos' && !all.some((l) => l.category === cat)) cat = 'Todos';
    const scope = cat === 'Todos' ? all : all.filter((l) => l.category === cat);
    paintTabs(all, scope);
    const leads = scope.filter((l) => (tab === 'ativos' ? isActive(l) : viewStatus(l) === tab)).sort(SORTS[$('#f-sort').value] || SORTS.score);
    const filtered = Boolean(filters.q || cat !== 'Todos' || tab !== 'ativos');
    $('#leads-empty').hidden = leads.length > 0;
    $('#leads-empty').textContent = filtered ? 'Nenhum lead nessa seleção.' : 'Nenhum lead ainda. Use Buscar ou Adicionar manualmente.';
    $('#leads-wrap').hidden = leads.length === 0;
    const view = [cat, tab, filters.q, $('#f-sort').value].join('|');
    if (view !== shownFor) { shownFor = view; shown = ROWS_STEP; }
    $('#leads-body').replaceChildren(...leads.slice(0, shown).map(row));
    $('#leads-more').hidden = leads.length <= shown;
    $('#leads-more').textContent = `Mostrar mais (${num(leads.length - shown)} restantes)`;
  }

  function row(l) {
    const wa = whatsappUrl(l.phone);
    const site = safeHttp(l.website);
    // Status e "por onde" são salvos juntos: sem o canal, o novo status não é gravado.
    const status = h('select', { class: `pill st-${viewStatus(l)}`, 'aria-label': 'Status', onchange: save },
      VIEW_STATUSES.map((s) => h('option', { value: s, selected: s === viewStatus(l) }, s === 'sem_contato' ? 'sem contato' : s)));
    const channel = h('select', { class: 'pill', 'aria-label': 'Por onde', onchange: save },
      h('option', { value: '' }, 'Escolher...'),
      Object.entries(CHANNELS).map(([k, label]) => h('option', { value: k, selected: k === l.channel }, label)));
    const hint = h('small', { class: 'need-hint', role: 'alert' });
    function paintChannel() {
      const required = needsChannel(status.value);
      const missing = required && !channel.value;
      status.className = `pill st-${status.value}`;
      channel.disabled = !required;
      channel.required = required;
      channel.classList.toggle('need', missing);
      hint.textContent = missing && status.value !== viewStatus(l) ? 'Escolha por onde para salvar' : '';
    }
    async function save() {
      if (!needsChannel(status.value)) channel.value = '';
      paintChannel();
      if (needsChannel(status.value) && !channel.value) { channel.focus(); return; }
      try {
        const before = viewStatus(l);
        Object.assign(l, await api.updateLead(l.id, statusPatch(status.value, channel.value, l.notes)));
        if ((before === 'sem_contato') !== (status.value === 'sem_contato')) loadLeads();
      } catch (err) { alert(errText(err)); loadLeads(); }
    }
    paintChannel();
    return h('tr', {},
      h('td', {}, h('b', {}, l.name),
        h('small', {}, [l.category, l.city].filter(Boolean).join(' · ')),
        l.address && h('small', {}, l.address),
        cleanNotes(l.notes) && h('small', {}, `📝 ${cleanNotes(l.notes)}`)),
      h('td', {}, l.phone && h('div', {}, l.phone),
        l.instagram && h('div', {}, h('a', { href: `https://instagram.com/${encodeURIComponent(l.instagram)}`, target: '_blank', rel: 'noopener noreferrer' }, `@${l.instagram}`)),
        site && h('div', {}, h('a', { href: site, target: '_blank', rel: 'noopener noreferrer' }, 'link')),
        !l.phone && !l.instagram && !site && h('small', {}, 'sem contato'),
        !l.has_site && h('small', {}, 'sem site próprio')),
      h('td', {}, h('span', { class: `score ${l.score >= 60 ? 'hi' : ''}` }, String(l.score))),
      h('td', {}, status),
      h('td', {}, channel, hint),
      h('td', {}, h('div', { class: 'actions' },
        wa && h('a', { class: 'btn wa', href: wa, target: '_blank', rel: 'noopener noreferrer' }, 'WhatsApp'),
        h('button', { type: 'button', onclick: () => openApproach(l) }, 'Abordagem'),
        h('details', { class: 'more' },
          h('summary', { 'aria-label': 'Mais ações' }, '⋯'),
          h('div', { class: 'menu' },
            h('a', { href: checkLinks(l).google, target: '_blank', rel: 'noopener noreferrer', title: 'Pesquisar no Google para ver se já tem site' }, 'Conferir no Google'),
            h('button', { type: 'button', onclick: async () => {
              try { await api.updateLead(l.id, { status: 'descartado', notes: [l.notes, 'tem site'].filter(Boolean).join(' | ').slice(0, 1000) }); loadLeads(); } catch (err) { alert(errText(err)); }
            } }, 'Já tem site (descartar)'),
            h('button', { type: 'button', onclick: () => openNotes(l) }, 'Notas'),
            h('button', { type: 'button', class: 'del', onclick: async () => {
              if (!confirm(`Excluir "${l.name}"?`)) return;
              try { await api.deleteLead(l.id); loadLeads(); } catch (err) { alert(errText(err)); }
            } }, 'Excluir'))))));
  }

  let timer;
  $('#f-q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(loadLeads, 300); });
  $('#f-sort').addEventListener('change', loadLeads);

  $('#export').addEventListener('click', async () => {
    try {
      const cols = ['name', 'category', 'city', 'address', 'phone', 'instagram', 'website', 'score', 'status', 'channel', 'source', 'notes', 'ai_message'];
      const blob = new Blob([toCsv((await api.listLeads({})).map((l) => ({ ...l, status: viewStatus(l), notes: cleanNotes(l.notes) })), cols)], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = h('a', { href: url, download: 'leads.csv' });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) { say($('#leads-msg'), errText(e), 'err'); }
  });

  // ----- Abordagem -----
  const dlg = $('#approach-dialog');
  let current = null;
  function paintApproach() {
    $('#ap-title').textContent = current.name;
    $('#ap-summary').textContent = current.ai_summary || 'Sem resumo ainda. Clique em "Gerar mensagem-modelo".';
    $('#ap-offer').textContent = current.ai_offer || '—';
    $('#ap-message').value = current.ai_message || '';
    updateWa();
    say($('#ap-msg'), '');
  }
  function updateWa() {
    const wa = whatsappUrl(current.phone, $('#ap-message').value);
    $('#ap-wa').hidden = !wa;
    if (wa) $('#ap-wa').href = wa;
  }
  function openApproach(l) { current = l; paintApproach(); dlg.showModal(); }
  $('#ap-generate').addEventListener('click', async (e) => {
    e.target.disabled = true;
    try { current = await api.updateLead(current.id, describe(current)); paintApproach(); say($('#ap-msg'), 'Pronto!'); } catch (err) { say($('#ap-msg'), errText(err), 'err'); } finally { e.target.disabled = false; }
  });
  $('#ap-message').addEventListener('input', updateWa);
  $('#ap-message').addEventListener('change', async () => {
    try { current = await api.updateLead(current.id, { ai_message: $('#ap-message').value }); say($('#ap-msg'), 'Mensagem salva.'); } catch (err) { say($('#ap-msg'), errText(err), 'err'); }
  });
  $('#ap-copy').addEventListener('click', () => copy($('#ap-message').value, $('#ap-msg')));
  $('#ap-close').addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', loadLeads);

  // ----- Notas -----
  const notesDlg = $('#notes-dialog');
  let notesLead = null;
  function openNotes(l) { notesLead = l; $('#nt-text').value = cleanNotes(l.notes); notesDlg.showModal(); }
  $('#nt-close').addEventListener('click', () => notesDlg.close());
  $('#nt-save').addEventListener('click', async () => {
    try { await api.updateLead(notesLead.id, { notes: statusPatch(viewStatus(notesLead), notesLead.channel, $('#nt-text').value).notes }); notesDlg.close(); loadLeads(); } catch (err) { alert(errText(err)); }
  });

  // ----- Buscar: Overture primeiro (base baixada e guardada no computador), OpenStreetMap depois -----
  async function fromOverture({ niche, city, uf, label }, progress) {
    progress(`Localizando ${label}...`);
    const place = await findPlace({ city, uf });
    if (!place) throw new Error(`Não encontrei "${label}". Confira o nome da cidade e o estado.`);
    progress('Baixando os dados da região (na primeira vez demora um pouco mais)...');
    const leads = await searchOverture({ niche, place, city: label });
    if (leads === null) return 'A base do Overture não está disponível agora.';
    if (!leads.length) return 'Overture: nenhum negócio sem site desse nicho aqui.';
    const known = await api.sourceIds('overture', NICHES[niche].label);
    const fresh = leads.filter((l) => !known.has(l.source_id));
    if (!fresh.length) return `Overture: os ${num(leads.length)} negócios sem site daqui já estão nos seus Leads.`;
    const batch = fresh.slice(0, SEARCH_BATCH);
    let inserted = 0;
    for (let i = 0; i < batch.length; i += 500) {
      progress(`Salvando ${num(i)} de ${num(batch.length)}...`);
      inserted += (await api.insertLeads(batch.slice(i, i + 500))).inserted;
    }
    const phones = batch.filter((l) => l.phone).length;
    const instas = batch.filter((l) => l.instagram).length;
    const left = fresh.length - batch.length;
    return `Overture: ${num(inserted)} novos (${num(phones)} com telefone, ${num(instas)} com Instagram).${left ? ` Ainda há ${num(left)}: clique em Buscar de novo para trazer os próximos.` : ''}`;
  }

  async function fromOsm({ niche, city, uf, label }) {
    if (!city) return '';
    const key = cacheKey('osm', niche, label);
    if (await api.isCached(key, OSM_CACHE_DAYS)) return `OpenStreetMap: já consultado nos últimos ${OSM_CACHE_DAYS} dias.`;
    const leads = (await searchOsm({ niche, city: `${city}, ${UFS[uf]}` })).map((l) => ({ ...l, city: label }));
    if (!leads.length) return 'OpenStreetMap: nada a mais.';
    const { inserted } = await api.insertLeads(leads);
    await api.markCached(key);
    return `OpenStreetMap: ${num(inserted)} novos.`;
  }

  $('#search-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const uf = String(f.get('uf'));
    const city = String(f.get('city') || '').trim();
    const q = { niche: String(f.get('niche')), city, uf, label: city ? `${city}, ${uf}` : UFS[uf] };
    const btn = $('button[type=submit]', e.target);
    const out = $('#search-msg');
    btn.disabled = true;
    const lines = [];
    let failed = 0;
    try {
      lines.push(await fromOverture(q, (t) => say(out, t)));
    } catch (err) { failed++; lines.push(`Overture: ${errText(err)}`); }
    if (city) {
      say(out, [...lines, 'Conferindo também no OpenStreetMap...'].join(' '));
      try { lines.push(await fromOsm(q)); } catch (err) { failed++; lines.push(`OpenStreetMap: ${errText(err)}`); }
    }
    say(out, lines.filter(Boolean).join(' '), failed && failed === (city ? 2 : 1) ? 'err' : '');
    btn.disabled = false;
  });

  // ----- Manual (análise local, sem IA) -----
  const result = $('#result-form');
  $('#manual-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      const r = analyzeText(String(f.get('text')), String(f.get('city') || '').trim());
      for (const k of ['name', 'category', 'instagram', 'phone', 'website', 'score', 'ai_summary', 'ai_offer', 'ai_message', 'city']) result.elements[k].value = r[k] ?? '';
      $('#r-note').textContent = r.ai_summary;
      result.hidden = false; say($('#manual-msg'), ''); say($('#result-msg'), '');
    } catch (err) { say($('#manual-msg'), errText(err), 'err'); }
  });
  result.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    const instagram = cleanHandle(String(v.instagram || ''));
    const website = normalizeUrl(String(v.website || ''));
    const phone = String(v.phone || '').trim().slice(0, 30) || null;
    const has_site = hasRealSite(website);
    const name = String(v.name).trim().slice(0, 120);
    const n = Number(v.score);
    const lead = {
      name, category: String(v.category || '').trim().slice(0, 60) || null, city: String(v.city || '').trim().slice(0, 100) || null,
      phone, website, instagram, source: 'manual', source_id: (instagram || name).toLowerCase().replace(/\s+/g, '-').slice(0, 80),
      has_site, score: v.score !== '' && Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : computeScore({ hasSite: has_site, phone }),
      ai_summary: String(v.ai_summary || '').slice(0, 600) || null, ai_offer: String(v.ai_offer || '').slice(0, 200) || null, ai_message: String(v.ai_message || '').slice(0, 800) || null,
    };
    try {
      const { inserted } = await api.insertLeads([lead]);
      if (!inserted) { say($('#result-msg'), 'Esse lead já está salvo.', 'err'); return; }
      result.hidden = true; $('#manual-form').reset();
      say($('#manual-msg'), 'Lead salvo! Cole o próximo ou veja na aba Leads.');
    } catch (err) { say($('#result-msg'), errText(err), 'err'); }
  });
  $('#r-copy').addEventListener('click', () => copy(result.elements.ai_message.value, $('#result-msg')));
  $('#r-discard').addEventListener('click', () => { result.hidden = true; });
}
