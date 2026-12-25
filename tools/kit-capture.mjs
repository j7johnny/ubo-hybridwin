// Study (local rebuild, D47): while upstream's own build runs, keep a copy of
// what its script staged for the ruleset builder, at the moment the builder
// starts. Upstream's script is not modified: this is loaded through
// NODE_OPTIONS next to fetch-shim.mjs, and only acts in the builder's process.
//   UBH_KIT_DIR=<dir>   where to keep the copy (unset: this file does nothing)
import { cpSync, mkdirSync } from 'node:fs';
import { basename, resolve } from 'node:path';

const kit = process.env.UBH_KIT_DIR;
if ( kit && basename(process.argv[1] ?? '') === 'make-rulesets.js' ) {
    const out = process.argv.slice(2).find(a => a.startsWith('output='))?.slice('output='.length);
    if ( out === undefined ) { throw new Error('kit-capture: the ruleset builder was started without output='); }
    mkdirSync(kit, { recursive: true });
    cpSync(process.cwd(), `${kit}/build`, { recursive: true });
    cpSync(resolve(out), `${kit}/ext-static`, { recursive: true });
}
