// HYB-SWITCH-01: the per-site switches of uBlock Origin's popup panel.
// A local page exercises each switch: fonts, scripts (external, inline,
// <noscript>), large media around the size limit, cosmetic filtering, popups.
// Usage: node tests/hybrid/switches.mjs [--ext <dir>] --out <json>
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
const report = { test: 'HYB-SWITCH-01', checks };
setTimeout(( ) => { console.log('ERROR watchdog: test did not finish'); process.exit(3); }, 280000).unref();

const SITE = 'https://switch-site.test/';
const SUB = 'https://sub.switch-site.test/';
const FONT = 'https://fonts.other-site.test/a.woff2';
const APP_JS = 'https://switch-site.test/app.js';
const LIB_JS = 'https://cdn.other-site.test/lib.js';
const SIZES = [ 900, 51199, 51200, 200000 ];
const html = `<!doctype html><title>switches</title>
<style>@font-face { font-family: f1; src: url(${FONT}); } body { font-family: f1, sans-serif; }</style>
<p>text that needs the font</p>
<noscript><p id="ns">shown without scripts</p></noscript>
<script>document.documentElement.dataset.inline = '1';</script>
<script src="${APP_JS}"></script>
<script src="${LIB_JS}"></script>
${SIZES.map(n => `<img id="img${n}" src="https://img.other-site.test/sized/${n}.png">`).join('\n')}
<div class="sponsored-ad" id="cos">generic cosmetic target</div>
<div id="mine">target of a filter the user wrote</div>
<a id="link" href="https://popup-target.test/landing" target="_blank">a normal link</a>
<button id="opener">open</button>
<script>document.getElementById('opener').addEventListener('click', () => window.open('https://popup-ad.test/ad'));</script>`;

