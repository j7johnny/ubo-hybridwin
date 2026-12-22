// Create one self-signed test certificate covering every fixture hostname.
// Needs the openssl CLI. Writes only to the given output directory.
// The key never leaves the test machine and is trusted by nothing: Chromium is
// told to accept exactly this public key, Firefox runs with acceptInsecureCerts.
import { X509Certificate, createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

export function ensureCerts(dir, spec) {
    mkdirSync(dir, { recursive: true });
    const hosts = [ ...new Set([ spec.page, ...spec.cases.flatMap(c => [ c.url, c.page ]).filter(Boolean) ].map(u => new URL(u).hostname)) ].sort();
    const stamp = `${dir}/hosts.json`;
    const wanted = JSON.stringify(hosts);
    if ( existsSync(stamp) === false || readFileSync(stamp, 'utf8') !== wanted ) {
        const cnf = [
            '[req]', 'distinguished_name=dn', 'x509_extensions=v3', 'prompt=no',
            '[dn]', 'CN=ubo-hybrid test fixture (untrusted)',
            '[v3]', 'basicConstraints=CA:FALSE', 'keyUsage=digitalSignature,keyEncipherment',
            'extendedKeyUsage=serverAuth', `subjectAltName=${hosts.map(h => `DNS:${h}`).join(',')}`,
        ].join('\n');
        writeFileSync(`${dir}/openssl.cnf`, cnf);
        execFileSync('openssl', [
            'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30',
            '-keyout', `${dir}/leaf.key`, '-out', `${dir}/leaf.crt`, '-config', `${dir}/openssl.cnf`,
        ], { stdio: [ 'ignore', 'ignore', 'ignore' ] });
        writeFileSync(stamp, wanted);
    }
    const cert = readFileSync(`${dir}/leaf.crt`);
    const key = readFileSync(`${dir}/leaf.key`);
    const spki = new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' });
    return { cert, key, hosts, spkiSha256: createHash('sha256').update(spki).digest('base64') };
}
