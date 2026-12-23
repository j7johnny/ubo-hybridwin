// Visit the same public home pages with no extension, with official uBO Lite
// and with Hybrid, and count what each lets through. One visit per site per
// group, so numbers vary with whatever the sites serve at that moment: read
// them as orders of magnitude, not as a benchmark.
// Usage: node tests/realsites/compare-groups.mjs --ubol <dir> [--hybrid <dir>] [--limit N] --out <json>
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from '../lib/launch.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const out = resolve(arg('out'));
let { sites } = JSON.parse(readFileSync(`${here}/sites.json`, 'utf8'));
if ( arg('limit') ) { sites = sites.slice(0, Number(arg('limit'))); }
const groups = [
    { id: 'none', ext: undefined },
    { id: 'ubol', ext: resolve(arg('ubol')) },
    { id: 'hybrid', ext: resolve(arg('hybrid') ?? process.env.HYBRID_EXT ?? `${root}/dist/hybrid-chromium`) },
];
const median = a => { const s = a.filter(v => typeof v === 'number').sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const report = { test: 'REAL-02', startedAt: new Date().toISOString(), groups: {} };

for ( const g of groups ) {
    const profile = `${root}/.profiles/realsites-${g.id}`;
    rmSync(profile, { recursive: true, force: true });
    const { context, info } = await launch({ profile, ext: g.ext, locale: 'zh-TW' });
    report.browserInfo ??= info;
    if ( g.ext ) { await new Promise(r => setTimeout(r, 5000)); }
    const rows = [];
    for ( const url of sites ) {
        const row = { url, ok: false, started: 0, finished: 0, blockedByClient: 0, failedOther: 0 };
        const hosts = new Set();
        const page = await context.newPage();
        page.on('request', req => { if ( req.url().startsWith('http') ) { row.started += 1; } });
        page.on('requestfinished', req => {
            if ( req.url().startsWith('http') === false ) { return; }
            row.finished += 1;
            try { hosts.add(new URL(req.url()).hostname); } catch { /* ignore */ }
        });
        page.on('requestfailed', req => {
            if ( req.url().startsWith('http') === false ) { return; }
            if ( req.failure()?.errorText === 'net::ERR_BLOCKED_BY_CLIENT' ) { row.blockedByClient += 1; } else { row.failedOther += 1; }
        });
        try {
            const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
            row.status = res?.status() ?? null;
            await page.waitForTimeout(4000);
            await page.mouse.wheel(0, 2500).catch(() => {});
            await page.waitForTimeout(2000);
            const t = await page.evaluate(() => {
                const n = performance.getEntriesByType('navigation')[0];
                return n ? { dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd) } : null;
            }).catch(() => null);
            row.dclMs = t?.dcl ?? null;
            row.loadMs = t?.load || null;
            row.ok = true;
        } catch (e) {
            row.error = String(e?.message ?? e).split('\n')[0].slice(0, 120);
        }
        row.hosts = hosts.size;
        await page.close().catch(() => {});
        rows.push(row);
    }
    await context.close().catch(() => {});
    // Only sites that answered normally count; bot-blocking pages would distort the totals.
    const good = rows.filter(r => r.ok && r.status === 200);
    const sum = k => good.reduce((a, r) => a + r[k], 0);
    report.groups[g.id] = {
        sitesOk: good.length, started: sum('started'), finished: sum('finished'),
        blockedByClient: sum('blockedByClient'), hostsContacted: sum('hosts'),
        medianDclMs: median(good.map(r => r.dclMs)), medianLoadMs: median(good.map(r => r.loadMs)), rows,
    };
}
// Compare only sites that answered 200 in every group.
const okIn = id => new Set(report.groups[id].rows.filter(r => r.ok && r.status === 200).map(r => r.url));
const common = sites.filter(u => groups.every(g => okIn(g.id).has(u)));
report.common = { sites: common.length };
for ( const g of groups ) {
    const rows = report.groups[g.id].rows.filter(r => common.includes(r.url));
    const sum = k => rows.reduce((a, r) => a + r[k], 0);
    report.common[g.id] = { finished: sum('finished'), blockedByClient: sum('blockedByClient'), hostsContacted: sum('hosts'), medianDclMs: median(rows.map(r => r.dclMs)), medianLoadMs: median(rows.map(r => r.loadMs)) };
}
report.finishedAt = new Date().toISOString();
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 1));
const L = (k, v) => console.log(`SUMMARY real2.${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
L('browser', { version: report.browserInfo.version, brands: report.browserInfo.brands, source: report.browserInfo.source });
L('common', report.common);
for ( const g of groups ) { const x = report.groups[g.id]; L(`group.${g.id}`, { sitesOk: x.sitesOk, started: x.started, finished: x.finished, blockedByClient: x.blockedByClient, hostsContacted: x.hostsContacted, medianDclMs: x.medianDclMs, medianLoadMs: x.medianLoadMs }); }
for ( const u of common ) {
    const cell = id => { const r = report.groups[id].rows.find(x => x.url === u); return `${r.finished}/${r.blockedByClient}/${r.hosts}`; };
    L('site', `none=${cell('none')} ubol=${cell('ubol')} hybrid=${cell('hybrid')} (finished/blocked/hosts) ${u}`);
}
