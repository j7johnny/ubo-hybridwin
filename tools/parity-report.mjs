// Render parity/status.json as CSV (parity/status.csv) and print a summary.
import { readFileSync, writeFileSync } from 'node:fs';
const data = JSON.parse(readFileSync('parity/status.json', 'utf8'));
const cols = [ 'id', 'name', 'priority', 'status', 'tests', 'evidence', 'remaining' ];
const cell = v => `"${(Array.isArray(v) ? v.join('; ') : String(v ?? '')).replace(/"/g, '""')}"`;
writeFileSync('parity/status.csv', [ cols.join(',') ].concat(data.features.map(f => cols.map(c => cell(f[c])).join(','))).join('\n') + '\n');
const count = {};
for ( const f of data.features ) { count[f.status] = (count[f.status] ?? 0) + 1; }
console.log(`parity: ${data.features.length} features as of ${data.asOf}: ${JSON.stringify(count)}`);
