// HYB-POP-01: popunders. A page opens itself again in a new tab and sends the
// tab the user was on to an advertiser; uBlock Origin closes that old tab.
// Checked here: the conditions that make it a popunder, every case where the
// tab must stay, and that closed popups and popunders are counted and logged.
// Usage: node tests/hybrid/popunder.mjs [--ext <dir>] --out <json>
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
const report = { test: 'HYB-POP-01', checks };
setTimeout(( ) => { console.log('ERROR watchdog: test did not finish'); process.exit(3); }, 285000).unref();

// Filters used (both in the built-in lists): *$popunder,3p,domain=bs.to|burningseries.*
// and ||eagamerz.com^$popup. The second is a popup filter: on its own it does
// not make a popunder (differential case PU-001: the reference leaves the tab).
const AD = 'https://eagamerz.com/under';
const OTHER = 'https://other-site.test/under';
const SITE = 'https://pop-site.test/';
// In the built-in lists: ||adsession.com^$popup
const POPUP = 'https://adsession.com/landing';
const LISTED = 'https://bs.to/';
// under(url, delayMs): open this page again in a new tab, then send this tab to url.
// go(url): send this tab to url without opening anything.
const html = `<!doctype html><title>popunder</title>
<script>
function under(url, delay) { window.open(location.origin + '/?second'); setTimeout(function() { location.href = url; }, delay); }
function go(url) { location.href = url; }
</script>
<button id="ad" onclick="under('${AD}', 300)">ad</button>
<button id="other" onclick="under('${OTHER}', 300)">other</button>
<button id="own" onclick="under(location.origin + '/elsewhere', 300)">own</button>
<button id="late" onclick="under('${OTHER}', 11500)">late</button>
<button id="plain" onclick="go('${OTHER}')">plain</button>
<button id="popup" onclick="window.open('${POPUP}')">popup</button>
<button id="window" onclick="window.open('${OTHER}')">window</button>`;

