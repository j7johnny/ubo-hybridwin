// HYB-PICK-01: the element picker, driven as a user drives it: started from
// the context menu entry, an element pressed, "Create" pressed.
// Usage: node tests/hybrid/picker.mjs [--ext <dir>] --out <json>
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
const report = { test: 'HYB-PICK-01', checks };
setTimeout(( ) => { console.log('ERROR watchdog: test did not finish'); process.exit(3); }, 240000).unref();

const SITE = 'https://pick-site.test/';
const html = `<!doctype html><title>picker</title>
<style>body { margin: 0; } #promo { width: 320px; height: 140px; background: #bbb; margin: 40px; } #text { margin: 40px; }</style>
<div id="promo" class="promo-box-x7">promo</div>
<p id="text">text that stays</p>`;

const tls = ensureCerts(`${root}/.work/certs`, spec);
const fixture = await startFixture(spec, tls, { pages: { [SITE]: html, 'https://other-pick.test/': html }, hosts: [ 'pick-site.test', 'other-pick.test' ] });
const profile = `${root}/.profiles/picker`;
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

    const page = await context.newPage();
    const state = async p => p.evaluate(( ) => ({
        promo: getComputedStyle(document.getElementById('promo')).display !== 'none',
        text: getComputedStyle(document.getElementById('text')).display !== 'none',
    }));
    const visit = async (p, url) => { await p.goto(url, { waitUntil: 'load' }); await sleep(1500); return state(p); };
    const before = await visit(page, SITE);
    await page.bringToFront();
    const tabId = await (await sw()).evaluate(async url => (await chrome.tabs.query({})).find(t => t.url === url).id, SITE);

    // Started the way the context menu entry "Block element…" starts it.
    await (await sw()).evaluate(t => hybridCommands.menuClick('hybrid-blockElement', t), tabId);
    let ui;
    for ( let i = 0; i < 40 && ui === undefined; i++ ) { await sleep(250); ui = page.frames().find(f => f.url().includes('picker-ui.html')); }
    check('picker-opens-in-the-page', before.promo && before.text && ui !== undefined, JSON.stringify({ before, frames: page.frames().map(f => f.url().slice(0, 60)) }));
    if ( ui === undefined ) { throw new Error('the picker did not open'); }
    await ui.waitForSelector('svg#overlay', { timeout: 8000 });
    await sleep(800);

    // Press the element, as a user would.
    const box = await page.evaluate(( ) => { const r = document.getElementById('promo').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    await page.mouse.move(box.x, box.y);
    await sleep(300);
    await page.mouse.click(box.x, box.y);
    await ui.waitForFunction(( ) => document.querySelector('#create').disabled === false, null, { timeout: 8000 }).catch(( ) => {});
    const offered = await ui.evaluate(( ) => ({ filter: document.querySelector('textarea')?.value ?? '', canCreate: document.querySelector('#create').disabled === false }));
    report.offered = offered;
    check('pressing-an-element-offers-a-filter-for-it', offered.canCreate && /promo/.test(offered.filter), JSON.stringify(offered));
    await ui.click('#create');
    await sleep(1500);
    const afterCreate = await state(page);
    check('created-filter-hides-the-element-at-once', afterCreate.promo === false && afterCreate.text === true, JSON.stringify(afterCreate));
    const stored = await lite({ what: 'customFiltersFromHostname', hostname: 'pick-site.test' });
    report.stored = stored;
    check('filter-is-kept-for-the-site', JSON.stringify(stored ?? null).includes('promo'), JSON.stringify(stored));

    const afterReload = await visit(page, SITE);
    check('still-hidden-after-a-reload', afterReload.promo === false && afterReload.text === true, JSON.stringify(afterReload));
    const p2 = await context.newPage();
    const elsewhere = await visit(p2, 'https://other-pick.test/');
    await p2.close();
    check('other-sites-are-not-affected', elsewhere.promo === true, JSON.stringify(elsewhere));

    // The per-site switch "no cosmetic filtering" is over the user's own filters too.
    await (await sw()).evaluate(t => hybridPopup.handle({ what: 'toggleHostnameSwitch', name: 'no-cosmetic-filtering', hostname: 'pick-site.test', state: true, tabId: t }), tabId);
    await sleep(2500);
    const switchedOff = await visit(page, SITE);
    check('no-cosmetic-filtering-shows-it-again', switchedOff.promo === true, JSON.stringify(switchedOff));
    await (await sw()).evaluate(t => hybridPopup.handle({ what: 'toggleHostnameSwitch', name: 'no-cosmetic-filtering', hostname: 'pick-site.test', state: false, tabId: t }), tabId);
    await sleep(2500);
    const switchedOn = await visit(page, SITE);
    check('hidden-again-with-the-switch-off', switchedOn.promo === false, JSON.stringify(switchedOn));

    // Taking the filter away brings the element back.
    const selectors = Array.isArray(stored) ? stored : (stored?.selectors ?? []);
    await lite({ what: 'removeCustomFilters', hostname: 'pick-site.test', selectors });
    await sleep(1500);
    const removed = await visit(page, SITE);
    check('element-is-back-once-the-filter-is-removed', removed.promo === true, JSON.stringify({ removed, selectors }));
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
console.log(`SUMMARY hybrid.picker: ${JSON.stringify({ browser: report.browserInfo?.version, brands: report.browserInfo?.brands, offered: report.offered, checks: checks.length, failed: report.failed, failedIds: checks.filter(c => c.pass === false).map(c => c.id), error: report.error ?? null })}`);
process.exit(report.failed ? 1 : 0);
