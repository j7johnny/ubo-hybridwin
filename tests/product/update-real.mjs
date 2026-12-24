// PRODUCT-03: the update path against the real release feed on GitHub.
// Takes an installed package, makes its extension claim an old version, then
// lets the companion find, download, verify and apply the published release.
// Windows only; the package must already be registered by its install script.
// Usage: node tests/product/update-real.mjs --package <dir> --expect <version> --out <json>
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from '../lib/launch.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const pkg = resolve(arg('package'));
const expect = arg('expect');
const out = resolve(arg('out'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const checks = [];
const check = (id, pass, detail) => { checks.push({ id, pass: pass === true, detail: detail === undefined ? undefined : String(detail).slice(0, 400) }); };
const report = { test: 'PRODUCT-03', checks };
const manifestFile = `${pkg}/extension/manifest.json`;
const onDisk = ( ) => JSON.parse(readFileSync(manifestFile, 'utf8')).version;
const profile = `${root}/.profiles/update-real`;
rmSync(profile, { recursive: true, force: true });
rmSync(`${pkg}/data/dev-update-feed.url`, { force: true });
const m = JSON.parse(readFileSync(manifestFile, 'utf8'));
m.version = '0.0.1';
writeFileSync(manifestFile, JSON.stringify(m, null, 2));
// A file that the published version does not contain must be removed by the update.
writeFileSync(`${pkg}/extension/hybrid/stale-file.txt`, 'left over from an older version');

let context;
setTimeout(( ) => { console.log('ERROR watchdog: test did not finish'); process.exit(3); }, 280000).unref();
try {
    const l = await launch({ profile, ext: `${pkg}/extension`.replace(/\//g, '\\'), developerMode: true });
    context = l.context;
    report.browserInfo = l.info;
    const call = async (name, a) => (await l.serviceWorker()).evaluate(([ n, x ]) => hybridCompanion[n](x), [ name, a ]);
    const until = async (fn, ms = 20000) => { const end = Date.now() + ms; let v; while ( Date.now() < end ) { try { v = await fn(); if ( v ) { return v; } } catch { /* worker restarting */ } await sleep(400); } return v; };
    const st = await until(async ( ) => { const s = await call('getState'); return s.status === 'connected' ? s : null; });
    check('companion-connected', st?.status === 'connected', JSON.stringify(st)?.slice(0, 200));
    const up = await call('checkUpdate');
    report.update = up;
    check('real-feed-reports-published-version', up.available === true && up.latest === expect && up.current === '0.0.1', JSON.stringify(up));
    const t0 = Date.now();
    const applied = await call('applyUpdate');
    report.applySeconds = Math.round((Date.now() - t0) / 100) / 10;
    report.applied = applied;
    check('downloaded-verified-and-applied', applied.applied === true && onDisk() === expect && /^[0-9a-f]{64}$/.test(applied.sha256 ?? ''), JSON.stringify(applied));
    let stale = true;
    try { readFileSync(`${pkg}/extension/hybrid/stale-file.txt`); } catch { stale = false; }
    check('stale-file-removed', stale === false);
    const running = await until(async ( ) => {
        const v = await (await l.serviceWorker()).evaluate(() => chrome.runtime.getManifest().version);
        return v === expect ? v : null;
    }, 40000);
    check('browser-runs-published-version', running === expect, `running=${running}`);
    const rulesets = await (await l.serviceWorker()).evaluate(async () => (await chrome.declarativeNetRequest.getEnabledRulesets()).length);
    check('rulesets-enabled', rulesets >= 3, `enabled=${rulesets}`);
    const again = await until(async ( ) => { try { return await call('checkUpdate'); } catch { return null; } });
    check('then-reports-up-to-date', again?.available === false && again.current === expect, JSON.stringify(again));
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
console.log(`SUMMARY product.updateReal: ${JSON.stringify({ browser: report.browserInfo?.version, expect, latest: report.update?.latest ?? null, applySeconds: report.applySeconds ?? null, sha256: report.applied?.sha256 ?? null, checks: checks.length, failed: report.failed, failedIds: checks.filter(c => c.pass === false).map(c => c.id), error: report.error ?? null })}`);
process.exit(report.failed ? 1 : 0);
