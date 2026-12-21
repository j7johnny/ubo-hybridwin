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
    const m = /^group-([A-D])\.json$/.exec(f);
    if ( m ) { groups[m[1]] = load(f); }
}
const order = [ 'A', 'B', 'C', 'D' ];
// Observed outcome per group: blocked / allowed / unknown.
// A request only counts as blocked if the unfiltered baseline (D) received it.
const outcome = (g, id) => {
    const base = groups.D?.cases[id]?.reachedServer;
    const r = groups[g]?.cases[id]?.reachedServer;
    if ( groups[g] === undefined ) { return 'not-run'; }
    if ( base !== true || r === undefined ) { return 'unknown'; }
    if ( groups[g].extension && groups[g].ready !== true ) { return 'unknown'; }
    return r ? 'allowed' : 'blocked';
};
const rows = spec.cases.map(c => {
    const expected = oracle.cases[c.id].decision === 'block' ? 'blocked' : 'allowed';
    const row = { id: c.id, type: c.type, url: c.url, oracle: oracle.cases[c.id].decision, oracleFilter: oracle.cases[c.id].filter ?? '' };
    for ( const g of order ) {
        const o = outcome(g, c.id);
        row[g] = o;
        if ( g === 'D' ) { continue; }
        row[`${g}_vs_oracle`] =
            o === 'not-run' ? 'not-run' :
            o === 'unknown' ? 'unknown' :
            o === expected ? 'consistent' :
            expected === 'blocked' ? 'missed-block' : 'false-block';
    }
    return row;
});
const summary = {};
for ( const g of [ 'A', 'B', 'C' ] ) {
    const s = { consistent: 0, 'missed-block': 0, 'false-block': 0, unknown: 0, 'not-run': 0 };
    for ( const r of rows ) { s[r[`${g}_vs_oracle`]] += 1; }
    summary[g] = s;
}
const meta = Object.fromEntries(Object.entries(groups).map(([ k, v ]) => [ k, { browser: v.browser, extension: v.extension, ready: v.ready } ]));
writeFileSync(`${dir}/diff.json`, JSON.stringify({ caseCount: rows.length, groups: meta, oracleLists: oracle.lists, summary, rows }, null, 1));
const cols = Object.keys(rows[0]);
const csv = [ cols.join(',') ].concat(rows.map(r => cols.map(k => `"${String(r[k]).replace(/"/g, '""')}"`).join(','))).join('\n');
writeFileSync(`${dir}/diff.csv`, csv + '\n');
console.log(JSON.stringify({ groups: meta, summary }, null, 1));
for ( const r of rows ) { console.log([ r.id, r.oracle, `A=${r.A}`, `B=${r.B}`, `C=${r.C}`, `D=${r.D}`, r.oracleFilter ].join('\t')); }
