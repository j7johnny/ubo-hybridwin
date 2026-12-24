// Move the upstream pins in upstream.lock.json to what upstream has now.
// Usage: node tools/refresh-pins.mjs [--xpi-version <v> --xpi-sha256 <hex>]
// Reads commit ids with "git ls-remote" (no API token); changes only the lock
// file. Building and testing with the new pins is a separate step, and a
// release is only cut when the test suite passes with them.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const lockFile = new URL('../upstream.lock.json', import.meta.url);
const lock = JSON.parse(readFileSync(lockFile, 'utf8'));
const changes = [];
for ( const [ name, repo ] of Object.entries(lock.repos) ) {
    if ( repo.fetch === false ) { continue; }
    const head = execFileSync('git', [ 'ls-remote', repo.url, 'HEAD' ], { encoding: 'utf8' }).split(/\s+/)[0];
    if ( /^[0-9a-f]{40}$/.test(head) === false ) { throw new Error(`no HEAD for ${name}`); }
    if ( head === repo.commit ) { continue; }
    changes.push(`${name}: ${repo.commit.slice(0, 8)} -> ${head.slice(0, 8)}`);
    repo.commit = head;
    for ( const k of [ 'commit_date', 'dist_version', 'submodules', 'latest_tag', 'prebuilt_chromium_version' ] ) { delete repo[k]; }
    repo.verified_by = 'git ls-remote';
}
if ( arg('xpi-version') ) {
    const v = arg('xpi-version');
    const sha = arg('xpi-sha256');
    if ( /^[0-9a-f]{64}$/.test(sha ?? '') === false ) { throw new Error('--xpi-sha256 is required with --xpi-version'); }
    const ref = lock.reference_builds.uBO_firefox;
    if ( ref.version !== v ) { changes.push(`reference uBO for Firefox: ${ref.version} -> ${v}`); }
    ref.version = v;
    ref.url = `https://github.com/gorhill/uBlock/releases/download/${v}/uBlock0_${v}.firefox.signed.xpi`;
    ref.sha256 = sha;
}
lock.recorded_at = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
lock.status = 'pins moved by tools/refresh-pins.mjs';
writeFileSync(lockFile, JSON.stringify(lock, null, 2) + '\n');
console.log(changes.length ? changes.join('\n') : 'pins unchanged');