const tls = ensureCerts(`${root}/.work/certs`, spec);
const fixture = await startFixture(spec, tls, {
    pages: { [SITE]: html, [LISTED]: html },
    hosts: [ 'pop-site.test' ],
});
const profile = `${root}/.profiles/popunder`;
rmSync(profile, { recursive: true, force: true });
let context;
try {
    const l = await launch({ profile, ext, proxy: { server: `http://127.0.0.1:${fixture.port}` }, args: [ `--ignore-certificate-errors-spki-list=${tls.spkiSha256}` ], developerMode: true });
    context = l.context;
    report.browserInfo = l.info;
    const sw = ( ) => l.serviceWorker();
    await sleep(5000);
    const id = await (await sw()).evaluate(( ) => chrome.runtime.id);
    const own = await context.newPage();
    await own.goto(`chrome-extension://${id}/hybrid/diag.html`);
    const lite = msg => own.evaluate(m => chrome.runtime.sendMessage(m), msg);

    // Press a button of the page, then say which tabs are left and where they are.
    const press = async (pageURL, button, waitMs = 3000) => {
        const keep = new Set(context.pages());
        const page = await context.newPage();
        await page.goto(pageURL, { waitUntil: 'load' });
        await sleep(1200);
        await page.click(`#${button}`, { noWaitAfter: true });
        await sleep(waitMs);
        const left = context.pages().filter(p => keep.has(p) === false && p.isClosed() === false);
        const result = { oldTabClosed: page.isClosed(), urls: left.map(p => p.url()) };
        for ( const p of left ) { await p.close().catch(( ) => {}); }
        return result;
    };
    const data = await (await sw()).evaluate(async ( ) => ({ filters: (await hybridPopunder.filtersInForce()).length, scripts: (await chrome.scripting.getRegisteredContentScripts()).find(s => s.id === 'prevent-popup')?.js ?? [] }));
    report.data = data;
    check('probe-runs-right-before-ubo-lites-popup-script', data.scripts.indexOf('hybrid/cs/popunder-probe.js') !== -1 && data.scripts.indexOf('hybrid/cs/popunder-probe.js') === data.scripts.indexOf('js/scripting/prevent-popup.js') - 1 && data.filters > 0, JSON.stringify(data));

    // The logger is listening from here on (as if its page were open).
    const readLog = async ( ) => (await (await sw()).evaluate(( ) => hybridLogger.handle({ what: 'readAll', ownerId: 'popunder-test', tabIdsToken: '' }))).entries.map(e => JSON.parse(e));
    await readLog();
    await sleep(6000);

    const r = {};
    r.popunderFilter = await press(LISTED, 'other');
    check('old-tab-on-a-site-with-a-popunder-filter-is-closed', r.popunderFilter.oldTabClosed === true && r.popunderFilter.urls.length === 1 && r.popunderFilter.urls[0].startsWith(LISTED), JSON.stringify(r.popunderFilter));
    r.noFilter = await press(SITE, 'other');
    check('no-filter-no-closing', r.noFilter.oldTabClosed === false && r.noFilter.urls.some(u => u === OTHER), JSON.stringify(r.noFilter));
    r.popupFilterOnly = await press(SITE, 'ad');
    check('a-popup-filter-alone-does-not-make-a-popunder', r.popupFilterOnly.oldTabClosed === false && r.popupFilterOnly.urls.some(u => u === AD), JSON.stringify(r.popupFilterOnly));
    r.firstParty = await press(LISTED, 'own');
    check('first-party-address-is-not-what-the-filter-is-for', r.firstParty.oldTabClosed === false, JSON.stringify(r.firstParty));
    r.plain = await press(LISTED, 'plain');
    check('going-there-without-opening-a-tab-is-not-a-popunder', r.plain.oldTabClosed === false && r.plain.urls.some(u => u === OTHER), JSON.stringify(r.plain));
    r.late = await press(LISTED, 'late', 14500);
    check('after-ten-seconds-it-is-not-a-popunder-any-more', r.late.oldTabClosed === false && r.late.urls.some(u => u === OTHER), JSON.stringify(r.late));

    // No filtering on the site the user is on: nothing is closed.
    await lite({ what: 'setFilteringMode', hostname: 'bs.to', level: 0 });
    await sleep(2500);
    r.trusted = await press(LISTED, 'other');
    check('nothing-closed-for-a-site-with-no-filtering', r.trusted.oldTabClosed === false, JSON.stringify(r.trusted));
    await lite({ what: 'setFilteringMode', hostname: 'bs.to', level: 3 });
    await sleep(2500);

    // uBO Lite's own setting for popups governs this too.
    await lite({ what: 'setPopupBlockMode', state: false });
    await sleep(2500);
    r.off = await press(LISTED, 'other');
    check('follows-ubo-lites-popup-setting', r.off.oldTabClosed === false, JSON.stringify(r.off));
    await lite({ what: 'setPopupBlockMode', state: true });
    await sleep(2500);
    r.onAgain = await press(LISTED, 'other');
    check('closed-again-once-the-setting-is-back', r.onAgain.oldTabClosed === true, JSON.stringify(r.onAgain));

    // Popups: closed by uBO Lite; counted on the panel of the tab that opened
    // them and listed in the logger.
    {
        const page = await context.newPage();
        await page.goto(SITE, { waitUntil: 'load' });
        await sleep(1200);
        const tabId = await (await sw()).evaluate(async u => (await chrome.tabs.query({})).find(t => t.url === u)?.id, SITE);
        const count = async ( ) => (await (await sw()).evaluate(t => hybridPopup.getData(t), tabId)).popupBlockedCount;
        const before = await count();
        await readLog();
        await page.click('#popup', { noWaitAfter: true });
        await sleep(3000);
        await page.click('#window', { noWaitAfter: true });
        await sleep(2500);
        const others = context.pages().filter(p => p !== page && p !== own && p.isClosed() === false).map(p => p.url());
        const after = await count();
        const log = (await readLog()).filter(e => e.type === 'popup');
        r.popup = { before, after, others, log: log.map(e => ({ url: e.url, tabId: e.tabId === tabId, tab: e.tabHostname, raw: e.filter?.raw })) };
        check('closed-popup-is-counted-on-the-panel', before === 0 && after === 1 && others.includes(POPUP) === false && others.includes(OTHER), JSON.stringify(r.popup));
        check('closed-popup-is-in-the-logger-with-its-filter', log.length === 1 && log[0].url === POPUP && log[0].tabId === tabId && log[0].tabHostname === 'pop-site.test' && /adsession\.com/.test(log[0].filter?.raw ?? '') && /^\[/.test(log[0].filter.raw) === false, JSON.stringify(r.popup));
        for ( const p of context.pages() ) { if ( p !== own && p.isClosed() === false ) { await p.close().catch(( ) => {}); } }
    }
    // The "no popups" switch closes any new window; its entry names the switch,
    // and a window a popup filter would have closed too is counted once.
    {
        const page = await context.newPage();
        await page.goto(SITE, { waitUntil: 'load' });
        await sleep(1200);
        const tabId = await (await sw()).evaluate(async u => (await chrome.tabs.query({})).find(t => t.url === u)?.id, SITE);
        const toggle = state => sw().then(w => w.evaluate(([ t, s ]) => hybridPopup.handle({ what: 'toggleHostnameSwitch', tabId: t, name: 'no-popups', hostname: 'pop-site.test', state: s }), [ tabId, state ]));
        await toggle(true);
        await sleep(3500);
        await readLog();
        await page.click('#window', { noWaitAfter: true });
        await sleep(2500);
        await page.click('#popup', { noWaitAfter: true });
        await sleep(3000);
        const others = context.pages().filter(p => p !== page && p !== own && p.isClosed() === false).map(p => p.url());
        const count = (await (await sw()).evaluate(t => hybridPopup.getData(t), tabId)).popupBlockedCount;
        const log = (await readLog()).filter(e => e.type === 'popup');
        r.bySwitch = { others, count, log: log.map(e => ({ url: e.url, filter: e.filter })) };
        check('popup-closed-by-the-switch-is-logged-as-the-switch', others.length === 0 && log.length === 2 && log[0].url === OTHER && log.every(e => e.filter?.source === 'switch' && e.filter.raw === 'no-popups: pop-site.test true'), JSON.stringify(r.bySwitch));
        check('counted-once-when-switch-and-filter-both-apply', count === 2, JSON.stringify(r.bySwitch));
        await toggle(false);
        await sleep(2500);
        for ( const p of context.pages() ) { if ( p !== own && p.isClosed() === false ) { await p.close().catch(( ) => {}); } }
    }
    // A popunder, with the logger listening.
    {
        await readLog();
        r.logged = await press(LISTED, 'other');
        const log = (await readLog()).filter(e => e.type === 'popunder');
        r.loggedEntries = log.map(e => ({ url: e.url, tab: e.tabHostname, raw: e.filter?.raw }));
        check('closed-popunder-is-in-the-logger-with-its-filter', r.logged.oldTabClosed === true && log.length === 1 && log[0].url === OTHER && log[0].tabHostname === 'bs.to' && /\$popunder.*bs\.to/.test(log[0].filter?.raw ?? ''), JSON.stringify(r.loggedEntries));
    }

    report.results = r;
    report.state = await (await sw()).evaluate(( ) => hybridPopunder.state());
    check('reasons-recorded', report.state.closed.length === 3 && report.state.closed.every(c => c.why === 'popunder filter') && report.state.closed.at(-1).logged === true && report.state.counted.length === 1, JSON.stringify(report.state));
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
console.log(`SUMMARY hybrid.popunder: ${JSON.stringify({ browser: report.browserInfo?.version, brands: report.browserInfo?.brands, checks: checks.length, failed: report.failed, failedIds: checks.filter(c => c.pass === false).map(c => c.id), error: report.error ?? null })}`);
process.exit(report.failed ? 1 : 0);
