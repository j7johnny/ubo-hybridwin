// HYB-MEM-01: a measurement, not a pass/fail test. How much memory the
// extension's process uses next to official uBO Lite, on the same pages:
//   - the service worker's JavaScript heap (Runtime.getHeapUsage over the
//     DevTools protocol, after a collection), on any platform;
//   - on Linux, the resident and proportional size of the extension's process
//     (/proc/<pid>/smaps_rollup);
//   - on Windows, the working set and the private bytes of the extension's
//     process (Win32_Process, read with PowerShell; nothing is changed).
// The numbers are for this browser on this machine, with local test pages; they
// say how the builds compare, not what a day of real browsing costs.
// Usage: node tests/hybrid/memory.mjs --out <json> [--ext <dir>] [--ubol <dir>]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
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
setTimeout(( ) => { console.log('ERROR watchdog: measurement did not finish'); process.exit(3); }, 280000).unref();

const SITES = [ 'mem-a.test', 'mem-b.test', 'mem-c.test' ];
const page = host => `<!doctype html><title>${host}</title><p class="sponsored-ad">ad</p><p>text</p>
<script src="https://${host}/app.js"></script>
<script src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>
<script src="https://www.googletagmanager.com/gtm.js?id=X"></script>
<img src="https://ad.doubleclick.net/pixel.gif"><img src="https://${host}/pic.png">
<iframe src="https://cdn.other-site.test/frame.html"></iframe>`;

const tls = ensureCerts(`${root}/.work/certs`, spec);
const fixture = await startFixture(spec, tls, {
    pages: Object.fromEntries(SITES.map(h => [ `https://${h}/`, page(h) ])),
    hosts: [ ...SITES, 'cdn.other-site.test' ],
});

// The extension's process: the one renderer started with --extension-process
// under the browser that uses this profile.
function extensionProcessesWindows(profile) {
    const query = "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*--user-data-dir=*' -or $_.CommandLine -like '*--extension-process*' } | Select-Object ProcessId,ParentProcessId,CommandLine,WorkingSetSize,PrivatePageCount | ConvertTo-Json -Compress";
    let list;
    try {
        list = JSON.parse(execFileSync('powershell.exe', [ '-NoProfile', '-NonInteractive', '-Command', query ], { encoding: 'utf8', maxBuffer: 64 * 1048576, timeout: 40000 }) || '[]');
    } catch (e) {
        return [ { error: String(e?.message ?? e).slice(0, 200) } ];
    }
    if ( Array.isArray(list) === false ) { list = [ list ]; }
    const byId = new Map(list.map(p => [ p.ProcessId, p ]));
    const norm = v => String(v ?? '').toLowerCase().replaceAll('/', '\\');
    const want = norm(profile);
    const found = [];
    for ( const p of list ) {
        const c = String(p.CommandLine ?? '');
        if ( c.includes('--type=renderer') === false || c.includes('--extension-process') === false ) { continue; }
        let q = p, mine = false;
        for ( let i = 0; i < 6 && q !== undefined; i++ ) {
            if ( norm(q.CommandLine).includes(`--user-data-dir=${want}`) || norm(q.CommandLine).includes(`--user-data-dir="${want}"`) ) { mine = true; break; }
            q = byId.get(q.ParentProcessId);
        }
        if ( mine === false ) { continue; }
        // PrivatePageCount is in bytes (the commit charge, "private bytes").
        found.push({ rssMB: +(Number(p.WorkingSetSize) / 1048576).toFixed(1), privateMB: +(Number(p.PrivatePageCount) / 1048576).toFixed(1) });
    }
    return found;
}

function extensionProcesses(profile) {
    if ( process.platform === 'win32' ) { return extensionProcessesWindows(profile); }
    if ( process.platform !== 'linux' ) { return null; }
    const cmd = pid => { try { return readFileSync(`/proc/${pid}/cmdline`, 'utf8').replaceAll('\0', ' '); } catch { return ''; } };
    const parent = pid => { try { return Number(/^PPid:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))[1]); } catch { return 0; } };
    const found = [];
    for ( const name of readdirSync('/proc') ) {
        if ( /^\d+$/.test(name) === false ) { continue; }
        const c = cmd(name);
        if ( / --type=renderer /.test(c) === false || c.includes(' --extension-process') === false ) { continue; }
        let p = Number(name), mine = false;
        for ( let i = 0; i < 6 && p > 1; i++ ) {
            if ( cmd(p).includes(`--user-data-dir=${profile} `) || cmd(p).endsWith(`--user-data-dir=${profile}`) ) { mine = true; break; }
            p = parent(p);
        }
        if ( mine === false ) { continue; }
        const roll = readFileSync(`/proc/${name}/smaps_rollup`, 'utf8');
        const kb = key => Number(new RegExp(`^${key}:\\s+(\\d+) kB`, 'm').exec(roll)?.[1] ?? NaN);
        found.push({ rssMB: +(kb('Rss') / 1024).toFixed(1), pssMB: +(kb('Pss') / 1024).toFixed(1), privateMB: +((kb('Private_Clean') + kb('Private_Dirty')) / 1024).toFixed(1) });
    }
    return found;
}

