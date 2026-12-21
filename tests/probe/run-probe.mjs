// Runs the API probe extension in Chromium and writes a JSON evidence report.
// Usage: node tests/probe/run-probe.mjs --engine <dir> --uassets <dir> [--out reports/x.json]
// Writes only under <project>/.work, <project>/.profiles and the report path.
import { cpSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const engineDir = resolve(arg('engine'));
const uassets = resolve(arg('uassets'));
const outFile = resolve(arg('out') ?? `${root}/reports/phase0b-probe.json`);

// ---- assemble the extension ------------------------------------------------
const extDir = `${root}/.work/probe-ext`;
const profile = `${root}/.profiles/probe`;
rmSync(extDir, { recursive: true, force: true });
rmSync(profile, { recursive: true, force: true });
mkdirSync(`${extDir}/lists`, { recursive: true });
cpSync(`${here}/ext`, extDir, { recursive: true });
cpSync(engineDir, `${extDir}/engine`, { recursive: true });
mkdirSync(`${extDir}/adapter`);
cpSync(`${root}/engine/snfe-adapter.mjs`, `${extDir}/adapter/snfe-adapter.mjs`);
const listFiles = [
    'filters/filters-general.txt', 'filters/filters-2026.txt', 'filters/privacy.txt',
    'filters/badware.txt', 'filters/unbreak.txt',
    'thirdparties/easylist/easylist.txt', 'thirdparties/easylist/easyprivacy.txt',
];
const index = listFiles.map((name, i) => {
    cpSync(`${uassets}/${name}`, `${extDir}/lists/${i}.txt`);
    return { name, file: `${i}.txt`, trusted: name.startsWith('filters/') };
});
writeFileSync(`${extDir}/lists/index.json`, JSON.stringify(index));
cpSync(`${uassets}/thirdparties/publicsuffix.org/list/effective_tld_names.dat`, `${extDir}/lists/psl.dat`);

// ---- fixture origin server and forward proxy --------------------------------
const hits = [];
const page = `<!doctype html><title>fixture</title>
<script src="/ok.js"></script>
<script src="/static-blocked-v1.js"></script>
<script src="/static-blocked-v2.js"></script>
<script src="/session-blocked.js"></script>
<script src="/webrequest-cancel.js"></script>
<img src="/pixel.png">
<iframe src="/frame.html"></iframe>`;
const serve = label => (req, res) => {
    hits.push({ via: label, url: req.url, headers: req.headers });
    const path = req.url.replace(/^http:\/\/[^/]+/, '').split('?')[0];
    if ( path === '/' ) { res.setHeader('content-type', 'text/html'); return res.end(page); }
    if ( path === '/frame.html' ) { res.setHeader('content-type', 'text/html'); return res.end('<img src="/frame-pixel.png">'); }
    if ( path.endsWith('.js') ) { res.setHeader('content-type', 'text/javascript'); return res.end('/* fixture */'); }
    if ( path.endsWith('.png') ) { res.setHeader('content-type', 'image/png'); return res.end(Buffer.alloc(0)); }
    res.statusCode = 404; res.end();
};
const listen = srv => new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));
const origin = http.createServer(serve('origin'));
const proxy = http.createServer(serve('proxy'));
const originPort = await listen(origin);
const proxyPort = await listen(proxy);
const base = `http://127.0.0.1:${originPort}`;

const report = { test: 'PROBE-01', startedAt: new Date().toISOString(), results: {}, notes: [] };
const hitPaths = via => hits.filter(h => h.via === via).map(h => h.url.replace(/^http:\/\/[^/]+/, ''));

