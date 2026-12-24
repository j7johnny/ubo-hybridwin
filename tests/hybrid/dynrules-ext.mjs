// Dynamic filtering rules inside the Hybrid extension, against the fixture.
// Usage: node tests/hybrid/dynrules-ext.mjs [--ext <unpacked dir>] --out <json>
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureCerts } from '../diff/make-certs.mjs';
import { startFixture } from '../diff/fixture-proxy.mjs';
import { launch } from '../lib/launch.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const ext = resolve(arg('ext') ?? process.env.HYBRID_EXT ?? `${root}/dist/hybrid-chromium`);
const out = resolve(arg('out'));
if ( existsSync(`${ext}/hybrid/dynrules-sw.js`) === false ) { console.error(`No Hybrid extension with dynamic rules at ${ext}`); process.exit(2); }
const spec = JSON.parse(readFileSync(`${root}/tests/diff/cases.json`, 'utf8'));
const url = id => spec.cases.find(c => c.id === id).url;
const profile = `${root}/.profiles/hybrid-dynrules`;
rmSync(profile, { recursive: true, force: true });

const checks = [];
const check = (id, pass, detail) => { checks.push({ id, pass: pass === true, detail: detail === undefined ? undefined : String(detail).slice(0, 300) }); };
const report = { test: 'HYB-DYN-02', checks };
const tls = ensureCerts(`${root}/.work/certs`, spec);
const fixture = await startFixture(spec, tls);
const { context, info, serviceWorker, extensionId } = await launch({
    profile, ext,
    proxy: { server: `http://127.0.0.1:${fixture.port}` },
    args: [ `--ignore-certificate-errors-spki-list=${tls.spkiSha256}` ],
});
report.browserInfo = info;
const call = async (obj, fn, a) => (await serviceWorker()).evaluate(([ obj, fn, a ]) => globalThis[obj][fn](a), [ obj, fn, a ]);
const visit = async () => {
    fixture.take();
    const page = await context.newPage();
    await page.goto(spec.page, { waitUntil: 'load' }).catch(() => {});
    await page.waitForTimeout(1200);
    await page.close();
    return new Set(fixture.take());
};
// Fixture resources on the default page, by how the static rulesets treat them.
const FIRST_PARTY_SCRIPT = url('NET-004');       // allowed
const THIRD_PARTY_SCRIPT = url('NET-014');       // allowed (control case)
const THIRD_PARTY_IMAGE = url('NET-012');        // allowed
const STATICALLY_BLOCKED = url('NET-003');       // blocked by the static rulesets
const STATICALLY_NEUTERED = url('NET-001');      // gpt.js: redirected to a neutered script

