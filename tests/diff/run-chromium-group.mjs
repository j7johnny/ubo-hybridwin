// Black-box run of one Chromium group against the fixture.
// Usage: node tests/diff/run-chromium-group.mjs --group D|B|C [--ext <unpacked dir>] --out <json>
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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

const fixture = await startFixture(spec);
const args = ext ? [ `--disable-extensions-except=${ext}`, `--load-extension=${ext}` ] : [];
const report = { group, extension: null, cases: {}, ready: null };
const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium', headless: true, args,
    proxy: { server: `http://127.0.0.1:${fixture.port}` },
});
try {
    report.browser = context.browser()?.version() ?? null;
    if ( ext ) {
        const sw = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 15000 });
        report.extension = await sw.evaluate(() => { const m = chrome.runtime.getManifest(); return { name: m.name, version: m.version }; });
    }
    const loadOnce = async () => {
        fixture.take();
        const page = await context.newPage();
        await page.goto(spec.page, { waitUntil: 'load' });
        await page.waitForTimeout(700);
        await page.close();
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
    for ( const c of spec.cases ) {
        report.cases[c.id] = { reachedServer: seen.has(c.url) };
    }
} finally {
    await context.close();
    await fixture.close();
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 1));
console.log(`group ${group}: ${out}`);
