// Shadow Engine test: runs the Hybrid extension against the HTTPS fixture and
// checks what the diagnostics log records.
// Usage: node tests/hybrid/shadow.mjs [--ext <unpacked dir>] --out <json>
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureCerts } from '../diff/make-certs.mjs';
import { startFixture } from '../diff/fixture-proxy.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const ext = resolve(arg('ext') ?? process.env.HYBRID_EXT ?? `${root}/dist/hybrid-chromium`);
const out = resolve(arg('out'));
if ( existsSync(`${ext}/hybrid/diag-sw.js`) === false ) { console.error(`No Hybrid extension with diagnostics at ${ext}`); process.exit(2); }
const spec = JSON.parse(readFileSync(`${root}/tests/diff/cases.json`, 'utf8'));
const net = spec.cases.filter(c => c.kind === 'network');
const profile = `${root}/.profiles/hybrid-shadow`;
rmSync(profile, { recursive: true, force: true });

const checks = [];
const check = (id, pass, detail) => { checks.push({ id, pass: pass === true, detail: detail === undefined ? undefined : String(detail).slice(0, 300) }); };
const report = { test: 'HYB-SHADOW-01', checks, cases: {} };
const strip = url => { const q = url.search(/[?#]/); return q === -1 ? url : `${url.slice(0, q)}?…`; };

const tls = ensureCerts(`${root}/.work/certs`, spec);
const fixture = await startFixture(spec, tls);
const context = await chromium.launchPersistentContext(profile, {
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chromium' }),
    headless: true, locale: arg('locale') ?? 'en-US',
    ...(arg('screenshot') ? { deviceScaleFactor: 2, viewport: { width: 1180, height: 760 } } : {}),
    proxy: { server: `http://127.0.0.1:${fixture.port}` },
    args: [
        `--ignore-certificate-errors-spki-list=${tls.spkiSha256}`,
        `--disable-extensions-except=${ext}`, `--load-extension=${ext}`,
    ],
});
const getSW = async () => context.serviceWorkers()[0] ?? context.waitForEvent('serviceworker', { timeout: 15000 });
const diag = async (fn, a) => (await getSW()).evaluate(([ fn, a ]) => globalThis.hybridDiag[fn](a), [ fn, a ]);
const loadAll = async () => {
    fixture.take();
    for ( const pageURL of fixture.pageURLs ) {
        const page = await context.newPage();
        await page.goto(pageURL, { waitUntil: 'load' });
        await page.waitForTimeout(1200);
        await page.close();
    }
    await new Promise(r => setTimeout(r, 1500));
    return new Set(fixture.take());
};

try {
    let sw = await getSW();
    report.browser = context.browser()?.version() ?? null;
    const extId = new URL(sw.url()).host;
    await new Promise(r => setTimeout(r, 3000)); // first-run setup of the extension

    // Entity-domain rules are switched off first, so that the gap they close
    // is visible to the Shadow Engine; step 5b switches them back on.
    await (await getSW()).evaluate(() => globalThis.hybridEntity.setEnabled(false));

    // 1. Off by default: nothing is observed.
    let st = await diag('getState');
    check('off-by-default', st.enabled === false && st.listening === false, JSON.stringify(st));
    await loadAll();
    st = await diag('getState');
    check('nothing-logged-while-off', st.logged === 0 && st.match.count === 0, `logged=${st.logged} matched=${st.match.count}`);

    // 2. Enable: engine builds from the shipped pre-compiled lists.
    st = await diag('setEnabled', true);
    const first = await diag('whenEngineReady');
    report.engineFirstLoad = first;
    check('engine-ready', first.ready === true && first.filterCount > 50000, JSON.stringify(first));
    check('engine-built-from-compiled-lists', first.source === 'compiled-lists', first.source);

    // 3. Observe the fixture.
    const reached = await loadAll();
    const log = await diag('getLog', { limit: 2000 });
    report.logSize = log.length;
    const byUrl = new Map(log.map(e => [ `${e.top}|${e.url}`, e ]));
    for ( const c of net ) {
        const top = new URL(c.page ?? spec.page).hostname;
        const e = byUrl.get(`${top}|${strip(c.url)}`);
        report.cases[c.id] = e
            ? { shadow: e.shadow, filter: e.filter, actual: e.actual, dnr: e.dnr, cls: e.cls, reachedServer: reached.has(c.url) }
            : { missing: true, reachedServer: reached.has(c.url) };
    }
    const rc = report.cases;
    check('every-case-logged', net.every(c => rc[c.id].missing !== true), net.filter(c => rc[c.id].missing).map(c => c.id).join(','));
    // What the log says happened must match what the fixture server saw.
    const mismatched = net.filter(c => {
        const r = rc[c.id];
        if ( r.missing ) { return true; }
        const blocked = r.actual === 'blocked' || r.actual === 'redirected';
        return blocked === r.reachedServer;
    }).map(c => c.id);
    check('logged-outcome-matches-server', mismatched.length === 0, mismatched.join(','));
    check('agree-block-detected', rc['NET-001']?.cls === 'agree-block' && rc['NET-001']?.shadow === 1, JSON.stringify(rc['NET-001']));
    check('agree-allow-detected', rc['NET-004']?.cls === 'agree-allow' && rc['NET-004']?.shadow === 0, JSON.stringify(rc['NET-004']));
    check('dnr-rule-attributed', Boolean(rc['NET-001']?.dnr?.rulesetId), JSON.stringify(rc['NET-001']?.dnr));
    // The entity-domain filter: full engine blocks, DNR cannot express it.
    check('gap-detected-as-dnr-missed', rc['NET-013']?.cls === 'dnr-missed' && rc['NET-013']?.shadow === 1, JSON.stringify(rc['NET-013']));
    check('gap-control-not-flagged', rc['NET-014']?.cls === 'agree-allow', JSON.stringify(rc['NET-014']));
    check('query-strings-not-logged', log.every(e => /[?#]./.test(e.url.replace(/\?…$/, '')) === false), log.find(e => /[?#]./.test(e.url.replace(/\?…$/, '')))?.url);

    st = await diag('getState');
    report.countersAfterFixture = st.counters;
    report.match = st.match;

    // 3b. The shareable summary names the filter behind the gap but no page.
    const summary = await diag('getSummary');
    report.summary = { totals: summary.totals, dnrMissed: summary.dnrMissed.top.map(m => `${m.count}x ${m.filter} [${m.type}]`) };
    const text = JSON.stringify(summary);
    check('summary-lists-missed-filter', summary.dnrMissed.top.some(m => (m.filter ?? '').includes('gamezop.com')), text.slice(0, 200));
    check('summary-has-no-page-address', text.includes('fixture-site.test') === false && text.includes('https://') === false, (/[^"]*(fixture-site\.test|https:\/\/)[^"]*/.exec(text) ?? [])[0]);

    // 4. Diagnostics page renders the log without errors.
    const errors = [];
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
    page.on('console', m => { if ( m.type() === 'error' ) { errors.push(m.text().slice(0, 200)); } });
    await page.goto(`chrome-extension://${extId}/hybrid/diag.html`, { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    const rows = await page.locator('#rows tr').count();
    check('diag-page-renders', errors.length === 0 && rows > 0, `rows=${rows} ${errors.join(' | ')}`);
    if ( arg('screenshot') ) { await page.screenshot({ path: resolve(arg('screenshot')) }); }
    await page.close();
    const privacy = await context.newPage();
    const pres = await privacy.goto(`chrome-extension://${extId}/hybrid/privacy.html`).catch(e => null);
    check('privacy-page-present', pres !== null && (await privacy.title()).includes('Privacy'));
    await privacy.close();

    // 5. Service worker restart: engine comes back from its snapshot and keeps logging.
    const helper = await context.newPage();
    const cdp = await context.newCDPSession(helper);
    await cdp.send('ServiceWorker.enable');
    await cdp.send('ServiceWorker.stopAllWorkers');
    await new Promise(r => setTimeout(r, 1500));
    report.workersAfterStop = context.serviceWorkers().length;
    await helper.close();
    await loadAll();
    const after = await diag('whenEngineReady');
    report.engineAfterRestart = after;
    check('engine-restored-from-snapshot', after.ready === true && after.source === 'snapshot', JSON.stringify(after));
    const log2 = await diag('getLog', { limit: 2000 });
    check('log-survives-restart-and-grows', log2.length > log.length, `${log.length} -> ${log2.length}`);
    const again = log2.filter(e => e.url === strip(net.find(c => c.id === 'NET-013').url) && e.top === 'gplinks.co');
    check('gap-detected-after-restart', again.length >= 2 && again.at(-1).cls === 'dnr-missed', `${again.length} entries`);

    // 5b. With entity-domain rules on, the same request is blocked and the
    //     Shadow Engine now agrees.
    await (await getSW()).evaluate(() => globalThis.hybridEntity.setEnabled(true));
    await loadAll();
    await loadAll();
    const log3 = await diag('getLog', { limit: 2000 });
    const fixed = log3.filter(e => e.url === strip(net.find(c => c.id === 'NET-013').url) && e.top === 'gplinks.co').at(-1);
    report.gapAfterFix = fixed ? { cls: fixed.cls, actual: fixed.actual, dnr: fixed.dnr } : null;
    check('gap-closed-by-entity-rules', fixed?.cls === 'agree-block' && fixed?.dnr?.rulesetId === '_dynamic', JSON.stringify(report.gapAfterFix));

    // 6. Turning it off erases everything and stops observing.
    st = await diag('setEnabled', false);
    check('off-clears-log', st.enabled === false && st.listening === false && st.logged === 0, JSON.stringify(st.counters));
    sw = await getSW();
    const leftovers = await sw.evaluate(async () => ({
        local: Object.keys(await chrome.storage.local.get(null)).filter(k => k.startsWith('hybrid.diag.')),
        session: Object.keys(await chrome.storage.session.get(null)).filter(k => k.startsWith('hybrid.diag.')),
    }));
    check('off-removes-stored-data', leftovers.session.length === 0 && leftovers.local.every(k => k === 'hybrid.diag.enabled' || k === 'hybrid.diag.fullUrls'), JSON.stringify(leftovers));
    await loadAll();
    st = await diag('getState');
    check('nothing-logged-after-off', st.logged === 0, `logged=${st.logged}`);
} catch (e) {
    report.error = String(e?.stack ?? e).slice(0, 1500);
} finally {
    await context.close();
    await fixture.close();
}
report.failed = checks.filter(c => c.pass === false).length + (report.error ? 1 : 0);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 1));
for ( const c of checks ) { console.log(`${c.pass ? 'PASS' : 'FAIL'} ${c.id}${c.pass ? '' : ` — ${c.detail ?? ''}`}`); }
if ( report.error ) { console.log(`ERROR ${report.error}`); }
process.exit(report.failed ? 1 : 0);