const tls = ensureCerts(`${root}/.work/certs`, spec);
const fixture = await startFixture(spec, tls, {
    pages: { [SITE]: html, [SUB]: html },
    hosts: [ 'switch-site.test', 'sub.switch-site.test', 'fonts.other-site.test', 'cdn.other-site.test', 'img.other-site.test', 'popup-target.test', 'popup-ad.test' ],
});
const profile = `${root}/.profiles/switches`;
rmSync(profile, { recursive: true, force: true });
let context;
try {
    const l = await launch({ profile, ext, proxy: { server: `http://127.0.0.1:${fixture.port}` }, args: [ `--ignore-certificate-errors-spki-list=${tls.spkiSha256}` ], developerMode: true });
    context = l.context;
    report.browserInfo = l.info;
    const sw = ( ) => l.serviceWorker();
    await sleep(5000);
    const page = await context.newPage();
    const visit = async (url = SITE) => {
        fixture.take();
        await page.goto(url, { waitUntil: 'load' }).catch(() => {});
        await sleep(1800);
        const seen = new Set(fixture.take());
        if ( await page.evaluate(() => document.getElementById('cos') === null) ) { throw new Error(`page did not load: ${page.url()} title=${await page.title()} html=${(await page.content()).slice(0, 300)}`); }
        const dom = await page.evaluate(sizes => ({
            inline: document.documentElement.dataset.inline === '1',
            noscriptShown: document.querySelector('#ns') !== null,
            images: Object.fromEntries(sizes.map(n => [ n, document.getElementById(`img${n}`).naturalWidth > 0 ])),
            cosmeticHidden: getComputedStyle(document.getElementById('cos')).display === 'none',
            mineHidden: getComputedStyle(document.getElementById('mine')).display === 'none',
        }), SIZES);
        return { seen, ...dom };
    };
    const tabId = async ( ) => (await sw()).evaluate(async u => (await chrome.tabs.query({})).find(t => t.url === u)?.id, page.url());
    const data = async ( ) => (await sw()).evaluate(t => hybridPopup.getData(t), await tabId());
    const toggle = async (name, state, o = {}) => (await sw()).evaluate(([ t, n, s, o2 ]) => hybridPopup.handle({ what: 'toggleHostnameSwitch', tabId: t, name: n, hostname: o2.hostname ?? 'switch-site.test', deep: o2.deep === true, state: s, persist: o2.persist === true }), [ await tabId(), name, state, o ]);
    const setRules = text => sw().then(w => w.evaluate(t => hybridDyn.setRules(t), text));
    const settle = ( ) => sleep(1500);
    // A real press at the element's position. Unlike page.click(), this does not wait
    // for what the press sets off (a new tab that the extension may close at once).
    const press = async sel => {
        const target = page.locator(sel);
        await target.scrollIntoViewIfNeeded();
        const box = await target.boundingBox();
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    };

    let v = await visit();
    check('baseline-everything-loads', v.seen.has(FONT) && v.seen.has(APP_JS) && v.seen.has(LIB_JS) && v.inline && v.noscriptShown === false && Object.values(v.images).every(Boolean) && v.cosmeticHidden,
        JSON.stringify({ font: v.seen.has(FONT), app: v.seen.has(APP_JS), lib: v.seen.has(LIB_JS), inline: v.inline, ns: v.noscriptShown, images: v.images, cos: v.cosmeticHidden }));

    // no-remote-fonts, through the panel's own button.
    const panel = await context.newPage();
    const errors = [];
    panel.on('pageerror', e => errors.push(String(e)));
    await panel.goto(`chrome-extension://${l.extensionId}/hybrid/ubo/popup-fenix.html?tabId=${await tabId()}`);
    await panel.waitForSelector('#no-remote-fonts', { state: 'visible', timeout: 8000 }).catch(() => {});
    check('switch-row-visible-in-panel', await panel.evaluate(() => [ 'no-popups', 'no-large-media', 'no-cosmetic-filtering', 'no-remote-fonts', 'no-scripting' ].every(id => { const e = document.getElementById(id); return e !== null && e.offsetParent !== null; })));
    await panel.click('#no-remote-fonts');
    await settle();
    let d = await data();
    check('panel-click-turns-switch-on', d.noRemoteFonts === true && d.matrixIsDirty === true && d.noScripting === false, JSON.stringify({ f: d.noRemoteFonts, dirty: d.matrixIsDirty }));
    v = await visit();
    check('no-remote-fonts-blocks-fonts-only', v.seen.has(FONT) === false && v.seen.has(APP_JS) && v.inline && Object.values(v.images).every(Boolean));
    check('font-count-reported', (await data()).remoteFontCount >= 1, String((await data()).remoteFontCount));
    v = await visit(SUB);
    check('switch-is-inherited-by-subdomains', v.seen.has(FONT) === false);
    await toggle('no-remote-fonts', false, { hostname: 'sub.switch-site.test' });
    await settle();
    v = await visit(SUB);
    const main = await visit();
    check('more-specific-hostname-overrides', v.seen.has(FONT) && main.seen.has(FONT) === false);
    await panel.close();
    check('panel-ran-without-errors', errors.length === 0, errors.join(' | '));
    await setRules('');

    // no-scripting
    await visit();
    await toggle('no-scripting', true);
    await settle();
    v = await visit();
    check('no-scripting-blocks-external-scripts', v.seen.has(APP_JS) === false && v.seen.has(LIB_JS) === false);
    check('no-scripting-blocks-inline-scripts', v.inline === false);
    check('no-scripting-shows-noscript-content', v.noscriptShown === true);
    check('no-scripting-leaves-the-rest', v.seen.has(FONT) && Object.values(v.images).every(Boolean));
    check('script-count-for-badge', await (await sw()).evaluate(async t => hybridPopup.handle({ what: 'getScriptCount', tabId: t }), await tabId()) >= 3);
    // A trusted site is not filtered at all, switches included.
    const dash = await context.newPage();
    await dash.goto(`chrome-extension://${l.extensionId}/dashboard.html`);
    await sleep(800);
    const setMode = level => dash.evaluate(lv => chrome.runtime.sendMessage({ what: 'setFilteringMode', hostname: 'switch-site.test', level: lv }), level);
    await setMode(0);
    await sleep(2500);
    // Trusted hostnames are excluded inside the compiled rules (relying on uBO Lite's
    // allow-all rule alone lost a script on about 1 visit in 8), so: every visit.
    let exempt = 0;
    const exemptDetail = [];
    const exemptVisits = Number(process.env.UBH_EXEMPT_VISITS ?? 6);
    for ( let i = 0; i < exemptVisits; i++ ) {
        v = await visit();
        if ( v.seen.has(APP_JS) && v.inline && v.noscriptShown === false ) { exempt += 1; }
        exemptDetail.push(`${v.seen.has(APP_JS) ? 'app' : 'NOAPP'}/${v.seen.has(LIB_JS) ? 'lib' : 'NOLIB'}/${v.inline ? 'inline' : 'NOINLINE'}/${v.noscriptShown ? 'NS' : 'ns'}`);
    }
    report.trustedSiteExemptVisits = `${exempt}/${exemptVisits}`;
    report.trustedSiteDetail = exemptDetail;
    check('trusted-site-is-exempt-from-switches', exempt === exemptVisits, `exempt ${exempt}/${exemptVisits}: ${exemptDetail.join(' ')}`);
    await setMode(3);
    await sleep(2500);
    await setRules('');

    // no-large-media: the limit is 50 KB of declared Content-Length.
    await visit();
    await toggle('no-large-media', true);
    await settle();
    v = await visit();
    check('no-large-media-blocks-at-and-above-limit', v.images[900] && v.images[51199] && v.images[51200] === false && v.images[200000] === false, JSON.stringify(v.images));
    await sleep(600);
    check('large-media-count-reported', (await data()).largeMediaCount === 2, String((await data()).largeMediaCount));
    await setRules('');

    // no-cosmetic-filtering. A cosmetic filter the user wrote reaches the page as a
    // user script, which needs the "Allow User Scripts" switch of the extension.
    {
        const ui = await context.newPage();
        await ui.goto('chrome://extensions/');
        report.userScriptsSwitch = await ui.evaluate(id => new Promise(res => { chrome.developerPrivate.updateExtensionConfiguration({ extensionId: id, userScriptsAccess: true }, () => res(chrome.runtime.lastError?.message ?? 'ok')); }), l.extensionId);
        await ui.close();
        await sleep(1500);
        const dash = await context.newPage();
        await dash.goto(`chrome-extension://${l.extensionId}/dashboard.html`).catch(() => {});
        await dash.evaluate(() => chrome.runtime.sendMessage({ what: 'setSandboxFilters', text: 'switch-site.test###mine' }));
        await dash.close();
        await sleep(6000);
    }
    v = await visit();
    report.userScripts = await (await sw()).evaluate(() => hybridSwitches.userScripts());
    check('own-cosmetic-filter-hides-its-target', v.mineHidden === true && v.cosmeticHidden === true, JSON.stringify({ mine: v.mineHidden, switch: report.userScriptsSwitch, scripts: report.userScripts }));
    await toggle('no-cosmetic-filtering', true);
    await sleep(3500);
    v = await visit();
    check('no-cosmetic-filtering-stops-element-hiding', v.cosmeticHidden === false);
    check('no-cosmetic-filtering-also-stops-own-cosmetic-filters', v.mineHidden === false, JSON.stringify(await (await sw()).evaluate(() => hybridSwitches.userScripts())));
    check('no-cosmetic-filtering-keeps-network-blocking', (await data()).pageCounts.blocked.any === 0 && v.seen.has(APP_JS));
    const other = await context.newPage();
    await other.goto(spec.page, { waitUntil: 'load' }).catch(() => {});
    await sleep(1500);
    check('cosmetic-filtering-still-on-elsewhere', await other.evaluate(() => getComputedStyle(document.querySelector('.sponsored-ad')).display === 'none'));
    await other.close();
    await setRules('');
    await sleep(3500);
    v = await visit();
    check('cosmetic-filtering-returns-when-switch-off', v.cosmeticHidden === true && v.mineHidden === true, JSON.stringify({ cos: v.cosmeticHidden, mine: v.mineHidden }));
    // A switch set for the session only, then what a restart of the browser
    // leaves: session storage empty, the user scripts still registered as they were.
    await toggle('no-cosmetic-filtering', true);
    await sleep(3500);
    await (await sw()).evaluate(async () => { await chrome.storage.session.clear(); await hybridDyn.trustedMayHaveChanged(); });
    await sleep(4500);
    v = await visit();
    check('session-only-switch-is-gone-from-user-scripts-in-a-new-session', v.cosmeticHidden === true && v.mineHidden === true, JSON.stringify({ cos: v.cosmeticHidden, mine: v.mineHidden, scripts: await (await sw()).evaluate(() => hybridSwitches.userScripts()) }));

    // no-popups. First on a page that was already open when the switch is turned
    // on: the link the user presses next must not be taken for a popup.
    await toggle('no-popups', true);
    await sleep(3500);
    await press('#link');
    await sleep(2500);
    const early = context.pages().filter(p => p.url().startsWith('https://popup-target.test/'));
    check('link-pressed-right-after-switching-on-is-not-a-popup', early.length === 1, context.pages().map(p => p.url()).join(' '));
    for ( const p of early ) { await p.close(); }
    await visit();
    const pagesBefore = context.pages().length;
    await press('#opener');
    await sleep(2500);
    check('no-popups-closes-opened-window', context.pages().length === pagesBefore, `pages ${pagesBefore} -> ${context.pages().length}`);
    check('popup-count-reported', (await data()).popupBlockedCount === 1, String((await data()).popupBlockedCount));
    await press('#link');
    await sleep(2500);
    const opened = context.pages().filter(p => p.url().startsWith('https://popup-target.test/'));
    check('link-the-user-pressed-is-not-a-popup', opened.length === 1, context.pages().map(p => p.url()).join(' '));
    for ( const p of opened ) { await p.close(); }

    // Saving and reverting, and the rules text.
    await visit();
    await toggle('no-remote-fonts', true);
    await (await sw()).evaluate(t => hybridPopup.handle({ what: 'saveFirewallRules', tabId: t, srcHostname: 'switch-site.test', desHostnames: {} }), await tabId());
    const st = await (await sw()).evaluate(() => hybridDyn.getState());
    check('padlock-saves-switches-as-rule-text', /no-remote-fonts: switch-site\.test true/.test(st.text) && /no-popups: switch-site\.test true/.test(st.text) && st.sessionDiffers === false, st.text);
    await toggle('no-scripting', true);
    check('temporary-switch-marks-dirty', (await data()).matrixIsDirty === true);
    await (await sw()).evaluate(t => hybridPopup.handle({ what: 'revertFirewallRules', tabId: t, srcHostname: 'switch-site.test', desHostnames: {} }), await tabId());
    d = await data();
    check('eraser-reverts-switches', d.noScripting === false && d.noRemoteFonts === true && d.matrixIsDirty === false);
    const viaText = await setRules('no-scripting: * true\nno-scripting: switch-site.test false\n* * 3p-frame block\nno-strict-blocking: * true');
    check('rules-text-accepts-switches-and-reports-unsupported', viaText.unsupported.length === 1 && viaText.accepted === 3 && viaText.installedRules >= 4, JSON.stringify(viaText));
    v = await visit();
    const elsewhere = await context.newPage();
    await elsewhere.goto(spec.page, { waitUntil: 'load' }).catch(() => {});
    await sleep(1200);
    const inlineElsewhere = await elsewhere.evaluate(() => { const s = document.createElement('script'); s.textContent = 'document.documentElement.dataset.x = "1"'; document.head.append(s); return document.documentElement.dataset.x === '1'; });
    await elsewhere.close();
    check('global-switch-with-site-exception', v.inline === true && v.seen.has(APP_JS) && inlineElsewhere === false, JSON.stringify({ here: v.inline, elsewhere: inlineElsewhere }));
    await setRules('');
    await sleep(3500);
    report.registered = (await (await sw()).evaluate(() => hybridSwitches.registered())).map(s => s.id);
    check('own-content-scripts-removed-when-not-needed', report.registered.some(id => id.startsWith('hybrid-')) === false, report.registered.join(','));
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
console.log(`SUMMARY hybrid.switches: ${JSON.stringify({ browser: report.browserInfo?.version, brands: report.browserInfo?.brands, trustedSiteExemptVisits: report.trustedSiteExemptVisits, checks: checks.length, failed: report.failed, failedIds: checks.filter(c => c.pass === false).map(c => c.id), error: report.error ?? null })}`);
process.exit(report.failed ? 1 : 0);
