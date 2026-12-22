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
// The oracle stands in for uBO on desktop Firefox (the reference group A).
const env = [ 'ublock', 'firefox', 'html_filtering', 'user_stylesheet', 'native_css_has' ];
const api = await loadEngine(pathToFileURL(resolve(arg('engine')) + '/').href, { env });
api.initPSL(readFileSync(`${U}/thirdparties/publicsuffix.org/list/effective_tld_names.dat`, 'utf8'));
// uBO stock default lists, read from the uAssets checkout. `!#include`
// directives are expanded relative to the including file, like uBO does.
const readWithIncludes = (rel, seen = new Set()) => {
    if ( seen.has(rel) ) { return ''; }
    seen.add(rel);
    const dir = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/') + 1) : '';
    return readFileSync(`${U}/${rel}`, 'utf8').split(/\r?\n/).map(line => {
        const m = /^!#include +(\S+)/.exec(line);
        return m ? readWithIncludes(dir + m[1], seen) : line;
    }).join('\n');
};
const names = [
    'filters/filters.txt', 'filters/badware.txt', 'filters/privacy.txt',
    'filters/unbreak.txt', 'filters/quick-fixes.txt',
    'thirdparties/easylist/easylist.txt', 'thirdparties/easylist/easyprivacy.txt',
    'thirdparties/pgl.yoyo.org/as/serverlist',
];
const lists = names.map(name => ({ name, trusted: name.startsWith('filters/'), raw: readWithIncludes(name) }));
const engine = await api.createEngine(lists);
const label = [ 'noop', 'block', 'allow' ];
const outData = { env, lists: names, filterCount: engine.getFilterCount(), cases: {} };
for ( const c of spec.cases ) {
    // The network engine has no opinion on cosmetic cases.
    if ( c.kind !== 'network' ) { outData.cases[c.id] = { decision: 'n/a' }; continue; }
    const r = engine.matchRequest({ originURL: c.page ?? spec.page, url: c.url, type: c.type });
    outData.cases[c.id] = { decision: label[r], filter: r ? engine.toLogData()?.raw : undefined };
}
const out = resolve(arg('out'));
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(outData, null, 1));
console.log(`oracle: ${out}`);
