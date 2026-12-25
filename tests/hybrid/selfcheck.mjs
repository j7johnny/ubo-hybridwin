// HYB-SELF-01: the self-check of the Hybrid page.
// It must pass in a healthy installation, notice what is wrong, leave the
// user's rules as they were, fetch nothing, and put nothing of the user's in
// its report.
// Usage: node tests/hybrid/selfcheck.mjs [--ext <dir>] --out <json>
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
const report = { test: 'HYB-SELF-01', checks };
setTimeout(( ) => { console.log('ERROR watchdog: test did not finish'); process.exit(3); }, 240000).unref();

const tls = ensureCerts(`${root}/.work/certs`, spec);
const fixture = await startFixture(spec, tls, { pages: {}, hosts: [] });
const profile = `${root}/.profiles/selfcheck`;
rmSync(profile, { recursive: true, force: true });
let context;
try {
    const l = await launch({ profile, ext, proxy: { server: `http://127.0.0.1:${fixture.port}` }, args: [ `--ignore-certificate-errors-spki-list=${tls.spkiSha256}` ], developerMode: true });
    context = l.context;
    report.browserInfo = l.info;
    const sw = ( ) => l.serviceWorker();
    await sleep(5000);
    const id = await (await sw()).evaluate(( ) => chrome.runtime.id);
    const page = await context.newPage();
    await page.goto(`chrome-extension://${id}/hybrid/diag.html#selfcheck`);
    await page.waitForSelector('#scRun');
    const rulesNow = async ( ) => (await sw()).evaluate(async ( ) => {
        const s = await hybridDyn.getState();
        const ids = (await chrome.declarativeNetRequest.getDynamicRules()).map(r => r.id).filter(n => n >= 5100000 && n < 7000000).sort();
        return { text: s.text, sessionText: s.sessionText, ids };
    });
    const runFromPage = async ( ) => {
        await page.click('#scRun');
        await page.waitForFunction(( ) => document.querySelector('#scRun').disabled === false && document.querySelector('#scExport').disabled === false, null, { timeout: 60000 });
        return page.evaluate(( ) => ({
            state: document.querySelector('#scState').textContent,
            rows: Object.fromEntries([ ...document.querySelectorAll('#scRows tr') ].map(tr => [ tr.dataset.check, {
                cls: tr.className, mark: tr.cells[0].textContent, name: tr.cells[1].textContent, result: tr.cells[2].textContent,
                hint: tr.querySelector('.sc-hint')?.textContent ?? null,
            } ])),
        }));
    };
    const fromWorker = async ( ) => (await sw()).evaluate(( ) => hybridSelfCheck.run());
    const stateOf = (r, name) => r.checks.find(c => c.id === name)?.state;
    const detailOf = (r, name) => r.checks.find(c => c.id === name)?.detail;

    // 1. A healthy installation, driven from the page as a user would.
    fixture.take();
    const before = await rulesNow();
    const shown = await runFromPage();
    const fetched = fixture.take();
    const after = await rulesNow();
    report.shown = shown;
    const wanted = [ 'permissions', 'site-access', 'rulesets', 'dynamic-rules', 'content-scripts', 'context-menu', 'static-filtering', 'firewall-round-trip', 'switch-round-trip' ];
    check('healthy-installation-passes', wanted.every(n => shown.rows[n]?.cls === 'sc-pass'), JSON.stringify(Object.fromEntries(wanted.map(n => [ n, shown.rows[n]?.cls + ' ' + shown.rows[n]?.result ]))));
    check('every-row-has-a-name-and-a-result', Object.entries(shown.rows).every(([ n, r ]) => r.name !== '' && r.name !== n && r.result !== '' && r.mark !== ''), JSON.stringify(shown.rows));
    check('nothing-is-fetched', fetched.length === 0, JSON.stringify(fetched.slice(0, 5)));
    check('rules-are-as-they-were', JSON.stringify(before) === JSON.stringify(after) && after.ids.length === 0, JSON.stringify({ before, after }));
    // What needs attention says what to do about it (the companion is not installed in this test).
    check('a-failing-check-comes-with-a-hint', shown.rows.companion?.cls === 'sc-fail' && (shown.rows.companion.hint ?? '').length > 20, JSON.stringify(shown.rows.companion));

    // 2. The report itself.
    const r1 = await fromWorker();
    report.first = r1;
    const sf = detailOf(r1, 'static-filtering');
    check('browser-and-engine-agree-on-the-samples', stateOf(r1, 'static-filtering') === 'pass' && sf.agree === sf.samples && sf.engineBlocks >= 10 && sf.engineBlocks < sf.samples, JSON.stringify(sf));
    const engineAfter = await (await sw()).evaluate(async ( ) => ({ engine: (await hybridDiag.getState()).engine, snapshot: (await chrome.storage.local.get('hybrid.diag.engineSnapshot'))['hybrid.diag.engineSnapshot'] !== undefined }));
    check('engine-and-its-snapshot-are-let-go-of', engineAfter.engine.ready === false && engineAfter.snapshot === false, JSON.stringify(engineAfter));

    // 3. With rules of the user's own: they stay, and none of them is in the report.
    const mine = 'secret-site.test * 3p-script block\n* * 3p-script block\nno-remote-fonts: * true\nno-popups: secret-site.test true';
    await (await sw()).evaluate(t => hybridDyn.setRules(t), mine);
    const b2 = await rulesNow();
    const r2 = await fromWorker();
    const a2 = await rulesNow();
    report.withOwnRules = r2;
    check('own-rules-untouched', JSON.stringify(b2) === JSON.stringify(a2) && a2.text.includes('secret-site.test'), JSON.stringify({ b2, a2 }));
    check('round-trips-step-aside-when-own-rules-already-block', stateOf(r2, 'firewall-round-trip') === 'info' && stateOf(r2, 'switch-round-trip') === 'info', JSON.stringify([ detailOf(r2, 'firewall-round-trip'), detailOf(r2, 'switch-round-trip') ]));
    check('report-holds-nothing-of-the-users', JSON.stringify(r2).includes('secret-site') === false && detailOf(r2, 'my-rules').savedLines === 4, JSON.stringify(detailOf(r2, 'my-rules')));
    await (await sw()).evaluate(( ) => hybridDyn.setRules(''));

    // 4. Things that are wrong are noticed.
    await page.evaluate(( ) => chrome.runtime.sendMessage({ what: 'setDefaultFilteringMode', level: 0 }));
    await sleep(2500);
    const r3 = await fromWorker();
    report.noFiltering = { mode: detailOf(r3, 'filtering-mode'), static: detailOf(r3, 'static-filtering') };
    check('no-filtering-by-default-is-noticed', stateOf(r3, 'filtering-mode') === 'fail' && stateOf(r3, 'static-filtering') !== 'pass', JSON.stringify(report.noFiltering));
    await page.evaluate(( ) => chrome.runtime.sendMessage({ what: 'setDefaultFilteringMode', level: 3 }));
    await sleep(2500);
    await (await sw()).evaluate(( ) => chrome.contextMenus.removeAll());
    const r4 = await fromWorker();
    check('missing-context-menu-is-noticed', stateOf(r4, 'context-menu') === 'fail', JSON.stringify(detailOf(r4, 'context-menu')));
    await (await sw()).evaluate(( ) => hybridCommands.buildMenu());
    const r5 = await fromWorker();
    check('back-to-passing-afterwards', [ 'context-menu', 'static-filtering', 'firewall-round-trip', 'switch-round-trip' ].every(n => stateOf(r5, n) === 'pass') && stateOf(r5, 'filtering-mode') === 'info', JSON.stringify(r5.summary));

    // 5. Two requests at once are one run.
    const [ x, y ] = await (await sw()).evaluate(( ) => Promise.all([ hybridSelfCheck.run(), hybridSelfCheck.run() ]).then(a => a.map(r => r.at)));
    check('one-run-at-a-time', x === y, `${x} ${y}`);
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
console.log(`SUMMARY hybrid.selfcheck: ${JSON.stringify({ browser: report.browserInfo?.version, brands: report.browserInfo?.brands, summary: report.first?.summary, tookMs: report.first?.tookMs, checks: checks.length, failed: report.failed, failedIds: checks.filter(c => c.pass === false).map(c => c.id), error: report.error ?? null })}`);
process.exit(report.failed ? 1 : 0);
