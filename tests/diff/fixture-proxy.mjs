// Local forward proxy that answers every request itself and records it.
// Plain HTTP requests are answered directly; CONNECT tunnels are terminated
// locally with the self-signed test certificate.
import http from 'node:http';
import https from 'node:https';

export async function startFixture(spec, tlsMaterial) {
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
            c.type === 'script' ? `<script src="${c.url}"></script>` :
            c.type === 'image' ? `<img src="${c.url}">` :
            c.type === 'sub_frame' ? `<iframe src="${c.url}"></iframe>` : '';
        pages.set(pageURL, `${pages.get(pageURL) ?? '<!doctype html><title>fixture</title>'}\n${tag}`);
    }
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
        const path = new URL(url).pathname;
        if ( path.endsWith('.js') ) { res.setHeader('content-type', 'text/javascript'); return res.end('/* fixture */'); }
        if ( /\.(png|gif)$/.test(path) || path === '/tr' ) { res.setHeader('content-type', 'image/gif'); return res.end(gif); }
        res.setHeader('content-type', 'text/html'); res.end('<!doctype html>');
    };
    const server = http.createServer(handler('http'));
    const tlsServer = tlsMaterial
        ? https.createServer({ key: tlsMaterial.key, cert: tlsMaterial.cert }, handler('https'))
        : null;
    const refused = [];
    server.on('clientError', (err, socket) => { socket.destroy(); });
    tlsServer?.on('clientError', (err, socket) => { socket.destroy(); });
    server.on('connect', (req, socket) => {
        // Browsers reset tunnels freely (blocked requests, shutdown); never crash on that.
        socket.on('error', ( ) => {});
        const host = req.url.replace(/:443$/, '');
        if ( tlsServer === null || tlsMaterial.hosts.includes(host) === false ) {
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
        close() { server.closeAllConnections?.(); return new Promise(r => server.close(r)); },
    };
}
