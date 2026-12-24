// HYB-LOG-01: uBlock Origin's logger page on this extension.
// A local page makes requests that the built-in lists block, a request that a
// dynamic rule blocks, and a font that a switch blocks. The logger page (the
// upstream page, in a tab) must list them with the rule or filter responsible.
// Usage: node tests/hybrid/logger.mjs [--ext <dir>] --out <json> [--screenshot <png>]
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
    checks.push({ id, pass: pass === true, detail: detail === undefined ? undefined : String(detail).slice(0, 600) });
    console.log(`${pass === true ? 'PASS' : 'FAIL'} ${id}${pass === true ? '' : ` — ${String(detail ?? '').slice(0, 600)}`}`);
};
const report = { test: 'HYB-LOG-01', checks };
setTimeout(( ) => { console.log('ERROR watchdog: test did not finish'); process.exit(3); }, 280000).unref();

const SITE = 'https://log-site.test/';
const AD_JS = 'https://securepubads.g.doubleclick.net/tag/js/gpt.js';       // blocked by the built-in lists
const AD_IMG = 'https://ad.doubleclick.net/pixel.gif';
const OWN_JS = 'https://log-site.test/app.js';
const CDN_JS = 'https://cdn.other-site.test/lib.js';                         // blocked by a dynamic rule, later
const FONT = 'https://fonts.other-site.test/a.woff2';                        // blocked by a switch, later
const html = `<!doctype html><title>logger test page</title>
<style>@font-face { font-family: f1; src: url(${FONT}); } body { font-family: f1, sans-serif; }</style>
<p id="p">text that needs the font</p>
<div class="sponsored-ad" id="cos">matched by a generic cosmetic filter of the built-in lists</div>
<script src="${OWN_JS}"></script>
<script src="${CDN_JS}"></script>
<script src="${AD_JS}"></script>
<img src="${AD_IMG}">`;

