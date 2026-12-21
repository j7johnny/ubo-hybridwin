// Local forward proxy that answers every request itself and records it.
// Plain HTTP requests are answered directly; CONNECT tunnels are terminated
// locally with the self-signed test certificate.
import http from 'node:http';
import https from 'node:https';

export async function startFixture(spec, tlsMaterial) {
    const hits = [];
    const tags = spec.cases.map(c => {
        if ( c.type === 'script' ) { return `<script src="${c.url}"></script>`; }
        if ( c.type === 'image' ) { return `<img src="${c.url}">`; }
        if ( c.type === 'sub_frame' ) { return `<iframe src="${c.url}"></iframe>`; }
        if ( c.kind === 'cosmetic' ) { return c.html; }
        return '';
    }).join('\n');
    const page = `<!doctype html><title>fixture</title>\n${tags}`;
    const gif = Buffer.from('R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==', 'base64');
    const handler = scheme => (req, res) => {
        const url = /^https?:\/\//.test(req.url) ? req.url : `${scheme}://${req.headers.host}${req.url}`;
        hits.push(url);
        res.setHeader('cache-control', 'no-store');
        if ( url === spec.page ) { res.setHeader('content-type', 'text/html'); return res.end(page); }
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
        take() { return hits.splice(0); },
        refused() { return [ ...new Set(refused) ]; },
        close() { server.closeAllConnections?.(); return new Promise(r => server.close(r)); },
    };
}
