#!/usr/bin/env node
// Stand-in for the Windows companion, for testing the extension side on any
// OS. Speaks the same messages as native/companion/Companion.cs but does not
// touch the network: "updates" come from a directory prepared by the test.
// Usage (from a launcher script): stand-in-host.mjs <extension dir> <work dir> <origin...>
import { appendFileSync, cpSync, existsSync, readFileSync, rmSync } from 'node:fs';
import process from 'node:process';

const [ extDir, workDir ] = process.argv.slice(2);
const log = line => appendFileSync(`${workDir}/host.log`, `${line}\n`);
const version = ( ) => JSON.parse(readFileSync(`${extDir}/manifest.json`, 'utf8')).version;
const send = message => {
    const body = Buffer.from(JSON.stringify(message), 'utf8');
    const head = Buffer.alloc(4);
    head.writeUInt32LE(body.length, 0);
    process.stdout.write(Buffer.concat([ head, body ]));
};
const nextVersion = ( ) => existsSync(`${workDir}/next/manifest.json`) ? JSON.parse(readFileSync(`${workDir}/next/manifest.json`, 'utf8')).version : version();
const newer = (a, b) => a.localeCompare(b, undefined, { numeric: true }) > 0;

function handle(req) {
    log(`cmd ${req.cmd}`);
    switch ( req.cmd ) {
    case 'hello':
        return { ok: true, protocol: 1, companionVersion: 'stand-in', packageVersion: version(), extensionVersion: version(), root: workDir, tray: false, features: [ 'update', 'rollback', 'compare' ] };
    case 'setStatus':
        log(`status ${req.state} ${req.text}`);
        return { ok: true };
    case 'checkUpdate':
        return { ok: true, current: version(), latest: nextVersion(), available: newer(nextVersion(), version()), companionTooOld: false, listsDate: '2099-01-01', checkedAt: new Date().toISOString() };
    case 'applyUpdate': {
        const from = version();
        if ( newer(nextVersion(), from) === false ) { return { ok: true, applied: false, version: from, reason: 'already up to date' }; }
        rmSync(`${workDir}/previous`, { recursive: true, force: true });
        cpSync(extDir, `${workDir}/previous`, { recursive: true });
        cpSync(`${workDir}/next`, extDir, { recursive: true });
        return { ok: true, applied: true, from, version: version() };
    }
    case 'rollback': {
        if ( existsSync(`${workDir}/previous`) === false ) { return { ok: false, error: 'no backup' }; }
        const from = version();
        rmSync(extDir, { recursive: true, force: true });
        cpSync(`${workDir}/previous`, extDir, { recursive: true });
        rmSync(`${workDir}/previous`, { recursive: true, force: true });
        return { ok: true, applied: true, from, version: version() };
    }
    case 'compare':
        if ( req.target !== 'ubol' && req.target !== 'ubo-firefox' ) { return { ok: false, error: 'unknown comparison target' }; }
        log(`compare ${req.target} ${req.url}`);
        return { ok: true, dryRun: true, target: req.target, firstRun: true, args: req.url };
    default:
        return { ok: false, error: 'unknown command' };
    }
}

let buffered = Buffer.alloc(0);
process.stdin.on('data', chunk => {
    buffered = Buffer.concat([ buffered, chunk ]);
    while ( buffered.length >= 4 ) {
        const n = buffered.readUInt32LE(0);
        if ( buffered.length < 4 + n ) { break; }
        const req = JSON.parse(buffered.subarray(4, 4 + n).toString('utf8'));
        buffered = buffered.subarray(4 + n);
        let res;
        try { res = handle(req); } catch (e) { res = { ok: false, error: String(e.message) }; }
        send({ ...res, id: req.id });
    }
});
process.stdin.on('end', ( ) => { log('stopped'); process.exit(0); });
log(`started ${process.argv.slice(4).join(' ')}`);
