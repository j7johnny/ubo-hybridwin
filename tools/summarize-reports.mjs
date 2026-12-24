// Print a compact, greppable summary of the evidence reports to the job log.
import { existsSync, readFileSync } from 'node:fs';
const read = p => existsSync(p) ? readFileSync(p, 'utf8') : undefined;
const line = (k, v) => console.log(`SUMMARY ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);

const eng = read('reports/engine-smoke.json');
if ( eng ) {
    const e = JSON.parse(eng.slice(eng.indexOf('{')));
    line('engine', { node: e.node, filterCount: e.filterCount, compileErrors: e.compileErrors, load_ms: e.load_ms, restore_ms: e.restore_ms, failed: e.failed });
} else { line('engine', 'missing'); }

const probe = read('reports/probe.json');
if ( probe ) {
    const r = JSON.parse(probe); const x = r.results ?? {};
    line('probe.error', r.error ?? null);
    line('probe.browser', r.browser ?? null);
    line('probe.dnrConstants', x.static?.dnrConstants ?? null);
    line('probe.availableStaticRuleCount', x.static?.availableStaticRuleCount ?? null);
    line('probe.api', x.static?.api ?? null);
    const o = x.observation ?? {};
    line('probe.observation', {
        staticRuleBlocked: o.staticRuleBlocked, sessionRuleBlocked: o.sessionRuleBlocked,
        webRequestBlockingListenerHadEffect: o.webRequestBlockingListenerHadEffect,
        blockedRequestEvents: (o.blockedRequestEvents ?? []).map(e => `${e.ev}:${e.error ?? ''}:tab=${e.tabId >= 0}`),
        subframe: (o.subframeImageEvents ?? []).slice(0, 1).map(e => ({ frameId: e.frameId, parentFrameId: e.parentFrameId, frameType: e.frameType })),
        onRuleMatchedDebug: (o.onRuleMatchedDebug ?? []).map(m => `${m.rulesetId}#${m.ruleId}`),
    });
    const p = x.proxy ?? {};
    line('probe.proxy', {
        state: p.proxyState, navError: p.navError,
        seen: (p.requestsSeenByProxy ?? []).map(h => `${new URL(h.url).pathname}|tab=${h['x-ubh-tab'] === String(p.expectedTabId)}|type=${h['x-ubh-type']}`),
    });
    line('probe.engineInServiceWorker', x.engineInServiceWorker ?? null);
    line('probe.reloadReindex', x.reloadReindex ?? null);
} else { line('probe', 'missing'); }

const hyb = read('reports/hybrid-smoke.json');
if ( hyb ) {
    const h = JSON.parse(hyb);
    line('hybrid.smoke', { browser: h.browser, source: h.browserInfo?.source, loadedVia: h.browserInfo?.loadedVia, brands: h.browserInfo?.brands, checks: h.checks.length, failed: h.failed, error: h.error ?? null, failedIds: h.checks.filter(c => !c.pass).map(c => c.id) });
} else { line('hybrid.smoke', 'missing'); }

const sh = read('reports/hybrid-shadow.json');
if ( sh ) {
    const h = JSON.parse(sh);
    line('hybrid.shadow', { browser: h.browser, checks: h.checks.length, failed: h.failed, error: h.error ?? null, failedIds: h.checks.filter(c => !c.pass).map(c => `${c.id}: ${c.detail ?? ''}`) });
    line('hybrid.shadow.engineFirstLoad', h.engineFirstLoad ?? null);
    line('hybrid.shadow.engineAfterRestart', h.engineAfterRestart ?? null);
    line('hybrid.shadow.counters', h.countersAfterFixture ?? null);
    line('hybrid.shadow.match', h.match ?? null);
    line('hybrid.shadow.gapAfterFix', h.gapAfterFix ?? null);
    for ( const [ id, c ] of Object.entries(h.cases ?? {}) ) { line(`hybrid.shadow.case.${id}`, `${c.cls} shadow=${c.shadow} actual=${c.actual} filter=${c.filter ?? ''} dnr=${c.dnr ? `${c.dnr.rulesetId}#${c.dnr.ruleId}` : ''}`); }
} else { line('hybrid.shadow', 'missing'); }

const en = read('reports/hybrid-entity.json');
if ( en ) {
    const h = JSON.parse(en);
    line('hybrid.entity', { browser: h.browser, checks: h.checks.length, failed: h.failed, error: h.error ?? null, failedIds: h.checks.filter(c => !c.pass).map(c => `${c.id}: ${c.detail ?? ''}`) });
    line('hybrid.entity.measurements', h.measurements ?? null);
} else { line('hybrid.entity', 'missing'); }

const diff = read('reports/diff/diff.json');
if ( diff ) {
    const d = JSON.parse(diff);
    line('diff.groups', d.groups);
    line('diff.summary', d.summary);
    line('diff.pairwise', d.pairwise);
    for ( const r of d.rows ) { line(`diff.row.${r.id}`, `oracle=${r.oracle} A0=${r.A0} A=${r.A} B=${r.B} C=${r.C} D=${r.D}`); }
} else { line('diff', 'missing'); }

// The later tests print their own SUMMARY line when they run; this table puts
// them in one place: test id, number of checks, which failed.
{
    const { readdirSync } = await import('node:fs');
    const names = existsSync('reports') ? readdirSync('reports').filter(n => /^hybrid-.*\.json$/.test(n)).sort() : [];
    for ( const name of names ) {
        let r;
        try { r = JSON.parse(read(`reports/${name}`)); } catch { line(`table.${name}`, 'unreadable'); continue; }
        if ( Array.isArray(r.checks) === false ) { continue; }
        const failed = r.checks.filter(c => c.pass !== true).map(c => c.id);
        line(`table.${r.test ?? name}${name.includes('headed') ? '.headed' : ''}`, `${r.checks.length - failed.length}/${r.checks.length}${failed.length ? ` failed: ${failed.join(' ')}` : ''}${r.error ? ` error: ${String(r.error).slice(0, 200)}` : ''}`);
    }
    const mem = read('reports/hybrid-memory.json');
    if ( mem ) {
        const m = JSON.parse(mem);
        const brief = s => s === undefined ? null : { heapMB: s.heap?.usedMB, buffersMB: s.heap?.backingStorageMB, privateMB: s.processes?.map(p => p.privateMB) };
        line('table.HYB-MEM-01 (measurement)', { platform: m.platform, officialUboLite: brief(m.scenarios?.officialUboLite?.afterBrowsing), hybrid: brief(m.scenarios?.hybrid?.afterBrowsing), loggerOpen: brief(m.scenarios?.hybrid?.loggerOpen), afterLoggerClosed: brief(m.scenarios?.hybrid?.afterLoggerClosed) });
    }
}