const tls = ensureCerts(`${root}/.work/certs`, spec);
const fixture = await startFixture(spec, tls, {
    pages: { [SITE]: html },
    hosts: [ 'log-site.test', 'cdn.other-site.test', 'fonts.other-site.test' ],
});
const profile = `${root}/.profiles/logger`;
rmSync(profile, { recursive: true, force: true });
let context;
try {
    const l = await launch({
        profile, ext, proxy: { server: `http://127.0.0.1:${fixture.port}` },
        args: [ `--ignore-certificate-errors-spki-list=${tls.spkiSha256}` ], developerMode: true,
        extraOptions: arg('screenshot') ? { deviceScaleFactor: 2, viewport: { width: 1280, height: 720 } } : {},
    });
    context = l.context;
    report.browserInfo = l.info;
    const sw = ( ) => l.serviceWorker();
    await sleep(5000);
    const diag = async ( ) => (await sw()).evaluate(() => hybridDiag.getState());
    const before = await diag();
    check('nothing-observed-before-the-logger-is-open', before.enabled === false && before.listening === false, JSON.stringify(before).slice(0, 200));

    const page = await context.newPage();
    const visit = async ( ) => { await page.goto(SITE, { waitUntil: 'load' }).catch(() => {}); await sleep(1500); };
    await visit();
    const tabId = await (await sw()).evaluate(async u => (await chrome.tabs.query({})).find(t => t.url === u)?.id, SITE);

    // The popup's logger button asks for this address.
    const opened = context.waitForEvent('page', { timeout: 10000 }).catch(() => null);
    await (await sw()).evaluate(t => hybridPopup.handle({ what: 'gotoURL', details: { url: `logger-ui.html#_+${t}`, select: true, index: -1 } }), tabId);
    const logger = await opened;
    check('popup-link-opens-the-logger', logger !== null && logger.url().includes('/hybrid/ubo/logger-ui.html#_+'), logger?.url());
    const errors = [];
    logger.on('pageerror', e => errors.push(String(e)));
    logger.on('console', m => { if ( m.type() === 'error' ) { errors.push(m.text()); } });
    await logger.waitForFunction(() => [ ...document.querySelectorAll('#pageSelector option') ].some(o => o.textContent.includes('logger test page')), null, { timeout: 15000 }).catch(() => {});
    const selector = await logger.evaluate(() => ({ value: document.querySelector('#pageSelector').value, options: [ ...document.querySelectorAll('#pageSelector option') ].map(o => o.textContent.trim()) }));
    check('tab-list-names-the-page', selector.options.some(t => t.includes('logger test page')) && selector.value === '_', JSON.stringify(selector));
    // The first time, the filtering engine is built from the shipped lists; entries wait for it.
    const t0 = Date.now();
    await (await sw()).evaluate(() => hybridDiag.whenEngineReady());
    report.engineReadyMs = Date.now() - t0;
    const during = await diag();
    check('observing-while-open-without-recording-diagnostics', during.enabled === false && during.listening === true, JSON.stringify(during).slice(0, 200));

    const rows = async ( ) => logger.evaluate(() => {
        // The view is virtual: take what the page itself holds, through its export text.
        return [ ...document.querySelectorAll('#vwContent .logEntry > div') ].map(d => ({
            status: d.getAttribute('data-status'), type: d.getAttribute('data-type'), tabhn: d.getAttribute('data-tabhn'),
            cls: d.className, cells: [ ...d.children ].map(c => c.textContent.replace(/\u200b/g, '').trim()),
        }));
    });
    const find = (list, url) => list.find(r => r.cells.some(c => c === url));
    await visit();
    await sleep(2500);
    let list = await rows();
    if ( process.env.DEBUG_STAGES ) {
        console.error('debug', JSON.stringify(await (await sw()).evaluate(async () => ({ st: hybridLogger.state(), diag: await hybridDiag.getState() }))).slice(0, 700),
            await logger.evaluate(() => JSON.stringify({ rows: document.querySelectorAll('#vwContent .logEntry > div').length, sel: document.querySelector('#pageSelector').value, hash: location.hash, cls: document.body.className })));
    }
    report.rowsAfterFirstVisit = list.length;
    const ad = find(list, AD_JS), img = find(list, AD_IMG), own = find(list, OWN_JS), doc = find(list, SITE);
    check('requests-of-the-page-are-listed', own !== undefined && doc !== undefined && own.tabhn === 'log-site.test', JSON.stringify(list.slice(0, 4)));
    check('blocked-request-shows-the-filter', ad?.status === '1' && /doubleclick/.test(ad.cells[1]) && img?.status === '1', JSON.stringify({ ad, img }));
    check('allowed-request-has-no-filter', own?.status === null && own.cells[1] === '', JSON.stringify(own));
    report.sample = { ad: ad?.cells, own: own?.cells };

    // Which list is the filter from.
    const lists = await (await sw()).evaluate(f => hybridLogger.handle({ what: 'listsFromNetFilter', rawFilter: f }), ad?.cells[1] ?? '');
    const found = Object.values(lists ?? {})[0] ?? [];
    check('filter-is-found-in-a-list', found.length >= 1 && typeof found[0].title === 'string' && found[0].title !== '', JSON.stringify(lists));
    report.listsForFilter = found.map(x => x.title);
    // The page links each list to a viewer by that name, and each address to a
    // code viewer: the first is this build's page about the list, the second
    // opens the address itself. Requests of no tab are in the tab list.
    {
        const viewer = await context.newPage();
        await viewer.goto(`${logger.url().split("/hybrid/")[0]}/hybrid/ubo/asset-viewer.html?url=${encodeURIComponent(found[0]?.assetKey ?? '')}`).catch(() => {});
        await viewer.waitForFunction(() => document.querySelector('#name')?.textContent !== '', null, { timeout: 5000 }).catch(() => {});
        const shown = await viewer.evaluate(() => ({ name: document.querySelector('#name')?.textContent, facts: document.querySelectorAll('#facts dt').length })).catch(e => ({ error: String(e) }));
        await viewer.close();
        check('list-link-opens-a-page-about-the-list', shown.name === found[0]?.title && shown.facts >= 2, JSON.stringify(shown));
        const waiting = context.waitForEvent('page', { timeout: 6000 }).catch(() => null);
        await (await sw()).evaluate(u => hybridLogger.handle({ what: 'gotoURL', details: { url: `code-viewer.html?url=${encodeURIComponent(u)}`, select: true } }), `${SITE}logged-source.js`);
        const src = await waiting;
        const srcUrl = src?.url() ?? '';
        await src?.close();
        const all = await (await sw()).evaluate(() => hybridLogger.handle({ what: 'readAll', ownerId: hybridLogger.state().ownerId, tabIdsToken: '' }));
        check('source-link-opens-the-address-and-tabless-is-listed', srcUrl.includes('/logged-source.js') && all.tabIds?.some(t => t[0] === -1), JSON.stringify({ srcUrl, tabless: all.tabIds?.filter(t => t[0] < 0) }));
        await logger.bringToFront().catch(() => {});
    }

    // Cosmetic filters that match in the page, worded as uBlock Origin words them.
    {
        await visit();
        await sleep(7000);
        const l2 = await rows();
        const cos = l2.find(r => r.cells[1] === '##.sponsored-ad');
        report.cosmeticRow = cos ?? l2.filter(r => r.cells[1]?.startsWith('##')).slice(0, 3);
        const from = await (await sw()).evaluate(() => hybridLogger.handle({ what: 'listsFromCosmeticFilter', rawFilter: '##.sponsored-ad' }));
        const none = await (await sw()).evaluate(() => hybridLogger.handle({ what: 'listsFromCosmeticFilter', rawFilter: '##.sponsored-a' }));
        report.cosmeticLists = (from?.['##.sponsored-ad'] ?? []).map(x => x.assetKey);
        check('cosmetic-filter-is-found-in-a-list', report.cosmeticLists.includes('easylist') && (none?.['##.sponsored-a'] ?? [ 1 ]).length === 0, JSON.stringify({ from, none }).slice(0, 400));
        // A list that only has an exception for a selector is not named as its source.
        // Worked out here from the package's files, independently of the extension's code.
        {
            const enabled = await (await sw()).evaluate(() => chrome.declarativeNetRequest.getEnabledRulesets());
            let probe = null;
            for ( const id of enabled ) {
                let js = '', specific = null;
                try { js = readFileSync(`${ext}/rulesets/scripting/generic/${id}.js`, 'utf8'); } catch { }
                try { specific = JSON.parse(readFileSync(`${ext}/rulesets/scripting/specific/${id}.json`, 'utf8')); } catch { }
                const arr = name => { const m = new RegExp(`\\nconst ${name} = (?:new Map\\()?/\\* \\d+ \\*/(.*?)\\)?;\\n`, 's').exec(js); try { return m ? JSON.parse(m[1]) : null; } catch { return null; } };
                const exceptions = arr('exceptions');
                if ( Array.isArray(exceptions) === false ) { continue; }
                const positives = new Set();
                for ( const [ , sels ] of arr('lowlyGeneric') ?? [] ) { for ( const s of String(sels).split(',\n') ) { positives.add(s); } }
                for ( const s of String(arr('highlyGeneric') ?? '').split(',\n') ) { positives.add(s); }
                if ( specific !== null ) {
                    const refs = new Set(specific.selectorLists.flatMap(l => l.split(',')).filter(r => r.startsWith('-') === false).map(Number));
                    specific.selectors.forEach((s, i) => { if ( refs.has(i) ) { positives.add(s); } });
                }
                const only = exceptions.flatMap(e => e.split('\n')).find(s => s !== '' && positives.has(s) === false && /^[.#][\w-]+$/.test(s));
                if ( only !== undefined ) { probe = { id, selector: only }; break; }
            }
            if ( probe !== null ) {
                const r = await (await sw()).evaluate(f => hybridLogger.handle({ what: 'listsFromCosmeticFilter', rawFilter: f }), `##${probe.selector}`);
                const named = (r?.[`##${probe.selector}`] ?? []).map(x => x.assetKey);
                report.exceptionOnly = { ...probe, named };
                check('a-list-with-only-an-exception-is-not-named', named.includes(probe.id) === false, JSON.stringify(report.exceptionOnly));
            } else {
                report.exceptionOnly = 'no such selector in the enabled lists';
            }
        }
        check('matching-cosmetic-filter-is-listed', cos !== undefined && /extendedRealm/.test(cos.cls) && cos.cells.includes(SITE) &&
            // once for each document, however often the page was looked at
            // (one document was already open when the logger started)
            l2.filter(r => r.cells[1] === '##.sponsored-ad').length <= l2.filter(r => r.cells[6] === 'doc' && r.cells[7] === SITE).length + 1,
            JSON.stringify({ row: report.cosmeticRow, cosmetic: l2.filter(r => r.cells[1] === '##.sponsored-ad').length, documents: l2.filter(r => r.cells[6] === 'doc' && r.cells[7] === SITE).length }).slice(0, 500));
    }

    // A dynamic rule and a switch, worded as uBlock Origin words them.
    await (await sw()).evaluate(() => hybridDyn.setRules('log-site.test cdn.other-site.test * block\nno-remote-fonts: log-site.test true'));
    await sleep(1500);
    await visit();
    await sleep(2500);
    list = await rows();
    // The view recycles its rows, so their order in the page is not their order in time:
    // take the row of this visit, the one that was stopped.
    const stoppedRow = url => list.find(r => r.status === '1' && r.cells.some(c => c === url)) ?? find(list, url);
    const cdn = stoppedRow(CDN_JS), font = stoppedRow(FONT);
    check('dynamic-rule-is-named', cdn?.status === '1' && cdn.cells[1] === 'log-site.test cdn.other-site.test * block', JSON.stringify(cdn));
    check('switch-is-named', font?.status === '1' && font.cells[1] === 'no-remote-fonts: log-site.test true', JSON.stringify(font));
    if ( process.env.DEBUG_STAGES ) { console.error('debug-fonts', JSON.stringify(list.map(r => [ r.status, r.cells[0], r.cells[1], r.cells[6], r.cells[7] ]).slice(0, 40))); }
    await (await sw()).evaluate(() => hybridDyn.setRules(''));

    // The details dialog, and "create static filter" into the user's own filters.
    const target = await logger.evaluateHandle(u => [ ...document.querySelectorAll('#vwContent .logEntry > div') ].find(d => [ ...d.children ].some(c => c.textContent.replace(/\u200b/g, '').trim() === u))?.children[1], AD_JS);
    await target.asElement()?.click();
    // The details open in a pane docked under the list.
    const DIALOG = 'body > :not(#templates) .netFilteringDialog, #inspectors .netFilteringDialog';
    await logger.waitForSelector(DIALOG, { timeout: 8000 }).catch(() => {});
    await sleep(1500);
    const dialog = await logger.evaluate(sel => {
        const d = document.querySelector(sel);
        if ( d === null ) { return null; }
        const visible = q => { const e = d.querySelector(q); return e !== null && getComputedStyle(e).display !== 'none'; };
        const row = n => d.querySelector(`.pane.details > div:nth-of-type(${n}) > span:nth-of-type(2)`)?.textContent.trim();
        return { filter: row(1), list: row(2), urlRulesTab: visible('.header.dynamic'), staticTab: visible('.header.static'), picker: visible('.tools .picker'), exceptor: visible('.exceptor') };
    }, DIALOG);
    check('details-pane-shows-filter-and-list', dialog !== null && dialog.filter === '||doubleclick.net^' && /Peter Lowe/.test(dialog.list ?? '') && dialog.urlRulesTab === true && dialog.staticTab === true && dialog.picker === false && dialog.exceptor === false, JSON.stringify(dialog));
    if ( arg('screenshot') ) { await logger.screenshot({ path: resolve(arg('screenshot')) }); }
    if ( dialog !== null ) {
        await logger.click(`:is(${DIALOG}) .header.static`);
        await sleep(600);
        await logger.fill(`:is(${DIALOG}) textarea.staticFilter`, '||made-in-logger.test^');
        await logger.click(`:is(${DIALOG}) #createStaticFilter`);
        await sleep(3000);
        const sandbox = await logger.evaluate(() => chrome.runtime.sendMessage({ what: 'getSandboxFilters' }));
        const rule = await (await sw()).evaluate(async () => (await chrome.declarativeNetRequest.getDynamicRules()).some(r => JSON.stringify(r.condition).includes('made-in-logger.test')));
        check('create-static-filter-adds-to-my-filters', String(sandbox ?? '').includes('||made-in-logger.test^') && rule, `${String(sandbox).slice(0, 200)} rule=${rule}`);
        if ( arg('screenshot') ) { await logger.screenshot({ path: resolve(arg('screenshot')).replace(/\.png$/, '-static.png') }); }
    }
    // The popup panel of the tab being watched, inside the logger.
    await logger.click('#showpopup');
    const frame = await logger.waitForFunction(() => { const f = document.querySelector('#popupContainer'); const t = f?.contentDocument?.querySelector('#hostname')?.textContent.replace(/\u00ad/g, '').trim() ?? ''; return t.includes('.') ? t : null; }, null, { timeout: 10000 }).then(h => h.jsonValue(), () => null);
    check('popup-panel-opens-inside-the-logger', frame === 'log-site.test', String(frame));
    if ( arg('screenshot') ) { await sleep(800); await logger.screenshot({ path: resolve(arg('screenshot')).replace(/\.png$/, '-popup.png') }); }
    await logger.click('#showpopup');
    const placeholder = await logger.evaluate(() => document.querySelector('#filterInput input').placeholder);
    check('texts-are-translated', placeholder !== '' && placeholder !== 'logFilterPrompt', placeholder);
    check('logger-ran-without-errors', errors.length === 0, errors.join(' | '));

    // Closing the logger ends the observation.
    await logger.close();
    await sleep(2500);
    const after = await diag();
    const st = await (await sw()).evaluate(() => hybridLogger.state());
    check('observation-ends-when-the-logger-closes', after.listening === false && st.ownerId === undefined && after.logged === 0, JSON.stringify({ after, st }).slice(0, 300));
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
console.log(`SUMMARY hybrid.logger: ${JSON.stringify({ browser: report.browserInfo?.version, brands: report.browserInfo?.brands, rows: report.rowsAfterFirstVisit, engineReadyMs: report.engineReadyMs, sample: report.sample, lists: report.listsForFilter, checks: checks.length, failed: report.failed, failedIds: checks.filter(c => c.pass === false).map(c => c.id), error: report.error ?? null })}`);
process.exit(report.failed ? 1 : 0);
