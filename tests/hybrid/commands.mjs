// HYB-CMD-01: uBlock Origin's keyboard commands and context menu on this backend.
// Commands are run through the same function the browser's command event calls
// (a key press cannot be sent to the browser's shortcut handling from here).
// Usage: node tests/hybrid/commands.mjs [--ext <dir>] --out <json>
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
const report = { test: 'HYB-CMD-01', checks };
setTimeout(( ) => { console.log('ERROR watchdog: test did not finish'); process.exit(3); }, 280000).unref();

const SITE = 'https://cmd-site.test/';
const APP_JS = 'https://cmd-site.test/app.js';
const LIB_JS = 'https://cdn.other-site.test/lib.js';
const SIZES = [ 900, 200000 ];
const html = `<!doctype html><title>commands</title>
<script>document.documentElement.dataset.inline = '1';</script>
<script src="${APP_JS}"></script>
<script src="${LIB_JS}"></script>
${SIZES.map(n => `<img id="img${n}" src="https://img.other-site.test/sized/${n}.png">`).join('\n')}
<div class="sponsored-ad" id="cos">generic cosmetic target</div>`;

const tls = ensureCerts(`${root}/.work/certs`, spec);
const LIST_URL = 'https://lists.other-site.test/offered.txt';
const SUBSCRIBED_JS = 'https://subscribed.other-site.test/s.js';
const fixture = await startFixture(spec, tls, {
    pages: { [SITE]: html },
    texts: { [LIST_URL]: '! Title: Offered list\n||subscribed.other-site.test^\n' },
    hosts: [ 'cmd-site.test', 'cdn.other-site.test', 'img.other-site.test', 'lists.other-site.test', 'subscribed.other-site.test' ],
});
const profile = `${root}/.profiles/commands`;
rmSync(profile, { recursive: true, force: true });
let context;
try {
    const l = await launch({ profile, ext, proxy: { server: `http://127.0.0.1:${fixture.port}` }, args: [ `--ignore-certificate-errors-spki-list=${tls.spkiSha256}` ], developerMode: true });
    context = l.context;
    report.browserInfo = l.info;
    const sw = ( ) => l.serviceWorker();
    await sleep(5000);
    const page = await context.newPage();
    const read = ( ) => page.evaluate(sizes => ({
        inline: document.documentElement.dataset.inline === '1',
        images: Object.fromEntries(sizes.map(n => [ n, document.getElementById(`img${n}`).naturalWidth > 0 ])),
        shown: Object.fromEntries(sizes.map(n => [ n, getComputedStyle(document.getElementById(`img${n}`)).display !== 'none' ])),
        cosmeticHidden: getComputedStyle(document.getElementById('cos')).display === 'none',
    }), SIZES);
    const visit = async ( ) => {
        fixture.take();
        await page.goto(SITE, { waitUntil: 'load' }).catch(() => {});
        await sleep(1800);
        const seen = new Set(fixture.take());
        return { seen, ...await read() };
    };
    // After a command that reloads the tab by itself.
    const afterReload = async ( ) => {
        await sleep(3500);
        const seen = new Set(fixture.take());
        return { seen, ...await read() };
    };
    const tabId = async ( ) => (await sw()).evaluate(async u => (await chrome.tabs.query({})).find(t => t.url === u)?.id, page.url());
    const run = async command => (await sw()).evaluate(([ c, t ]) => hybridCommands.run(c, t), [ command, await tabId() ]);
    const rules = async ( ) => (await sw()).evaluate(async () => { const s = await hybridDyn.getState(); return { session: s.sessionText, permanent: s.text }; });
    const setRules = text => sw().then(w => w.evaluate(t => hybridDyn.setRules(t), text));

    const manifest = await (await sw()).evaluate(() => chrome.runtime.getManifest());
    const all = await (await sw()).evaluate(() => chrome.commands.getAll());
    report.commands = all.map(c => `${c.name}=${c.description}`);
    check('commands-are-declared', [ 'launch-logger', 'open-dashboard', 'relax-blocking-mode', 'toggle-cosmetic-filtering', 'toggle-javascript', 'enter-zapper-mode', 'enter-picker-mode' ].every(n => all.some(c => c.name === n && c.description !== '' && c.description.includes('__MSG_') === false)) &&
        all.every(c => c.shortcut === '' || c.name === '_execute_action'), JSON.stringify(report.commands));
    check('context-menu-permission', manifest.permissions.includes('contextMenus'));

    let v = await visit();
    check('baseline', v.inline && v.seen.has(APP_JS) && v.seen.has(LIB_JS) && v.images[200000] && v.cosmeticHidden, JSON.stringify(v));

    // toggle-javascript: for this site, this session, with a reload.
    fixture.take();
    await run('toggle-javascript');
    v = await afterReload();
    check('toggle-javascript-switches-scripts-off-and-reloads', v.inline === false && v.seen.has(SITE) && v.seen.has(APP_JS) === false, JSON.stringify({ inline: v.inline, seen: [ ...v.seen ] }));
    let r = await rules();
    report.rulesAfterToggle = r;
    check('toggle-is-for-the-session-only', /no-scripting: cmd-site\.test true/.test(r.session) && typeof r.permanent === 'string' && /no-scripting/.test(r.permanent) === false, JSON.stringify(r));
    fixture.take();
    await run('toggle-javascript');
    v = await afterReload();
    check('toggle-javascript-again-switches-scripts-on', v.inline === true && v.seen.has(APP_JS), JSON.stringify({ inline: v.inline }));

    // toggle-cosmetic-filtering: no reload by itself (as upstream).
    await run('toggle-cosmetic-filtering');
    await sleep(3000);
    v = await visit();
    check('toggle-cosmetic-filtering-off', v.cosmeticHidden === false);
    await run('toggle-cosmetic-filtering');
    await sleep(3000);
    v = await visit();
    check('toggle-cosmetic-filtering-on-again', v.cosmeticHidden === true);

    // relax-blocking-mode, from the strictest profile downwards.
    await setRules('no-scripting: cmd-site.test true\ncmd-site.test * 3p block\ncmd-site.test * 3p-script block\ncmd-site.test * 3p-frame block');
    await sleep(2500);
    const mode = async ( ) => (await sw()).evaluate(() => hybridCommands.blockingModeOf('cmd-site.test'));
    const modes = [ await mode() ];
    v = await visit();
    check('strict-profile-in-force', modes[0] === 0b11110 && v.inline === false && v.seen.has(LIB_JS) === false, JSON.stringify({ mode: modes[0], inline: v.inline, lib: v.seen.has(LIB_JS) }));
    // 11110 -> 11010: third-party blocking as a whole is lifted, no reload (bit 0 of that profile is 0).
    fixture.take();
    await run('relax-blocking-mode');
    await sleep(2500);
    modes.push(await mode());
    const reloaded1 = fixture.take().includes(SITE);
    // 11010 -> 11001: scripts allowed on the site, third-party scripts still stopped; reload.
    fixture.take();
    await run('relax-blocking-mode');
    v = await afterReload();
    modes.push(await mode());
    check('relax-step-two-allows-own-scripts-only', v.inline === true && v.seen.has(APP_JS) && v.seen.has(LIB_JS) === false && v.seen.has(SITE), JSON.stringify({ inline: v.inline, seen: [ ...v.seen ] }));
    // 11001 -> 00001: nothing dynamic left; reload.
    fixture.take();
    await run('relax-blocking-mode');
    v = await afterReload();
    modes.push(await mode());
    report.modes = modes.map(m => m.toString(2).padStart(5, '0'));
    check('relax-steps-follow-the-profiles', report.modes.join() === '11110,11010,11000,00000' && reloaded1 === false, JSON.stringify({ modes: report.modes, reloaded1 }));
    check('relaxed-fully-everything-loads', v.inline === true && v.seen.has(LIB_JS), JSON.stringify({ inline: v.inline, lib: v.seen.has(LIB_JS) }));
    const done = await run('relax-blocking-mode');
    check('nothing-more-to-relax', done === false, String(done));
    r = await rules();
    check('relaxing-left-the-saved-rules-alone', /no-scripting: cmd-site\.test true/.test(r.permanent) && /3p-frame block/.test(r.permanent) && /3p-frame noop/.test(r.session), JSON.stringify(r).slice(0, 400));
    await setRules('');
    await sleep(2500);

    // launch-logger and open-dashboard open the pages.
    const opened = async command => {
        const waiting = context.waitForEvent('page', { timeout: 8000 }).catch(() => null);
        await run(command);
        const p = await waiting;
        const url = p?.url() ?? '';
        await p?.close();
        return url;
    };
    const tid = await tabId();
    const loggerUrl = await opened('launch-logger');
    check('launch-logger-opens-the-logger-on-the-tab', loggerUrl.endsWith(`/hybrid/ubo/logger-ui.html#_+${tid}`), loggerUrl);
    // One logger: asking again goes to the one that is open, on the tab asked for.
    {
        const waiting = context.waitForEvent('page', { timeout: 8000 }).catch(() => null);
        await run('launch-logger');
        const first = await waiting;
        await page.bringToFront();
        await run('launch-logger');
        await sleep(800);
        const loggers = context.pages().filter(p => p.url().includes('/hybrid/ubo/logger-ui.html'));
        const front = await (await sw()).evaluate(async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.url ?? '');
        check('a-second-request-reuses-the-open-logger', loggers.length === 1 && front.includes('/hybrid/ubo/logger-ui.html'), JSON.stringify({ n: loggers.length, front }));
        await first?.close();
        await page.bringToFront();
    }
    const dashUrl = await opened('open-dashboard');
    check('open-dashboard-opens-the-dashboard', dashUrl.endsWith('/hybrid/ubo/dashboard.html'), dashUrl);
    await page.bringToFront();

    // Context menu: temporarily allow large media elements.
    await setRules('no-large-media: cmd-site.test true');
    await sleep(2500);
    v = await visit();
    await sleep(800);
    const before = { images: v.images, shown: v.shown };
    check('large-media-blocked-first', v.images[900] === true && v.images[200000] === false, JSON.stringify(before));
    // The count the menu entry goes by, kept apart from the popup's statistics:
    // it is there with the uBO Lite popup selected too.
    const stoppedOf = async ( ) => (await sw()).evaluate(async t => (await hybridCommands.stoppedByTab())[t] ?? 0, await tabId());
    const stoppedUbo = await stoppedOf();
    await (await sw()).evaluate(() => hybridPopup.setPopupChoice('lite'));
    v = await visit();
    await sleep(800);
    const stoppedLite = await stoppedOf();
    await (await sw()).evaluate(() => hybridPopup.setPopupChoice('ubo'));
    check('stopped-media-counted-whichever-popup-is-used', stoppedUbo >= 1 && stoppedLite >= 1, JSON.stringify({ stoppedUbo, stoppedLite }));
    const reloadedCount = await (await sw()).evaluate(t => hybridCommands.allowLargeMedia(t), await tabId());
    await sleep(2500);
    v = { ...await read() };
    report.tempAllow = { before, after: { images: v.images, shown: v.shown }, reloadedCount, allowedTabs: await (await sw()).evaluate(() => hybridCommands.allowedTabs()) };
    check('temporarily-allow-loads-the-blocked-media', v.images[200000] === true && v.shown[200000] === true && reloadedCount >= 1, JSON.stringify(report.tempAllow));
    // Two tabs with an allowance have a rule each, whatever their ids.
    {
        const ids = await (await sw()).evaluate(async t => {
            await hybridCommands.allowLargeMedia(t + 10000).catch(() => {});
            const rules = (await chrome.declarativeNetRequest.getSessionRules()).filter(r => r.id >= 5190000 && r.id < 5200000);
            await hybridCommands.endAllowance(t + 10000);
            return rules.map(r => [ r.id, r.condition.tabIds[0] ]);
        }, await tabId());
        check('each-allowed-tab-has-its-own-rule', ids.length === 2 && ids[0][0] !== ids[1][0], JSON.stringify(ids));
    }
    // A navigation that does not replace the document (here: an answer with no content) leaves the allowance.
    {
        await page.evaluate(() => { location.href = 'https://cmd-site.test/no-content'; });
        await sleep(1500);
        const still = await (await sw()).evaluate(async t => ({ allowed: (await hybridCommands.allowedTabs()).includes(t), rule: (await chrome.declarativeNetRequest.getSessionRules()).some(r => r.id >= 5190000 && r.id < 5200000 && r.condition.tabIds?.[0] === t) }), await tabId());
        const sameDocument = await page.evaluate(() => document.querySelectorAll('img').length > 0).catch(() => false);
        check('allowance-survives-a-navigation-that-goes-nowhere', still.allowed && still.rule && sameDocument, JSON.stringify({ still, sameDocument }));
    }
    // Until the tab shows another document.
    v = await visit();
    await sleep(600);
    const allowedAfter = await (await sw()).evaluate(() => hybridCommands.allowedTabs());
    check('allowance-ends-with-the-next-page-load', v.images[200000] === false && allowedAfter.length === 0, JSON.stringify({ images: v.images, allowedAfter }));
    // The allowance does not let through what the lists stop.
    await (await sw()).evaluate(t => hybridCommands.allowLargeMedia(t), await tabId());
    fixture.take();
    const adLoaded = await page.evaluate(() => new Promise(res => { const i = new Image(); i.onload = () => res(true); i.onerror = () => res(false); i.src = 'https://ad.doubleclick.net/sized/200000.png'; }));
    await sleep(500);
    check('allowance-does-not-unblock-listed-requests', adLoaded === false && fixture.take().some(u => u.includes('doubleclick')) === false, String(adLoaded));
    await setRules('');

    // The setting that takes the menu away.
    const menuState = async ( ) => (await sw()).evaluate(async () => {
        await hybridCommands.buildMenu();
        // An entry that exists can be updated; one that does not rejects.
        const has = id => chrome.contextMenus.update(id, {}).then(() => true, () => false);
        return { picker: await has('hybrid-blockElement'), media: await has('hybrid-temporarilyAllowLargeMediaElements'), subscribe: await has('hybrid-subscribeToList') };
    });
    const on = await menuState();
    await (await sw()).evaluate(() => hybridPopup.handle({ what: 'userSettings', name: 'contextMenuEnabled', value: false }));
    await sleep(800);
    const off = await menuState();
    check('context-menu-follows-its-setting', on.picker && on.media && on.subscribe && off.picker === false && off.media === false && off.subscribe === false, JSON.stringify({ on, off }));

    // "Subscribe to filter list…": the link names the list; a page of the extension asks first.
    {
        const pages = await (await sw()).evaluate(list => ({
            good: hybridCommands.subscribePageFor(`abp:subscribe?location=${encodeURIComponent(list)}&title=${encodeURIComponent('Offered list')}`),
            web: hybridCommands.subscribePageFor(`https://subscribe.adblockplus.org/?location=${encodeURIComponent(list)}`),
            script: hybridCommands.subscribePageFor('abp:subscribe?location=javascript%3Aalert(1)&title=x'),
            none: hybridCommands.subscribePageFor('abp:subscribe?title=x'),
        }), LIST_URL);
        check('subscribe-link-is-read-as-upstream-reads-it', typeof pages.good === 'string' && pages.good.includes('/hybrid/ubo/asset-viewer.html?url=') && pages.good.includes('subscribe=1') && typeof pages.web === 'string' && pages.script === undefined && pages.none === undefined, JSON.stringify(pages));
        const loadsBlocked = async ( ) => page.evaluate(u => new Promise(res => { const s = document.createElement('script'); s.onload = () => res(false); s.onerror = () => res(true); s.src = `${u}?${Math.random()}`; document.head.append(s); }), SUBSCRIBED_JS);
        const blockedBefore = await loadsBlocked();
        fixture.take();
        const ask = await context.newPage();
        await ask.goto(pages.good);
        await ask.waitForSelector('#subscribeButton:not([hidden])', { timeout: 8000 }).catch(() => {});
        const shown = await ask.evaluate(() => ({ name: document.querySelector('#name').textContent, address: document.querySelector('#facts dd a')?.href, button: document.querySelector('#subscribeButton').textContent }));
        await sleep(800);
        const fetchedBeforeAsking = fixture.take().some(u => u === LIST_URL);
        check('subscribe-page-asks-before-fetching', shown.name === 'Offered list' && shown.address === LIST_URL && shown.button !== '' && fetchedBeforeAsking === false, JSON.stringify({ shown, fetchedBeforeAsking }));
        await ask.click('#subscribeButton');
        await ask.waitForFunction(() => document.querySelector('#subscribeButton').hidden === true, null, { timeout: 20000 }).catch(() => {});
        const status = await ask.evaluate(() => document.querySelector('#subscribeStatus').textContent);
        const imported = await ask.evaluate(() => chrome.runtime.sendMessage({ what: 'getImportedLists' }));
        await ask.close();
        await page.bringToFront();
        let blockedAfter = false;
        for ( let i = 0; i < 10 && blockedAfter === false; i++ ) { await sleep(1000); blockedAfter = await loadsBlocked(); }
        report.subscribe = { status, imported: (imported ?? []).map(l => l.id), blockedBefore, blockedAfter };
        check('subscribing-imports-the-list-and-its-rules-apply', (imported ?? []).some(l => l.id === LIST_URL) && blockedBefore === false && blockedAfter === true, JSON.stringify(report.subscribe));
    }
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
console.log(`SUMMARY hybrid.commands: ${JSON.stringify({ browser: report.browserInfo?.version, brands: report.browserInfo?.brands, modes: report.modes, checks: checks.length, failed: report.failed, failedIds: checks.filter(c => c.pass === false).map(c => c.id), error: report.error ?? null })}`);
process.exit(report.failed ? 1 : 0);
