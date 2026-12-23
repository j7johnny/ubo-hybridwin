// Snapshot helper (network): make sure the raw snapshot also holds every list
// file that the FULL uBlock Origin preprocessor environment pulls in, not only
// the ones uBO Lite's environment needs. Runs upstream's own list fetcher.
// Usage (after an online upstream build in record mode):
//   UBH_FETCH_MODE=record UBH_RAW_DIR=<dir> node tools/record-lists.mjs --built <uBOLite.chromium dir> --rulesets <rulesets.json>
import './fetch-shim.mjs';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const built = resolve(arg('built'));
const rulesets = JSON.parse(readFileSync(resolve(arg('rulesets')), 'utf8'));
const { fetchList } = await import(pathToFileURL(`${built}/js/offscreen/fetch-list.js`).href);
export const UBO_ENV = [ 'ublock', 'chromium', 'user_stylesheet', 'native_css_has' ];
let failed = 0;
for ( const r of rulesets ) {
    if ( Array.isArray(r.urls) === false || r.urls.length === 0 ) { continue; }
    const text = await fetchList({ env: UBO_ENV }, r);
    if ( typeof text !== 'string' || text === '' ) { failed += 1; console.error(`record-lists: FAILED ${r.id}`); }
}
console.log(`record-lists: ${rulesets.length} rulesets, ${failed} failed`);
process.exit(failed ? 1 : 0);
