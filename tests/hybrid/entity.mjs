// Entity-domain rules test (domain=name.*) for the Hybrid extension.
// Usage: node tests/hybrid/entity.mjs [--ext <unpacked dir>] --out <json>
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureCerts } from '../diff/make-certs.mjs';
import { startFixture } from '../diff/fixture-proxy.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const ext = resolve(arg('ext') ?? process.env.HYBRID_EXT ?? `${root}/dist/hybrid-chromium`);
const out = resolve(arg('out'));
if ( existsSync(`${ext}/hybrid/entity-sw.js`) === false ) { console.error(`No Hybrid extension with entity rules at ${ext}`); process.exit(2); }
const spec = JSON.parse(readFileSync(`${root}/tests/diff/cases.json`, 'utf8'));
const byId = Object.fromEntries(spec.cases.map(c => [ c.id, c ]));
const profile = `${root}/.profiles/hybrid-entity`;
rmSync(profile, { recursive: true, force: true });

const checks = [];
const check = (id, pass, detail) => { checks.push({ id, pass: pass === true, detail: detail === undefined ? undefined : String(detail).slice(0, 300) }); };
// Measurements are reported, not gated: they depend on timing.
const measurements = {};
const report = { test: 'HYB-ENTITY-01', checks, measurements };

const tls = ensureCerts(`${root}/.work/certs`, spec);
const fixture = await startFixture(spec, tls);
const context = await chromium.launchPersistentContext(profile, {
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chromium' }),
    headless: true, locale: 'en-US',
    proxy: { server: `http://127.0.0.1:${fixture.port}` },
    args: [
        `--ignore-certificate-errors-spki-list=${tls.spkiSha256}`,
        `--disable-extensions-except=${ext}`, `--load-extension=${ext}`,
    ],
});
const getSW = async () => context.serviceWorkers()[0] ?? context.waitForEvent('serviceworker', { timeout: 15000 });
const ent = async (fn, a) => (await getSW()).evaluate(([ fn, a ]) => globalThis.hybridEntity[fn](a), [ fn, a ]);
// Visit a URL once; return the set of URLs the fixture server received.
const visit = async url => {
    fixture.take();
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'load' }).catch(() => {});
    await page.waitForTimeout(1200);
    await page.close();
    return new Set(fixture.take());
};
const stopServiceWorker = async () => {
    const helper = await context.newPage();
    const cdp = await context.newCDPSession(helper);
    await cdp.send('ServiceWorker.enable');
    await cdp.send('ServiceWorker.stopAllWorkers');
    await new Promise(r => setTimeout(r, 1500));
    await helper.close();
};

try {
    await getSW();
    report.browser = context.browser()?.version() ?? null;
    await new Promise(r => setTimeout(r, 3000)); // first-run setup of the extension
    const A = byId['NET-013'], CTRL = byId['NET-014'], B = byId['NET-015'];

    let st = await ent('getState');
    check('on-by-default-nothing-installed', st.enabled === true && st.installedRules === 0 && st.names > 0, JSON.stringify(st));

    // 1. First visit to a matching site installs its rules.
    let seen = await visit(A.page);
    st = await ent('getState');
    check('rules-installed-for-visited-site', st.installedSites.includes('gplinks.co') && st.installedRules > 0, JSON.stringify(st.installedSites));
    seen = await visit(A.page);
    check('blocked-from-second-visit', seen.has(A.page) && seen.has(A.url) === false);

    // 2. The same resource from an unrelated page is untouched.
    seen = await visit(CTRL.page);
    check('unrelated-page-not-affected', seen.has(CTRL.url));

    // 3. Name matching follows uBO's entity semantics.
    await visit('https://gplinks.evil-example.com/');   // "gplinks" is not the registrable name here
    await visit('https://gplinks.co.uk/');              // multi-label public suffix
    await visit('https://www.gplinks.net/');            // subdomain of name.tld
    await visit('https://notgplinks.org/');             // different label
    st = await ent('getState');
    check('no-rule-for-lookalike-host', st.installedSites.some(s => s.includes('evil-example')) === false, JSON.stringify(st.installedSites));
    check('multi-label-suffix-handled', st.installedSites.includes('gplinks.co.uk'), JSON.stringify(st.installedSites));
    check('subdomain-maps-to-site', st.installedSites.includes('gplinks.net'), JSON.stringify(st.installedSites));
    check('different-label-ignored', st.installedSites.some(s => s.includes('notgplinks')) === false, JSON.stringify(st.installedSites));

    // 4. Rules persist while the service worker is stopped and restarted.
    await stopServiceWorker();
    seen = await visit(B.page);
    st = await ent('getState');
    check('rules-survive-worker-restart', st.installedSites.includes('gplinks.co') && st.installedSites.includes('megalink.io'), JSON.stringify(st.installedSites));
    seen = await visit(B.page);
    check('cold-start-site-blocked-from-second-visit', seen.has(B.page) && seen.has(B.url) === false);

    // 5. Switching the feature off removes every rule it added.
    st = await ent('setEnabled', false);
    check('off-removes-all-rules', st.enabled === false && st.installedRules === 0, JSON.stringify(st));
    seen = await visit(A.page);
    check('off-restores-upstream-behaviour', seen.has(A.url));
    st = await ent('getState');
    check('off-installs-nothing', st.installedRules === 0, String(st.installedRules));

    // 6. And back on.
    await ent('setEnabled', true);
    await visit(A.page);
    seen = await visit(A.page);
    check('on-again-blocks', seen.has(A.url) === false);
    report.finalState = await ent('getState');

    // 7. Measurement: is the very FIRST visit to a matching site already
    //    covered? The rule is installed when navigation starts, in a race with
    //    the page loading. Measured with the document served instantly (worst
    //    case, no real network is that fast) and with 100 ms of latency; with
    //    the service worker awake and stopped. Reported, not gated.
    for ( const delay of [ 0, 100 ] ) {
        for ( const worker of [ 'awake', 'stopped' ] ) {
            const key = `firstVisit_${worker}_${delay}ms`;
            const trials = [];
            for ( let i = 0; i < 3; i++ ) {
                await ent('setEnabled', false);      // forget every site
                await ent('setEnabled', true);
                fixture.setPageDelay(delay);
                if ( worker === 'stopped' ) { await stopServiceWorker(); }
                const got = await visit(A.page);
                const s2 = await ent('getState');
                trials.push({ blocked: got.has(A.page) && got.has(A.url) === false, installMs: s2.stats.lastInstallMs });
            }
            fixture.setPageDelay(0);
            measurements[key] = { blocked: `${trials.filter(t => t.blocked).length}/${trials.length}`, installMs: trials.map(t => t.installMs) };
        }
    }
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
console.log(`MEASURED ${JSON.stringify(measurements)}`);
if ( report.error ) { console.log(`ERROR ${report.error}`); }
process.exit(report.failed ? 1 : 0);
