// Static conversion coverage: what upstream's filter-list -> DNR conversion
// reported for each ruleset, read from the upstream build log.
// Usage: node tools/coverage-static.mjs --log <log.txt> --manifest <manifest.json> --out <dir>
// These are the converter's own counts. "accepted" means the converter
// produced something for the filter, not that the result behaves like uBO.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const log = readFileSync(resolve(arg('log')), 'utf8');
const manifest = JSON.parse(readFileSync(resolve(arg('manifest')), 'utf8'));
const enabledByDefault = new Set(manifest.declarative_net_request.rule_resources.filter(r => r.enabled).map(r => r.id));
const outDir = resolve(arg('out'));

const rows = [];
for ( const block of log.split(/^=+$/m) ) {
    const id = /^Listset for '([^']+)':/m.exec(block)?.[1];
    if ( id === undefined ) { continue; }
    const num = re => { const m = re.exec(block); return m ? Number(m[1]) : null; };
    const salvaged = [ ...block.matchAll(/Salvaged rule by ignoring (\d+) unsupported domain= option/g) ];
    rows.push({
        id, enabledByDefault: enabledByDefault.has(id),
        inputFilters: num(/^Input filter count: (\d+)/m),
        acceptedFilters: num(/Accepted filter count: (\d+)/),
        rejectedFilters: num(/Rejected filter count: (\d+)/),
        outputRules: num(/^Output rule count: (\d+)/m),
        unsupported: num(/^\tUnsupported: (\d+)/m),
        rulesWithDroppedDomainOptions: salvaged.length,
        droppedDomainOptions: salvaged.reduce((a, m) => a + Number(m[1]), 0),
        scriptletsNotFound: (block.match(/Can't find .+ scriptlet/g) ?? []).length,
    });
}
const sum = (list, k) => list.reduce((a, r) => a + (r[k] ?? 0), 0);
const total = list => Object.fromEntries(
    [ 'inputFilters', 'acceptedFilters', 'rejectedFilters', 'outputRules', 'unsupported', 'rulesWithDroppedDomainOptions', 'droppedDomainOptions', 'scriptletsNotFound' ]
        .map(k => [ k, sum(list, k) ]));
const summary = { rulesets: rows.length, all: total(rows), enabledByDefault: total(rows.filter(r => r.enabledByDefault)) };
mkdirSync(outDir, { recursive: true });
writeFileSync(`${outDir}/static-coverage.json`, JSON.stringify({ summary, rows }, null, 1));
const cols = Object.keys(rows[0]);
writeFileSync(`${outDir}/static-coverage.csv`, [ cols.join(',') ].concat(rows.map(r => cols.map(k => r[k]).join(','))).join('\n') + '\n');
console.log(`SUMMARY staticCoverage.all: ${JSON.stringify(summary.all)}`);
console.log(`SUMMARY staticCoverage.enabledByDefault: ${JSON.stringify(summary.enabledByDefault)}`);
