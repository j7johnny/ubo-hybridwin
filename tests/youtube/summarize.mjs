// Put the YouTube runs of all groups side by side.
// Usage: node tests/youtube/summarize.mjs --dir reports/youtube --out reports/youtube/summary.json
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const dir = resolve(arg('dir'));
const order = [ 'none', 'ubol', 'hybrid', 'hybrid-live', 'ff-none', 'ff-ubo' ];
const runs = {};
for ( const f of readdirSync(dir) ) {
    if ( /^run-.*\.json$/.test(f) === false ) { continue; }
    const r = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'));
    runs[r.group] = r;
}
const groups = order.filter(g => runs[g]);
const summary = { groups: {}, perTarget: {} };

for ( const g of groups ) {
    const r = runs[g];
    const watch = r.visits.filter(v => v.kind !== 'browse' && v.error === undefined);
    const browse = r.visits.filter(v => v.kind === 'browse' && v.error === undefined);
    const served = v => (Number(v.first?.playerResponse?.adPlacements) || 0) + (Number(v.first?.playerResponse?.adSlots) || 0) + (Number(v.first?.playerResponse?.playerAds) || 0);
    const adSeen = v => v.samples.some(s => s.ad || s.overlay > 0);
    const contentTime = v => Math.max(0, ...v.samples.filter(s => s.ad === false).map(s => s.time ?? 0), v.last?.video?.currentTime ?? 0);
    const sum = (list, f) => list.reduce((a, v) => a + (f(v) || 0), 0);
    summary.groups[g] = {
        browser: r.browser?.version ?? null,
        extension: r.extension ?? null,
        fatal: r.error ?? null,
        visitErrors: r.visits.filter(v => v.error).length,
        watch: {
            visits: watch.length,
            statusOk: watch.filter(v => v.first?.playerResponse?.status === 'OK').length,
            statusOther: [ ...new Set(watch.map(v => v.first?.playerResponse?.status).filter(s => s && s !== 'OK')) ],
            adDataStillInPage: watch.filter(v => served(v) > 0).length,
            adSeenDuringPlayback: watch.filter(adSeen).length,
            adSamples: sum(watch, v => v.samples.filter(s => s.ad || s.overlay > 0).length),
            contentPlayed5s: watch.filter(v => contentTime(v) >= 5).length,
            contentPlayed20s: watch.filter(v => contentTime(v) >= 20).length,
            enforcementMessage: watch.filter(v => (v.last?.elements.enforcement ?? 0) > 0).length,
            playerError: watch.filter(v => (v.last?.elements.playerError ?? 0) > 0).length,
            errorTexts: [ ...new Set(watch.map(v => v.last?.errorText).filter(Boolean)) ].slice(0, 3),
            adHostResources: sum(watch, v => v.last?.resources.adHosts),
            pageadResources: sum(watch, v => v.last?.resources.pagead),
        },
        browse: {
            visits: browse.length,
            adSlots: sum(browse, v => v.last?.elements.adSlot),
            inFeedAds: sum(browse, v => v.last?.elements.inFeedAd),
            mastheadAds: sum(browse, v => v.last?.elements.mastheadAd),
            videoItems: sum(browse, v => v.last?.elements.videoItems),
            adHostResources: sum(browse, v => v.last?.resources.adHosts),
        },
        network: r.visits.some(v => v.network) ? {
            requests: sum(r.visits, v => v.network?.requests),
            blockedByClient: sum(r.visits, v => v.network?.blockedByClient),
            adRequests: sum(r.visits, v => v.network?.adRequests),
            adBlocked: sum(r.visits, v => v.network?.adBlocked),
            adFinished: sum(r.visits, v => v.network?.adFinished),
        } : null,
        adFinishedBy: Object.entries(r.visits.reduce((acc, v) => { for ( const [ k, n ] of Object.entries(v.network?.adFinishedBy ?? {}) ) { acc[k] = (acc[k] ?? 0) + n; } return acc; }, {})).sort((x, y) => y[1] - x[1]).slice(0, 8),
        lists: r.lists ?? null,
        diagnostics: r.diagnostics ? { totals: r.diagnostics.totals, dnrMissed: r.diagnostics.dnrMissed, dnrExtra: r.diagnostics.dnrExtra, dynamicRules: r.diagnostics.dynamicRules ?? [] } : null,
    };
    for ( const v of r.visits ) {
        const row = summary.perTarget[`${v.id}#${v.round}`] ??= {};
        row[g] = v.error ? `error: ${v.error.slice(0, 60)}` : v.kind === 'browse'
            ? `items=${v.last?.elements.videoItems} adSlot=${v.last?.elements.adSlot} inFeed=${v.last?.elements.inFeedAd} masthead=${v.last?.elements.mastheadAd} adRes=${v.last?.resources.adHosts}`
            : `status=${v.first?.playerResponse?.status ?? '-'} adData=${served(v)} adSeen=${adSeen(v) ? 'yes' : 'no'}(${v.samples.filter(s => s.ad || s.overlay > 0).length}/${v.samples.length}) content=${contentTime(v)}s err=${v.last?.elements.playerError ?? '-'} enforce=${v.last?.elements.enforcement ?? '-'}`;
    }
}
writeFileSync(resolve(arg('out')), JSON.stringify(summary, null, 1));
for ( const g of groups ) {
    const s = summary.groups[g];
    console.log(`SUMMARY yt.${g}.watch: ${JSON.stringify(s.watch)}`);
    console.log(`SUMMARY yt.${g}.browse: ${JSON.stringify(s.browse)}`);
    if ( s.network ) { console.log(`SUMMARY yt.${g}.network: ${JSON.stringify(s.network)}`); console.log(`SUMMARY yt.${g}.adFinishedBy: ${JSON.stringify(s.adFinishedBy)}`); }
    if ( s.lists ) { console.log(`SUMMARY yt.${g}.lists: ${JSON.stringify(s.lists).slice(0, 900)}`); }
    if ( s.diagnostics?.dynamicRules?.length ) { console.log(`SUMMARY yt.${g}.rulesBehindExtra: ${JSON.stringify(s.diagnostics.dynamicRules).slice(0, 900)}`); }
    if ( s.diagnostics ) { console.log(`SUMMARY yt.${g}.diagnostics: ${JSON.stringify({ totals: s.diagnostics.totals, missed: s.diagnostics.dnrMissed.top.slice(0, 8), extra: s.diagnostics.dnrExtra.top.slice(0, 8) }).slice(0, 1500)}`); }
}
// Per visit: only where the no-extension group was actually given the page.
const refusedEverywhere = id => groups.every(g => /status=(LOGIN_REQUIRED|UNPLAYABLE|ERROR)/.test(summary.perTarget[id][g] ?? 'status=LOGIN_REQUIRED'));
const refused = Object.keys(summary.perTarget).filter(refusedEverywhere);
console.log(`SUMMARY yt.refusedForEveryGroup: ${refused.length} visits (${[ ...new Set(refused.map(id => id.split('#')[0])) ].join(' ')})`);
for ( const [ id, row ] of Object.entries(summary.perTarget) ) {
    if ( refused.includes(id) ) { continue; }
    for ( const g of groups ) {
        if ( row[g] === undefined ) { continue; }
        const v = runs[g].visits.find(x => `${x.id}#${x.round}` === id);
        const line = v && v.kind !== 'browse' && v.samples ? ` | ${v.samples.map(s => `${s.t}s:${s.ad || s.overlay > 0 ? 'AD' : s.paused ? 'paused' : 'play'}@${s.time ?? '-'}/r${s.ready ?? '-'}`).join(' ')}` : '';
        console.log(`SUMMARY yt.target.${id}.${g}: ${row[g]}${line}`.slice(0, 600));
    }
}
