// Smoke test of the built Hybrid extension in Chromium.
// Usage: node tests/hybrid/smoke.mjs [--ext <unpacked dir>] --out <json>
// Without --ext: $HYBRID_EXT, else dist/hybrid-chromium.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const ext = resolve(arg('ext') ?? process.env.HYBRID_EXT ?? `${root}/dist/hybrid-chromium`);
if ( existsSync(`${ext}/manifest.json`) === false ) {
    console.error(`No extension at ${ext}`);
    process.exit(2);
}
const out = resolve(arg('out'));
const brand = JSON.parse(readFileSync(`${root}/hybrid/branding.json`, 'utf8'));
const profile = `${root}/.profiles/hybrid-smoke`;
rmSync(profile, { recursive: true, force: true });

const checks = [];
const check = (id, pass, detail) => { checks.push({ id, pass: pass === true, detail }); };
const report = { test: 'HYB-SMOKE-01', checks };

const context = await chromium.launchPersistentContext(profile, {
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chromium' }),
    headless: true, locale: 'en-US',
    args: [ `--disable-extensions-except=${ext}`, `--load-extension=${ext}` ],
});
try {
    const sw = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 15000 });
    report.browser = context.browser()?.version() ?? null;
    const id = new URL(sw.url()).host;
    check('fixed-extension-id', id === brand.extensionId, `${id} (expected ${brand.extensionId})`);

    const m = await sw.evaluate(() => chrome.runtime.getManifest());
    check('name', m.name === brand.name, m.name);
    check('version', m.version === brand.version, m.version);
    check('permission-webRequest', m.permissions.includes('webRequest'), m.permissions.join(','));
    check('permission-webNavigation', m.permissions.includes('webNavigation'));
    check('permission-dnr-feedback', m.permissions.includes('declarativeNetRequestFeedback'));
    check('api-webRequest-available', await sw.evaluate(() => typeof chrome.webRequest?.onBeforeRequest?.addListener === 'function'));

    // Give the service worker a moment to finish first-run setup.
    await new Promise(r => setTimeout(r, 3000));
    const enabled = await sw.evaluate(() => chrome.declarativeNetRequest.getEnabledRulesets());
    report.enabledRulesets = enabled;
    check('default-rulesets-enabled', enabled.length >= 1 && enabled.includes('ublock-filters') && enabled.includes('easylist'), enabled.join(','));

    const open = async path => {
        const errors = [];
        const page = await context.newPage();
        page.on('pageerror', e => errors.push(`pageerror: ${String(e).slice(0, 200)}`));
        page.on('console', msg => { if ( msg.type() === 'error' ) { errors.push(`console: ${msg.text().slice(0, 200)}`); } });
        const res = await page.goto(`chrome-extension://${id}/${path}`, { waitUntil: 'load' }).catch(e => ({ failed: String(e).slice(0, 120) }));
        await page.waitForTimeout(1500);
        return { page, errors, res };
    };

    const popup = await open('popup.html');
    check('popup-no-errors', popup.errors.length === 0, popup.errors.join(' | '));
    check('popup-report-button-hidden', await popup.page.evaluate(() => {
        const el = document.querySelector('#gotoReport');
        return el !== null && getComputedStyle(el).display === 'none';
    }));
    await popup.page.close();

    const dash = await open('dashboard.html#about');
    check('dashboard-no-errors', dash.errors.length === 0, dash.errors.join(' | '));
    const mode = await dash.page.evaluate(() => chrome.runtime.sendMessage({ what: 'getDefaultFilteringMode' }));
    check('default-mode-complete', mode === 3, `mode=${mode}`);
    const about = await dash.page.evaluate(() => ({
        notice: document.querySelector('#hybridNotice')?.textContent ?? null,
        nameVer: document.querySelector('#aboutNameVer')?.textContent ?? null,
        logoAlt: document.querySelector('.logo img')?.alt ?? null,
    }));
    check('about-unofficial-notice', /unofficial/i.test(about.notice ?? '') && /not affiliated/i.test(about.notice ?? ''), about.notice?.slice(0, 80));
    check('about-name-version', (about.nameVer ?? '').includes(brand.shortName) && (about.nameVer ?? '').includes(brand.version), about.nameVer);
    check('logo-alt', about.logoAlt === brand.shortName, about.logoAlt);
    await dash.page.close();

    const rep = await open('report.html');
    check('reporter-page-removed', Boolean(rep.res?.failed), rep.res?.failed ?? 'page still loads');
    await rep.page.close();
} catch (e) {
    report.error = String(e?.stack ?? e).slice(0, 1500);
} finally {
    await context.close();
}
report.failed = checks.filter(c => c.pass === false).length + (report.error ? 1 : 0);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 1));
for ( const c of checks ) { console.log(`${c.pass ? 'PASS' : 'FAIL'} ${c.id}${c.pass ? '' : ` — ${c.detail ?? ''}`}`); }
if ( report.error ) { console.log(`ERROR ${report.error}`); }
process.exit(report.failed ? 1 : 0);
