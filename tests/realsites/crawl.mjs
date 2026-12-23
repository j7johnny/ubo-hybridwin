// Visit a fixed list of public home pages with the Hybrid extension and its
// diagnostics switched on, and report where the full uBO engine and the
// browser's rules disagree. Needs real internet access (CI runner).
// Usage: node tests/realsites/crawl.mjs [--ext <dir>] [--limit N] --out <json>
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from '../lib/launch.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const ext = resolve(arg('ext') ?? process.env.HYBRID_EXT ?? `${root}/dist/hybrid-chromium`);
const out = resolve(arg('out'));
if ( existsSync(`${ext}/hybrid/diag-sw.js`) === false ) { console.error(`No Hybrid extension at ${ext}`); process.exit(2); }
let { sites } = JSON.parse(readFileSync(`${here}/sites.json`, 'utf8'));
if ( arg('limit') ) { sites = sites.slice(0, Number(arg('limit'))); }
const profile = `${root}/.profiles/realsites`;
rmSync(profile, { recursive: true, force: true });

const report = { test: 'REAL-01', startedAt: new Date().toISOString(), sites: [] };
const { context, info, serviceWorker } = await launch({ profile, ext, locale: 'zh-TW' });
report.browserInfo = info;
const diag = async (fn, a) => (await serviceWorker()).evaluate(([ fn, a ]) => globalThis.hybridDiag[fn](a), [ fn, a ]);
const CLASSES = [ 'agree-block', 'agree-allow', 'dnr-missed', 'dnr-extra', 'exempt', 'unknown' ];

try {
    await new Promise(r => setTimeout(r, 3000));
    await diag('setEnabled', true);
    report.engine = await diag('whenEngineReady');
    let lastN = 0;
    for ( const url of sites ) {
        const site = { url, visits: [] };
        for ( let visit = 1; visit <= 2; visit++ ) {
            const v = { ok: false };
            const page = await context.newPage();
            try {
                const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
                v.status = res?.status() ?? null;
                await page.waitForTimeout(4000);
                await page.mouse.wheel(0, 2500).catch(() => {});
                await page.waitForTimeout(2000);
                v.finalHost = new URL(page.url()).hostname;
                v.bodyChars = await page.evaluate(() => document.body?.innerText.length ?? 0).catch(() => null);
                v.ok = true;
            } catch (e) {
                v.error = String(e?.message ?? e).split('\n')[0].slice(0, 160);
            }
            await page.close().catch(() => {});
            site.visits.push(v);
        }
        await new Promise(r => setTimeout(r, 1000));
        const log = (await diag('getLog', { limit: 2000 })).filter(e => e.n > lastN);
        lastN = log.reduce((m, e) => Math.max(m, e.n), lastN);
        site.requests = log.length;
        site.byClass = Object.fromEntries(CLASSES.map(c => [ c, log.filter(e => e.cls === c).length ]));
        site.missed = [ ...new Set(log.filter(e => e.cls === 'dnr-missed').map(e => `${e.filter} [${e.type}]`)) ].slice(0, 15);
        site.extra = [ ...new Set(log.filter(e => e.cls === 'dnr-extra').map(e => `${e.dnr ? `${e.dnr.rulesetId}#${e.dnr.ruleId}` : '?'} [${e.type}] ${e.url.slice(0, 80)}`)) ].slice(0, 10);
        report.sites.push(site);
        console.log(`${site.visits.map(v => v.ok ? v.status : 'ERR').join('/')}\t${site.requests}\tmissed=${site.byClass['dnr-missed']}\textra=${site.byClass['dnr-extra']}\t${url}`);
    }
    report.summary = await diag('getSummary');
    report.entity = await (await serviceWorker()).evaluate(() => globalThis.hybridEntity.getState());
} catch (e) {
    report.error = String(e?.stack ?? e).slice(0, 1500);
} finally {
    await context.close().catch(() => {});
}
report.finishedAt = new Date().toISOString();
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 1));

// Greppable summary for the job log.
const L = (k, v) => console.log(`SUMMARY real.${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
L('browser', report.browserInfo);
L('engine', report.engine ?? null);
L('error', report.error ?? null);
const s = report.summary;
if ( s ) {
    const loaded = report.sites.filter(x => x.visits.some(v => v.ok));
    L('sites', { listed: sites.length, loaded: loaded.length, failed: report.sites.filter(x => x.visits.every(v => v.ok === false)).map(x => x.url) });
    L('totals', s.totals);
    L('byClassAndType', s.byClassAndType);
    L('match', s.match);
    L('entity', { sitesWithRules: report.entity?.installedSites, rules: report.entity?.installedRules });
    L('dnrMissed.distinct', s.dnrMissed.distinct);
    for ( const m of s.dnrMissed.top.slice(0, 80) ) { L('missed', `${m.count}x [${m.type}] ${m.filter}  -> ${Object.keys(m.requestHosts).slice(0, 3).join(', ')}`); }
    L('dnrExtra.distinct', s.dnrExtra.distinct);
    for ( const m of s.dnrExtra.top.slice(0, 60) ) { L('extra', `${m.count}x [${m.type}] rule=${m.rule} fullEngine=${m.fullEngine}${m.exceptionFilter ? ` (${m.exceptionFilter})` : ''} -> ${Object.keys(m.requestHosts).slice(0, 3).join(', ')}`); }
    for ( const x of report.sites ) { L('site', `${x.visits.map(v => v.ok ? v.status : 'ERR').join('/')} req=${x.requests} block=${x.byClass['agree-block']} missed=${x.byClass['dnr-missed']} extra=${x.byClass['dnr-extra']} unknown=${x.byClass.unknown} ${x.url}`); }
}
process.exit(report.error ? 1 : 0);