try {
    await serviceWorker();
    await new Promise(r => setTimeout(r, 3000));
    let seen = await visit();
    // Wait until the static rulesets are active.
    for ( let i = 0; i < 15 && seen.has(STATICALLY_BLOCKED); i++ ) { await new Promise(r => setTimeout(r, 1000)); seen = await visit(); }
    check('baseline', seen.has(FIRST_PARTY_SCRIPT) && seen.has(THIRD_PARTY_SCRIPT) && seen.has(THIRD_PARTY_IMAGE) && seen.has(STATICALLY_BLOCKED) === false && seen.has(STATICALLY_NEUTERED) === false);

    let r = await call('hybridDyn', 'setRules', '* * 3p-script block');
    seen = await visit();
    check('block-3p-scripts-everywhere', r.installedRules === 1 && seen.has(THIRD_PARTY_SCRIPT) === false && seen.has(FIRST_PARTY_SCRIPT) && seen.has(THIRD_PARTY_IMAGE), JSON.stringify(r));

    r = await call('hybridDyn', 'setRules', '* * 3p-script block\nfixture-site.test * 3p-script noop');
    seen = await visit();
    check('noop-returns-site-to-static-rules', seen.has(THIRD_PARTY_SCRIPT) && seen.has(STATICALLY_BLOCKED) === false && seen.has(STATICALLY_NEUTERED) === false, JSON.stringify(r));

    r = await call('hybridDyn', 'setRules', 'fixture-site.test securepubads.g.doubleclick.net * allow');
    seen = await visit();
    check('allow-overrides-static-block', seen.has(STATICALLY_NEUTERED) && seen.has(STATICALLY_BLOCKED) === false, JSON.stringify(r));

    r = await call('hybridDyn', 'setRules', '* * 3p block\nfixture-site.test other-site.test * noop');
    seen = await visit();
    check('destination-noop-inside-3p-block', seen.has(THIRD_PARTY_IMAGE) && seen.has(THIRD_PARTY_SCRIPT) === false && seen.has(FIRST_PARTY_SCRIPT), JSON.stringify(r));

    // Switches are part of the same rule text; a switch this build lacks is reported, a non-rule is rejected.
    r = await call('hybridDyn', 'setRules', '* * 3p-script block\nno-scripting: example.com true\nno-strict-blocking: * true\n* * inline-script block\nnot a rule');
    check('feedback-on-unsupported-lines', r.accepted === 3 && r.unsupported.length === 1 && r.rejected.length === 1, JSON.stringify(r));

    // inline-script: the page's inline script must not run, on that site only.
    const inlineCase = spec.cases.find(c => c.id === 'EVAL-004');
    const inlineRan = async () => {
        const page = await context.newPage();
        await page.goto(inlineCase.page, { waitUntil: 'load' }).catch(() => {});
        await page.waitForTimeout(800);
        const v = await page.evaluate(() => String(window.__inline)).catch(e => `error: ${e}`);
        await page.close();
        return v;
    };
    await call('hybridDyn', 'setRules', '');
    const before = await inlineRan();
    await call('hybridDyn', 'setRules', 'jeuxvideo.com * inline-script block');
    const blocked = await inlineRan();
    await call('hybridDyn', 'setRules', 'other.example * inline-script block');
    const elsewhere = await inlineRan();
    check('inline-script-block-stops-inline-scripts', before === 'ran' && blocked === 'undefined' && elsewhere === 'ran', JSON.stringify({ before, blocked, elsewhere }));
    r = await call('hybridDyn', 'setRules', '* * 3p-script block');

    // Rules and their text survive a service worker restart.
    const helper = await context.newPage();
    const cdp = await context.newCDPSession(helper);
    await cdp.send('ServiceWorker.enable');
    await cdp.send('ServiceWorker.stopAllWorkers');
    await new Promise(r => setTimeout(r, 1500));
    await helper.close();
    seen = await visit();
    const st = await call('hybridDyn', 'getState');
    check('rules-persist-across-worker-restart', seen.has(THIRD_PARTY_SCRIPT) === false && st.installedRules === 1 && st.text.startsWith('* * 3p-script block'), JSON.stringify(st).slice(0, 200));

    // Diagnostics do not count a user rule as a disagreement.
    await call('hybridDiag', 'setEnabled', true);
    await call('hybridDiag', 'whenEngineReady');
    await visit();
    await new Promise(r => setTimeout(r, 1500));
    const log = await call('hybridDiag', 'getLog', { limit: 500 });
    const e = log.filter(x => x.url.startsWith(THIRD_PARTY_SCRIPT.split('?')[0]) && x.top === 'fixture-site.test').at(-1);
    check('diagnostics-class-user-rule', e?.cls === 'user-rule' && e?.actual === 'blocked', JSON.stringify(e));
    const dstate = await call('hybridDiag', 'getState');
    check('diagnostics-no-false-extra', dstate.counters['dnr-extra'] === 0, JSON.stringify(dstate.counters));
    await call('hybridDiag', 'setEnabled', false);

    // A site the user set to "no filtering" is not touched by anything:
    // neither static rules, nor dynamic rules, nor entity-domain rules.
    const setMode = async (hostname, level) => {
        const p = await context.newPage();
        await p.goto(`chrome-extension://${extensionId}/dashboard.html`, { waitUntil: 'load' });
        await p.waitForTimeout(800);
        const out = await p.evaluate(a => chrome.runtime.sendMessage({ what: 'setFilteringMode', hostname: a.hostname, level: a.level }), { hostname, level });
        await p.close();
        // uBO Lite writes its trusted-site rule a moment after answering: wait
        // until the browser really has (or no longer has) that rule.
        const want = level === 0;
        for ( let i = 0; i < 40; i++ ) {
            const has = await (await serviceWorker()).evaluate(async h => (await chrome.declarativeNetRequest.getDynamicRules())
                .some(r => r.action.type === 'allowAllRequests' && (r.condition.requestDomains ?? []).includes(h)), hostname);
            if ( has === want ) { break; }
            await new Promise(r => setTimeout(r, 250));
        }
        await new Promise(r => setTimeout(r, 300));
        return out;
    };
    await call('hybridDyn', 'setRules', '* * 3p-script block');
    const modeSet = await setMode('fixture-site.test', 0);
    // Chrome applies an allow-all rule to a page's requests with a small race:
    // measured here, about 1 visit in 40 still has one early request blocked.
    // That is the browser's behaviour for uBO Lite's own trusted-site rule too,
    // so the check is "nearly always", and the count is recorded.
    let exempt = 0;
    for ( let i = 0; i < 5; i++ ) {
        seen = await visit();
        if ( seen.has(THIRD_PARTY_SCRIPT) && seen.has(STATICALLY_BLOCKED) ) { exempt += 1; }
    }
    report.trustedSiteExemptVisits = `${exempt}/5`;
    // Trusted hostnames are excluded inside the compiled rules, so this holds on every visit.
    check('no-filtering-site-wins-over-dynamic-rules', modeSet === 0 && exempt === 5, `mode=${modeSet} exempt=${exempt}/5`);
    const entityCase = spec.cases.find(c => c.id === 'NET-013');
    const visitEntity = async () => {
        fixture.take();
        const page = await context.newPage();
        await page.goto(entityCase.page, { waitUntil: 'load' }).catch(() => {});
        await page.waitForTimeout(1200);
        await page.close();
        return new Set(fixture.take());
    };
    await call('hybridDyn', 'setRules', '');
    await visitEntity();
    const entityOn = await visitEntity();
    await setMode('gplinks.co', 0);
    // The first visit after trusting the site is where its entity rules are
    // withdrawn; from then on nothing of ours can touch it.
    await visitEntity();
    await new Promise(r => setTimeout(r, 500));
    const entityState = await call('hybridEntity', 'getState');
    const entityTrusted = await visitEntity();
    check('no-filtering-site-has-no-entity-rules', entityOn.has(entityCase.url) === false && entityTrusted.has(entityCase.url) && entityState.installedSites.includes('gplinks.co') === false, JSON.stringify({ blockedBefore: entityOn.has(entityCase.url) === false, reachedWhenTrusted: entityTrusted.has(entityCase.url), pageLoadedWhenTrusted: entityTrusted.has(entityCase.page), dyn: await (await serviceWorker()).evaluate(async () => (await chrome.declarativeNetRequest.getDynamicRules()).filter(r => r.id >= 7000000).map(r => `${r.id}:${r.action.type}:${(r.condition.requestDomains ?? r.condition.initiatorDomains ?? []).join('|')}`)) }));
    await setMode('fixture-site.test', 3);
    await setMode('gplinks.co', 3);
    await visitEntity();
    const entityBack = await visitEntity();
    check('entity-rules-return-when-filtering-resumes', entityBack.has(entityCase.url) === false);

    r = await call('hybridDyn', 'setRules', '');
    seen = await visit();
    check('empty-text-removes-everything', r.installedRules === 0 && seen.has(THIRD_PARTY_SCRIPT), JSON.stringify(r));
} catch (e) {
    report.error = String(e?.stack ?? e).slice(0, 1500);
} finally {
    await context.close().catch(() => {});
    await fixture.close();
}
report.failed = checks.filter(c => c.pass === false).length + (report.error ? 1 : 0);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 1));
for ( const c of checks ) { console.log(`${c.pass ? 'PASS' : 'FAIL'} ${c.id}${c.pass ? '' : ` — ${c.detail ?? ''}`}`); }
if ( report.error ) { console.log(`ERROR ${report.error}`); }
console.log(`SUMMARY dynrulesExt: ${JSON.stringify({ browser: info.version, brands: info.brands, checks: checks.length, failed: report.failed, trustedSiteExemptVisits: report.trustedSiteExemptVisits, error: report.error ?? null, failedIds: checks.filter(c => !c.pass).map(c => `${c.id}: ${c.detail ?? ''}`) })}`);
process.exit(report.failed ? 1 : 0);
