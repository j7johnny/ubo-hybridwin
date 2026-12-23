// Dynamic filtering rules -> DNR: compile rule sets, install them in a real
// browser, and compare what the browser's rule engine does (testMatchOutcome)
// with what upstream's dynamic filtering engine decides for the same request.
// Usage: node tests/hybrid/dynrules.mjs --engine <assembled engine dir> --psl <dat> --out <json>
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch } from '../lib/launch.mjs';
import { compileDynamicRules, DYNAMIC_ID_BASE, DYNAMIC_ID_END } from '../../extension/hybrid/dynrules.js';
import { loadEngine } from '../../engine/snfe-adapter.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const engineURL = pathToFileURL(resolve(arg('engine') ?? `${root}/.work/engine`) + '/').href;
const out = resolve(arg('out'));
const api = await loadEngine(engineURL);
api.initPSL(readFileSync(resolve(arg('psl') ?? `${root}/.work/upstream/uAssets/thirdparties/publicsuffix.org/list/effective_tld_names.dat`), 'utf8'));
const { default: DynamicHostRuleFiltering } = await import(new URL('js/dynamic-net-filtering.js', engineURL).href);

const SCENARIOS = {
    'medium-mode': '* * 3p-script block\n* * 3p-frame block',
    'medium-mode-with-site-noop': '* * 3p-script block\n* * 3p-frame block\nexample.com * 3p-script noop\nexample.com * 3p-frame noop',
    'hard-mode-with-exceptions': '* * 3p block\n* cdn.example.net * noop\nnews.example.org * 3p allow\nnews.example.org tracker.example.net * block',
    'source-inheritance': 'site.example * 3p-script block\nsub.site.example * 3p-script noop\ndeep.sub.site.example * 3p-script block',
    'destination-hierarchy': '* example.net * block\n* ok.example.net * allow\n* deep.ok.example.net * noop\nshop.example ok.example.net * block',
    'image-and-first-party-script': '* * image block\nphotos.example * image noop\nstrict.example * 1p-script block\nstrict.example * 3p allow',
    'everything-blocked-except': '* * * block\nmail.example * * noop\n* fonts.example.net * allow\nmail.example ads.example.net * block',
    'allow-over-broader-block': '* ads.example.net * block\nfriendly.example ads.example.net * allow\nfriendly.example * 3p-frame block',
    'inline-script': '* * inline-script block\ntrusted.example * inline-script noop\nstrict.example * * block\nstrict.example cdn.example.net * noop\n* widgets.example.net * allow',
    'inline-script-per-site': 'shop.example * inline-script block\npay.shop.example * inline-script allow\n* embed.example.net * block\nshop.example * 3p-frame block\nshop.example ok.example.org * noop',
    'mixed-with-unsupported': 'no-scripting: example.com true\n* * 3p-script block\nexample.com https://x.example/a * block\nbad line\n* example.net 3p block',
};
const TYPES = [ 'script', 'sub_frame', 'image', 'xmlhttprequest', 'stylesheet', 'object', 'font' ];
const uniq = a => [ ...new Set(a) ];

