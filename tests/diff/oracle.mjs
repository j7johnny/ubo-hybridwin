// White-box oracle: upstream SNFE decision for each fixture case.
// Usage: node tests/diff/oracle.mjs --engine <dir> --uassets <dir> --out <json>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadEngine } from '../../engine/snfe-adapter.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const U = resolve(arg('uassets'));
const spec = JSON.parse(readFileSync(`${here}/cases.json`, 'utf8'));
const api = await loadEngine(pathToFileURL(resolve(arg('engine')) + '/').href);
api.initPSL(readFileSync(`${U}/thirdparties/publicsuffix.org/list/effective_tld_names.dat`, 'utf8'));
// uBO stock default lists available in the uAssets checkout. filters.txt is an
// index of !#include directives, so the included parts are listed explicitly.
const names = [
    'filters/filters-general.txt', 'filters/filters-2020.txt', 'filters/filters-2021.txt',
    'filters/filters-2022.txt', 'filters/filters-2023.txt', 'filters/filters-2024.txt',
    'filters/filters-2025.txt', 'filters/filters-2026.txt', 'filters/badware.txt',
    'filters/privacy.txt', 'filters/unbreak.txt', 'filters/quick-fixes.txt',
    'thirdparties/easylist/easylist.txt', 'thirdparties/easylist/easyprivacy.txt',
    'thirdparties/pgl.yoyo.org/as/serverlist',
];
const lists = names.map(name => ({ name, trusted: name.startsWith('filters/'), raw: readFileSync(`${U}/${name}`, 'utf8') }));
const engine = await api.createEngine(lists);
const label = [ 'noop', 'block', 'allow' ];
const outData = { lists: names, filterCount: engine.getFilterCount(), cases: {} };
for ( const c of spec.cases ) {
    // The network engine has no opinion on cosmetic cases.
    if ( c.kind !== 'network' ) { outData.cases[c.id] = { decision: 'n/a' }; continue; }
    const r = engine.matchRequest({ originURL: spec.page, url: c.url, type: c.type });
    outData.cases[c.id] = { decision: label[r], filter: r ? engine.toLogData()?.raw : undefined };
}
const out = resolve(arg('out'));
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(outData, null, 1));
console.log(`oracle: ${out}`);
