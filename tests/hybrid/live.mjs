// HYB-LIVE-01: following the official quick-fixes list from inside the extension.
// The fixture answers for ublockorigin.github.io, so the real address is used
// without leaving the machine. Checks: the list is fetched and compiled by the
// extension; its network filter, cosmetic filter, scriptlet and trusted
// scriptlet take effect (with "Allow User Scripts" on); directives for other
// browsers are left out; a list from elsewhere is not trusted; refresh picks
// up a changed list; switching off removes everything.
// Usage: node tests/hybrid/live.mjs [--ext <dir>] --out <json>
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
const report = { test: 'HYB-LIVE-01', checks };
setTimeout(( ) => { console.log('ERROR watchdog: test did not finish'); process.exit(3); }, 290000).unref();

const SITE = 'https://live-site.test/';
const LIVE_URL = 'https://ublockorigin.github.io/uAssets/filters/quick-fixes.min.txt';
const OTHER_URL = 'https://untrusted-lists.test/list.txt';
const NET1 = 'https://blocked-by-live.other-site.test/a.js';
const NET2 = 'https://added-later.other-site.test/b.js';
const listV1 = `! Title: uBlock filters – Quick fixes
! Expires: 12 hours
||blocked-by-live.other-site.test^
live-site.test##.live-cosmetic
live-site.test##+js(aopr, liveForbidden)
live-site.test##+js(trusted-set, liveTrusted, json:"yes")
!#if env_firefox
live-site.test##+js(aopr, firefoxOnly)
!#endif
`;
const texts = {
    [LIVE_URL]: listV1,
    [OTHER_URL]: '! Title: Somebody else\nlive-site.test##+js(aopr, otherForbidden)\nlive-site.test##+js(trusted-set, otherTrusted, json:"yes")\n',
};
const html = `<!doctype html><title>live</title>
<div class="live-cosmetic" id="cos">cosmetic target</div>
<script src="${NET1}"></script><script src="${NET2}"></script>
<script>
const probe = name => { try { void window[name]; return 'readable'; } catch { return 'trapped'; } };
document.documentElement.dataset.r = JSON.stringify({
    liveForbidden: probe('liveForbidden'), firefoxOnly: probe('firefoxOnly'), otherForbidden: probe('otherForbidden'),
    liveTrusted: String(window.liveTrusted), otherTrusted: String(window.otherTrusted),
});
</script>`;
const tls = ensureCerts(`${root}/.work/certs`, spec);
const fixture = await startFixture(spec, tls, {
    pages: { [SITE]: html }, texts,
    hosts: [ 'live-site.test', 'ublockorigin.github.io', 'untrusted-lists.test', 'blocked-by-live.other-site.test', 'added-later.other-site.test' ],
});

async function session(name, userScripts, body) {
    const profile = `${root}/.profiles/live-${name}`;
    rmSync(profile, { recursive: true, force: true });
    const l = await launch({ profile, ext, proxy: { server: `http://127.0.0.1:${fixture.port}` }, args: [ `--ignore-certificate-errors-spki-list=${tls.spkiSha256}` ], developerMode: true });
    try {
        report.browserInfo = l.info;
        await sleep(4000);
        if ( userScripts ) {
            const ui = await l.context.newPage();
            await ui.goto('chrome://extensions/');
            // The switch on the extension's Details page ("Allow User Scripts").
            const r = await ui.evaluate(id => new Promise(res => { chrome.developerPrivate.updateExtensionConfiguration({ extensionId: id, userScriptsAccess: true }, () => res(chrome.runtime.lastError?.message ?? 'ok')); }), l.extensionId);
            report.userScriptsSwitch = r;
            await ui.close();
            await sleep(1500);
        }
        const site = await l.context.newPage();
        const visit = async ( ) => {
            fixture.take();
            await site.goto(SITE, { waitUntil: 'load' }).catch(() => {});
            await sleep(1500);
            const seen = new Set(fixture.take());
            const dom = await site.evaluate(() => ({ ...JSON.parse(document.documentElement.dataset.r), cosHidden: getComputedStyle(document.getElementById('cos')).display === 'none' }));
            return { net1: seen.has(NET1), net2: seen.has(NET2), ...dom };
        };
        const tab = await l.context.newPage();
        await tab.goto(`chrome-extension://${l.extensionId}/hybrid/diag.html`);
        await tab.waitForSelector('#liveQuickFixes');
        const lists = ( ) => tab.evaluate(() => chrome.runtime.sendMessage({ what: 'getImportedLists' }));
        const fetched = async url => { for ( let i = 0; i < 40; i++ ) { const x = (await lists() ?? []).find(a => a.id === url); if ( x?.time?.updated ) { return x; } await sleep(500); } return null; };
        await body({ l, visit, tab, lists, fetched });
    } finally {
        await l.context.close().catch(() => {});
    }
}

