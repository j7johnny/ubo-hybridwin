// Study (D47): fs.cpSync in terms of the plain file functions. On Windows,
// Node 22.24's own cpSync does not work for a path with non-ASCII characters
// (it ends the process or copies nothing; run 51763232999). Loaded with
// --import by tools/local-rebuild.mjs, for its own steps and upstream's.
import fs from 'node:fs';
import { dirname } from 'node:path';
import { syncBuiltinESMExports } from 'node:module';

const copyTree = (from, to) => {
    if ( fs.statSync(from).isDirectory() ) {
        fs.mkdirSync(to, { recursive: true });
        for ( const name of fs.readdirSync(from) ) { copyTree(`${from}/${name}`, `${to}/${name}`); }
        return;
    }
    fs.mkdirSync(dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
};
fs.cpSync = (from, to) => copyTree(String(from), String(to));
syncBuiltinESMExports();
