// Remove only this project's generated directories. Never touches anything else.
import { rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
for ( const d of [ '.work', '.profiles', '.tmp', '.cache', 'node_modules', 'dist', 'artifacts' ] ) {
    rmSync(resolve(root, d), { recursive: true, force: true });
    console.log(`removed ${d}/`);
}
console.log('kept: reports/ and all tracked files');
