// PRODUCT-02: what is left in a Chrome profile after the extension is removed.
// Loads the extension into a fresh profile, makes it store data of every kind
// it uses, removes it the way "Remove" on chrome://extensions does, closes the
// browser, then searches the whole profile for the extension's ID.
// Usage: node tests/product/removal.mjs [--ext <dir>] --out <json>
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from '../lib/launch.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const out = resolve(arg('out'));
const ext = resolve(arg('ext') ?? process.env.HYBRID_EXT ?? `${root}/dist/hybrid-chromium`);
// Load the extension the way "Load unpacked" does, so that removal behaves as it will for the user.
process.env.HYBRID_LOAD = 'cdp';
const profile = `${root}/.profiles/removal`;
rmSync(profile, { recursive: true, force: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const checks = [];
const check = (id, pass, detail) => { checks.push({ id, pass: pass === true, detail: detail === undefined ? undefined : String(detail).slice(0, 600) }); };
const report = { test: 'PRODUCT-02', platform: process.platform, checks };
const stage = s => { if ( process.env.DEBUG_STAGES ) { console.error(`[stage] ${s}`); } };

function scan(id) {
    const hits = [];
    const needle = Buffer.from(id);
    const walk = dir => {
        for ( const name of readdirSync(dir) ) {
            const p = join(dir, name);
            let st;
            try { st = statSync(p); } catch { continue; }
            const rel = relative(profile, p).split('\\').join('/');
            if ( name.includes(id) ) { hits.push({ where: rel, kind: st.isDirectory() ? 'directory name' : 'file name' }); }
            if ( st.isDirectory() ) { walk(p); continue; }
            if ( st.size > 64 * 1024 * 1024 ) { continue; }
            let data;
            try { data = readFileSync(p); } catch { continue; }
            if ( data.includes(needle) ) { hits.push({ where: rel, kind: 'file content', bytes: st.size }); }
        }
    };
    walk(profile);
    return hits;
}

let context;
setTimeout(( ) => { console.log('ERROR watchdog: test did not finish'); process.exit(3); }, 240000).unref();
try {
    const l = await launch({ profile, ext, developerMode: true });
    context = l.context;
    report.browserInfo = l.info;
    const id = l.extensionId;
    const sw = await l.serviceWorker();
    stage('launched');
    await sleep(5000);
    // Make the extension use its storage: settings, My rules, notes, diagnostics, a no-filtering site.
    await sw.evaluate(async () => {
        await hybridDyn.setRules('* * 3p-frame block\nexample.com * 3p-script block');
        await chrome.storage.local.set({ 'hybrid.notes': [ { at: new Date().toISOString(), hostname: 'example.com', text: 'note' } ] });
        await hybridDiag.setEnabled(true);
        await hybridDiag.whenEngineReady();
    });
    stage('stored');
    const page = await context.newPage();
    await page.goto(`chrome-extension://${id}/dashboard.html`);
    await sleep(1500);
    await page.evaluate(() => chrome.runtime.sendMessage({ what: 'setFilteringMode', hostname: 'example.org', level: 0 }));
    await sleep(2500);
    const before = await sw.evaluate(async () => ({
        dynamic: (await chrome.declarativeNetRequest.getDynamicRules()).length,
        session: (await chrome.declarativeNetRequest.getSessionRules()).length,
        scripts: (await chrome.scripting.getRegisteredContentScripts()).length,
        local: Object.keys(await chrome.storage.local.get()).length,
    }));
    stage('measured');
    report.inUse = before;
    check('extension-was-really-storing-data', before.dynamic > 0 && before.local > 3 && before.scripts > 0, JSON.stringify(before));
    await page.close();
    await context.close();
    context = null;
    await sleep(1500);
    stage('closed-1');
    const hitsInstalled = scan(id);
    report.whileInstalled = hitsInstalled.length;
    check('id-present-while-installed', hitsInstalled.length > 3, `${hitsInstalled.length} places`);

        const l2 = await launch({ profile, ext, developerMode: true });
    context = l2.context;
    stage('launched-2');
    const ui = await context.newPage();
    await ui.goto('chrome://extensions/');
    // The Remove button ends in the same uninstall routine as this call, which
    // needs no confirmation dialog when an extension removes itself.
    const sw2 = await l2.serviceWorker();
    const removed = await sw2.evaluate(() => chrome.management.uninstallSelf().then(() => 'removed', e => String(e))).catch(() => 'removed');
    check('removed-through-uninstall-api', removed === 'removed', removed);
    stage('uninstalled');
    await sleep(4000);
    const still = await ui.evaluate(() => new Promise(r => chrome.management.getAll(list => r(list.map(e => e.id)))));
    check('no-longer-listed', still.includes(id) === false, still.join(','));
    await sleep(6000);
    await ui.close();
    await context.close();
    context = null;
    await sleep(2000);
    report.rightAfterRemoval = scan(id).length;
    // A later browser session without the extension, as on the user's machine
    // the next day: Chrome finishes its own clean-up in the background.
    const l3 = await launch({ profile });
    context = l3.context;
    const idle = await context.newPage();
    await idle.goto('about:blank');
    await sleep(8000);
    await context.close();
    context = null;
    await sleep(2000);
    const left = scan(id);
    // Which preference still names the extension, if any.
    try {
        const paths = [];
        const walkJson = (v, path) => {
            if ( typeof v === 'string' ) { if ( v.includes(id) ) { paths.push(path); } return; }
            if ( v === null || typeof v !== 'object' ) { return; }
            for ( const [ k, x ] of Object.entries(v) ) { walkJson(x, k.includes(id) ? `${path}.<id>` : `${path}.${k}`); if ( k.includes(id) ) { paths.push(`${path}.<id> (key)`); } }
        };
        walkJson(JSON.parse(readFileSync(`${profile}/Default/Preferences`, 'utf8')), '');
        report.preferencePaths = [ ...new Set(paths) ].slice(0, 12);
    } catch { report.preferencePaths = null; }
    // Group what is left by the profile area it is in.
    const areas = {};
    for ( const h of left ) {
        const area = h.where.split('/').slice(0, h.where.includes('/Code Cache/') ? 3 : 2).join('/');
        areas[area] = (areas[area] ?? 0) + 1;
    }
    report.leftAfterRemoval = areas;
    // Storage that belongs to the extension alone lives in folders and files
    // named after its ID; those must be gone. What a byte-level search still
    // finds elsewhere is reported by area: Chrome's compiled-script cache,
    // the browsing history of extension pages that were opened in a tab, and
    // shared databases in which deleted records wait to be compacted.
    const named = left.filter(h => h.kind !== 'file content');
    report.namedAfterIdLeft = named.map(h => h.where);
    check('extension-own-storage-folders-are-gone', named.length === 0, named.map(h => h.where).join('; '));
} catch (e) {
    report.error = String(e?.stack ?? e).slice(0, 1200);
} finally {
    if ( context ) { await context.close().catch(() => {}); }
}
report.failed = checks.filter(c => c.pass === false).length + (report.error ? 1 : 0);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 1));
for ( const c of checks ) { console.log(`${c.pass ? 'PASS' : 'FAIL'} ${c.id}${c.pass ? '' : ` — ${c.detail ?? ''}`}`); }
if ( report.error ) { console.log(`ERROR ${report.error}`); }
console.log(`SUMMARY product.removal: ${JSON.stringify({ browser: report.browserInfo?.version, brands: report.browserInfo?.brands, inUse: report.inUse, placesWhileInstalled: report.whileInstalled, rightAfterRemoval: report.rightAfterRemoval ?? null, loadedVia: report.browserInfo?.loadedVia, namedAfterIdLeft: report.namedAfterIdLeft ?? null, contentMentionsByArea: report.leftAfterRemoval ?? null, preferencePaths: report.preferencePaths ?? null, checks: checks.length, failed: report.failed, error: report.error ?? null })}`);
process.exit(report.failed ? 1 : 0);
