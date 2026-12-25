// Build the data the in-extension Shadow Engine needs:
//   <out>/hybrid/engine/   upstream engine modules (from tools/assemble-engine.sh)
//   <out>/hybrid/shadow/   per-ruleset network filters, pre-compiled with the
//                          upstream compiler, + public suffix list + index
// Usage: UBH_FETCH_MODE=replay UBH_RAW_DIR=<raw snapshot> node tools/build-shadow-data.mjs
//        --engine <dir> --built <uBOLite.chromium dir> --rulesets <rulesets.json>
//        --psl <effective_tld_names.dat> --out <package dir>
//
// The lists are read from the RAW snapshot and assembled by upstream's own
// list fetcher under the full uBO preprocessor environment. (The per-ruleset
// text that the uBO Lite build caches has already been cut down to uBO Lite's
// environment and must not be used here: doing so loses, among other things,
// `badfilter` lines, and makes the Shadow Engine report differences that do
// not exist.)
// Deterministic: same inputs give the same bytes. No network access.
import './fetch-shim.mjs';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { loadEngine } from '../engine/snfe-adapter.mjs';
import { parsePopunderFilter } from '../extension/hybrid/popunder.js';

const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const engineDir = resolve(arg('engine'));
const built = resolve(arg('built'));
if ( process.env.UBH_FETCH_MODE !== 'replay' ) { console.error('build-shadow-data: UBH_FETCH_MODE=replay and UBH_RAW_DIR are required'); process.exit(2); }
const { fetchList } = await import(pathToFileURL(`${built}/js/offscreen/fetch-list.js`).href);
const TRUSTED_PREFIX = 'https://ublockorigin.github.io/uAssets/filters/';
const out = resolve(arg('out'));
const rulesets = JSON.parse(readFileSync(resolve(arg('rulesets')), 'utf8'));

// The Shadow Engine answers "what would full uBO decide in this browser":
// uBO's own preprocessor environment on desktop Chromium, not uBO Lite's.
const env = [ 'ublock', 'chromium', 'user_stylesheet', 'native_css_has' ];

// 1. Engine modules: only what runs in the browser.
const engOut = `${out}/hybrid/engine`;
rmSync(engOut, { recursive: true, force: true });
mkdirSync(engOut, { recursive: true });
// Build-time-only pieces (DNR converter and its scriptlet resources) stay out.
const buildOnly = /[\\/]js[\\/](resources|static-dnr-filtering\.js|trusted-tokens\.js)/;
cpSync(`${engineDir}/js`, `${engOut}/js`, { recursive: true, filter: src => /\.(wasm|wat|json|md)$/.test(src) === false && src.endsWith('wasm') === false && buildOnly.test(src) === false });
cpSync(`${engineDir}/lib`, `${engOut}/lib`, { recursive: true, filter: src => /\.(wasm|wat|json|md)$/.test(src) === false && /[\\/]wasm$/.test(src) === false });
cpSync(`${engineDir}/LICENSE.txt`, `${engOut}/LICENSE.txt`);

// 2. Pre-compiled network filters per ruleset.
const api = await loadEngine(pathToFileURL(engineDir + '/').href, { env });
const shadowOut = `${out}/hybrid/shadow`;
rmSync(shadowOut, { recursive: true, force: true });
mkdirSync(`${shadowOut}/lists`, { recursive: true });
const index = { schema: 1, env, lists: [] };
// 2b. The `popunder` filters of each list (extension/hybrid/popunder.js).
const popunder = { schema: 1, lists: {}, notRepresented: [] };
const hash = createHash('sha256');
for ( const r of rulesets ) {
    if ( Array.isArray(r.urls) === false || r.urls.length === 0 ) { continue; }
    const raw = await fetchList({ env }, r);
    if ( typeof raw !== 'string' || raw === '' ) { throw new Error(`build-shadow-data: list ${r.id} is missing from the snapshot`); }
    const trusted = r.trusted === true || r.urls.every(u => u.startsWith(TRUSTED_PREFIX));
    const errors = [];
    const compiled = api.compileList({ name: r.id, raw, trusted }, errors);
    writeFileSync(`${shadowOut}/lists/${r.id}.txt`, compiled);
    // The same lines the engine is given: `!#if` blocks that are not for this build are left out.
    for ( const line of api.sfp.utils.preparser.prune(raw, env).split(/\r?\n/) ) {
        if ( line.includes('popunder') === false ) { continue; }
        const f = parsePopunderFilter(line);
        if ( f === undefined ) { continue; }
        if ( f === null ) { popunder.notRepresented.push({ list: r.id, filter: line.trim() }); continue; }
        (popunder.lists[r.id] ??= []).push({ ...f, raw: line.trim() });
    }
    hash.update(r.id).update(compiled);
    index.lists.push({ id: r.id, chars: compiled.length, rawChars: raw.length, trusted, compileErrors: errors.length });
}
const psl = readFileSync(resolve(arg('psl')));
writeFileSync(`${shadowOut}/psl.dat`, psl);
hash.update(psl);
for ( const f of readdirSync(`${engOut}/js`).sort() ) {
    if ( statSync(`${engOut}/js/${f}`).isFile() ) { hash.update(readFileSync(`${engOut}/js/${f}`)); }
}
// Cache key for engine snapshots stored by the extension.
index.dataId = hash.digest('hex').slice(0, 16);
writeFileSync(`${shadowOut}/index.json`, JSON.stringify(index, null, 1) + '\n');
writeFileSync(`${out}/hybrid/popunder.json`, JSON.stringify(popunder) + '\n');
console.log(`popunder: ${Object.values(popunder.lists).reduce((a, l) => a + l.length, 0)} filters in ${Object.keys(popunder.lists).length} lists, ${popunder.notRepresented.length} not represented`);
const total = index.lists.reduce((a, l) => a + l.chars, 0);
console.log(`shadow-data: ${index.lists.length} lists, ${(total / 1e6).toFixed(1)} MB compiled, dataId ${index.dataId}`);
