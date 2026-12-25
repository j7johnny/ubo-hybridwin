// HYB-MISC-01: requests that do not come from a page in the usual way.
// - a resource the browser already holds in its cache when a rule arrives;
// - requests made by a page's service worker;
// - requests made by a dedicated worker.
// Usage: node tests/hybrid/misc.mjs [--ext <dir>] --out <json>
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureCerts } from '../diff/make-certs.mjs';
import { startFixture } from '../diff/fixture-proxy.mjs';
import { launch } from '../lib/launch.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const out = resolve(arg('out'));
const ext = resolve(arg('ext') ?? process.env.HYBRID_EXT ?? `${root}/dist/hybrid-chromium`);
const spec = JSON.parse(readFileSync(`${root}/tests/diff/cases.json`, 'utf8'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const checks = [];
const check = (id, pass, detail) => {
    checks.push({ id, pass: pass === true, detail: detail === undefined ? undefined : String(detail).slice(0, 500) });
    console.log(`${pass === true ? 'PASS' : 'FAIL'} ${id}${pass === true ? '' : ` — ${String(detail ?? '').slice(0, 500)}`}`);
};
const report = { test: 'HYB-MISC-01', checks };
setTimeout(( ) => { console.log('ERROR watchdog: test did not finish'); process.exit(3); }, 240000).unref();

const CACHE_SITE = 'https://cache-site.test/';
const KEPT = 'https://img.other-site.test/cached/kept.png';
const SW_SITE = 'https://sw-site.test/';
// In the built-in lists: ||google-analytics.com^ (EasyPrivacy and others).
const TRACKER = 'https://www.google-analytics.com/collect?from=';
const OWN = 'https://sw-site.test/own.js?from=';
const tryFetch = `const tryFetch = async u => { try { await fetch(u, { mode: 'no-cors' }); return 'ok'; } catch { return 'blocked'; } };`;
const swJs = `${tryFetch}
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('message', async e => {
    e.source.postMessage({ tracker: await tryFetch('${TRACKER}sw'), own: await tryFetch('${OWN}sw') });
});`;
const workerJs = `${tryFetch}
self.onmessage = async () => { self.postMessage({ tracker: await tryFetch('${TRACKER}worker'), own: await tryFetch('${OWN}worker') }); };`;
const swPage = `<!doctype html><title>workers</title>
<script>
window.results = {};
navigator.serviceWorker.addEventListener('message', e => { window.results.sw = e.data; });
navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then(reg => { reg.active.postMessage('go'); }).catch(e => { window.results.sw = { error: String(e) }; });
const w = new Worker('/worker.js');
w.onmessage = e => { window.results.worker = e.data; };
w.onerror = e => { window.results.worker = { error: String(e.message) }; };
w.postMessage('go');
</script>`;

const tls = ensureCerts(`${root}/.work/certs`, spec);
const fixture = await startFixture(spec, tls, {
    pages: { [CACHE_SITE]: `<!doctype html><title>cache</title><img id="kept" src="${KEPT}">`, [SW_SITE]: swPage },
    scripts: { [`${SW_SITE}sw.js`]: swJs, [`${SW_SITE}worker.js`]: workerJs },
    hosts: [ 'cache-site.test', 'img.other-site.test', 'sw-site.test' ],
});
const profile = `${root}/.profiles/misc`;
rmSync(profile, { recursive: true, force: true });
let context;
try {
    const l = await launch({ profile, ext, proxy: { server: `http://127.0.0.1:${fixture.port}` }, args: [ `--ignore-certificate-errors-spki-list=${tls.spkiSha256}` ], developerMode: true });
    context = l.context;
    report.browserInfo = l.info;
    const sw = ( ) => l.serviceWorker();
    await sleep(5000);

    // 1. Cache. One tab throughout, as a user reloading a page.
    const page = await context.newPage();
    const visit = async ( ) => {
        fixture.take();
        await page.goto(CACHE_SITE, { waitUntil: 'load' });
        await sleep(800);
        const shown = await page.evaluate(( ) => document.getElementById('kept').naturalWidth > 0);
        return { shown, askedServer: fixture.take().includes(KEPT) };
    };
    const c = { first: await visit(), second: await visit() };
    check('image-is-kept-by-the-browser', c.first.shown && c.first.askedServer && c.second.shown && c.second.askedServer === false, JSON.stringify(c));
    await (await sw()).evaluate(( ) => hybridDyn.setRules('cache-site.test img.other-site.test * block'));
    c.afterRule = await visit();
    check('rule-applies-to-what-is-already-cached', c.afterRule.shown === false && c.afterRule.askedServer === false, JSON.stringify(c.afterRule));
    await (await sw()).evaluate(( ) => hybridDyn.setRules(''));
    c.afterRemoval = await visit();
    check('cached-image-is-back-once-the-rule-is-gone', c.afterRemoval.shown === true, JSON.stringify(c.afterRemoval));
    // The same without leaving the document: an image the open document already
    // holds is handed out again by the page itself, without a request being made
    // (so no extension can see it); a fresh address is a request, and is stopped.
    // Recorded as measured; the reload above is what a rule can be relied on for.
    await (await sw()).evaluate(( ) => hybridDyn.setRules('cache-site.test img.other-site.test * block'));
    await sleep(1500);
    const probe = src => page.evaluate(src => new Promise(res => { const i = new Image(); i.onload = ( ) => res('shown'); i.onerror = ( ) => res('blocked'); i.src = src; }), src);
    c.sameDocument = { alreadyHeld: await probe(KEPT), freshAddress: await probe(`${KEPT}?fresh`) };
    check('a-new-request-from-the-open-document-is-stopped', c.sameDocument.freshAddress === 'blocked', JSON.stringify(c.sameDocument));
    await (await sw()).evaluate(( ) => hybridDyn.setRules(''));
    report.cache = c;

    // 2. Service worker and dedicated worker of a page.
    const p2 = await context.newPage();
    fixture.take();
    await p2.goto(SW_SITE, { waitUntil: 'load' });
    await p2.waitForFunction(( ) => window.results.sw !== undefined && window.results.worker !== undefined, null, { timeout: 15000 }).catch(( ) => {});
    const w = await p2.evaluate(( ) => window.results);
    const reached = fixture.take().filter(u => u.includes('from='));
    report.workers = { results: w, reached };
    check('service-worker-requests-are-filtered', w.sw?.tracker === 'blocked' && w.sw?.own === 'ok' && reached.includes(`${TRACKER}sw`) === false && reached.includes(`${OWN}sw`), JSON.stringify(report.workers));
    check('dedicated-worker-requests-are-filtered', w.worker?.tracker === 'blocked' && w.worker?.own === 'ok' && reached.includes(`${TRACKER}worker`) === false, JSON.stringify(report.workers));
    // A firewall rule of the user's applies to the service worker's requests too.
    await (await sw()).evaluate(( ) => hybridDyn.setRules('sw-site.test sw-site.test * block'));
    await p2.evaluate(( ) => { window.results.sw = undefined; return navigator.serviceWorker.ready.then(reg => { reg.active.postMessage('go'); }); });
    await p2.waitForFunction(( ) => window.results.sw !== undefined, null, { timeout: 10000 }).catch(( ) => {});
    const w2 = await p2.evaluate(( ) => window.results.sw);
    report.workers.withOwnRule = w2;
    check('own-firewall-rule-reaches-the-service-worker', w2?.own === 'blocked', JSON.stringify(w2));
    await (await sw()).evaluate(( ) => hybridDyn.setRules(''));
} catch (e) {
    report.error = String(e?.stack ?? e).slice(0, 1200);
} finally {
    if ( context ) { await context.close().catch(() => {}); }
    await fixture.close();
}
report.failed = checks.filter(c => c.pass === false).length + (report.error ? 1 : 0);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 1));
if ( report.error ) { console.log(`ERROR ${report.error}`); }
console.log(`SUMMARY hybrid.misc: ${JSON.stringify({ browser: report.browserInfo?.version, brands: report.browserInfo?.brands, cache: report.cache, workers: report.workers?.results, checks: checks.length, failed: report.failed, failedIds: checks.filter(c => c.pass === false).map(c => c.id), error: report.error ?? null })}`);
process.exit(report.failed ? 1 : 0);
