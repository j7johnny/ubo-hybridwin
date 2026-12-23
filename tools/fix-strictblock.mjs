// Remove from uBO Lite's strict-blocking rules the hostnames whose only
// blocking filter explicitly excludes documents (`||host^$~doc`).
//
// uBlock Origin does not block navigation to such a site: the filter says so.
// Upstream's DNR conversion drops the `~doc` part (a DNR rule without resource
// types already skips main_frame), and the strict-block derivation then cannot
// tell the rule from a plain `||host^`, so uBO Lite shows "page blocked".
//
// Usage: node tools/fix-strictblock.mjs --built <package dir> --snapshot <mv3-data dir>
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const built = resolve(arg('built'));
const snap = resolve(arg('snapshot'));
const reNoDoc = /^\|\|([a-z0-9._-]+)\^\$~doc(?:ument)?$/;
const rePlain = /^\|\|([a-z0-9._-]+)\^(?:\$(?:doc|document|all|important))?$/;
const reHosts = /^(?:0\.0\.0\.0|127\.0\.0\.1)\s+([a-z0-9._-]+)\s*$/;

let removed = 0;
const details = [];
for ( const file of readdirSync(`${built}/rulesets/strictblock`).sort() ) {
    const id = file.replace(/\.json$/, '');
    const listPath = `${snap}/chromium/${id}`;
    if ( existsSync(listPath) === false ) { continue; }
    const noDoc = new Set();
    const plain = new Set();
    for ( const raw of readFileSync(listPath, 'utf8').split(/\r?\n/) ) {
        const line = raw.trim();
        let m;
        if ( (m = reNoDoc.exec(line)) ) { noDoc.add(m[1]); }
        else if ( (m = rePlain.exec(line)) || (m = reHosts.exec(line)) ) { plain.add(m[1]); }
    }
    // A host that some other filter blocks outright stays strict-blocked.
    const drop = [ ...noDoc ].filter(h => plain.has(h) === false);
    if ( drop.length === 0 ) { continue; }
    const path = `${built}/rulesets/strictblock/${file}`;
    const rules = JSON.parse(readFileSync(path, 'utf8'));
    if ( Array.isArray(rules) === false ) { throw new Error(`fix-strictblock: unexpected format in ${file}`); }
    let n = 0;
    for ( const rule of rules ) {
        const domains = rule.condition?.requestDomains;
        if ( Array.isArray(domains) === false ) { continue; }
        const kept = domains.filter(h => drop.includes(h) === false);
        n += domains.length - kept.length;
        rule.condition.requestDomains = kept;
    }
    const out = rules.filter(r => r.condition?.requestDomains === undefined || r.condition.requestDomains.length !== 0);
    writeFileSync(path, JSON.stringify(out));
    removed += n;
    details.push(`${id}: ${drop.join(', ')}`);
}
console.log(`fix-strictblock: ${removed} hostnames no longer strict-blocked (${details.join('; ') || 'none'})`);
