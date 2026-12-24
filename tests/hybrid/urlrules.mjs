// HYB-URL-01: dynamic URL filtering rules ("context url type action").
// A local page requests scripts and images under several addresses; rules are
// set as text (My rules), through the dashboard's handlers and through the
// logger's URL-rule dialog, and what reaches the network is compared with what
// uBlock Origin's own rule object decides for the same requests.
// Usage: node tests/hybrid/urlrules.mjs [--ext <dir>] --out <json>
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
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
const report = { test: 'HYB-URL-01', checks };
setTimeout(( ) => { console.log('ERROR watchdog: test did not finish'); process.exit(3); }, 285000).unref();

const SITE = 'https://url-site.test/';
const SUB = 'https://deep.url-site.test/';
const OTHER = 'https://url-other.test/';
const R = {
    aX: 'https://cdn.other-site.test/a/x.js',
    aKeep: 'https://cdn.other-site.test/a/keep.js',
    bX: 'https://cdn.other-site.test/b/x.js',
    bOk: 'https://cdn.other-site.test/b/ok.js',
    img: 'https://img.other-site.test/pic/one.png',
    imgStar: 'https://img.other-site.test/star*/two.png',
    ad: 'https://ad.doubleclick.net/pixel.gif',
    own: 'https://url-site.test/app.js',
};
const html = `<!doctype html><title>url rules</title>
<script src="${R.aX}"></script><script src="${R.aKeep}"></script>
<script src="${R.bX}"></script><script src="${R.bOk}"></script>
<img src="${R.img}"><img src="${R.imgStar}"><img src="${R.ad}">
<script src="/app.js"></script>`;
const ALL = Object.values(R);