try {
    await session('on', true, async ({ visit, tab, lists, fetched }) => {
        let v = await visit();
        check('baseline-nothing-applied', v.net1 && v.net2 && v.cosHidden === false && v.liveForbidden === 'readable' && v.liveTrusted === 'undefined', JSON.stringify(v));
        await tab.click('#liveQuickFixes');
        const l1 = await fetched(LIVE_URL);
        report.liveList = l1 ? { filters: l1.filters, rules: l1.rules, expires: l1.expires, name: l1.name } : null;
        check('list-fetched-and-compiled-by-the-extension', l1 !== null && l1.enabled === true && l1.rules.total >= 1, JSON.stringify(report.liveList));
        check('list-own-refresh-interval-is-used', l1 !== null && l1.expires === 0.5, `expires=${l1?.expires} days`);
        await sleep(4000);
        v = await visit();
        check('network-filter-of-live-list-enforced', v.net1 === false && v.net2 === true);
        check('cosmetic-filter-of-live-list-applied', v.cosHidden === true);
        check('scriptlet-of-live-list-applied', v.liveForbidden === 'trapped');
        check('trusted-scriptlet-of-official-list-applied', v.liveTrusted === 'yes', v.liveTrusted);
        check('directives-for-other-browsers-left-out', v.firefoxOnly === 'readable');
        await tab.reload();
        await tab.waitForSelector('#liveQuickFixes');
        await sleep(1500);
        check('hybrid-tab-shows-state', await tab.evaluate(() => document.getElementById('liveQuickFixes').checked && /\d/.test(document.getElementById('liveState').textContent)), await tab.textContent('#liveState'));

        // A list from anywhere else: ordinary scriptlets yes, trusted ones no.
        await tab.evaluate(url => chrome.runtime.sendMessage({ what: 'importFilterList', url }), OTHER_URL);
        await fetched(OTHER_URL);
        await sleep(4000);
        v = await visit();
        check('other-list-is-not-trusted', v.otherForbidden === 'trapped' && v.otherTrusted === 'undefined' && v.liveTrusted === 'yes', JSON.stringify(v));

        // The published list changes; a refresh picks it up.
        texts[LIVE_URL] = `${listV1}||added-later.other-site.test^\n`;
        await tab.click('#liveUpdate');
        let refreshed = false;
        for ( let i = 0; i < 20 && refreshed === false; i++ ) { await sleep(1000); refreshed = (await visit()).net2 === false; }
        check('refresh-picks-up-changed-list', refreshed);

        // Off: nothing of the list remains.
        await tab.reload();
        await tab.waitForSelector('#liveQuickFixes');
        await sleep(1200);
        await tab.click('#liveQuickFixes');
        await sleep(6000);
        v = await visit();
        const left = (await lists() ?? []).map(a => a.id);
        check('switching-off-removes-the-list', left.includes(LIVE_URL) === false && v.net1 && v.net2 && v.cosHidden === false && v.liveForbidden === 'readable' && v.liveTrusted === 'undefined', JSON.stringify({ left, v }));
    });
    texts[LIVE_URL] = listV1;
    await session('off', false, async ({ visit, tab, fetched }) => {
        await tab.click('#liveQuickFixes');
        await fetched(LIVE_URL);
        await sleep(5000);
        const v = await visit();
        report.withoutUserScripts = v;
        check('without-user-scripts-only-network-filters-apply', v.net1 === false && v.liveForbidden === 'readable' && v.liveTrusted === 'undefined' && v.cosHidden === false, JSON.stringify(v));
        await tab.reload();
        await tab.waitForSelector('#liveQuickFixes');
        await sleep(1500);
        check('hybrid-tab-says-user-scripts-are-off', /OFF|未開啟/.test(await tab.textContent('#liveState')), await tab.textContent('#liveState'));
    });
} catch (e) {
    report.error = String(e?.stack ?? e).slice(0, 1400);
} finally {
    await fixture.close();
}
report.failed = checks.filter(c => c.pass === false).length + (report.error ? 1 : 0);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 1));
if ( report.error ) { console.log(`ERROR ${report.error}`); }
console.log(`SUMMARY hybrid.live: ${JSON.stringify({ browser: report.browserInfo?.version, brands: report.browserInfo?.brands, userScriptsSwitch: report.userScriptsSwitch ?? null, liveList: report.liveList ?? null, checks: checks.length, failed: report.failed, failedIds: checks.filter(c => c.pass === false).map(c => c.id), error: report.error ?? null })}`);
process.exit(report.failed ? 1 : 0);
