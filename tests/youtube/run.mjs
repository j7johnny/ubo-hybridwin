// YouTube study: visit the pages in targets.json with one browser/extension
// combination and record what the page itself shows (see probe.js).
// Usage: node tests/youtube/run.mjs --group none|ubol|hybrid|ff-none|ff-ubo --out <json>
//        [--ext <dir>] [--xpi <file>] [--rounds 1]
// Env for Firefox groups: GECKODRIVER, FIREFOX_PATH (optional).
// Signed out, fresh throwaway profile under .profiles/. Nothing is clicked
// except starting muted playback.
import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { probe } from './probe.js';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const group = arg('group');
const out = resolve(arg('out'));
const rounds = Number(arg('rounds') ?? 1);
const spec = JSON.parse(readFileSync(`${here}/targets.json`, 'utf8'));
const profile = `${root}/.profiles/yt-${group}`;
rmSync(profile, { recursive: true, force: true });
mkdirSync(profile, { recursive: true });
mkdirSync(dirname(out), { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PROBE = `return (${probe.toString()})(arguments[0]);`;

const report = { group, startedAt: new Date().toISOString(), browser: null, extension: null, visits: [], notes: [] };

// One visit = load the page, then sample it. `drive` hides the browser.
async function visit(drive, target, round) {
    const v = { id: target.id, kind: target.kind, round, samples: [] };
    const t0 = Date.now();
    try {
        await drive.goto(target.url);
        await sleep(3000);
        v.first = await drive.probe(true);
        if ( target.kind === 'browse' ) {
            await sleep(5000);
            await drive.scroll();
            await sleep(3000);
        } else {
            const refused = target.kind === 'watch' && v.first?.playerResponse?.status !== 'OK';
            for ( let t = 0; t < (refused ? spec.sampleEverySeconds : spec.watchSeconds); t += spec.sampleEverySeconds ) {
                await sleep(spec.sampleEverySeconds * 1000);
                const s = await drive.probe(true);
                v.samples.push({
                    t: Math.round((Date.now() - t0) / 1000),
                    ad: Boolean(s.player?.adShowing || s.player?.adInterrupting),
                    overlay: s.elements.playerAdOverlay, time: s.video?.currentTime ?? null,
                    paused: s.video?.paused ?? null, ready: s.video?.readyState ?? null,
                });
            }
        }
        v.last = await drive.probe(false);
        v.network = await drive.network();
    } catch (e) {
        v.error = String(e).slice(0, 200);
    }
    v.seconds = Math.round((Date.now() - t0) / 1000);
    return v;
}

async function runAll(drive) {
    for ( let round = 1; round <= rounds; round++ ) {
        for ( const target of spec.targets ) {
            const v = await visit(drive, target, round);
            report.visits.push(v);
            const pr = v.first?.playerResponse;
            console.log(`${group} ${target.id}#${round}: ${v.error ?? `status=${pr?.status ?? '-'} served=${pr?.adPlacements ?? '-'}/${pr?.adSlots ?? '-'} adSamples=${v.samples.filter(s => s.ad || s.overlay > 0).length}/${v.samples.length} time=${v.last?.video?.currentTime ?? '-'} adSlots=${v.last?.elements.adSlot ?? '-'}`}`);
        }
    }
}

const AD_URL = /^https:\/\/([^/]*\.)?(doubleclick\.net|googlesyndication\.com|googleadservices\.com|google-analytics\.com|googletagmanager\.com|googletagservices\.com)\/|youtube\.com\/(pagead|ptracking)\b|youtube\.com\/api\/stats\/ads|\/get_midroll_info/;

async function chromiumGroup() {
    const { launch } = await import('../lib/launch.mjs');
    const ext = arg('ext') ? resolve(arg('ext')) : undefined;
    const { context, info, serviceWorker } = await launch({
        profile, ext, args: [ '--autoplay-policy=no-user-gesture-required', '--mute-audio' ], developerMode: Boolean(ext),
    });
    report.browser = info;
    if ( ext ) {
        const manifest = JSON.parse(readFileSync(`${ext}/manifest.json`, 'utf8'));
        report.extension = { version: manifest.version, name: manifest.name.startsWith('__MSG') ? group : manifest.name };
        await sleep(6000);   // first-run rule registration
    }
    if ( group === 'hybrid' ) {
        const sw = await serviceWorker();
        await sw.evaluate(async () => { await hybridDiag.setEnabled(true); await hybridDiag.whenEngineReady(); });
    }
    if ( group === 'hybrid-live' ) {
        // Hybrid as a user would have it with the live list on: "Allow User
        // Scripts" switched on, and the official quick-fixes list followed by
        // the extension itself (fetched now, from the real address).
        const LIVE_URL = 'https://ublockorigin.github.io/uAssets/filters/quick-fixes.min.txt';
        const ui = await context.newPage();
        await ui.goto('chrome://extensions/');
        const extId = new URL((await serviceWorker()).url()).host;
        const toggled = await ui.evaluate(id => new Promise(res => { chrome.developerPrivate.updateExtensionConfiguration({ extensionId: id, userScriptsAccess: true }, () => res(chrome.runtime.lastError?.message ?? 'ok')); }), extId);
        await ui.goto(`chrome-extension://${extId}/hybrid/diag.html`);
        await sleep(1500);
        await ui.evaluate(url => chrome.runtime.sendMessage({ what: 'importFilterList', url }), LIVE_URL);
        let live = null;
        for ( let i = 0; i < 60 && live === null; i++ ) {
            await sleep(1000);
            live = ((await ui.evaluate(() => chrome.runtime.sendMessage({ what: 'getImportedLists' }))) ?? []).find(l => l.id === LIVE_URL && l.time?.updated) ?? null;
        }
        const data = await ui.evaluate(() => chrome.runtime.sendMessage({ what: 'getOptionsPageData' }));
        const scripts = await (await serviceWorker()).evaluate(async () => (await chrome.userScripts?.getScripts?.() ?? []).map(s => `${s.id}:${s.world}:${(s.matches ?? []).length}`));
        report.live = { userScriptsSwitch: toggled, supportsUserScripts: data?.supportsUserScripts ?? null, list: live ? { name: live.name, filters: live.filters, rules: live.rules, expires: live.expires, fetched: new Date(live.time.updated).toISOString() } : null, userScripts: scripts };
        await ui.close();
        await sleep(4000);
    }
    let page = null;
    let net = null;
    const drive = {
        async goto(url) {
            if ( page ) { await page.close().catch(() => {}); }
            page = await context.newPage();
            net = { requests: 0, blockedByClient: 0, adRequests: 0, adBlocked: 0, adFinished: 0, videoplayback: 0, adFinishedBy: {} };
            const n = net;
            page.on('request', r => { n.requests += 1; if ( AD_URL.test(r.url()) ) { n.adRequests += 1; } if ( r.url().includes('.googlevideo.com/videoplayback') ) { n.videoplayback += 1; } });
            page.on('requestfailed', r => {
                if ( r.failure()?.errorText !== 'net::ERR_BLOCKED_BY_CLIENT' ) { return; }
                n.blockedByClient += 1;
                if ( AD_URL.test(r.url()) ) { n.adBlocked += 1; }
            });
            page.on('requestfinished', r => {
                if ( AD_URL.test(r.url()) === false ) { return; }
                n.adFinished += 1;
                const u = new URL(r.url());
                const key = `${u.hostname}/${u.pathname.split('/').slice(1, 3).join('/')}`;
                n.adFinishedBy[key] = (n.adFinishedBy[key] ?? 0) + 1;
            });
            await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
        },
        probe: start => page.evaluate(`(${probe.toString()})(${start})`),
        scroll: () => page.mouse.wheel(0, 2500),
        network: async () => net,
    };
    try {
        await runAll(drive);
        if ( group === 'hybrid' ) {
            await sleep(1500);
            const sw = await serviceWorker();
            const s = await sw.evaluate(() => hybridDiag.getSummary());
            report.diagnostics = { totals: s.totals, dnrMissed: s.dnrMissed, dnrExtra: s.dnrExtra, entityRules: s.entityRules, engine: s.engine };
            const ids = s.dnrExtra.top.map(e => /^_dynamic#(\d+)$/.exec(e.rule ?? '')?.[1]).filter(Boolean).map(Number).slice(0, 5);
            report.diagnostics.dynamicRules = ids.length ? await sw.evaluate(ruleIds => chrome.declarativeNetRequest.getDynamicRules({ ruleIds }), ids) : [];
        }
    } finally {
        await context.close().catch(() => {});
    }
}

async function firefoxGroup() {
    const xpi = arg('xpi') ? resolve(arg('xpi')) : undefined;
    const freePort = () => new Promise(r => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
    const wdPort = await freePort();
    const geckoBin = process.env.GECKODRIVER || 'geckodriver';
    // Needed to ask Firefox for the extension's internal address (to reach uBO's own dashboard).
    let systemAccess = false;
    try { systemAccess = execFileSync(geckoBin, [ '--help' ], { encoding: 'utf8' }).includes('--allow-system-access'); } catch { /* older geckodriver */ }
    const gecko = spawn(geckoBin, [ '--port', String(wdPort), '--host', '127.0.0.1', ...(systemAccess ? [ '--allow-system-access' ] : []) ], { stdio: 'ignore' });
    const wd = async (method, path, body) => {
        const res = await fetch(`http://127.0.0.1:${wdPort}${path}`, {
            method, headers: { 'content-type': 'application/json' },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        const json = await res.json();
        if ( res.ok === false ) { throw new Error(`${method} ${path}: ${JSON.stringify(json.value).slice(0, 300)}`); }
        return json.value;
    };
    let sid;
    try {
        for ( let i = 0; i < 50; i++ ) {
            try { if ( (await wd('GET', '/status')).ready ) { break; } } catch { /* not up yet */ }
            await sleep(200);
        }
        const ffOptions = {
            args: [ '-headless', '-profile', profile ],
            prefs: {
                'app.update.auto': false, 'app.update.enabled': false, 'extensions.update.enabled': false,
                'datareporting.policy.dataSubmissionEnabled': false,
                'media.autoplay.default': 0, 'media.autoplay.blocking_policy': 0, 'media.volume_scale': '0.0',
                'intl.accept_languages': 'en-US, en',
            },
        };
        if ( process.env.FIREFOX_PATH ) { ffOptions.binary = process.env.FIREFOX_PATH; }
        const session = await wd('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'firefox', 'moz:firefoxOptions': ffOptions } } });
        sid = session.sessionId;
        report.browser = { version: session.capabilities.browserVersion, source: 'firefox', geckodriver: session.capabilities['moz:geckodriverVersion'] };
        const exec = (script, args = []) => wd('POST', `/session/${sid}/execute/sync`, { script, args });
        if ( xpi ) {
            await wd('POST', `/session/${sid}/moz/addon/install`, { path: xpi, temporary: true });
            report.extension = { file: xpi.split(/[\\/]/).pop() };
            await sleep(10000);
            report.lists = await refreshUboLists(wd, sid, exec).catch(e => ({ error: String(e).slice(0, 200) }));
        }
        const drive = {
            goto: url => wd('POST', `/session/${sid}/url`, { url }),
            probe: start => exec(PROBE, [ start ]),
            scroll: () => exec('window.scrollBy(0, 2500);'),
            network: async () => null,
        };
        await wd('POST', `/session/${sid}/timeouts`, { pageLoad: 60000, script: 30000 });
        await runAll(drive);
    } finally {
        if ( sid ) { await wd('DELETE', `/session/${sid}`).catch(() => {}); }
        gecko.kill();
    }
}

// uBO ships with the lists of its release day and refreshes them on its own
// schedule. To compare it as a user has it after normal use, ask it to update
// every list now, through its own dashboard page, and record what it reports.
async function refreshUboLists(wd, sid, exec) {
    let host = null;
    try {
        await wd('POST', `/session/${sid}/moz/context`, { context: 'chrome' });
        host = await exec('return WebExtensionPolicy.getByID("uBlock0@raymondhill.net")?.mozExtensionHostname ?? null;');
    } catch {
        host = null;   // no system access: fall back to the profile's preferences file
    } finally {
        await wd('POST', `/session/${sid}/moz/context`, { context: 'content' }).catch(() => {});
    }
    for ( let i = 0; i < 20 && host === null; i++ ) {
        const prefs = existsSync(`${profile}/prefs.js`) ? readFileSync(`${profile}/prefs.js`, 'utf8') : '';
        host = /uBlock0@raymondhill\.net\\":\\"([0-9a-f-]{36})/.exec(prefs)?.[1] ?? null;
        if ( host === null ) { await sleep(1500); }
    }
    if ( host === null ) { return { refreshed: false, reason: 'extension address not found' }; }
    await wd('POST', `/session/${sid}/url`, { url: `moz-extension://${host}/3p-filters.html` });
    await sleep(4000);
    const state = () => exec(`
        const q = s => document.querySelector(s);
        const entry = k => { const e = q('.listEntry[data-key="' + k + '"]'); return e ? { cls: e.className, info: (e.querySelector('.status.cache')?.title ?? '').slice(0, 80) } : null; };
        return { updating: document.body.classList.contains('updating'), lists: document.querySelectorAll('.listEntry[data-key]').length,
            checked: document.querySelectorAll('.listEntry.checked[data-key]').length, obsolete: document.querySelectorAll('.listEntry.obsolete').length,
            quickFixes: entry('ublock-quick-fixes'), filters: entry('ublock-filters'), lastUpdate: (q('#listsOfBlockedHostsPrompt')?.textContent ?? '').trim().slice(0, 80) };`);
    const before = await state();
    await exec(`document.querySelector('#buttonPurgeAll')?.click();`);
    await sleep(1500);
    await exec(`document.querySelector('#buttonUpdate')?.click();`);
    await sleep(3000);
    let after = await state();
    for ( let i = 0; i < 60 && after.updating; i++ ) { await sleep(3000); after = await state(); }
    await sleep(8000);   // let the engine reload the updated lists
    return { refreshed: true, before, after: await state() };
}

try {
    if ( group.startsWith('ff-') ) { await firefoxGroup(); } else { await chromiumGroup(); }
} catch (e) {
    report.error = String(e?.stack ?? e).slice(0, 600);
}
report.finishedAt = new Date().toISOString();
writeFileSync(out, JSON.stringify(report, null, 1));
console.log(`SUMMARY yt.${group}.run: ${JSON.stringify({ browser: report.browser?.version ?? null, extension: report.extension, live: report.live ?? undefined, visits: report.visits.length, errors: report.visits.filter(v => v.error).length, lists: report.lists?.after ?? report.lists ?? null, fatal: report.error ?? null })}`);
process.exit(0);