const checks = [];
const check = (id, pass, detail) => { checks.push({ id, pass: pass === true, detail: detail === undefined ? undefined : String(detail).slice(0, 400) }); };
const report = { test: 'HYB-DYN-01', checks, scenarios: {} };
const profile = `${root}/.profiles/dynrules`;
rmSync(profile, { recursive: true, force: true });
const { context, info, serviceWorker } = await launch({ profile, ext: `${root}/tests/probe/ext-min` });
report.browserInfo = info;
try {
    const sw = await serviceWorker();
    for ( const [ name, text ] of Object.entries(SCENARIOS) ) {
        const compiled = compileDynamicRules(text, DynamicHostRuleFiltering);
        const oracle = new DynamicHostRuleFiltering();
        oracle.fromString(text);
        const hosts = uniq(oracle.toArray().flatMap(r => r.split(/\s+/).slice(0, 2)).filter(h => h !== '*'));
        const tops = uniq([ ...hosts, ...hosts.map(h => `www.${h}`), 'unrelated.example.com', 'other.test' ]);
        const samples = [];
        for ( const top of tops ) {
            const destsFor = uniq([ ...hosts, ...hosts.map(h => `a.${h}`), top, `static.${top}`, 'thirdparty.example.io' ]);
            for ( const dest of destsFor ) {
                for ( const type of TYPES ) { samples.push({ top, dest, type }); }
            }
        }
        // Install, then ask the browser about every sample.
        const actionOf = Object.fromEntries(compiled.rules.map(r => [ r.id, r.action.type ]));
        // Inline scripts: one sample per page (top document) and per frame.
        const docs = [];
        for ( const top of tops ) {
            docs.push({ top, dest: top, type: 'main_frame' });
            for ( const f of uniq([ ...hosts, ...hosts.map(h => `a.${h}`), `static.${top}`, 'thirdparty.example.io' ]) ) {
                if ( f !== top ) { docs.push({ top, dest: f, type: 'sub_frame' }); }
            }
        }
        const observed = await sw.evaluate(async ({ rules, samples, lo, hi }) => {
            const dnr = chrome.declarativeNetRequest;
            const old = (await dnr.getDynamicRules()).map(r => r.id);
            await dnr.updateDynamicRules({ removeRuleIds: old, addRules: rules });
            const out = [];
            for ( const s of samples ) {
                const res = await dnr.testMatchOutcome({ url: `https://${s.dest}/path/file`, initiator: `https://${s.top}`, type: s.type });
                out.push(res.matchedRules.filter(r => r.ruleId >= lo && r.ruleId <= hi).map(r => r.ruleId));
            }
            return out;
        }, { rules: compiled.rules, samples: samples.concat(docs), lo: DYNAMIC_ID_BASE, hi: DYNAMIC_ID_END });
        const mismatches = [];
        samples.forEach((s, i) => {
            const r = oracle.evaluateCellZY(s.top, s.dest, s.type);
            const expected = r === 1 ? 'block' : r === 2 ? 'allow' : 'none';
            const ids = observed[i];
            const got = uniq(ids.map(id => actionOf[id]).filter(a => a !== 'modifyHeaders')).join('+') || 'none';
            if ( got !== expected ) { mismatches.push(`${s.top} -> ${s.dest} [${s.type}] upstream=${expected} dnr=${got}`); }
        });
        // Inline scripts: upstream blocks them (CSP) when its decision for the
        // `inline-script` pseudo-type is "block" and the document itself loads.
        docs.forEach((s, j) => {
            const ids = observed[samples.length + j];
            const frameBlocked = s.type === 'sub_frame' && oracle.evaluateCellZY(s.top, s.dest, 'sub_frame') === 1;
            const expected = frameBlocked === false && oracle.evaluateCellZY(s.top, s.dest, 'inline-script') === 1;
            const got = ids.some(id => actionOf[id] === 'modifyHeaders');
            if ( frameBlocked === false && got !== expected ) { mismatches.push(`inline-script on ${s.type} ${s.dest} (tab ${s.top}) upstream=${expected ? 'csp' : 'none'} dnr=${got ? 'csp' : 'none'}`); }
        });
        report.scenarios[name] = {
            uboRules: oracle.toArray().length, dnrRules: compiled.rules.length, samples: samples.length + docs.length,
            mismatches: mismatches.length, firstMismatches: mismatches.slice(0, 8),
            accepted: compiled.accepted, rejected: compiled.rejected, unsupported: compiled.unsupported.map(u => u.reason),
        };
        check(`scenario:${name}`, mismatches.length === 0, `${mismatches.length}/${samples.length} differ; ${mismatches.slice(0, 3).join(' | ')}`);
    }
    const mixed = report.scenarios['mixed-with-unsupported'];
    check('unsupported-and-invalid-lines-reported', mixed.unsupported.length === 2 && mixed.rejected.length === 2 && mixed.accepted === 1, JSON.stringify({ u: mixed.unsupported, r: mixed.rejected, a: mixed.accepted }));
    await sw.evaluate(async () => { const dnr = chrome.declarativeNetRequest; await dnr.updateDynamicRules({ removeRuleIds: (await dnr.getDynamicRules()).map(r => r.id) }); });
} catch (e) {
    report.error = String(e?.stack ?? e).slice(0, 1500);
} finally {
    await context.close().catch(() => {});
}
report.failed = checks.filter(c => c.pass === false).length + (report.error ? 1 : 0);
report.totalSamples = Object.values(report.scenarios).reduce((a, s) => a + s.samples, 0);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 1));
for ( const c of checks ) { console.log(`${c.pass ? 'PASS' : 'FAIL'} ${c.id}${c.pass ? '' : ` — ${c.detail ?? ''}`}`); }
if ( report.error ) { console.log(`ERROR ${report.error}`); }
console.log(`SUMMARY dynrules: ${JSON.stringify({ browser: info.version, brands: info.brands, checks: checks.length, failed: report.failed, totalSamples: report.totalSamples, error: report.error ?? null, scenarios: Object.fromEntries(Object.entries(report.scenarios).map(([ k, v ]) => [ k, `${v.uboRules}->${v.dnrRules} rules, ${v.mismatches}/${v.samples} differ` ])) })}`);
process.exit(report.failed ? 1 : 0);
