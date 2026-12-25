// PRODUCT-01: the extension together with a companion.
//   --mode standin   any OS: a stand-in host registered inside the test profile
//   --mode package   Windows: the real package (--package <dir>), which must
//                    already be registered by its install script. Uses the real
//                    UboHybridCompanion.exe; updates come from a loopback feed.
// Usage: node tests/product/companion.mjs --mode <m> [--ext <dir>] [--package <dir>] --out <json>
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from '../lib/launch.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const mode = arg('mode') ?? 'standin';
const out = resolve(arg('out'));
const HOST = 'io.github.j7johnny.ubo_hybrid';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const checks = [];
const check = (id, pass, detail) => {
    checks.push({ id, pass: pass === true, detail: detail === undefined ? undefined : String(detail).slice(0, 400) });
    console.log(`${pass === true ? 'PASS' : 'FAIL'} ${id}${pass === true ? '' : ` — ${String(detail ?? '').slice(0, 400)}`}`);
};
process.on('uncaughtException', e => { console.log(`ERROR uncaught: ${String(e?.stack ?? e).slice(0, 800)}`); process.exit(1); });
process.on('exit', code => { console.log(`[companion test] exit code ${code}`); });
setTimeout(( ) => { console.log('ERROR watchdog: test did not finish'); process.exit(3); }, 9 * 60000).unref();
console.log(`[companion test] mode=${mode} node=${process.version}`);
const report = { test: 'PRODUCT-01', mode, platform: process.platform, checks };

const work = `${root}/.work/product-test`;
const profile = `${root}/.profiles/product`;
rmSync(profile, { recursive: true, force: true });
let extDir;
let server = null;
let pkg = null;
// Plain recursive copy. (fs.cpSync ends the process without a message when a
// path holds non-ASCII characters on Windows with the Node version in CI.)
const cpSync = (from, to) => {
    mkdirSync(to, { recursive: true });
    for ( const name of readdirSync(from) ) {
        const a = `${from}/${name}`, b = `${to}/${name}`;
        if ( statSync(a).isDirectory() ) { cpSync(a, b); } else { copyFileSync(a, b); }
    }
};
const bump = v => { const p = v.split('.').map(Number); p[p.length - 1] += 1; return p.join('.'); };

