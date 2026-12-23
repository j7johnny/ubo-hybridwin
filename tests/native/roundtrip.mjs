// Native messaging round trip: probe extension <-> native/host/host.mjs.
// Usage: node tests/native/roundtrip.mjs --out <json>
//
// Registration of the host:
//   Linux/macOS  a manifest file inside the test profile directory
//                (<user-data-dir>/NativeMessagingHosts/), nothing else.
//   Windows      Chrome only looks in the registry. This test writes ONE value
//                under HKCU\Software\Google\Chrome\NativeMessagingHosts\<name>
//                and deletes it again — and only when UBH_ALLOW_REGISTRY_TEST=1
//                is set (CI runners). Without it the Windows run is skipped.
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from '../lib/launch.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const out = resolve(arg('out'));
const { extensionId: wantedId, hostName } = JSON.parse(readFileSync(`${here}/identity.json`, 'utf8'));
const isWin = process.platform === 'win32';
const checks = [];
const check = (id, pass, detail) => { checks.push({ id, pass: pass === true, detail: detail === undefined ? undefined : String(detail).slice(0, 300) }); };
const report = { test: 'NATIVE-01', platform: process.platform, checks };
const finish = code => {
    report.failed = checks.filter(c => c.pass === false).length + (report.error ? 1 : 0);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify(report, null, 1));
    for ( const c of checks ) { console.log(`${c.pass ? 'PASS' : 'FAIL'} ${c.id}${c.pass ? '' : ` — ${c.detail ?? ''}`}`); }
    if ( report.skipped ) { console.log(`SKIPPED ${report.skipped}`); }
    if ( report.error ) { console.log(`ERROR ${report.error}`); }
    console.log(`SUMMARY native: ${JSON.stringify({ platform: report.platform, browser: report.browserInfo?.version, brands: report.browserInfo?.brands, checks: checks.length, failed: report.failed, skipped: report.skipped ?? null, timings: report.timings ?? null, error: report.error ?? null, failedIds: checks.filter(c => !c.pass).map(c => `${c.id}: ${c.detail ?? ''}`) })}`);
    process.exit(code ?? (report.failed ? 1 : 0));
};
if ( isWin && process.env.UBH_ALLOW_REGISTRY_TEST !== '1' ) {
    report.skipped = 'Windows needs a registry value; set UBH_ALLOW_REGISTRY_TEST=1 to allow the test to write and delete it';
    finish(0);
}

// Host launcher + manifest, all under .work/.
const dir = `${root}/.work/native`;
const profile = `${root}/.profiles/native`;
rmSync(dir, { recursive: true, force: true });
rmSync(profile, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const hostScript = `${root}/native/host/host.mjs`;
let launcher;
if ( isWin ) {
    launcher = `${dir}\\host.bat`.replace(/\//g, '\\');
    writeFileSync(launcher, `@echo off\r\n"${process.execPath}" "${hostScript.replace(/\//g, '\\')}" %*\r\n`);
} else {
    launcher = `${dir}/host.sh`;
    writeFileSync(launcher, `#!/bin/sh\nexec "${process.execPath}" "${hostScript}" "$@"\n`);
    chmodSync(launcher, 0o755);
}
const manifestPath = isWin ? `${dir}\\${hostName}.json`.replace(/\//g, '\\') : `${dir}/${hostName}.json`;
writeFileSync(manifestPath, JSON.stringify({
    name: hostName, description: 'uBO Hybrid native host (test)', path: launcher, type: 'stdio',
    allowed_origins: [ `chrome-extension://${wantedId}/` ],
}, null, 2));
const REG_KEY = `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${hostName}`;
const unregister = () => {
    if ( isWin ) { try { execFileSync('reg', [ 'delete', REG_KEY, '/f' ], { stdio: 'ignore' }); } catch { /* not present */ } }
};
if ( isWin ) {
    execFileSync('reg', [ 'add', REG_KEY, '/ve', '/t', 'REG_SZ', '/d', manifestPath, '/f' ], { stdio: 'ignore' });
    report.registration = `registry: ${REG_KEY}`;
} else {
    mkdirSync(`${profile}/NativeMessagingHosts`, { recursive: true });
    writeFileSync(`${profile}/NativeMessagingHosts/${hostName}.json`, readFileSync(manifestPath));
    report.registration = 'file inside the test profile';
}

let context;
try {
    const l = await launch({ profile, ext: `${here}/ext` });
    context = l.context;
    report.browserInfo = l.info;
    const sw = await l.serviceWorker();
    check('probe-extension-id', l.extensionId === wantedId, `${l.extensionId} (expected ${wantedId})`);

    const info = await sw.evaluate(h => nativeCall(h, { what: 'info' }), hostName);
    check('info-roundtrip', info.error === null && info.response?.ok === true && info.response.host === 'ubo-hybrid-host', JSON.stringify(info));
    check('host-sees-caller-origin', info.response?.origin === `chrome-extension://${wantedId}/`, info.response?.origin);
    report.hostInfo = info.response;

    const ping = await sw.evaluate(h => nativeCall(h, { what: 'ping', echo: 'héllo 你好' }), hostName);
    check('utf8-echo', ping.response?.echo === 'héllo 你好', JSON.stringify(ping));

    const session = await sw.evaluate(h => nativeSession(h, [ { what: 'ping', echo: 'a' }, { what: 'ping', echo: 'b' }, { what: 'nope' } ]), hostName);
    check('port-session-three-messages', session.got.length === 3 && session.got[0].echo === 'a' && session.got[1].echo === 'b' && session.got[2].ok === false, JSON.stringify(session));

    const missing = await sw.evaluate(() => nativeCall('io.github.j7johnny.no_such_host', { what: 'ping' }));
    check('unknown-host-is-an-error', missing.response === null && /not found/i.test(missing.error ?? ''), JSON.stringify(missing));

    const times = [];
    for ( let i = 0; i < 5; i++ ) { times.push((await sw.evaluate(h => nativeCall(h, { what: 'ping' }), hostName)).ms); }
    report.timings = { oneShotMs: times, firstMs: info.ms };
} catch (e) {
    report.error = String(e?.stack ?? e).slice(0, 1200);
} finally {
    await context?.close().catch(() => {});
    unregister();
    if ( isWin ) {
        let stillThere = true;
        try { execFileSync('reg', [ 'query', REG_KEY ], { stdio: 'ignore' }); } catch { stillThere = false; }
        check('registry-value-removed-afterwards', stillThere === false);
    }
}
finish();