let context;
const step = name => { report.lastStep = name; console.error(`[probe] ${name}`); };
const watchdog = setTimeout(() => {
    report.error = `watchdog: stuck at step "${report.lastStep}"`;
    mkdirSync(dirname(outFile), { recursive: true });
    writeFileSync(outFile, JSON.stringify(report, null, 1));
    console.error(report.error);
    process.exit(2);
}, Number(arg('timeout') ?? 150) * 1000);
try {
    step('launch');
    context = await chromium.launchPersistentContext(profile, {
        ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chromium' }),
        headless: true,
        args: [ `--disable-extensions-except=${extDir}`, `--load-extension=${extDir}` ],
    });
    const getSW = async () => context.serviceWorkers()[0] ?? context.waitForEvent('serviceworker', { timeout: 15000 });
    let sw = await getSW();
    report.browser = { name: 'chromium', version: context.browser()?.version() ?? null, userAgent: await sw.evaluate(() => navigator.userAgent) };
    report.extensionId = new URL(sw.url()).host;

    step('static');
    // 1. static facts
    report.results.static = await sw.evaluate(() => probeStatic());

    step('observation');
    // 2. DNR blocking + webRequest observation
    await sw.evaluate(() => probeSessionRules([
        { id: 100, priority: 1, action: { type: 'block' }, condition: { urlFilter: '/session-blocked.js' } },
    ]));
    const tab = await context.newPage();
    await sw.evaluate(() => probeEvents());
    hits.length = 0;
    await tab.goto(`${base}/`, { waitUntil: 'load' });
    await tab.waitForTimeout(500);
    const obs = await sw.evaluate(() => probeEvents());
    const received = hitPaths('origin');
    const evFor = p => obs.events.filter(e => e.url.endsWith(p));
    report.results.observation = {
        originReceived: received,
        staticRuleBlocked: received.includes('/static-blocked-v1.js') === false,
        sessionRuleBlocked: received.includes('/session-blocked.js') === false,
        webRequestBlockingListenerHadEffect: received.includes('/webrequest-cancel.js') === false,
        blockedRequestEvents: evFor('/static-blocked-v1.js'),
        subframeImageEvents: evFor('/frame-pixel.png'),
        allowedScriptEvents: evFor('/ok.js'),
        onRuleMatchedDebug: obs.matched,
    };

    step('proxy');
    // 3. chrome.proxy (profile-scoped PAC) + DNR header tagging by tabId (H2)
    const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ active: true }))[0]?.id);
    await sw.evaluate(tabId => probeSessionRules([
        { id: 200, priority: 2, action: { type: 'modifyHeaders', requestHeaders: [ { header: 'x-ubh-tab', operation: 'set', value: String(tabId) } ] },
          condition: { tabIds: [ tabId ], urlFilter: '|http' } },
        { id: 201, priority: 2, action: { type: 'modifyHeaders', requestHeaders: [ { header: 'x-ubh-type', operation: 'set', value: 'script' } ] },
          condition: { resourceTypes: [ 'script' ], urlFilter: '|http' } },
        { id: 202, priority: 2, action: { type: 'modifyHeaders', requestHeaders: [ { header: 'x-ubh-type', operation: 'set', value: 'image' } ] },
          condition: { resourceTypes: [ 'image' ], urlFilter: '|http' } },
    ]), tabId);
    const pac = `function FindProxyForURL(url, host) { return host === 'proxied.test' ? 'PROXY 127.0.0.1:${proxyPort}' : 'DIRECT'; }`;
    const proxyState = await sw.evaluate(pac => probeProxy(pac), pac);
    hits.length = 0;
    let navError = null;
    await tab.goto('http://proxied.test/', { waitUntil: 'load' }).catch(e => { navError = String(e).slice(0, 200); });
    await tab.waitForTimeout(500);
    const viaProxy = hits.filter(h => h.via === 'proxy');
    report.results.proxy = {
        proxyState, navError,
        requestsSeenByProxy: viaProxy.map(h => ({ url: h.url, 'x-ubh-tab': h.headers['x-ubh-tab'] ?? null, 'x-ubh-type': h.headers['x-ubh-type'] ?? null })),
        expectedTabId: tabId,
    };
    await sw.evaluate(() => probeProxy(null));
    await sw.evaluate(() => probeSessionRules([]));

    step('engine');
    // 4. upstream engine inside the extension service worker
    report.results.engineInServiceWorker = await sw.evaluate(() => probeEngine());

    step('reload');
    // 5. H1: rewrite static ruleset on disk, runtime.reload(), check re-index
    const rulesPath = `${extDir}/rules.json`;
    writeFileSync(rulesPath, readFileSync(rulesPath, 'utf8').replace('static-blocked-v1', 'static-blocked-v2'));
    await sw.evaluate(() => probeReload()).catch(() => {});
    await new Promise(r => setTimeout(r, 4000));
    hits.length = 0;
    const tab2 = await context.newPage();
    await tab2.goto(`${base}/`, { waitUntil: 'load' });
    await tab2.waitForTimeout(500);
    const r2 = hitPaths('origin');
    const sws = context.serviceWorkers().map(w => w.url());
    report.results.reloadReindex = {
        originReceived: r2,
        newRuleEffective: r2.includes('/static-blocked-v2.js') === false,
        oldRuleGone: r2.includes('/static-blocked-v1.js'),
        serviceWorkersAfterReload: sws,
        sameExtensionId: sws.some(u => new URL(u).host === report.extensionId),
    };
} catch (e) {
    report.error = String(e?.stack ?? e).slice(0, 2000);
} finally {
    clearTimeout(watchdog);
    await context?.close().catch(() => {});
    origin.close(); proxy.close();
}
report.finishedAt = new Date().toISOString();
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, JSON.stringify(report, null, 1));
console.log(`report: ${outFile}`);
process.exit(report.error ? 1 : 0);
