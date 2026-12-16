// Importa negócios do Overture Maps (base aberta, gratuita) para a sua conta do BuscaSite.
// Roda SÓ no seu computador. Não vai para o site publicado.
//
// Uso (PowerShell):
//   $env:BUSCASITE_EMAIL="voce@exemplo.com"; $env:BUSCASITE_SENHA="sua-senha"
//   npm run importar -- --cidade "Goiânia, Goiás" --nicho saude --dry-run
//   npm run importar -- --cidade "Goiânia, Goiás" --nicho saude --csv goiania.csv
//   npm run importar -- --cidade "Goiânia, Goiás" --nicho saude            (grava no Supabase)
//
// Opções: --min-confianca 0.5 (padrão). --dry-run não grava nada.
// A senha vem só de variável de ambiente (nunca em argumento, para não ficar no histórico do terminal).
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { geocode } from '../public/js/osm.js';
import { looksLikeSecretKey, toCsv } from '../public/js/lib.js';
import { OVERTURE_CATEGORIES, categorySql, overtureLead, dedupeLeads } from '../public/js/overture.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CSV_COLUMNS = ['name', 'category', 'address', 'city', 'phone', 'instagram', 'score', 'source', 'source_id'];

export function parseArgs(argv) {
  const out = { minConfianca: 0.5, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') out.dryRun = true;
    else if (a === '--cidade') out.cidade = argv[++i];
    else if (a === '--nicho') out.nicho = argv[++i];
    else if (a === '--csv') out.csv = argv[++i];
    else if (a === '--min-confianca') out.minConfianca = Number(argv[++i]);
    else throw new Error(`Opção desconhecida: ${a}`);
  }
  if (!out.cidade) throw new Error('Informe --cidade "Cidade, Estado"');
  if (!out.nicho || !OVERTURE_CATEGORIES[out.nicho]) throw new Error(`Informe --nicho (válidos: ${Object.keys(OVERTURE_CATEGORIES).join(', ')})`);
  if (!(out.minConfianca >= 0 && out.minConfianca <= 1)) throw new Error('--min-confianca deve estar entre 0 e 1');
  return out;
}

// Lê URL e chave PUBLISHABLE de public/config.js (valores públicos). Recusa chave secreta.
export function readConfig(file = path.join(ROOT, 'public', 'config.js')) {
  const text = fs.readFileSync(file, 'utf8');
  const url = text.match(/SUPABASE_URL:\s*'([^']+)'/)?.[1];
  const key = text.match(/SUPABASE_PUBLISHABLE_KEY:\s*'([^']+)'/)?.[1];
  if (!url || !key || !key.startsWith('sb_publishable_')) throw new Error('Configure SUPABASE_PUBLISHABLE_KEY (sb_publishable_...) em public/config.js');
  if (looksLikeSecretKey(key)) throw new Error('A chave em public/config.js é SECRETA. Use a publishable.');
  return { url, key };
}

// Busca os registros do Overture dentro da caixa da cidade. Usa a release mais recente do catálogo STAC.
export async function fetchOverture({ bbox, niche }) {
  // Import dinâmico: os testes (e o CI, que não roda npm install) não precisam das dependências.
  const { DuckDBInstance } = await import('@duckdb/node-api');
  const inst = await DuckDBInstance.create(':memory:');
  const con = await inst.connect();
  const run = async (sql) => (await con.runAndReadAll(sql)).getRowObjectsJson();
  await run('INSTALL httpfs; LOAD httpfs;');
  await run("SET s3_region='us-west-2';");
  const [{ latest }] = await run("SELECT latest FROM 'https://stac.overturemaps.org/catalog.json'");
  const [south, west, north, east] = bbox;
  const base = `s3://overturemaps-us-west-2/release/${latest}/theme=places/type=place/*`;
  const rows = await run(`
    SELECT id, names.primary AS name, taxonomy.primary AS cat, addresses[1].freeform AS addr,
      phones, websites, socials, confidence, operating_status
    FROM read_parquet('${base}', hive_partitioning=1)
    WHERE bbox.xmin BETWEEN ${west} AND ${east} AND bbox.ymin BETWEEN ${south} AND ${north}
      AND (${categorySql(niche)})`);
  return { release: latest, rows };
}

export function buildLeads(rows, { niche, cidade, minConfianca }) {
  const label = OVERTURE_CATEGORIES[niche].label;
  const skipped = {};
  const leads = [];
  for (const rec of rows) {
    const r = overtureLead(rec, { label, city: cidade, minConfidence: minConfianca });
    if (r.skip) { skipped[r.skip] = (skipped[r.skip] || 0) + 1; continue; }
    leads.push(r.lead);
  }
  const unique = dedupeLeads(leads);
  skipped.duplicado = leads.length - unique.length;
  return { leads: unique, skipped, total: rows.length };
}

async function signIn(cfg) {
  const email = process.env.BUSCASITE_EMAIL;
  const password = process.env.BUSCASITE_SENHA;
  if (!email || !password) throw new Error('Defina BUSCASITE_EMAIL e BUSCASITE_SENHA no terminal antes de gravar.');
  const { createClient } = await import('@supabase/supabase-js');
  const sb = createClient(cfg.url, cfg.key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw new Error('Login no BuscaSite falhou. Confira e-mail e senha.');
  const { data } = await sb.auth.getSession();
  return { sb, userId: data.session.user.id };
}

async function save(leads, cfg) {
  const { sb, userId } = await signIn(cfg);
  let inserted = 0;
  let existing = 0;
  for (let i = 0; i < leads.length; i += 200) {
    const rows = leads.slice(i, i + 200).map((l) => ({ ...l, user_id: userId }));
    const { data, error } = await sb.from('leads').upsert(rows, { onConflict: 'user_id,source,source_id', ignoreDuplicates: true }).select('id');
    if (error) throw new Error(`Erro ao gravar: ${error.message}`);
    inserted += data.length;
    existing += rows.length - data.length;
  }
  return { inserted, existing };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const place = await geocode(args.cidade, (u, o = {}) => fetch(u, { ...o, headers: { ...o.headers, 'User-Agent': 'BuscaSite-importador/0.3 (uso pessoal)' } }));
  if (!place) throw new Error(`Não encontrei "${args.cidade}". Use "Cidade, Estado".`);
  console.log(`Buscando ${args.nicho} em ${args.cidade} no Overture...`);
  const { release, rows } = await fetchOverture({ bbox: place.bbox, niche: args.nicho });
  const { leads, skipped, total } = buildLeads(rows, { niche: args.nicho, cidade: args.cidade, minConfianca: args.minConfianca });
  const withPhone = leads.filter((l) => l.phone).length;
  const withInsta = leads.filter((l) => l.instagram).length;
  console.log(JSON.stringify({ release, encontrados: total, leads_sem_site: leads.length, com_telefone: withPhone, com_instagram: withInsta, descartados: skipped }, null, 2));
  if (args.csv) {
    fs.writeFileSync(args.csv, toCsv(leads, CSV_COLUMNS), 'utf8');
    console.log(`CSV salvo em ${args.csv}`);
  }
  if (args.dryRun) { console.log('Dry-run: nada foi gravado.'); return; }
  const cfg = readConfig();
  const result = await save(leads, cfg);
  console.log(JSON.stringify(result));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main().catch((e) => { console.error(`Erro: ${e.message}`); process.exit(1); });