// A service worker has no performance.memory: ask its DevTools target.
async function heapOf(l, workerUrl) {
    const cdp = await l.context.browser().newBrowserCDPSession();
    try {
        const { targetInfos } = await cdp.send('Target.getTargets');
        const target = targetInfos.find(t => t.type === 'service_worker' && t.url === workerUrl);
        if ( target === undefined ) { return { error: 'no service worker target' }; }
        const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: target.targetId, flatten: false });
        const answer = new Promise((res, rej) => {
            const t = setTimeout(( ) => rej(new Error('no answer from the worker target')), 8000);
            cdp.on('Target.receivedMessageFromTarget', e => {
                if ( e.sessionId !== sessionId ) { return; }
                const m = JSON.parse(e.message);
                if ( m.id !== 1 ) { return; }
                clearTimeout(t);
                m.error ? rej(new Error(m.error.message)) : res(m.result);
            });
        });
        await cdp.send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id: 1, method: 'Runtime.getHeapUsage' }) });
        const r = await answer;
        await cdp.send('Target.detachFromTarget', { sessionId }).catch(() => {});
        const mb = n => typeof n === 'number' ? +(n / 1048576).toFixed(2) : null;
        // backingStorage: what ArrayBuffers and WebAssembly memories hold, outside the JavaScript heap.
        return { usedMB: mb(r.usedSize), totalMB: mb(r.totalSize), backingStorageMB: mb(r.backingStorageSize), embedderMB: mb(r.embedderHeapUsedSize) };
    } finally {
        await cdp.detach().catch(() => {});
    }
}

async function measure(l, profile) {
    const w = await l.serviceWorker();
    const collected = await w.evaluate(async () => {
        if ( typeof gc !== 'function' ) { return false; }
        gc(); await new Promise(r => setTimeout(r, 200)); gc();
        return true;
    }).catch(() => false);
    const heap = { collected, ...await heapOf(l, w.url()).catch(e => ({ error: String(e).slice(0, 200) })) };
    await sleep(500);
    return { heap, processes: extensionProcesses(profile) };
}

async function scenario(name, ext, steps) {
    const profile = `${root}/.profiles/memory-${name}`;
    rmSync(profile, { recursive: true, force: true });
    const l = await launch({
        profile, ext, proxy: { server: `http://127.0.0.1:${fixture.port}` }, developerMode: true,
        args: [ `--ignore-certificate-errors-spki-list=${tls.spkiSha256}`, '--js-flags=--expose-gc', '--enable-precise-memory-info' ],
    });
    const result = { browser: l.info.version };
    try {
        await sleep(6000);
        const tab = await l.context.newPage();
        const browse = async rounds => {
            for ( let i = 0; i < rounds; i++ ) {
                for ( const h of SITES ) { await tab.goto(`https://${h}/`, { waitUntil: 'load' }).catch(() => {}); await sleep(700); }
            }
        };
        await steps({ l, profile, tab, browse, result });
    } catch (e) {
        result.error = String(e?.stack ?? e).slice(0, 600);
    } finally {
        await l.context.close().catch(() => {});
    }
    return result;
}

const report = { test: 'HYB-MEM-01', platform: process.platform, pages: SITES.length, scenarios: {} };
try {
    if ( existsSync(`${ubol}/manifest.json`) ) {
        report.scenarios.officialUboLite = await scenario('ubol', ubol, async ({ l, profile, browse, result }) => {
            await browse(4);
            result.afterBrowsing = await measure(l, profile);
        });
    } else {
        report.scenarios.officialUboLite = { error: `no official build at ${ubol}` };
    }
    report.scenarios.hybrid = await scenario('hybrid', hybrid, async ({ l, profile, tab, browse, result }) => {
        await browse(4);
        result.afterBrowsing = await measure(l, profile);
        // With the logger open: the filtering engine is loaded to name the filters.
        const w = await l.serviceWorker();
        const opened = l.context.waitForEvent('page', { timeout: 10000 }).catch(() => null);
        await w.evaluate(() => hybridLogger.open());
        const logger = await opened;
        await (await l.serviceWorker()).evaluate(() => hybridDiag.whenEngineReady()).catch(() => {});
        await tab.bringToFront();
        await browse(4);
        result.loggerOpen = await measure(l, profile);
        await logger?.close();
        // The logger's observation ends within about 40 s of the page going away.
        for ( let i = 0; i < 5; i++ ) { await sleep(10000); await (await l.serviceWorker()).evaluate(() => 1).catch(() => {}); }
        await browse(1);
        result.afterLoggerClosed = await measure(l, profile);
        result.observingAfterClose = await (await l.serviceWorker()).evaluate(async () => { const s = await hybridDiag.getState(); return { listening: s.listening, enabled: s.enabled }; }).catch(e => String(e));
    });
} finally {
    await fixture.close?.();
}
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 1));
const brief = s => s === undefined ? null : { heapMB: s.heap?.usedMB, buffersMB: s.heap?.backingStorageMB, privateMB: s.processes?.map(p => p.privateMB), rssMB: s.processes?.map(p => p.rssMB), processErrors: s.processes?.some(p => p.error) ? s.processes.map(p => p.error) : undefined };
console.log(`SUMMARY hybrid.memory: ${JSON.stringify({ browser: report.scenarios.hybrid?.browser, platform: report.platform,
    officialUboLite: brief(report.scenarios.officialUboLite?.afterBrowsing), hybrid: brief(report.scenarios.hybrid?.afterBrowsing),
    hybridLoggerOpen: brief(report.scenarios.hybrid?.loggerOpen), hybridAfterLoggerClosed: brief(report.scenarios.hybrid?.afterLoggerClosed),
    errors: Object.entries(report.scenarios).filter(([ , s ]) => s.error).map(([ k, s ]) => `${k}: ${s.error.slice(0, 200)}`) })}`);
process.exit(0);
