// Peças de tela. Nada usa innerHTML: dados nunca viram HTML.
import { reais } from './calculos.js';

export const $ = (s, r = document) => r.querySelector(s);
const filhos = (el, kids) => { el.append(...kids.flat(3).filter((x) => x != null && x !== false)); return el; };

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  return filhos(el, kids);
}
export function s(tag, props = {}, ...kids) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(props)) { if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (v != null) el.setAttribute(k, v); }
  return filhos(el, kids);
}
export const erroTexto = (e) => (e instanceof Error ? e.message : String(e));

let relogio;
export function avisar(texto, erro = false) {
  const a = $('#aviso');
  a.textContent = texto; a.className = `aviso${erro ? ' erro' : ''}`; a.hidden = false;
  clearTimeout(relogio); relogio = setTimeout(() => { a.hidden = true; }, erro ? 7000 : 3000);
}

function balao(linhas, x, y) {
  const b = $('#dica-grafico');
  b.replaceChildren(...linhas.map((t, i) => h(i ? 'span' : 'b', {}, t)));
  b.hidden = false;
  const w = b.offsetWidth;
  b.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, x - w / 2))}px`;
  b.style.top = `${Math.max(8, y - b.offsetHeight - 14)}px`;
}
const semBalao = () => { $('#dica-grafico').hidden = true; };
const comBalao = (linhas) => ({
  onpointermove: (e) => balao(linhas, e.clientX, e.clientY), onpointerleave: semBalao,
});

export const vazio = (titulo, texto, acao) => h('div', { class: 'vazio' }, h('b', {}, titulo), texto && h('p', {}, texto), acao);

// Barra fina de proporção (0 a 100%).
export function medidor(parte, total, cor = 'verde') {
  const i = h('i', { class: `cor-${cor}` });
  i.style.width = `${total ? (parte / total) * 100 : 0}%`;
  return h('div', { class: 'medidor', 'aria-hidden': 'true' }, i);
}

// Barra dividida em partes, com legenda sempre escrita ao lado.
export function barraDividida(partes) {
  return h('div', { class: 'dividida', 'aria-hidden': 'true' }, partes.filter((p) => p.n > 0).map((p) => {
    const el = h('i', { class: `cor-${p.cor}`, ...comBalao([p.nome, `${p.n}`]) });
    el.style.flexGrow = p.n;
    return el;
  }));
}

function escala(max) {
  if (max <= 4) return { topo: 4, passo: 1 };
  const bruto = max / 4; const pot = 10 ** Math.floor(Math.log10(bruto));
  const passo = [1, 2, 2.5, 5, 10].map((m) => m * pot).find((v) => v >= bruto && Number.isInteger(v)) || 10 * pot;
  return { topo: passo * Math.ceil(max / passo), passo };
}

export function graficoLinha(pontos, { rotulo, nome, largura = 720 }) {
  const W = Math.max(300, largura); const H = 240; const L = 36; const R = 14; const T = 14; const B = 28;
  const { topo, passo } = escala(Math.max(...pontos.map((p) => p.n)));
  const x = (i) => (pontos.length === 1 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (pontos.length - 1));
  const y = (n) => T + (1 - n / topo) * (H - T - B);
  const linha = pontos.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.n).toFixed(1)}`).join('');
  const cada = Math.max(1, Math.ceil(pontos.length / Math.floor((W - L) / 62)));
  const guia = s('line', { y1: T, y2: H - B, class: 'guia', visibility: 'hidden' });
  const bola = s('circle', { r: 5, class: 'bola', visibility: 'hidden' });
  const mover = (e) => {
    const caixa = svg.getBoundingClientRect(); const px = ((e.clientX - caixa.left) / caixa.width) * W;
    const i = pontos.length === 1 ? 0 : Math.max(0, Math.min(pontos.length - 1, Math.round(((px - L) / (W - L - R)) * (pontos.length - 1))));
    guia.setAttribute('x1', x(i)); guia.setAttribute('x2', x(i)); bola.setAttribute('cx', x(i)); bola.setAttribute('cy', y(pontos[i].n));
    guia.setAttribute('visibility', 'visible'); bola.setAttribute('visibility', 'visible');
    balao([`${pontos[i].n} ${nome}`, rotulo(pontos[i])], caixa.left + (x(i) / W) * caixa.width, caixa.top + (y(pontos[i].n) / H) * caixa.height);
  };
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'linha', role: 'img', 'aria-label': `${nome} por dia`, onpointermove: mover, onpointerdown: mover, onpointerleave: () => { semBalao(); guia.setAttribute('visibility', 'hidden'); bola.setAttribute('visibility', 'hidden'); } },
    Array.from({ length: Math.round(topo / passo) + 1 }, (_, k) => k * passo).map((v) => [
      s('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grade' }), s('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, String(v))]),
    pontos.map((p, i) => i % cada === 0 && s('text', { x: x(i), y: H - 8, 'text-anchor': 'middle' }, rotulo(p).slice(0, 5))),
    pontos.length > 1 && s('path', { d: `${linha}L${x(pontos.length - 1)},${y(0)}L${x(0)},${y(0)}Z`, class: 'area' }),
    pontos.length > 1 && s('path', { d: linha, class: 'traco' }),
    pontos.length === 1 && s('circle', { cx: x(0), cy: y(pontos[0].n), r: 5, class: 'bola' }),
    guia, bola);
  return svg;
}

