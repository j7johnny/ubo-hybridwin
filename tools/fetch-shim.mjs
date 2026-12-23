// Replace globalThis.fetch for the upstream list build so that every filter
// list comes from (or goes into) the project's raw list snapshot.
// Loaded with: NODE_OPTIONS="--import=<abs path>/tools/fetch-shim.mjs"
//
//   UBH_FETCH_MODE=record   real network; every response body is saved
//   UBH_FETCH_MODE=replay   no network; bodies are served from the snapshot,
//                           a URL that is not in it is an error
//   (unset)                 the shim does nothing
//   UBH_RAW_DIR=<dir>       snapshot directory: index.json + files/<sha256 of URL>
//
// The snapshot holds the lists exactly as their servers sent them.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const mode = process.env.UBH_FETCH_MODE;
const dir = process.env.UBH_RAW_DIR;
if ( (mode === 'record' || mode === 'replay') && dir ) {
    const indexPath = `${dir}/index.json`;
    const realFetch = globalThis.fetch;
    const load = ( ) => existsSync(indexPath) ? JSON.parse(readFileSync(indexPath, 'utf8')) : { schema: 2, format: 'raw', entries: {} };
    const save = index => {
        const sorted = Object.fromEntries(Object.keys(index.entries).sort().map(k => [ k, index.entries[k] ]));
        writeFileSync(indexPath, JSON.stringify({ ...index, entries: sorted }, null, 1) + '\n');
    };
    const key = url => createHash('sha256').update(url).digest('hex');
    const respond = (entry, body) => new Response(entry.status === 200 ? body : null, {
        status: entry.status, headers: { 'content-type': entry.contentType ?? 'text/plain; charset=utf-8' },
    });
    mkdirSync(`${dir}/files`, { recursive: true });

    globalThis.fetch = async (input, init) => {
        const url = typeof input === 'string' ? input : input.url ?? String(input);
        if ( /^https?:\/\//.test(url) === false ) { return realFetch(input, init); }
        const index = load();
        if ( mode === 'replay' ) {
            const entry = index.entries[url];
            if ( entry === undefined ) {
                console.error(`[fetch-shim] NOT IN SNAPSHOT: ${url}`);
                throw new TypeError(`not in list snapshot: ${url}`);
            }
            return respond(entry, entry.status === 200 ? readFileSync(`${dir}/files/${entry.file}`) : null);
        }
        // record
        let res;
        for ( let attempt = 1; ; attempt++ ) {
            try {
                res = await realFetch(input, init);
                if ( res.status < 500 || attempt === 4 ) { break; }
            } catch (e) {
                if ( attempt === 4 ) { throw e; }
            }
            await new Promise(r => setTimeout(r, attempt * 1500));
        }
        const entry = { status: res.status, contentType: res.headers.get('content-type') ?? undefined };
        let body = null;
        if ( res.status === 200 ) {
            body = Buffer.from(await res.arrayBuffer());
            entry.file = key(url);
            entry.bytes = body.length;
            entry.sha256 = createHash('sha256').update(body).digest('hex');
            writeFileSync(`${dir}/files/${entry.file}`, body);
        }
        const again = load();      // other requests finished meanwhile
        again.entries[url] = entry;
        save(again);
        return respond(entry, body);
    };
}