const tls = ensureCerts(`${root}/.work/certs`, spec);
const fixture = await startFixture(spec, tls, {
    pages: { [SITE]: html, [SUB]: html.replace('"/app.js"', `"${R.own}"`), [OTHER]: html.replace('"/app.js"', `"${R.own}"`) },
    hosts: [ 'url-site.test', 'deep.url-site.test', 'url-other.test', 'cdn.other-site.test', 'img.other-site.test', 'ad.doubleclick.net' ],
});
const profile = `${root}/.profiles/urlrules`;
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
        await sleep(1500);
        return new Set(fixture.take());
    };
    const setRules = text => sw().then(w => w.evaluate(t => hybridDyn.setRules(t), text));
    const dashHandle = msg => sw().then(w => w.evaluate(m => hybridDashboard.handle(m), msg));
    const loggerHandle = msg => sw().then(w => w.evaluate(m => hybridLogger.handle(m), msg));
    // What upstream's own object decides for each request of the page, in text.
    const { default: UpstreamUrlRules } = await import(pathToFileURL(`${ext}/hybrid/engine/js/url-net-filtering.js`).href);
    const expected = (text, top) => {
        const e = new UpstreamUrlRules();
        e.fromString(text);
        return Object.fromEntries(ALL.map(u => [ u, e.evaluateZ(top, u, /\.js$/.test(u) ? 'script' : 'image') ]));
    };
    const short = u => Object.entries(R).find(([ , v ]) => v === u)?.[0] ?? u;
    const got = seen => Object.fromEntries(ALL.map(u => [ short(u), seen.has(u) ]));

    let seen = await visit();
    report.baseline = got(seen);
    check('baseline-only-the-listed-ad-is-stopped', ALL.every(u => seen.has(u) === (u !== R.ad)), JSON.stringify(report.baseline));

    // One rule set exercising every precedence upstream has.
    const RULES = [
        '* https://cdn.other-site.test/a/ * block',                       // any page, any type, by prefix
        '* https://cdn.other-site.test/a/keep script allow',              // exact type beats `*` (and is longer)
        'url-site.test https://cdn.other-site.test/b/ * block',           // only for this site and below
        'deep.url-site.test https://cdn.other-site.test/b/ script allow', // a more specific context wins
        'url-site.test https://ad.doubleclick.net/ image allow',          // allow over a filter of the lists
        '* https://img.other-site.test/ * block',
        '* https://img.other-site.test/ image allow',                     // same URL: exact type before `*`
        '* https://img.other-site.test/star*/ image block',               // longer, with a character urlFilter cannot take
    ].join('\n');
    const state = await setRules(RULES);
    report.setRules = { accepted: state.accepted, rejected: state.rejected, unsupported: state.unsupported, installedRules: state.installedRules };
    check('all-rules-accepted', state.accepted === 8 && state.rejected.length === 0 && state.unsupported.length === 0 && state.installedRules === 8, JSON.stringify(report.setRules));
    await sleep(1200);
    const installed = await (await sw()).evaluate(async () => (await chrome.declarativeNetRequest.getDynamicRules()).filter(r => r.id >= 6900000 && r.id <= 6999999).map(r => ({ p: r.priority, a: r.action.type, c: r.condition })));
    report.installed = installed;
    check('one-regex-rule-for-the-url-with-a-star', installed.filter(r => r.c.regexFilter !== undefined).length === 1 && installed.every(r => r.c.isUrlFilterCaseSensitive === true && r.p > 1900000 && r.p < 1950000), JSON.stringify(installed.map(r => [ r.p, r.c.urlFilter ?? r.c.regexFilter ])));

    const compare = async (id, url, top) => {
        const s = await visit(url);
        const want = await expected(RULES, top);
        // Upstream: 1 blocked, 2 allowed, 0 no rule (then the lists decide: only the ad is stopped).
        const wantSeen = u => want[u] === 1 ? false : want[u] === 2 ? true : u !== R.ad;
        const diff = ALL.filter(u => s.has(u) !== wantSeen(u)).map(u => `${short(u)}: seen=${s.has(u)} upstream=${want[u]}`);
        report[id] = got(s);
        check(id, diff.length === 0, diff.join('; '));
        return s;
    };
    seen = await compare('same-decisions-as-upstream-on-the-site', SITE, 'url-site.test');
    check('prefix-block-and-longer-allow', seen.has(R.aX) === false && seen.has(R.aKeep) === true && seen.has(R.bX) === false && seen.has(R.bOk) === false);
    check('allow-overrules-a-list-filter', seen.has(R.ad) === true);
    check('exact-type-before-any-type-and-longest-url-wins', seen.has(R.img) === true && seen.has(R.imgStar) === false, JSON.stringify(got(seen)));
    seen = await compare('same-decisions-as-upstream-on-a-subdomain', SUB, 'deep.url-site.test');
    check('more-specific-context-wins', seen.has(R.bX) === true && seen.has(R.bOk) === true && seen.has(R.aX) === false);
    seen = await compare('same-decisions-as-upstream-on-another-site', OTHER, 'url-other.test');
    check('context-rules-do-not-reach-other-sites', seen.has(R.bX) === true && seen.has(R.ad) === false);

    // An allow URL rule also overrules a hostname (firewall) rule, as upstream evaluates URL rules first.
    await setRules('* cdn.other-site.test * block\n* https://cdn.other-site.test/b/ok script allow');
    await sleep(1200);
    seen = await visit();
    check('url-allow-overrules-a-hostname-block', seen.has(R.bOk) === true && seen.has(R.bX) === false && seen.has(R.aX) === false, JSON.stringify(got(seen)));

    // noop: kept, reported, not enforced.
    const noop = await setRules('* https://cdn.other-site.test/a/ * block\n* https://cdn.other-site.test/a/x script noop\nurl-site.test https://x.test/ doc block\n* https://y.test/ css block');
    report.noop = { accepted: noop.accepted, rejected: noop.rejected, unsupported: noop.unsupported };
    check('noop-and-unknown-types-are-reported', noop.accepted === 1 && noop.unsupported.length === 2 && noop.unsupported.some(u => / noop$/.test(u.line)) && noop.unsupported.some(u => /css block$/.test(u.line)) &&
        noop.rejected.length === 1 && / doc block$/.test(noop.rejected[0]), JSON.stringify(report.noop));
    const kept = (await (await sw()).evaluate(() => hybridDyn.getState())).text;
    check('unenforced-rules-stay-in-the-text', / noop/.test(kept) && /css block/.test(kept), kept);

    // A trusted site is left alone.
    await setRules('* https://cdn.other-site.test/a/ * block');
    await dashHandle({ what: 'setWhitelist', whitelist: 'url-site.test' });
    await sleep(2500);
    let through = 0;
    for ( let i = 0; i < 3; i++ ) { if ( (await visit()).has(R.aX) ) { through += 1; } }
    seen = await visit(OTHER);
    check('trusted-site-is-exempt', through === 3 && seen.has(R.aX) === false, `${through}/3`);
    await dashHandle({ what: 'setWhitelist', whitelist: '' });
    await sleep(2000);

    // My rules pane: the lists it shows and the edits it sends.
    let rules = await dashHandle({ what: 'getRules' });
    check('my-rules-pane-lists-url-rules', rules.permanentRules.includes('* https://cdn.other-site.test/a/ * block') && rules.sessionRules.includes('* https://cdn.other-site.test/a/ * block'), JSON.stringify(rules.permanentRules));
    rules = await dashHandle({ what: 'modifyRuleset', permanent: false, toAdd: 'url-site.test https://img.other-site.test/pic/ image block', toRemove: '* https://cdn.other-site.test/a/ * block' });
    await sleep(1200);
    seen = await visit();
    check('temporary-edit-from-the-pane-is-enforced', rules.sessionRules.join('|') === 'url-site.test https://img.other-site.test/pic/ image block' && rules.permanentRules.length === 1 && seen.has(R.img) === false && seen.has(R.aX) === true, JSON.stringify({ rules: rules.sessionRules, got: got(seen) }));

    // The logger: the entry names the rule; its dialog reads and edits URL rules.
    const tabId = await (await sw()).evaluate(async u => (await chrome.tabs.query({})).find(t => t.url === u)?.id, page.url());
    const logger = await context.newPage();
    await logger.goto(`chrome-extension://${l.extensionId}/hybrid/ubo/logger-ui.html#_+${tabId}`);
    await sleep(2500);
    await (await sw()).evaluate(() => hybridDiag.whenEngineReady());
    await page.bringToFront();
    await visit();
    await logger.bringToFront();
    await sleep(2500);
    const rows = await logger.evaluate(() => [ ...document.querySelectorAll('#vwContent .logEntry > div') ].map(r => [ ...r.querySelectorAll(':scope > span') ].map(s => s.textContent.trim())));
    const imgRow = rows.find(r => r.some(c => c === 'https://img.other-site.test/pic/one.png'));
    report.loggerRow = imgRow;
    check('logger-names-the-url-rule', imgRow !== undefined && imgRow.some(c => c.replace(/\s+/g, ' ') === 'url-site.test https://img.other-site.test/pic/ image block'), JSON.stringify(imgRow));
    const urls = [ 'https://img.other-site.test/pic/one.png', 'https://img.other-site.test/pic/', 'https://img.other-site.test/' ];
    let colors = await loggerHandle({ what: 'getURLFilteringData', context: 'url-site.test', urls, type: 'image' });
    check('dialog-data-shows-own-rule-and-what-it-covers', colors.dirty === true && colors.colors[urls[0]].r === 1 && colors.colors[urls[0]].own === false && colors.colors[urls[1]].own === true && colors.colors[urls[2]].r === 0, JSON.stringify(colors));
    // Through the page: open the entry, the URL-rule pane, press "allow" on the first row.
    const DIALOG = 'body > :not(#templates) .netFilteringDialog, #inspectors .netFilteringDialog';
    await logger.evaluate(() => { const row = [ ...document.querySelectorAll('#vwContent .logEntry > div') ].find(r => r.textContent.includes('img.other-site.test/pic/one.png')); row.querySelector('span:nth-of-type(2)').click(); });
    await logger.waitForSelector(DIALOG, { timeout: 8000 }).catch(() => {});
    await sleep(800);
    const pane = await logger.evaluate(sel => {
        const d = document.querySelector(sel);
        if ( d === null ) { return null; }
        const tab = d.querySelector('.header.dynamic');
        const shown = e => e !== null && getComputedStyle(e).display !== 'none';
        tab?.click();
        return { tab: shown(tab) };
    }, DIALOG);
    await sleep(1200);
    const entries = await logger.evaluate(sel => {
        const d = document.querySelector(sel);
        const shown = e => e !== null && getComputedStyle(e).display !== 'none';
        return [ ...d.querySelectorAll('.pane.dynamic .entries .entry') ].map(e => ({ url: e.querySelector('.url')?.textContent, cls: e.querySelector('.action')?.className, noop: shown(e.querySelector('.action > .noop')), allow: shown(e.querySelector('.action > .allow')) }));
    }, DIALOG).catch(() => []);
    report.dialog = { pane, entries };
    check('dialog-offers-url-rules-without-noop', pane?.tab === true && entries.length >= 3 && entries.every(e => e.noop === false && e.allow === true) && entries.some(e => /\bblock\b/.test(e.cls ?? '')), JSON.stringify(report.dialog));
    if ( entries.length !== 0 ) {
        await logger.evaluate(sel => { document.querySelector(sel).querySelector('.pane.dynamic .entries .entry .action > .allow').click(); }, DIALOG);
        await sleep(1500);
        const text = (await (await sw()).evaluate(() => hybridDyn.getState())).sessionText;
        report.afterDialogClick = text;
        check('dialog-click-adds-a-temporary-url-rule', /^url-site\.test https:\/\/img\.other-site\.test\/pic\/one\.png image allow$/m.test(text), text);
        await page.bringToFront();
        seen = await visit();
        check('rule-from-the-dialog-is-enforced', seen.has(R.img) === true, JSON.stringify(got(seen)));
        // The padlock: make the temporary rules for these URLs permanent.
        await logger.bringToFront();
        await logger.evaluate(sel => { document.querySelector(sel).querySelector('#saveRules').click(); }, DIALOG);
        await sleep(1500);
        const perm = (await (await sw()).evaluate(() => hybridDyn.getState())).text;
        check('dialog-padlock-saves-the-rules', /pic\/one\.png image allow/.test(perm) && /pic\/ image block/.test(perm), perm);
    }
    if ( arg('screenshot') ) { await logger.screenshot({ path: resolve(arg('screenshot')) }); }
    await logger.close();

    // Backup and restore carry URL rules under upstream's field name.
    const backup = await dashHandle({ what: 'backupData' });
    check('backup-has-url-rules', /pic\/one\.png image allow/.test(backup.urlFilteringString ?? ''), backup.urlFilteringString);
    const restored = await dashHandle({ what: 'restoreData', userData: { timeStamp: 1, version: '1.78.2', userSettings: {}, whitelist: [], dynamicFilteringString: '', hostnameSwitchesString: '',
        urlFilteringString: '* https://cdn.other-site.test/b/ script block\n* https://cdn.other-site.test/b/ok script noop' }, file: 'backup.txt' });
    await sleep(1500);
    seen = await visit();
    check('restore-applies-url-rules', restored.urlRules === 2 && restored.unsupportedRules === 1 && seen.has(R.bX) === false && seen.has(R.aX) === true, JSON.stringify({ restored, got: got(seen) }));
    await setRules('');
    await sleep(1200);
    const left = await (await sw()).evaluate(async () => (await chrome.declarativeNetRequest.getDynamicRules()).filter(r => r.id >= 6000000 && r.id <= 6999999).length);
    check('no-rules-left-after-clearing', left === 0, String(left));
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
console.log(`SUMMARY hybrid.urlRules: ${JSON.stringify({ browser: report.browserInfo?.version, brands: report.browserInfo?.brands, checks: checks.length, failed: report.failed, failedIds: checks.filter(c => c.pass === false).map(c => c.id), error: report.error ?? null })}`);
process.exit(report.failed ? 1 : 0);