export function rosca(partes, centro, legenda) {
  const total = partes.reduce((t, p) => t + p.n, 0); const r = 62; const volta = 2 * Math.PI * r; const ativas = partes.filter((p) => p.n > 0);
  const folga = ativas.length > 1 ? 3 : 0; let ini = 0;
  return s('svg', { viewBox: '0 0 160 160', class: 'rosca', role: 'img', 'aria-label': ativas.map((p) => `${p.nome}: ${p.n}`).join(', ') },
    ativas.map((p) => {
      const tam = (p.n / total) * volta;
      const c = s('circle', { cx: 80, cy: 80, r, class: `arco traco-${p.cor}`, 'stroke-dasharray': `${Math.max(1, tam - folga)} ${volta}`, 'stroke-dashoffset': -ini, transform: 'rotate(-90 80 80)', ...comBalao([p.nome, `${p.n} de ${total}`]) });
      ini += tam; return c;
    }),
    s('text', { x: 80, y: 82, 'text-anchor': 'middle', class: 'rosca-n' }, centro), s('text', { x: 80, y: 100, 'text-anchor': 'middle' }, legenda));
}

// Duas colunas por mês: o que entrou e o que saiu.
export function colunasDuplas(itens, rotulo) {
  const max = Math.max(1, ...itens.flatMap((i) => [i.entrou, i.saiu]));
  const barra = (v, cor, nome, i) => { const b = h('i', { class: `cor-${cor}`, ...comBalao([`${nome} ${reais(v)}`, rotulo(i)]) }); b.style.height = `${(v / max) * 140}px`; return b; };
  return h('div', {}, h('div', { class: 'legenda-linha' }, h('span', {}, h('i', { class: 'cor-verde' }), 'Entrou'), h('span', {}, h('i', { class: 'cor-azul' }), 'Saiu')),
    h('div', { class: 'colunas' }, itens.map((i) => h('div', { class: 'coluna' }, h('div', { class: 'par' }, barra(i.entrou, 'verde', 'Entrou', i), barra(i.saiu, 'azul', 'Saiu', i)), h('b', {}, rotulo(i)),
      h('small', {}, i.entrou ? `+${reais(i.entrou)}` : '—'), h('small', {}, i.saiu ? `−${reais(i.saiu)}` : '—')))));
}

// ---------- Janela ----------
export function abrirJanela(titulo, corpo, { aoSalvar, salvar = 'Salvar', voltar = 'Cancelar', perigo = false, larga = false } = {}) {
  const d = $('#janela');
  const msg = h('p', { class: 'msg erro', role: 'alert' });
  const fechar = () => d.close();
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault();
    if (!aoSalvar) return;
    const b = $('button[type=submit]', form); b.disabled = true; msg.textContent = '';
    try { await aoSalvar(Object.fromEntries(new FormData(form))); fechar(); } catch (err) { msg.textContent = erroTexto(err); } finally { b.disabled = false; }
  } },
  h('header', {}, h('h2', { id: 'janela-titulo' }, titulo), h('button', { type: 'button', class: 'fechar', 'aria-label': 'Fechar', onclick: fechar }, '×')),
  h('div', { class: 'janela-corpo' }, corpo, msg),
  aoSalvar && h('footer', {}, h('button', { type: 'button', class: 'btn', onclick: fechar }, voltar), h('button', { type: 'submit', class: `btn ${perigo ? 'perigo' : 'principal'}` }, salvar)));
  d.className = larga ? 'larga' : '';
  d.replaceChildren(form);
  if (!d.open) d.showModal();
}
export const campo = (rotulo, props = {}, dica) => h('label', { class: props.largo ? 'largo' : '' }, rotulo, h('input', { ...props, largo: null }), dica && h('small', {}, dica));
export const escolha = (rotulo, name, opcoes, valor, props = {}) => h('label', {}, rotulo, h('select', { name, ...props }, opcoes.map(([v, t]) => h('option', { value: v, selected: v === (valor ?? '') }, t))));
