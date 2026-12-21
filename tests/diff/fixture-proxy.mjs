// Local HTTP forward proxy that answers every request itself and records it.
import http from 'node:http';

export async function startFixture(spec) {
    const hits = [];
    const tags = spec.cases.map(c => {
        if ( c.type === 'script' ) { return `<script src="${c.url}"></script>`; }
        if ( c.type === 'image' ) { return `<img src="${c.url}">`; }
        if ( c.type === 'sub_frame' ) { return `<iframe src="${c.url}"></iframe>`; }
        return '';
    }).join('\n');
    const page = `<!doctype html><title>fixture</title>\n${tags}`;
    const server = http.createServer((req, res) => {
        const url = req.url.startsWith('http') ? req.url : `http://${req.headers.host}${req.url}`;
        hits.push(url);
        res.setHeader('cache-control', 'no-store');
        if ( url === spec.page ) { res.setHeader('content-type', 'text/html'); return res.end(page); }
        const path = new URL(url).pathname;
        if ( path.endsWith('.js') ) { res.setHeader('content-type', 'text/javascript'); return res.end('/* fixture */'); }
        if ( /\.(png|gif)$/.test(path) || path === '/tr' ) { res.setHeader('content-type', 'image/gif'); return res.end(Buffer.from('R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==', 'base64')); }
        res.setHeader('content-type', 'text/html'); res.end('<!doctype html>');
    });
    // HTTPS (CONNECT) is refused: the fixture is HTTP-only by design.
    server.on('connect', (req, socket) => { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); });
    const port = await new Promise(r => server.listen(0, '127.0.0.1', () => r(server.address().port)));
    return {
        port,
        take() { return hits.splice(0); },
        close() { return new Promise(r => server.close(r)); },
    };
}
