#!/usr/bin/env node
/*
    uBO Hybrid — native messaging host (prototype).
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    Speaks Chrome's native messaging protocol on stdin/stdout: each message is
    a 32-bit little-endian length followed by that many bytes of UTF-8 JSON.
    Chrome starts this process itself and passes the calling extension's origin
    as an argument; no port is opened and nothing listens on the network.

    Prototype scope: answer `ping` and `info`. Nothing is written to disk.
*/
import process from 'node:process';

const MAX_INCOMING = 1024 * 1024;   // Chrome allows up to 4 GB towards the host; we do not.
const ALLOWED = new Set((process.env.UBH_ALLOWED_ORIGINS ?? '').split(',').filter(Boolean));
const origin = process.argv.find(a => a.startsWith('chrome-extension://')) ?? null;

function send(message) {
    const body = Buffer.from(JSON.stringify(message), 'utf8');
    const head = Buffer.alloc(4);
    head.writeUInt32LE(body.length, 0);
    process.stdout.write(Buffer.concat([ head, body ]));
}

function handle(message) {
    if ( message === null || typeof message !== 'object' || typeof message.what !== 'string' ) {
        return { ok: false, error: 'malformed message' };
    }
    switch ( message.what ) {
    case 'ping':
        return { ok: true, what: 'pong', echo: typeof message.echo === 'string' ? message.echo.slice(0, 256) : null };
    case 'info':
        return { ok: true, what: 'info', host: 'ubo-hybrid-host', protocol: 1, node: process.version, platform: process.platform, arch: process.arch, origin };
    default:
        return { ok: false, error: `unknown request: ${message.what.slice(0, 40)}` };
    }
}

// Chrome's manifest allow-list is the real gate; this is defence in depth for
// the case where the host is started by something else.
if ( ALLOWED.size !== 0 && ALLOWED.has(origin) === false ) {
    send({ ok: false, error: 'origin not allowed' });
    process.exit(1);
}

let buffered = Buffer.alloc(0);
process.stdin.on('data', chunk => {
    buffered = Buffer.concat([ buffered, chunk ]);
    for (;;) {
        if ( buffered.length < 4 ) { return; }
        const length = buffered.readUInt32LE(0);
        if ( length > MAX_INCOMING ) { send({ ok: false, error: 'message too large' }); process.exit(1); }
        if ( buffered.length < 4 + length ) { return; }
        const raw = buffered.subarray(4, 4 + length);
        buffered = buffered.subarray(4 + length);
        let message;
        try { message = JSON.parse(raw.toString('utf8')); } catch { message = null; }
        send(handle(message));
    }
});
process.stdin.on('end', () => process.exit(0));
