// HYB-TRUST-01: a site set to "no filtering" really is not filtered.
// uBO Lite does this with one allow-all rule for the site's documents; Chrome
// applies such a rule to a document's earliest requests with a race, so that
// a filter list rule now and then still stops one. Measured here over many
// visits, with official uBO Lite next to this build (which adds a rule of its
// own that does not depend on the document having been seen first).
// Usage: node tests/hybrid/trusted.mjs --out <json> [--ext <dir>] [--ubol <dir>] [--visits <n>]
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureCerts } from '../diff/make-certs.mjs';
import { startFixture } from '../diff/fixture-proxy.mjs';
import { launch } from '../lib/launch.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const out = resolve(arg('out'));
const hybrid = resolve(arg('ext') ?? process.env.HYBRID_EXT ?? `${root}/dist/hybrid-chromium`);
const ubol = resolve(arg('ubol') ?? `${root}/.work/upstream/uBOL-home/chromium`);
const VISITS = Number(arg('visits') ?? 30);
const spec = JSON.parse(readFileSync(`${root}/tests/diff/cases.json`, 'utf8'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const checks = [];
const check = (id, pass, detail) => {
    checks.push({ id, pass: pass === true, detail: detail === undefined ? undefined : String(detail).slice(0, 500) });
    console.log(`${pass === true ? 'PASS' : 'FAIL'} ${id}${pass === true ? '' : ` — ${String(detail ?? '').slice(0, 500)}`}`);
};
const report = { test: 'HYB-TRUST-01', visits: VISITS, checks };
setTimeout(( ) => { console.log('ERROR watchdog: test did not finish'); process.exit(3); }, 285000).unref();

// The page asks for what the lists block as early as a page can: in its <head>.
const SITE = 'https://trust-site.test/';
const SUB = 'https://www.trust-site.test/';
const OTHER = 'https://trust-other.test/';
const BLOCKED = [ 'https://securepubads.g.doubleclick.net/tag/js/gpt.js', 'https://www.google-analytics.com/analytics.js', 'https://ad.doubleclick.net/pixel.gif' ];
const html = `<!doctype html><html><head><title>trusted</title>
<script src="${BLOCKED[0]}"></script><script src="${BLOCKED[1]}"></script>
</head><body><img src="${BLOCKED[2]}"><p>text</p>
<iframe src="https://cdn.other-site.test/trust-frame.html"></iframe></body></html>`;
const frame = `<!doctype html><title>frame</title><script src="${BLOCKED[1]}?frame"></script>`;

const tls = ensureCerts(`${root}/.work/certs`, spec);
const fixture = await startFixture(spec, tls, {
    pages: { [SITE]: html, [SUB]: html, [OTHER]: html, 'https://cdn.other-site.test/trust-frame.html': frame },
    hosts: [ 'trust-site.test', 'www.trust-site.test', 'trust-other.test', 'cdn.other-site.test' ],
});

async function run(name, ext, steps) {
    const profile = `${root}/.profiles/trusted-${name}`;
    rmSync(profile, { recursive: true, force: true });
    const l = await launch({ profile, ext, proxy: { server: `http://127.0.0.1:${fixture.port}` }, args: [ `--ignore-certificate-errors-spki-list=${tls.spkiSha256}` ], developerMode: true });
    try {
        await sleep(5000);
        const own = await l.context.newPage();
        await own.goto(`chrome-extension://${l.extensionId}/dashboard.html`, { waitUntil: 'load' });
        const lite = msg => own.evaluate(m => chrome.runtime.sendMessage(m), msg);
        const page = await l.context.newPage();
        // One visit: which of the list-blocked addresses reached the server.
        const visit = async url => {
            fixture.take();
            await page.goto(url, { waitUntil: 'load' }).catch(( ) => {});
            await sleep(700);
            const seen = new Set(fixture.take());
            return { top: BLOCKED.filter(u => seen.has(u)).length, frame: seen.has(`${BLOCKED[1]}?frame`) };
        };
        const many = async (url, n) => {
            let all = 0, frames = 0;
            for ( let i = 0; i < n; i++ ) { const v = await visit(url); if ( v.top === BLOCKED.length ) { all += 1; } if ( v.frame ) { frames += 1; } }
            return { all, frames, of: n };
        };
        return await steps({ l, lite, visit, many });
    } finally {
        await l.context.close().catch(( ) => {});
    }
}

try {
    if ( existsSync(`${ubol}/manifest.json`) ) {
        report.officialUboLite = await run('ubol', ubol, async ({ lite, visit, many }) => {
            const filtered = await visit(SITE);
            await lite({ what: 'setFilteringMode', hostname: 'trust-site.test', level: 0 });
            await sleep(2500);
            return { filteredBefore: filtered, trusted: await many(SITE, VISITS) };
        });
        console.log(`official uBO Lite: ${JSON.stringify(report.officialUboLite)}`);
    }
    report.hybrid = await run('hybrid', hybrid, async ({ l, lite, visit, many }) => {
        const r = { filteredBefore: await visit(SITE) };
        await lite({ what: 'setFilteringMode', hostname: 'trust-site.test', level: 0 });
        await sleep(2500);
        r.trusted = await many(SITE, VISITS);
        r.subdomain = await many(SUB, 6);
        r.otherSite = await visit(OTHER);
        r.rule = await (await l.serviceWorker()).evaluate(async ( ) => (await chrome.declarativeNetRequest.getDynamicRules()).filter(x => x.id === 5099999));
        // Back to filtering: the rule goes away with the setting.
        await lite({ what: 'setFilteringMode', hostname: 'trust-site.test', level: 3 });
        await sleep(2500);
        r.filteredAgain = await visit(SITE);
        r.ruleAfter = await (await l.serviceWorker()).evaluate(async ( ) => (await chrome.declarativeNetRequest.getDynamicRules()).filter(x => x.id === 5099999).length);
        return r;
    });
    const h = report.hybrid;
    check('filtered-before-being-trusted', h.filteredBefore.top === 0 && h.filteredBefore.frame === false, JSON.stringify(h.filteredBefore));
    check('nothing-blocked-on-a-trusted-site-in-every-visit', h.trusted.all === VISITS && h.trusted.frames === VISITS, JSON.stringify(h.trusted));
    check('subdomains-of-a-trusted-site-too', h.subdomain.all === 6, JSON.stringify(h.subdomain));
    check('other-sites-are-still-filtered', h.otherSite.top === 0, JSON.stringify(h.otherSite));
    check('one-rule-for-the-trusted-sites', h.rule.length === 1 && h.rule[0].action.type === 'allow' && h.rule[0].condition.topDomains?.join() === 'trust-site.test', JSON.stringify(h.rule));
    check('filtered-again-and-rule-gone-when-no-longer-trusted', h.filteredAgain.top === 0 && h.ruleAfter === 0, JSON.stringify({ again: h.filteredAgain, rule: h.ruleAfter }));
} catch (e) {
    report.error = String(e?.stack ?? e).slice(0, 1200);
} finally {
    await fixture.close();
}
report.failed = checks.filter(c => c.pass === false).length + (report.error ? 1 : 0);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 1));
if ( report.error ) { console.log(`ERROR ${report.error}`); }
console.log(`SUMMARY hybrid.trusted: ${JSON.stringify({ visits: VISITS, officialUboLite: report.officialUboLite?.trusted, hybrid: report.hybrid?.trusted, checks: checks.length, failed: report.failed, failedIds: checks.filter(c => c.pass === false).map(c => c.id), error: report.error ?? null })}`);
process.exit(report.failed ? 1 : 0);
