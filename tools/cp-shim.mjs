// Study (D47): fs.cpSync in terms of the plain file functions. On Windows,
// Node 22.24's own cpSync does not work for a path with non-ASCII characters
// (it ends the process or copies nothing; run 51763232999). Loaded with
// --import by tools/local-rebuild.mjs, for its own steps and upstream's.
import fs from 'node:fs';
import { dirname, join } from 'node:path';
import { syncBuiltinESMExports } from 'node:module';

// Of cpSync's options, the ones the build uses: `recursive` and `filter`.
const copyTree = (from, to, filter) => {
    if ( filter !== undefined && filter(from, to) !== true ) { return; }
    if ( fs.statSync(from).isDirectory() ) {
        fs.mkdirSync(to, { recursive: true });
        for ( const name of fs.readdirSync(from) ) { copyTree(join(from, name), join(to, name), filter); }
        return;
    }
    fs.mkdirSync(dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
};
fs.cpSync = (from, to, options = {}) => {
    for ( const name of Object.keys(options) ) {
        if ( name !== 'recursive' && name !== 'filter' ) { throw new Error(`cp-shim: cpSync option not provided for: ${name}`); }
    }
    copyTree(String(from), String(to), options.filter);
};
syncBuiltinESMExports();
