// Black-box run of one Chromium group against the fixture.
// Usage: node tests/diff/run-chromium-group.mjs --group D|B|C [--ext <unpacked dir>] --out <json>
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureCerts } from './make-certs.mjs';
import { startFixture } from './fixture-proxy.mjs';
import { launch } from '../lib/launch.mjs';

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
const report = { group, extension: null, cases: {}, ready: null };
const { context, info, extensionId, serviceWorker } = await launch({
    profile, ext,
    proxy: { server: `http://127.0.0.1:${fixture.port}` },
    args: [ `--ignore-certificate-errors-spki-list=${tlsMaterial.spkiSha256}` ],
});
report.browserSource = info.source;
try {
    report.browser = info.version;
    report.brands = info.brands;
    report.browserName = 'chromium';
    if ( ext ) {
        const sw = await serviceWorker();
        report.extension = await sw.evaluate(() => { const m = chrome.runtime.getManifest(); return { name: m.name, version: m.version }; });
    }
    // Optional: switch the extension's default filtering mode first (uBOL-style
    // extensions only), e.g. --mode 3 for "Complete".
    if ( ext && arg('mode') ) {
        const id = extensionId;
        const p = await context.newPage();
        await p.goto(`chrome-extension://${id}/dashboard.html`, { waitUntil: 'load' });
        await p.waitForTimeout(1500);
        report.modeSet = await p.evaluate(level => chrome.runtime.sendMessage({ what: 'setDefaultFilteringMode', level }), Number(arg('mode')));
        await p.waitForTimeout(2500);
        await p.close();
    }
    const inPage = spec.cases.filter(c => c.kind === 'cosmetic' || c.kind === 'eval')
        .map(c => ({ id: c.id, kind: c.kind, selector: c.selector, expr: c.expr, page: c.page ?? spec.page }));
    const PROBE = (items => items.map(it => {
        if ( it.kind === 'cosmetic' ) {
            const el = document.querySelector(it.selector);
            return [ it.id, { hidden: el === null ? null : getComputedStyle(el).display === 'none' } ];
        }
        const w = window.wrappedJSObject || window;   // page realm in Firefox's WebDriver sandbox
        try { return [ it.id, { value: String(w.eval(it.expr)) } ]; } catch (e) { return [ it.id, { value: `throw:${e.name}` } ]; }
    }));
    let probed = [];
    const clicked = spec.cases.filter(c => c.kind === 'popup' || c.kind === 'popunder');
    const openTabs = page => context.pages().filter(p => p !== page && p.isClosed() === false);
    const loadOnce = async (final = false) => {
        fixture.take();
        probed = [];
        for ( const pageURL of fixture.pageURLs ) {
            const onPage = inPage.filter(c => c.page === pageURL);
            const toClick = clicked.filter(c => c.page === pageURL);
            // Pages that only hold buttons are visited once, at the end.
            if ( final === false && toClick.length !== 0 && onPage.length === 0 ) { continue; }
            const page = await context.newPage();
            // A navigation that the extension blocks ends on an error or interstitial page.
            await page.goto(pageURL, { waitUntil: 'load' }).catch(() => {});
            await page.waitForTimeout(1500);
            if ( onPage.length !== 0 ) {
                probed.push(...await page.evaluate(PROBE, onPage).catch(e => onPage.map(c => [ c.id, { error: String(e).slice(0, 120) } ])));
            }
            // A real click on each button, then: which tabs are open?
            for ( const c of final ? toClick : [] ) {
                const keep = new Set(context.pages());
                try {
                    await page.click(`#${c.id}`, { timeout: 5000, noWaitAfter: true });
                    // Not the page's own timer: the page may be the tab that gets closed.
                    await new Promise(r => setTimeout(r, 3000));
                    const urls = context.pages().filter(p => p.isClosed() === false && (keep.has(p) === false || p === page)).map(p => p.url());
                    report.cases[c.id] = c.kind === 'popup'
                        ? { popupOpen: context.pages().some(p => keep.has(p) === false && p.isClosed() === false), urls }
                        : { underOpen: urls.some(u => u.startsWith(c.url)), urls };
                } catch (e) {
                    report.cases[c.id] = { error: String(e).slice(0, 160) };
                }
                for ( const p of context.pages() ) { if ( keep.has(p) === false ) { await p.close().catch(() => {}); } }
            }
            if ( page.isClosed() === false ) { await page.close(); }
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
    seen = await loadOnce(true);
    for ( const c of spec.cases ) {
        if ( c.kind === 'network' || c.kind === 'navigation' ) {
            report.cases[c.id] = { reachedServer: seen.has(c.url) };
        } else if ( c.kind === 'network-url' ) {
            // Which query string did the server receive for this path, if any?
            const want = new URL(c.url);
            const got = [ ...seen ].map(u => new URL(u)).find(u => u.origin === want.origin && u.pathname === want.pathname);
            report.cases[c.id] = { receivedSearch: got ? got.search : null };
        }
    }
    for ( const [ id, result ] of probed ) { report.cases[id] = result; }
} finally {
    await context.close();
    await fixture.close();
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 1));
console.log(`group ${group}: ${out}`);
