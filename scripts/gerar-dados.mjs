// Baixa o Brasil do Overture Maps (grátis) e gera os arquivos pequenos que o botão Buscar lê.
//   npm run dados                  usa dados/brasil.parquet se já existir (senão baixa)
//   npm run dados -- --atualizar   baixa de novo a versão mais recente
// Saída: public/data/<nicho>/<quadrado>.bin (JSON compactado com gzip) + public/data/index.json.
// As duas pastas ficam fora do Git; no site publicado quem roda isto é o GitHub Actions.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { NICHES } from '../public/js/niches.js';
import { overtureLead } from '../public/js/overture.js';
import { tileKey } from '../public/js/places.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PARQUET = path.join(ROOT, 'dados', 'brasil.parquet');
const OUT = path.join(ROOT, 'public', 'data');
const sqlPath = (p) => p.replace(/\\/g, '/').replace(/'/g, "''");

async function main() {
  const { DuckDBInstance } = await import('@duckdb/node-api');
  const con = await (await DuckDBInstance.create(':memory:')).connect();
  const run = async (sql) => (await con.runAndReadAll(sql)).getRowObjectsJson();

  if (process.argv.includes('--atualizar') || !fs.existsSync(PARQUET)) {
    console.log('Baixando o Brasil do Overture (cerca de 300 MB)...');
    fs.mkdirSync(path.dirname(PARQUET), { recursive: true });
    await run("INSTALL httpfs; LOAD httpfs; SET s3_region='us-west-2';");
    const [{ latest }] = await run("SELECT latest FROM 'https://stac.overturemaps.org/catalog.json'");
    // Grava num arquivo temporário: se o download cair no meio, a cópia anterior continua valendo.
    await run(`COPY (
      SELECT id, names.primary AS name, taxonomy.primary AS cat, taxonomy.hierarchy AS hier,
        addresses[1].freeform AS addr, addresses[1].region AS region, phones, websites, socials,
        confidence, operating_status, bbox.xmin AS lon, bbox.ymin AS lat
      FROM read_parquet('s3://overturemaps-us-west-2/release/${latest}/theme=places/type=place/*', hive_partitioning=1)
      WHERE bbox.xmin BETWEEN -74.1 AND -28.6 AND bbox.ymin BETWEEN -33.8 AND 5.4
        AND addresses[1].country = 'BR' AND confidence >= 0.5
    ) TO '${sqlPath(PARQUET)}.tmp' (FORMAT parquet, COMPRESSION zstd)`);
    fs.renameSync(`${PARQUET}.tmp`, PARQUET);
  }

  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  const index = { version: new Date().toISOString(), tiles: {} };
  let leads = 0; let bytes = 0;
  for (const [key, niche] of Object.entries(NICHES)) {
    const list = `[${niche.ov.map((c) => `'${c}'`).join(',')}]`;
    const rows = await run(`SELECT id, name, addr, phones, websites, socials, confidence, operating_status, lon, lat
      FROM '${sqlPath(PARQUET)}' WHERE list_contains(${list}, cat) OR list_has_any(hier, ${list})`);
    const tiles = new Map();
    for (const rec of rows) {
      const { lead } = overtureLead(rec);
      if (!lead) continue; // tem site, rede, fechado...
      const k = tileKey(rec.lat, rec.lon);
      if (!tiles.has(k)) tiles.set(k, []);
      tiles.get(k).push([lead.source_id, lead.name, lead.address, lead.phone, lead.instagram, +rec.lon.toFixed(5), +rec.lat.toFixed(5)]);
      leads++;
    }
    fs.mkdirSync(path.join(OUT, key));
    for (const [k, items] of tiles) {
      const gz = zlib.gzipSync(JSON.stringify(items), { level: 9 });
      bytes += gz.length;
      fs.writeFileSync(path.join(OUT, key, `${k}.bin`), gz);
    }
    index.tiles[key] = [...tiles.keys()].sort();
    console.log(`${niche.label}: ${[...tiles.values()].reduce((s, t) => s + t.length, 0)}`);
  }
  if (!leads) throw new Error('Nenhum lead gerado: não vou publicar uma base vazia.');
  fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index));
  console.log(`\nPronto: ${leads} negócios sem site, ${Math.round(bytes / 1e6)} MB em public/data/`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => { console.error(`Erro: ${e.message}`); process.exit(1); });
}
