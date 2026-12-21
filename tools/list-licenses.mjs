// Build a per-ruleset license inventory from upstream rulesets.json and the
// list snapshot (the build cache produced by upstream's make-rulesets.js).
// Usage: node tools/list-licenses.mjs --rulesets <rulesets.json> --snapshot <mv3-data dir> --out <dir>
// License text is taken only from what each list declares in its own header;
// "undeclared" means the header carried no license line — not that none applies.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const rulesets = JSON.parse(readFileSync(resolve(arg('rulesets')), 'utf8'));
const snap = resolve(arg('snapshot'));
const outDir = resolve(arg('out'));
const reLicense = /^[!#]\s*(?:licen[sc]e|spdx-license-identifier)\s*:\s*(.+)$/i;

const rows = rulesets.map(r => {
    const file = `${snap}/chromium/${r.id}`;
    const declared = new Set();
    let inSnapshot = false;
    if ( existsSync(file) ) {
        inSnapshot = true;
        for ( const line of readFileSync(file, 'utf8').split(/\r?\n/) ) {
            if ( line.length > 400 ) { continue; }
            const m = reLicense.exec(line.trim());
            if ( m ) { declared.add(m[1].trim()); }
        }
    }
    return {
        id: r.id, name: r.name, group: r.group ?? '', enabledByDefault: r.enabled === true,
        homeURL: r.homeURL ?? '', urls: (r.urls ?? []).join(' '),
        inSnapshot, declaredLicenses: [ ...declared ].join(' | ') || 'undeclared',
    };
});
mkdirSync(outDir, { recursive: true });
writeFileSync(`${outDir}/list-licenses.json`, JSON.stringify(rows, null, 1));
const cols = Object.keys(rows[0]);
writeFileSync(`${outDir}/list-licenses.csv`, [ cols.join(',') ].concat(rows.map(r => cols.map(k => `"${String(r[k]).replace(/"/g, '""')}"`).join(','))).join('\n') + '\n');
const undeclared = rows.filter(r => r.declaredLicenses === 'undeclared');
console.log(`SUMMARY licenses: ${JSON.stringify({ rulesets: rows.length, inSnapshot: rows.filter(r => r.inSnapshot).length, declared: rows.length - undeclared.length, undeclared: undeclared.length })}`);
console.log(`SUMMARY licenses.undeclared: ${undeclared.map(r => r.id).join(' ')}`);
for ( const r of rows.filter(r => r.enabledByDefault) ) { console.log(`SUMMARY licenses.default.${r.id}: ${r.declaredLicenses}`); }
