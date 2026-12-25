// Merge oracle + group results into a per-case differential report (JSON + CSV).
// Usage: node tests/diff/compare.mjs --dir <reports dir with oracle.json and group-*.json>
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const dir = resolve(arg('dir'));
const spec = JSON.parse(readFileSync(`${here}/cases.json`, 'utf8'));
const load = f => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'));
const oracle = load('oracle.json');
const groups = {};
for ( const f of readdirSync(dir) ) {
    const m = /^group-(A0|[A-D])\.json$/.exec(f);
    if ( m ) { groups[m[1]] = load(f); }
}
const order = [ 'A0', 'A', 'B', 'C', 'D' ];
// Observed outcome per group: blocked / allowed / unknown.
// A request only counts as blocked if the unfiltered baseline of the SAME
// browser received it: A0 (Firefox, no extension) for A, D (Chromium) for B/C.
const baselineOf = { A: 'A0', B: 'D', C: 'D', D: 'D', A0: 'A0' };
const caseOf = Object.fromEntries(spec.cases.map(c => [ c.id, c ]));
const outcome = (g, id) => {
    if ( groups[g] === undefined ) { return 'not-run'; }
    if ( groups[g].error ) { return 'unknown'; }
    if ( groups[g].extension && groups[g].ready !== true ) { return 'unknown'; }
    const base = groups[baselineOf[g]]?.cases[id];
    const r = groups[g].cases[id];
    const c = caseOf[id];
    if ( c.kind === 'cosmetic' ) {
        // Only meaningful if the element exists and is visible without any extension.
        if ( base?.hidden !== false || typeof r?.hidden !== 'boolean' ) { return 'unknown'; }
        return r.hidden ? 'hidden' : 'visible';
    }
    if ( c.kind === 'eval' ) {
        // Only meaningful if the unfiltered browser shows the value the case was built to show.
        if ( base?.value !== c.expectBaseline || typeof r?.value !== 'string' ) { return 'unknown'; }
        return `value=${r.value}`;
    }
    if ( c.kind === 'popup' || c.kind === 'popunder' ) {
        // Only meaningful if the tab stays open in the same browser without any extension.
        const key = c.kind === 'popup' ? 'popupOpen' : 'underOpen';
        if ( base?.[key] !== true || typeof r?.[key] !== 'boolean' ) { return 'unknown'; }
        return r[key] ? 'open' : 'closed';
    }
    if ( c.kind === 'network-url' ) {
        if ( base?.receivedSearch !== new URL(c.url).search || r?.receivedSearch === undefined ) { return 'unknown'; }
        return r.receivedSearch === null ? 'not-received' : `query=${r.receivedSearch}`;
    }
    if ( base?.reachedServer !== true || r?.reachedServer === undefined ) { return 'unknown'; }
    return r.reachedServer ? 'allowed' : 'blocked';
};
const rows = spec.cases.map(c => {
    const hasOracle = c.kind === 'network';
    const expected = oracle.cases[c.id].decision === 'block' ? 'blocked' : 'allowed';
    const row = { id: c.id, kind: c.kind, type: c.type ?? '', target: c.url ?? c.selector ?? c.expr, oracle: oracle.cases[c.id].decision, oracleFilter: oracle.cases[c.id].filter ?? '' };
    for ( const g of order ) {
        const o = outcome(g, c.id);
        row[g] = o;
        if ( g === 'D' || g === 'A0' ) { continue; }
        row[`${g}_vs_oracle`] =
            hasOracle === false ? 'no-oracle' :
            o === 'not-run' ? 'not-run' :
            o === 'unknown' ? 'unknown' :
            o === expected ? 'consistent' :
            expected === 'blocked' ? 'missed-block' : 'false-block';
    }
    return row;
});
const summary = {};
for ( const g of [ 'A', 'B', 'C' ] ) {
    const s = { consistent: 0, 'missed-block': 0, 'false-block': 0, unknown: 0, 'not-run': 0, 'no-oracle': 0 };
    for ( const r of rows ) { s[r[`${g}_vs_oracle`]] += 1; }
    summary[g] = s;
}
// Direct pairwise agreement of observed outcomes (the oracle is only a cross-check).
const pair = (x, y, kind) => {
    const s = { same: 0, different: 0, undetermined: 0 };
    for ( const r of rows.filter(r => r.kind === kind) ) {
        const a = r[x], b = r[y];
        if ( [ a, b ].some(v => v === 'unknown' || v === 'not-run') ) { s.undetermined += 1; }
        else if ( a === b ) { s.same += 1; } else { s.different += 1; }
    }
    return s;
};
const pairwise = {};
for ( const kind of [ ...new Set(spec.cases.map(c => c.kind)) ] ) {
    pairwise[kind] = { 'A~B': pair('A', 'B', kind), 'A~C': pair('A', 'C', kind), 'B~C': pair('B', 'C', kind) };
}
const meta = Object.fromEntries(Object.entries(groups).map(([ k, v ]) => [ k, { browserName: v.browserName, browser: v.browser, extension: v.extension, ready: v.ready, error: v.error } ]));
writeFileSync(`${dir}/diff.json`, JSON.stringify({ caseCount: rows.length, groups: meta, oracleLists: oracle.lists, summary, pairwise, rows }, null, 1));
const cols = Object.keys(rows[0]);
const csv = [ cols.join(',') ].concat(rows.map(r => cols.map(k => `"${String(r[k]).replace(/"/g, '""')}"`).join(','))).join('\n');
writeFileSync(`${dir}/diff.csv`, csv + '\n');
console.log(JSON.stringify({ groups: meta, summary, pairwise }, null, 1));
for ( const r of rows ) { console.log([ r.id, r.oracle, `A0=${r.A0}`, `A=${r.A}`, `B=${r.B}`, `C=${r.C}`, `D=${r.D}`, r.oracleFilter ].join('\t')); }
