// HYB-COST-01: a measurement, not a pass/fail test. What the filtering modes
// cost a page: the page's own main-thread time (tasks, script, style, layout,
// as the browser's Performance domain reports them) for a document with a few
// thousand elements that keeps adding more, under
//   no extension / official uBO Lite / this build, in "Optimal" and "Complete".
// "Complete" adds generic cosmetic filtering, which looks at every element.
// The numbers are for this browser on this machine and one made-up page; they
// say how the modes compare, not what a real site costs.
// Usage: node tests/hybrid/cost.mjs --out <json> [--ext <dir>] [--ubol <dir>]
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
const hybrid = resolve(arg('ext') ?? process.env.HYBRID_EXT ?? `${root}/dist/hybrid-chromium`);
const ubol = resolve(arg('ubol') ?? `${root}/.work/upstream/uBOL-home/chromium`);
const spec = JSON.parse(readFileSync(`${root}/tests/diff/cases.json`, 'utf8'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
setTimeout(( ) => { console.log('ERROR watchdog: measurement did not finish'); process.exit(3); }, 290000).unref();

const SITE = 'https://cost-site.test/';
const VISITS = 7, KEEP = 5;
// 4,000 elements at first, then 1,000 more in ten steps; one in forty carries a
// class a generic filter names (.sponsored-ad, .ad-slot), the others do not.
const html = `<!doctype html><title>cost</title><div id="root"></div>
<script>
(function() {
    const words = [ 'card', 'item', 'row', 'cell', 'title', 'meta', 'body', 'link', 'thumb', 'note' ];
    let n = 0;
    const make = count => {
        const frag = document.createDocumentFragment();
        for ( let i = 0; i < count; i++, n++ ) {
            const el = document.createElement('div');
            el.className = n % 40 === 0 ? (n % 80 === 0 ? 'sponsored-ad' : 'ad-slot') : words[n % 10] + '-' + (n % 97) + ' ' + words[(n + 3) % 10];
            el.id = 'e' + n;
            el.textContent = 'x';
            frag.append(el);
        }
        document.getElementById('root').append(frag);
    };
    make(4000);
    let steps = 0;
    const timer = setInterval(() => { make(100); if ( ++steps === 10 ) { clearInterval(timer); window.__done = true; } }, 100);
})();
</script>`;

const tls = ensureCerts(`${root}/.work/certs`, spec);
const fixture = await startFixture(spec, tls, { pages: { [SITE]: html }, hosts: [ 'cost-site.test' ] });
const median = a => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

async function measure(name, ext, mode) {
    const profile = `${root}/.profiles/cost-${name}`;
    rmSync(profile, { recursive: true, force: true });
    const l = await launch({ profile, ext, proxy: { server: `http://127.0.0.1:${fixture.port}` }, args: [ `--ignore-certificate-errors-spki-list=${tls.spkiSha256}` ], developerMode: Boolean(ext) });
    try {
        if ( ext ) {
            await sleep(5000);
            const p = await l.context.newPage();
            await p.goto(`chrome-extension://${l.extensionId}/dashboard.html`, { waitUntil: 'load' });
            await sleep(1000);
            await p.evaluate(level => chrome.runtime.sendMessage({ what: 'setDefaultFilteringMode', level }), mode);
            await sleep(3000);
            await p.close();
        }
        const runs = [];
        let hidden = null;
        for ( let i = 0; i < VISITS; i++ ) {
            const page = await l.context.newPage();
            const cdp = await l.context.newCDPSession(page);
            await cdp.send('Performance.enable');
            await page.goto(SITE, { waitUntil: 'load' });
            await page.waitForFunction(( ) => window.__done === true, null, { timeout: 15000 });
            await sleep(1500);
            const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x => [ x.name, x.value ]));
            hidden = await page.evaluate(( ) => [ ...document.querySelectorAll('.sponsored-ad, .ad-slot') ].filter(e => getComputedStyle(e).display === 'none').length);
            runs.push({ task: m.TaskDuration, script: m.ScriptDuration, style: m.RecalcStyleDuration, layout: m.LayoutDuration });
            await page.close();
        }
        const kept = runs.slice(-KEEP);
        const ms = key => Math.round(median(kept.map(r => r[key])) * 1000);
        return { mode, hiddenOf125: hidden, taskMs: ms('task'), scriptMs: ms('script'), styleMs: ms('style'), layoutMs: ms('layout') };
    } finally {
        await l.context.close().catch(( ) => {});
    }
}

const report = { test: 'HYB-COST-01', visits: VISITS, medianOfLast: KEEP, results: {}, errors: [] };
const plan = [
    [ 'none', undefined, null ],
    [ 'ubol-optimal', ubol, 2 ], [ 'ubol-complete', ubol, 3 ],
    [ 'hybrid-optimal', hybrid, 2 ], [ 'hybrid-complete', hybrid, 3 ],
];
for ( const [ name, ext, mode ] of plan ) {
    try { report.results[name] = await measure(name, ext, mode); }
    catch (e) { report.errors.push(`${name}: ${String(e?.message ?? e).slice(0, 200)}`); }
    console.log(`${name}: ${JSON.stringify(report.results[name] ?? 'error')}`);
}
await fixture.close();
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 1));
console.log(`SUMMARY hybrid.cost: ${JSON.stringify({ platform: process.platform, ...report.results, errors: report.errors })}`);
process.exit(0);
