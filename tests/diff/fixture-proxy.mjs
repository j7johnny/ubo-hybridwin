// Local forward proxy that answers every request itself and records it.
// Plain HTTP requests are answered directly; CONNECT tunnels are terminated
// locally with the self-signed test certificate.
import http from 'node:http';
import https from 'node:https';

// `extra.pages` (url -> html) adds documents that are not part of the case list;
// `extra.hosts` names further hostnames the proxy answers for; `extra.texts`
// (url -> text) serves plain-text files such as filter lists; `extra.scripts`
// (url -> text) serves script files.
export async function startFixture(spec, tlsMaterial, extra = {}) {
    const hits = [];
    let pageDelayMs = 0;
    // One HTML document per distinct page URL, holding the cases assigned to it.
    const pages = new Map();
    for ( const c of spec.cases ) {
        // A navigation case is its own (otherwise empty) page.
        const pageURL = c.kind === 'navigation' ? c.url : (c.page ?? spec.page);
        const tag =
            c.kind === 'cosmetic' || c.kind === 'eval' ? (c.html ?? '') :
            c.kind === 'navigation' ? '' :
            c.kind === 'popup' ? `<button id="${c.id}" onclick="window.open('${c.url}')">${c.id}</button>` :
            c.kind === 'popunder' ? `<button id="${c.id}" onclick="window.open(location.href + '?second'); setTimeout(function(){ location.href = '${c.url}'; }, 300)">${c.id}</button>` :
            c.type === 'script' ? `<script src="${c.url}"></script>` :
            c.type === 'image' ? `<img src="${c.url}">` :
            c.type === 'sub_frame' ? `<iframe src="${c.url}"></iframe>` : '';
        pages.set(pageURL, `${pages.get(pageURL) ?? '<!doctype html><title>fixture</title>'}\n${tag}`);
    }
    for ( const [ url, html ] of Object.entries(extra.pages ?? {}) ) { pages.set(url, html); }
    const gif = Buffer.from('R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==', 'base64');
    const handler = scheme => (req, res) => {
        const url = /^https?:\/\//.test(req.url) ? req.url : `${scheme}://${req.headers.host}${req.url}`;
        hits.push(url);
        res.setHeader('cache-control', 'no-store');
        if ( pages.has(url) ) {
            res.setHeader('content-type', 'text/html');
            // Optional artificial latency for the document itself (see setPageDelay).
            if ( pageDelayMs > 0 ) { return setTimeout(( ) => res.end(pages.get(url)), pageDelayMs); }
            return res.end(pages.get(url));
        }
        if ( extra.texts?.[url] !== undefined ) { res.setHeader('content-type', 'text/plain; charset=utf-8'); return res.end(extra.texts[url]); }
        const path = new URL(url).pathname;
        // /no-content: answers 204, so a navigation to it leaves the document in place.
        if ( path === '/no-content' ) { res.statusCode = 204; return res.end(); }
        // /cached/…: an image the browser may keep (everything else is "no-store").
        if ( path.startsWith('/cached/') ) { res.setHeader('cache-control', 'public, max-age=3600, immutable'); res.setHeader('content-type', 'image/gif'); return res.end(gif); }
        // extra.scripts (url -> text): script files with given content, e.g. a service worker.
        if ( extra.scripts?.[url] !== undefined ) { res.setHeader('content-type', 'text/javascript'); return res.end(extra.scripts[url]); }
        // /sized/<bytes>.png: a valid image whose response declares exactly that Content-Length.
        const sized = /^\/sized\/(\d+)\.(png|gif|mp4)$/.exec(path);
        if ( sized ) {
            const n = Math.max(Number(sized[1]), gif.length);
            res.setHeader('content-type', sized[2] === 'mp4' ? 'video/mp4' : 'image/gif');
            res.setHeader('content-length', String(n));
            return res.end(Buffer.concat([ gif, Buffer.alloc(n - gif.length) ]));
        }
        if ( path.endsWith('.woff2') ) { res.setHeader('content-type', 'font/woff2'); res.setHeader('access-control-allow-origin', '*'); return res.end(Buffer.alloc(64)); }
        if ( path.endsWith('.js') ) { res.setHeader('content-type', 'text/javascript'); return res.end('/* fixture */'); }
        if ( /\.(png|gif)$/.test(path) || path === '/tr' ) { res.setHeader('content-type', 'image/gif'); return res.end(gif); }
        res.setHeader('content-type', 'text/html'); res.end('<!doctype html>');
    };
    const server = http.createServer(handler('http'));
    const tlsServer = tlsMaterial
        ? https.createServer({ key: tlsMaterial.key, cert: tlsMaterial.cert }, handler('https'))
        : null;
    const refused = [];
    const sockets = new Set();
    server.on('connection', socket => { sockets.add(socket); socket.on('close', ( ) => sockets.delete(socket)); });
    server.on('clientError', (err, socket) => { socket.destroy(); });
    tlsServer?.on('clientError', (err, socket) => { socket.destroy(); });
    server.on('connect', (req, socket) => {
        // Browsers reset tunnels freely (blocked requests, shutdown); never crash on that.
        socket.on('error', ( ) => {});
        const host = req.url.replace(/:443$/, '');
        if ( tlsServer === null || (tlsMaterial.hosts.includes(host) === false && (extra.hosts ?? []).includes(host) === false) ) {
            // Anything not in the fixture (browser background traffic) is refused.
            refused.push(req.url);
            return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
        }
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        tlsServer.emit('connection', socket);
    });
    tlsServer?.on('tlsClientError', ( ) => {});
    const port = await new Promise(r => server.listen(0, '127.0.0.1', () => r(server.address().port)));
    return {
        port,
        pageURLs: [ ...pages.keys() ],
        // Delay page documents by this many ms, to emulate network latency.
        setPageDelay(ms) { pageDelayMs = ms; },
        take() { return hits.splice(0); },
        refused() { return [ ...new Set(refused) ]; },
        // Tunnels handed to the TLS server are not known to closeAllConnections();
        // destroy every socket that is still open so that close() always settles.
        close() {
            server.closeAllConnections?.();
            for ( const socket of sockets ) { socket.destroy(); }
            return new Promise(r => { const t = setTimeout(r, 3000); server.close(( ) => { clearTimeout(t); r(); }); });
        },
    };
}
