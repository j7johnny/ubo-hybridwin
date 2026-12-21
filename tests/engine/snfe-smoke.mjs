// Smoke test: upstream SNFE loads real lists in Node and returns decisions.
// Usage: node tests/engine/snfe-smoke.mjs <engine-dir> <uAssets-checkout>
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { loadEngine } from '../../engine/snfe-adapter.mjs';

const [ engineDir, U ] = process.argv.slice(2);
const api = await loadEngine(pathToFileURL(resolve(engineDir) + '/').href);
const t0 = performance.now();
api.initPSL(readFileSync(`${U}/thirdparties/publicsuffix.org/list/effective_tld_names.dat`, 'utf8'));
const names = [
    'filters/filters-general.txt', 'filters/filters-2026.txt',
    'filters/privacy.txt', 'filters/badware.txt', 'filters/unbreak.txt',
    'thirdparties/easylist/easylist.txt', 'thirdparties/easylist/easyprivacy.txt',
];
const lists = names.map(name => ({ name, trusted: name.startsWith('filters/'), raw: readFileSync(`${U}/${name}`, 'utf8') }));
const errors = [];
const engine = await api.createEngine(lists, { errors });
const t1 = performance.now();

const cases = [
    [ 'https://example.com/', 'https://securepubads.g.doubleclick.net/tag/js/gpt.js', 'script', 1 ],
    [ 'https://example.com/', 'https://www.google-analytics.com/analytics.js', 'script', 1 ],
    [ 'https://example.com/', 'https://example.com/style.css', 'stylesheet', 0 ],
];
let failed = 0;
const results = cases.map(([ originURL, url, type, expected ]) => {
    const actual = engine.matchRequest({ originURL, url, type });
    if ( actual !== expected ) { failed += 1; }
    return { url, type, expected, actual, filter: actual ? engine.toLogData()?.raw : undefined };
});
const ser = await engine.serialize();
const t2 = performance.now();
const restored = await api.restoreEngine(ser);
const t3 = performance.now();
const after = cases.every(([ originURL, url, type, expected ]) => restored.matchRequest({ originURL, url, type }) === expected);
if ( after === false ) { failed += 1; }
console.log(JSON.stringify({
    test: 'ENG-SMOKE-01', node: process.version, filterCount: engine.getFilterCount(),
    compileErrors: errors.length, load_ms: Math.round(t1 - t0),
    serialize_ms: Math.round(t2 - t1), restore_ms: Math.round(t3 - t2),
    selfie_chars: ser.length, rss_mb: Math.round(process.memoryUsage().rss / 1048576),
    results, restoredEngineConsistent: after, failed,
}, null, 1));
process.exit(failed ? 1 : 0);
