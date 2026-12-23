// Hypothesis H1: if the static ruleset file of an UNPACKED extension is
// rewritten on disk, does chrome.runtime.reload() make the browser index the
// new rules? (This is what a list update without a store release would need.)
// Usage: node tests/probe/reload-reindex.mjs --out <json>
// Run once per environment: HEADED=1 under a display, HYBRID_LOAD=cdp, BROWSER_CHANNEL=chrome.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { launch } from '../lib/launch.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const out = resolve(arg('out'));
const tag = `${process.env.BROWSER_CHANNEL || 'default'}-${process.env.HYBRID_LOAD || 'switch'}-${process.env.HEADED === '1' ? 'headed' : 'headless'}`;
const extDir = `${root}/.work/reload-ext-${tag}`;
const profile = `${root}/.profiles/reload-${tag}`;
rmSync(extDir, { recursive: true, force: true });
rmSync(profile, { recursive: true, force: true });
mkdirSync(extDir, { recursive: true });
const rules = v => JSON.stringify([ { id: 1, priority: 1, action: { type: 'block' }, condition: { urlFilter: `/blocked-${v}.js`, resourceTypes: [ 'script' ] } } ]);
writeFileSync(`${extDir}/manifest.json`, JSON.stringify({
    manifest_version: 3, name: 'reload-reindex probe (test only)', version: '0.0.1',
    permissions: [ 'declarativeNetRequest' ], host_permissions: [ '<all_urls>' ],
    background: { service_worker: 'bg.js' },
    declarative_net_request: { rule_resources: [ { id: 'r', enabled: true, path: 'rules.json' } ] },
}));
writeFileSync(`${extDir}/bg.js`, 'globalThis.doReload = () => chrome.runtime.reload();\n');
writeFileSync(`${extDir}/rules.json`, rules('v1'));

const hits = [];
const server = http.createServer((req, res) => {
    hits.push(req.url);
    if ( req.url === '/' ) { res.setHeader('content-type', 'text/html'); return res.end('<script src="/blocked-v1.js"></script><script src="/blocked-v2.js"></script>'); }
    res.setHeader('content-type', 'text/javascript'); res.end('');
});
const port = await new Promise(r => server.listen(0, '127.0.0.1', () => r(server.address().port)));
const report = { test: 'H1-RELOAD', environment: tag, steps: {} };
const { context, info, extensionId, serviceWorker } = await launch({ profile, ext: extDir, developerMode: true });
report.browserInfo = info;
const visit = async () => {
    hits.length = 0;
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
    await page.waitForTimeout(600);
    await page.close();
    return { v1Blocked: hits.includes('/blocked-v1.js') === false, v2Blocked: hits.includes('/blocked-v2.js') === false };
};
const state = async () => ({ ...(await visit()), workers: context.serviceWorkers().map(w => new URL(w.url()).host).includes(extensionId) });
const classify = (r, want) => {
    const other = want === 'v1' ? 'v2' : 'v1';
    return r[`${want}Blocked`] && r[`${other}Blocked`] === false ? `rules-${want}-active` :
        r[`${other}Blocked`] && r[`${want}Blocked`] === false ? `rules-${other}-active` :
        r.v1Blocked === false && r.v2Blocked === false ? 'no-rules-active' : 'both-blocked';
};
// Reload the way the chrome://extensions "reload" button does.
const uiReload = async () => {
    const page = await context.newPage();
    try {
        await page.goto('chrome://extensions/', { waitUntil: 'load' });
        return await page.evaluate(id => new Promise(r => {
            if ( typeof chrome?.developerPrivate?.reload !== 'function' ) { return r('developerPrivate.reload unavailable'); }
            chrome.developerPrivate.reload(id, { failQuietly: true }, () => r(chrome.runtime.lastError?.message ?? 'ok'));
        }), extensionId);
    } catch (e) { return `error: ${String(e).slice(0, 100)}`; } finally { await page.close().catch(() => {}); }
};
const cdpReload = async () => {
    try {
        const cdp = await context.browser().newBrowserCDPSession();
        return (await cdp.send('Extensions.loadUnpacked', { path: extDir })).id === extensionId ? 'ok' : 'different id';
    } catch (e) { return `error: ${String(e?.message ?? e).slice(0, 100)}`; }
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
try {
    const S = report.steps;
    S.initial = classify(await state(), 'v1');
    // Control: reload with the file unchanged.
    await (await serviceWorker()).evaluate(() => globalThis.doReload()).catch(() => {});
    await sleep(4000);
    S.runtimeReload_unchangedFile = classify(await state(), 'v1');
    if ( S.runtimeReload_unchangedFile !== 'rules-v1-active' ) {
        S.recover_uiReload = await uiReload(); await sleep(3000);
        S.afterRecover_uiReload = classify(await state(), 'v1');
        if ( S.afterRecover_uiReload !== 'rules-v1-active' ) {
            S.recover_cdp = await cdpReload(); await sleep(3000);
            S.afterRecover_cdp = classify(await state(), 'v1');
        }
    }
    // Now change the ruleset on disk.
    writeFileSync(`${extDir}/rules.json`, rules('v2'));
    S.fileChangedNoReload = classify(await state(), 'v2');
    S.uiReload = await uiReload(); await sleep(4000);
    S.afterUiReload = classify(await state(), 'v2');
    writeFileSync(`${extDir}/rules.json`, rules('v1'));
    S.cdpReload = await cdpReload(); await sleep(4000);
    S.afterCdpReload_backToV1 = classify(await state(), 'v1');
    writeFileSync(`${extDir}/rules.json`, rules('v2'));
    const sw = await serviceWorker().catch(() => null);
    if ( sw ) { await sw.evaluate(() => globalThis.doReload()).catch(() => {}); await sleep(5000); }
    S.afterRuntimeReload_changedFile = sw ? classify(await state(), 'v2') : 'no service worker to call runtime.reload()';
    report.verdict = {
        runtimeReloadKeepsExtensionActive: S.runtimeReload_unchangedFile === 'rules-v1-active',
        uiReloadReindexes: S.afterUiReload === 'rules-v2-active',
        cdpReloadReindexes: S.afterCdpReload_backToV1 === 'rules-v1-active',
        runtimeReloadReindexes: S.afterRuntimeReload_changedFile === 'rules-v2-active',
    };
} catch (e) {
    report.error = String(e?.stack ?? e).slice(0, 800);
} finally {
    await context.close().catch(() => {});
    server.close();
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 1));
console.log(`SUMMARY h1.${tag}: ${JSON.stringify({ browser: info.version, brands: info.brands, verdict: report.verdict ?? null, steps: report.steps, error: report.error ?? null })}`);
