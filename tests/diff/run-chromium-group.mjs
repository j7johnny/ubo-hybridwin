// Black-box run of one Chromium group against the fixture.
// Usage: node tests/diff/run-chromium-group.mjs --group D|B|C [--ext <unpacked dir>] --out <json>
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureCerts } from './make-certs.mjs';
import { startFixture } from './fixture-proxy.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const group = arg('group');
const ext = arg('ext') ? resolve(arg('ext')) : undefined;
const out = resolve(arg('out'));
const spec = JSON.parse(readFileSync(`${here}/cases.json`, 'utf8'));
const profile = `${root}/.profiles/diff-${group}`;
rmSync(profile, { recursive: true, force: true });

const tlsMaterial = ensureCerts(`${root}/.work/certs`, spec);
const fixture = await startFixture(spec, tlsMaterial);
const args = [ `--ignore-certificate-errors-spki-list=${tlsMaterial.spkiSha256}` ];
if ( ext ) { args.push(`--disable-extensions-except=${ext}`, `--load-extension=${ext}`); }
// CHROME_PATH selects a specific build (Chrome for Testing); default is Playwright's Chromium.
const executablePath = process.env.CHROME_PATH || undefined;
const report = { group, extension: null, cases: {}, ready: null, browserSource: executablePath ? 'CHROME_PATH' : 'playwright-chromium' };
const context = await chromium.launchPersistentContext(profile, {
    ...(executablePath ? { executablePath } : { channel: 'chromium' }), headless: true, args,
    proxy: { server: `http://127.0.0.1:${fixture.port}` },
});
try {
    report.browser = context.browser()?.version() ?? null;
    report.browserName = 'chromium';
    if ( ext ) {
        const sw = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 15000 });
        report.extension = await sw.evaluate(() => { const m = chrome.runtime.getManifest(); return { name: m.name, version: m.version }; });
    }
    // Optional: switch the extension's default filtering mode first (uBOL-style
    // extensions only), e.g. --mode 3 for "Complete".
    if ( ext && arg('mode') ) {
        const sw = context.serviceWorkers()[0];
        const id = new URL(sw.url()).host;
        const p = await context.newPage();
        await p.goto(`chrome-extension://${id}/dashboard.html`, { waitUntil: 'load' });
        await p.waitForTimeout(1500);
        report.modeSet = await p.evaluate(level => chrome.runtime.sendMessage({ what: 'setDefaultFilteringMode', level }), Number(arg('mode')));
        await p.waitForTimeout(2500);
        await p.close();
    }
    const cosmetic = spec.cases.filter(c => c.kind === 'cosmetic').map(c => ({ id: c.id, selector: c.selector, page: c.page ?? spec.page }));
    const PROBE = (cases => cases.map(c => { const el = document.querySelector(c.selector); return [ c.id, el === null ? null : getComputedStyle(el).display === 'none' ]; }));
    let hidden = [];
    const loadOnce = async () => {
        fixture.take();
        hidden = [];
        for ( const pageURL of fixture.pageURLs ) {
            const onPage = cosmetic.filter(c => c.page === pageURL);
            const page = await context.newPage();
            await page.goto(pageURL, { waitUntil: 'load' });
            await page.waitForTimeout(1500);
            hidden.push(...await page.evaluate(PROBE, onPage));
            await page.close();
        }
        return new Set(fixture.take());
    };
    const canary = spec.cases.find(c => c.id === spec.canary);
    let seen;
    // With an extension, wait (up to ~20 s) until the canary request stops arriving.
    for ( let i = 0; i < (ext ? 20 : 1); i++ ) {
        seen = await loadOnce();
        report.ready = ext ? seen.has(canary.url) === false : null;
        if ( ext === undefined || report.ready ) { break; }
        await new Promise(r => setTimeout(r, 1000));
    }
    seen = await loadOnce();
    for ( const c of spec.cases.filter(c => c.kind === 'network') ) {
        report.cases[c.id] = { reachedServer: seen.has(c.url) };
    }
    for ( const [ id, isHidden ] of hidden ) { report.cases[id] = { hidden: isHidden }; }
} finally {
    await context.close();
    await fixture.close();
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 1));
console.log(`group ${group}: ${out}`);