if ( mode === 'standin' ) {
    rmSync(work, { recursive: true, force: true });
    mkdirSync(work, { recursive: true });
    extDir = `${work}/extension`;
    cpSync(resolve(arg('ext') ?? process.env.HYBRID_EXT ?? `${root}/dist/hybrid-chromium`), extDir);
    // The "update": the same extension with the next version number and a marker file.
    cpSync(extDir, `${work}/next`);
    const m = JSON.parse(readFileSync(`${work}/next/manifest.json`, 'utf8'));
    m.version = bump(m.version);
    writeFileSync(`${work}/next/manifest.json`, JSON.stringify(m, null, 2));
    writeFileSync(`${work}/next/hybrid/update-marker.json`, JSON.stringify({ version: m.version }));
    const launcher = `${work}/host.sh`;
    writeFileSync(launcher, `#!/bin/sh\nexec "${process.execPath}" "${here}/stand-in-host.mjs" "${extDir}" "${work}" "$@"\n`);
    chmodSync(launcher, 0o755);
    mkdirSync(`${profile}/NativeMessagingHosts`, { recursive: true });
    const id = JSON.parse(readFileSync(`${root}/hybrid/branding.json`, 'utf8')).extensionId;
    writeFileSync(`${profile}/NativeMessagingHosts/${HOST}.json`, JSON.stringify({ name: HOST, description: 'stand-in', path: launcher, type: 'stdio', allowed_origins: [ `chrome-extension://${id}/` ] }));
} else {
    pkg = resolve(arg('package'));
    extDir = `${pkg}/extension`.replace(/\//g, '\\');
    // Loopback update feed: the packaged extension with the next version number.
    rmSync(work, { recursive: true, force: true });
    mkdirSync(`${work}/next`, { recursive: true });
    cpSync(extDir, `${work}/next`);
    const m = JSON.parse(readFileSync(`${work}/next/manifest.json`, 'utf8'));
    report.packagedVersion = m.version;
    m.version = bump(m.version);
    writeFileSync(`${work}/next/manifest.json`, JSON.stringify(m, null, 2));
    writeFileSync(`${work}/next/hybrid/update-marker.json`, JSON.stringify({ version: m.version }));
    rmSync(`${work}/next/hybrid/privacy.html`);   // a file the update no longer ships must disappear
    console.log('[companion test] packing the test update');
    execFileSync('7z', [ 'a', '-tzip', '-bso0', '-bsp0', `${work}\\next.zip`.replace(/\//g, '\\'), '.\\*' ], { cwd: `${work}/next` });
    console.log('[companion test] update packed');
    const zip = readFileSync(`${work}/next.zip`);
    const sha = createHash('sha256').update(zip).digest('hex');
    let port;
    server = createServer((req, res) => {
        if ( req.url === '/update.json' ) {
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ schema: 1, version: m.version, minCompanionProtocol: 1, listsDate: '2099-01-01', extension: { url: `http://127.0.0.1:${port}/next.zip`, sha256: report.badHash ? '0'.repeat(64) : sha, size: zip.length } }));
        } else if ( req.url === '/next.zip' ) {
            res.setHeader('content-type', 'application/zip');
            res.end(zip);
        } else { res.statusCode = 404; res.end(); }
    });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    port = server.address().port;
    mkdirSync(`${pkg}/data`, { recursive: true });
    writeFileSync(`${pkg}/data/dev-update-feed.url`, `http://127.0.0.1:${port}/update.json`);
}
const versionOnDisk = ( ) => JSON.parse(readFileSync(`${extDir}/manifest.json`, 'utf8')).version;
const startVersion = versionOnDisk();
const companionProcesses = ( ) => {
    if ( process.platform !== 'win32' ) { return null; }
    try { return execFileSync('tasklist', [ '/FI', 'IMAGENAME eq UboHybridCompanion.exe', '/FO', 'CSV', '/NH' ], { encoding: 'utf8' }).split('\n').filter(l => l.includes('UboHybridCompanion')).length; } catch { return -1; }
};

let context;
try {
    const l = await launch({ profile, ext: extDir, developerMode: true });
    context = l.context;
    report.browserInfo = l.info;
    const call = async (name, a) => (await l.serviceWorker()).evaluate(([ n, x ]) => hybridCompanion[n](x), [ name, a ]);
    const until = async (fn, ms = 15000) => { const end = Date.now() + ms; let v; while ( Date.now() < end ) { try { v = await fn(); if ( v ) { return v; } } catch { /* worker restarting */ } await sleep(300); } return v; };

    const st = await until(async ( ) => { const s = await call('getState'); return s.status === 'connected' ? s : null; });
    check('companion-connected', st?.status === 'connected' && st.hello?.protocol === 1, JSON.stringify(st)?.slice(0, 300));
    check('hello-reports-extension-version', st?.hello?.extensionVersion === startVersion, `${st?.hello?.extensionVersion} vs ${startVersion}`);
    report.hello = st?.hello ? { companionVersion: st.hello.companionVersion, packageVersion: st.hello.packageVersion, tray: st.hello.tray } : null;
    // The self-check of the Hybrid page sees the same, and keeps the folder's path (which holds a user name) out of its report.
    {
        const sc = await (await l.serviceWorker()).evaluate(( ) => hybridSelfCheck.run());
        const row = sc.checks.find(c => c.id === 'companion');
        const path = JSON.stringify(st?.hello?.root ?? 'no-root').slice(1, -1);
        check('self-check-sees-the-companion', row?.state === 'pass' && row.detail.companionVersion === st?.hello?.companionVersion && JSON.stringify(sc).includes(path) === false, JSON.stringify(row));
    }
    if ( mode === 'package' ) {
        check('tray-process-running', companionProcesses() === 1, `processes=${companionProcesses()}`);
        check('companion-root-is-package', resolve(st?.hello?.root ?? '') === pkg, st?.hello?.root);
    }

    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(`chrome-extension://${l.extensionId}/hybrid/diag.html`);
    await page.waitForFunction(() => document.querySelector('#compState').textContent.length > 5, null, { timeout: 15000 });
    const buttonsEnabled = await page.evaluate(() => [ 'compCheck', 'cmpUbol', 'cmpFirefox' ].every(id => document.getElementById(id).disabled === false));
    check('settings-page-shows-connection', buttonsEnabled && errors.length === 0, `${await page.textContent('#compState')} errors=${errors.join('|')}`);

    const dry = await call('compare', { target: 'ubol', url: 'https://example.com/a?b=c', dryRun: true });
    check('compare-dry-run', dry.ok === true && String(dry.args).includes('https://example.com/a?b=c'), JSON.stringify(dry));
    const dryFile = await call('compare', { target: 'ubo-firefox', url: 'file:///etc/passwd', dryRun: true }).catch(e => ({ error: String(e) }));
    check('compare-never-passes-non-web-urls', JSON.stringify(dryFile).includes('passwd') === false, JSON.stringify(dryFile));
    const badTarget = await call('compare', { target: 'other', url: '', dryRun: true }).then(() => 'accepted', e => String(e));
    check('compare-rejects-unknown-target', /unknown/i.test(badTarget), badTarget);
    if ( mode === 'package' ) {
        report.compareDryRun = { ubol: { exe: dry.exe ?? null, args: dry.args }, firefox: { exe: dryFile.exe ?? null, error: dryFile.error ?? null } };
        const real = await call('compare', { target: 'ubol', url: 'about:blank' }).catch(e => ({ error: String(e) }));
        await sleep(4000);
        const made = existsSync(`${pkg}/data/compare/chrome-ubol/.ubo-hybrid-compare`);
        check('compare-starts-chrome-with-its-own-profile', real.ok === true && real.pid > 0 && made, JSON.stringify(real));
        // Close only the browser that was just started for the comparison.
        if ( real.pid ) { try { execFileSync('taskkill', [ '/PID', String(real.pid), '/F' ], { stdio: 'ignore' }); } catch { /* already gone */ } }
    }

    if ( mode === 'package' ) {
        report.badHash = true;
        const refused = await call('checkUpdate').then(() => call('applyUpdate')).then(r => `applied=${r.applied}`, e => String(e));
        check('update-with-wrong-hash-is-refused', /mismatch/i.test(refused) && versionOnDisk() === startVersion, refused);
        report.badHash = false;
    }
    const up = await call('checkUpdate');
    check('update-available', up.available === true && up.current === startVersion && up.latest === bump(startVersion), JSON.stringify(up));
    await page.reload();
    await page.waitForFunction(() => document.querySelector('#compApply').hidden === false, null, { timeout: 15000 }).catch(() => {});
    check('settings-page-offers-update', await page.evaluate(() => document.querySelector('#compApply').hidden === false), await page.textContent('#compUpdate'));
    await page.close();

    if ( mode === 'package' ) {
        // Another program holds one of the extension's files open (others may read it,
        // not write it), so it cannot be replaced. The update must fail, say so, and leave a mark; the next attempt
        // (below) must then apply everything, and rolling back must still give the
        // version from before, not a mix.
        const locked = join(extDir, 'hybrid', 'diag.css');
        const holder = spawn('powershell', [ '-NoProfile', '-Command',
            `$f = [IO.File]::Open('${locked.replace(/'/g, "''")}', 'Open', 'Read', 'Read'); [Console]::Out.WriteLine('locked'); [Console]::Out.Flush(); [Console]::In.ReadLine() | Out-Null; $f.Close()` ],
            { stdio: [ 'pipe', 'pipe', 'ignore' ] });
        const held = await new Promise(done => { holder.stdout.once('data', ( ) => done(true)); holder.once('exit', ( ) => done(false)); setTimeout(( ) => done(false), 30000); });
        const failed = held ? await call('applyUpdate').then(r => `applied=${r.applied}`, e => String(e)) : 'the file could not be locked';
        const marked = existsSync(join(pkg, 'data', 'update-in-progress'));
        const exited = new Promise(done => holder.once('exit', done));
        try { holder.stdin.end('\n'); } catch { /* already gone */ }
        await Promise.race([ exited, sleep(10000) ]);
        check('update-that-cannot-replace-a-file-fails-and-is-marked', held && failed.startsWith('applied=') === false && marked && versionOnDisk() === startVersion, `marked=${marked} onDisk=${versionOnDisk()} ${failed}`);
    }
    const applied = await call('applyUpdate');
    if ( mode === 'package' ) { check('next-attempt-completes-the-update', applied.applied === true && existsSync(join(pkg, 'data', 'update-in-progress')) === false, JSON.stringify(applied)); }
    check('update-applied-on-disk', applied.applied === true && versionOnDisk() === bump(startVersion) && existsSync(`${extDir}/hybrid/update-marker.json`), JSON.stringify(applied));
    if ( mode === 'package' ) { check('files-dropped-by-the-update-are-removed', existsSync(`${extDir}/hybrid/privacy.html`) === false); }
    // The extension reloads itself; afterwards the browser must run the new version.
    const after = await until(async ( ) => {
        const sw = await l.serviceWorker();
        const v = await sw.evaluate(() => chrome.runtime.getManifest().version);
        return v === bump(startVersion) ? v : null;
    }, 30000);
    check('browser-runs-new-version-after-reload', after === bump(startVersion), `running=${after}`);
    const st2 = await until(async ( ) => { const s = await call('getState'); return s.status === 'connected' ? s : null; });
    check('reconnected-after-update', st2?.status === 'connected' && st2.justUpdated?.to === bump(startVersion) && st2.update === null, JSON.stringify(st2)?.slice(0, 300));
    const rulesOk = await (await l.serviceWorker()).evaluate(async () => (await chrome.declarativeNetRequest.getEnabledRulesets()).length);
    check('rulesets-still-enabled-after-update', rulesOk >= 3, `enabled=${rulesOk}`);

    const back = await call('rollback');
    check('rollback-restores-files', back.applied === true && versionOnDisk() === startVersion && existsSync(`${extDir}/hybrid/update-marker.json`) === false, JSON.stringify(back));
    const afterBack = await until(async ( ) => {
        const sw = await l.serviceWorker();
        const v = await sw.evaluate(() => chrome.runtime.getManifest().version);
        return v === startVersion ? v : null;
    }, 30000);
    check('browser-runs-previous-version-after-rollback', afterBack === startVersion, `running=${afterBack}`);
    if ( mode === 'package' ) { check('rollback-restores-dropped-files', existsSync(`${extDir}/hybrid/privacy.html`)); }

    // Notes are kept by the page itself.
    const page2 = await context.newPage();
    await page2.goto(`chrome-extension://${l.extensionId}/hybrid/diag.html#note=example.com`);
    await page2.fill('#noteText', 'video did not start');
    await page2.click('#noteAdd');
    await page2.waitForSelector('#noteList li');
    const notes = await page2.evaluate(async () => (await chrome.storage.local.get('hybrid.notes'))['hybrid.notes']);
    check('problem-note-stored-locally', notes?.length === 1 && notes[0].hostname === 'example.com' && notes[0].text === 'video did not start', JSON.stringify(notes));
    await page2.close();

    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${l.extensionId}/popup.html`);
    await popup.waitForSelector('#hybridTools button', { timeout: 10000 }).catch(() => {});
    check('popup-has-note-button', await popup.evaluate(() => document.querySelectorAll('#hybridTools button').length >= 1));
    await popup.close();

    await until(async ( ) => (await call('getState')).status === 'connected');
    const off = await call('setSettings', { enabled: false });
    await sleep(1500);
    check('switching-companion-off-disconnects', off.status === 'disabled' && off.connected === false && (mode !== 'package' || companionProcesses() === 0), `${off.status} processes=${companionProcesses()}`);
    const on = await call('setSettings', { enabled: true });
    check('switching-companion-on-reconnects', on.status === 'connected', on.status);
    await context.close();
    context = null;
    await sleep(2500);
    if ( mode === 'package' ) { check('companion-exits-with-browser', companionProcesses() === 0, `processes=${companionProcesses()}`); }
    else { check('companion-exits-with-browser', readFileSync(`${work}/host.log`, 'utf8').trim().endsWith('stopped'), readFileSync(`${work}/host.log`, 'utf8').slice(-200)); }

    // A browser where the companion is not registered: everything else must work.
    if ( mode === 'standin' ) {
        const profile2 = `${root}/.profiles/product-nohost`;
        rmSync(profile2, { recursive: true, force: true });
        const l2 = await launch({ profile: profile2, ext: extDir, developerMode: true });
        context = l2.context;
        const s = await (await l2.serviceWorker()).evaluate(() => hybridCompanion.getState());
        const rulesets = await (await l2.serviceWorker()).evaluate(async () => (await chrome.declarativeNetRequest.getEnabledRulesets()).length);
        check('without-companion-extension-still-works', s.status === 'unavailable' && rulesets >= 3, `${s.status} ${s.error} rulesets=${rulesets}`);
    }
} catch (e) {
    report.error = String(e?.stack ?? e).slice(0, 1500);
} finally {
    if ( context ) { await context.close().catch(() => {}); }
    if ( server ) { server.close(); }
    if ( pkg ) { rmSync(`${pkg}/data/dev-update-feed.url`, { force: true }); }
}
report.failed = checks.filter(c => c.pass === false).length + (report.error ? 1 : 0);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 1));
if ( report.error ) { console.log(`ERROR ${report.error}`); }
console.log(`SUMMARY product.companion: ${JSON.stringify({ mode, browser: report.browserInfo?.version, brands: report.browserInfo?.brands, hello: report.hello, checks: checks.length, failed: report.failed, failedIds: checks.filter(c => c.pass === false).map(c => c.id), compare: report.compareDryRun ?? null, error: report.error ?? null })}`);
process.exit(report.failed ? 1 : 0);
