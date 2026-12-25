// Black-box run of one Firefox group against the fixture, driven through
// geckodriver's WebDriver HTTP API (no extra npm dependency).
// Usage: node tests/diff/run-firefox-group.mjs --group A0|A [--xpi <file>] --out <json>
// Env: GECKODRIVER (binary path; default "geckodriver"), FIREFOX_PATH (optional).
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureCerts } from './make-certs.mjs';
import { startFixture } from './fixture-proxy.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const group = arg('group');
const xpi = arg('xpi') ? resolve(arg('xpi')) : undefined;
const out = resolve(arg('out'));
const spec = JSON.parse(readFileSync(`${here}/cases.json`, 'utf8'));
const profile = `${root}/.profiles/diff-${group}`;
rmSync(profile, { recursive: true, force: true });
mkdirSync(profile, { recursive: true });

const freePort = () => new Promise(r => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const sleep = ms => new Promise(r => setTimeout(r, ms));

const fixture = await startFixture(spec, ensureCerts(`${root}/.work/certs`, spec));
const wdPort = await freePort();
const gecko = spawn(process.env.GECKODRIVER || 'geckodriver', [ '--port', String(wdPort), '--host', '127.0.0.1' ], { stdio: [ 'ignore', 'ignore', 'pipe' ] });
let geckoErr = '';
gecko.stderr.on('data', d => { geckoErr = (geckoErr + d).slice(-2000); });
const wd = async (method, path, body) => {
    const res = await fetch(`http://127.0.0.1:${wdPort}${path}`, {
        method, headers: { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await res.json();
    if ( res.ok === false ) { throw new Error(`${method} ${path}: ${JSON.stringify(json.value).slice(0, 500)}`); }
    return json.value;
};

const report = { group, browserName: 'firefox', extension: null, cases: {}, ready: null };
let sessionId;
try {
    for ( let i = 0; i < 50; i++ ) {
        try { if ( (await wd('GET', '/status')).ready ) { break; } } catch { /* not up yet */ }
        await sleep(200);
    }
    const proxyAddr = `127.0.0.1:${fixture.port}`;
    const ffOptions = {
        args: [ '-headless', '-profile', profile ],
        prefs: {
            'app.update.auto': false,
            'app.update.enabled': false,
            'extensions.update.enabled': false,
            'datareporting.policy.dataSubmissionEnabled': false,
            'browser.cache.disk.enable': false,
            'browser.cache.memory.enable': false,
        },
    };
    if ( process.env.FIREFOX_PATH ) { ffOptions.binary = process.env.FIREFOX_PATH; }
    const session = await wd('POST', '/session', { capabilities: { alwaysMatch: {
        browserName: 'firefox',
        acceptInsecureCerts: true,
        proxy: { proxyType: 'manual', httpProxy: proxyAddr, sslProxy: proxyAddr },
        'moz:firefoxOptions': ffOptions,
    } } });
    sessionId = session.sessionId;
    report.browser = session.capabilities.browserVersion;
    report.geckodriver = session.capabilities['moz:geckodriverVersion'];
    if ( xpi ) {
        const bytes = readFileSync(xpi);
        await wd('POST', `/session/${sessionId}/moz/addon/install`, { path: xpi, temporary: true });
        report.extension = { file: xpi.split(/[\\/]/).pop(), sha256: createHash('sha256').update(bytes).digest('hex') };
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
    const S = ( ) => `/session/${sessionId}`;
    // Every open tab with its address; a tab that went away meanwhile is left out.
    const tabs = async ( ) => {
        const out = [];
        for ( const handle of await wd('GET', `${S()}/window/handles`) ) {
            try {
                await wd('POST', `${S()}/window`, { handle });
                out.push({ handle, url: await wd('GET', `${S()}/url`) });
            } catch { /* closed between the two calls */ }
        }
        return out;
    };
    const loadOnce = async (final = false) => {
        fixture.take();
        probed = [];
        for ( const pageURL of fixture.pageURLs ) {
            const onPage = inPage.filter(c => c.page === pageURL);
            const toClick = clicked.filter(c => c.page === pageURL);
            // Pages that only hold buttons are visited once, at the end.
            if ( final === false && toClick.length !== 0 && onPage.length === 0 ) { continue; }
            await wd('POST', `/session/${sessionId}/url`, { url: 'about:blank' });
            // A navigation that the extension blocks is reported as an error by WebDriver.
            await wd('POST', `/session/${sessionId}/url`, { url: pageURL }).catch(() => {});
            await sleep(1500);
            if ( onPage.length !== 0 ) {
                probed.push(...await wd('POST', `/session/${sessionId}/execute/sync`, {
                    script: `return (${PROBE.toString()})(arguments[0]);`,
                    args: [ onPage ],
                }).catch(e => onPage.map(c => [ c.id, { error: String(e).slice(0, 120) } ])));
            }
            // A real click on each button, then: which tabs are open?
            for ( const c of final ? toClick : [] ) {
                try {
                    const home = await wd('GET', `${S()}/window`);
                    const before = new Set(await wd('GET', `${S()}/window/handles`));
                    const el = await wd('POST', `${S()}/element`, { using: 'css selector', value: `#${c.id}` });
                    await wd('POST', `${S()}/element/${Object.values(el)[0]}/click`, {});
                    await sleep(3000);
                    const now = await tabs();
                    const urls = now.filter(t => before.has(t.handle) === false || t.handle === home).map(t => t.url);
                    report.cases[c.id] = c.kind === 'popup'
                        ? { popupOpen: now.some(t => before.has(t.handle) === false), urls }
                        : { underOpen: urls.some(u => u.startsWith(c.url)), urls };
                    // Leave one tab open, showing the page again for the next button.
                    const stay = now.find(t => t.handle === home) ?? now[0];
                    for ( const t of now ) {
                        if ( t.handle === stay.handle ) { continue; }
                        await wd('POST', `${S()}/window`, { handle: t.handle });
                        await wd('DELETE', `${S()}/window`);
                    }
                    await wd('POST', `${S()}/window`, { handle: stay.handle });
                    await wd('POST', `${S()}/url`, { url: pageURL }).catch(() => {});
                    await sleep(800);
                } catch (e) {
                    report.cases[c.id] = { error: String(e?.message ?? e).slice(0, 200) };
                    // Whatever happened, go on from a tab that exists.
                    const left = await wd('GET', `${S()}/window/handles`).catch(() => []);
                    if ( left.length !== 0 ) { await wd('POST', `${S()}/window`, { handle: left[0] }).catch(() => {}); }
                }
            }
        }
        return new Set(fixture.take());
    };
    const canary = spec.cases.find(c => c.id === spec.canary);
    let seen;
    // With an extension, wait (up to ~40 s) until the canary request stops arriving.
    for ( let i = 0; i < (xpi ? 40 : 1); i++ ) {
        seen = await loadOnce();
        report.pageReached = seen.has(spec.page);
        report.ready = xpi ? (report.pageReached && seen.has(canary.url) === false) : null;
        if ( xpi === undefined || report.ready ) { break; }
        await sleep(1000);
    }
    seen = await loadOnce(true);
    report.pageReached = seen.has(spec.page);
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
    report.refusedTunnels = fixture.refused().length;
} catch (e) {
    report.error = `${String(e?.message ?? e).slice(0, 1000)} | geckodriver: ${geckoErr.slice(-500)}`;
} finally {
    if ( sessionId ) { await wd('DELETE', `/session/${sessionId}`).catch(() => {}); }
    gecko.kill();
    await fixture.close();
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 1));
console.log(`group ${group}: ${out}${report.error ? ` ERROR ${report.error}` : ''}`);
process.exit(report.error ? 1 : 0);
