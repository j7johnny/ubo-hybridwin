// Study (D48): how many filters in the lists can only be enforced by
// something that sees response bodies or name resolution (a local proxy), and
// what uBO Lite's converter does with them today. Counts, nothing more.
//
//   UBH_FETCH_MODE=replay UBH_RAW_DIR=<snapshot> node tools/inventory-proxy.mjs \
//     --engine .work/engine --built <uBO Lite build> --rulesets <rulesets.json> \
//     [--excluded licenses/release-excluded.json] --out <file.json>
//
// The lists are read as the reference would read them (uBlock Origin on
// Firefox: `!#if env_firefox`, `cap_html_filtering` blocks are kept).
import './fetch-shim.mjs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const engineDir = resolve(arg('engine'));
const built = resolve(arg('built'));
const rulesets = JSON.parse(readFileSync(resolve(arg('rulesets')), 'utf8'));
const excluded = new Set(arg('excluded') ? Object.keys(JSON.parse(readFileSync(resolve(arg('excluded')), 'utf8')).exclude) : []);

globalThis.self ??= globalThis;
const imp = p => import(pathToFileURL(`${engineDir}/${p}`).href);
const sfp = await imp('js/static-filtering-parser.js');
const { dnrRulesetFromRawLists } = await imp('js/static-dnr-filtering.js');
const { fetchList } = await import(pathToFileURL(`${built}/js/offscreen/fetch-list.js`).href);

const TRUSTED_PREFIX = 'https://ublockorigin.github.io/uAssets/filters/';
const ENV_REFERENCE = [ 'ublock', 'firefox', 'html_filtering', 'ipaddress', 'user_stylesheet', 'native_css_has' ];
const ENV_UBOL = [ 'chromium', 'native_css_has', 'mv3', 'ublock', 'ubol' ];

// Network options of interest, and why.
const OPTIONS = {
    replace: [ sfp.NODE_TYPE_NET_OPTION_NAME_REPLACE, 'rewrites the response body' ],
    header: [ sfp.NODE_TYPE_NET_OPTION_NAME_RESPONSEHEADER, 'decides on a response header' ],
    cname: [ sfp.NODE_TYPE_NET_OPTION_NAME_CNAME, 'decides on the canonical name behind a hostname' ],
    ipaddress: [ sfp.NODE_TYPE_NET_OPTION_NAME_IPADDRESS, 'decides on the address a hostname resolves to' ],
    uritransform: [ sfp.NODE_TYPE_NET_OPTION_NAME_URLTRANSFORM, 'rewrites the address of a request' ],
    urlskip: [ sfp.NODE_TYPE_NET_OPTION_NAME_URLSKIP, 'skips an intermediate page' ],
};

const categories = {};
const cat = name => (categories[name] ??= { why: '', filters: 0, exceptions: 0, onlyInReferenceReading: 0, lists: {}, defaultLists: 0, releaseLists: 0, hostnames: new Set(), examples: [], lines: [] });
cat('html').why = 'removes elements from the document before the page parses it (##^)';
cat('responseheader-removal').why = 'removes a response header (##^responseheader())';
for ( const [ name, [ , why ] ] of Object.entries(OPTIONS) ) { cat(name).why = why; }

let totalFilters = 0;
for ( const r of rulesets ) {
    if ( Array.isArray(r.urls) === false || r.urls.length === 0 ) { continue; }
    const raw = await fetchList({ env: ENV_REFERENCE }, r);
    if ( typeof raw !== 'string' || raw === '' ) { throw new Error(`inventory: list ${r.id} is missing from the snapshot`); }
    const trusted = r.trusted === true || r.urls.every(u => u.startsWith(TRUSTED_PREFIX));
    const parser = new sfp.AstFilterParser({ trustedSource: trusted, nativeCssHas: true, canFilterResponseBody: true });
    // The same list as uBO Lite's build reads it: a filter that is only in the
    // reference's reading sits in an `!#if` block for Firefox, where list
    // authors usually give other browsers something else in the `!#else` part.
    const forUbol = new Set(sfp.utils.preparser.prune(await fetchList({ env: ENV_UBOL }, r), ENV_UBOL).split(/\r?\n/).map(l => l.trim()));
    for ( const text of sfp.utils.preparser.prune(raw, ENV_REFERENCE).split(/\r?\n/) ) {
        const line = text.trim();
        if ( line === '' ) { continue; }
        parser.parse(line);
        if ( parser.isFilter() === false || parser.hasError() ) { continue; }
        totalFilters += 1;
        const hits = [];
        if ( parser.isExtendedFilter() ) {
            if ( parser.isResponseheaderFilter() ) { hits.push('responseheader-removal'); }
            else if ( parser.isHtmlFilter() ) { hits.push('html'); }
        } else if ( parser.isNetworkFilter() && parser.hasOptions() ) {
            for ( const [ name, [ type ] ] of Object.entries(OPTIONS) ) {
                if ( parser.getBranchFromType(type) !== 0 ) { hits.push(name); }
            }
        }
        for ( const name of hits ) {
            const c = cat(name);
            c.filters += 1;
            if ( parser.isException() ) { c.exceptions += 1; }
            if ( forUbol.has(line) === false ) { c.onlyInReferenceReading += 1; }
            c.lists[r.id] = (c.lists[r.id] ?? 0) + 1;
            if ( r.enabled === true ) { c.defaultLists += 1; }
            if ( excluded.has(r.id) === false ) { c.releaseLists += 1; }
            if ( c.examples.length < 6 && c.examples.every(e => e.list !== r.id || c.examples.length < 3) ) { c.examples.push({ list: r.id, filter: line.slice(0, 200) }); }
            c.lines.push({ line, trusted });
            // Which sites: the hostnames the filter names (extended filters), or its hostname pattern.
            if ( parser.isExtendedFilter() ) {
                for ( const { hn, not, bad } of parser.getExtFilterDomainIterator() ) { if ( bad !== true && not !== true && hn !== '*' ) { c.hostnames.add(hn); } }
            } else {
                if ( parser.getBranchFromType(sfp.NODE_TYPE_NET_OPTION_NAME_FROM) !== 0 ) {
                    for ( const { hn, not, bad } of parser.getNetFilterFromOptionIterator() ) { if ( bad !== true && not !== true ) { c.hostnames.add(hn); } }
                }
                if ( parser.isHostnamePattern() ) { c.hostnames.add(parser.getNetPattern()); }
            }
        }
    }
}

// What uBO Lite's own converter makes of each group: rules it would install.
const secret = 'inventory-only';
for ( const c of Object.values(categories) ) {
    const text = c.lines.map(l => l.trusted ? `!#trusted on ${secret}\n${l.line}\n!#trusted off ${secret}` : l.line).join('\n');
    c.converted = { rules: 0, withError: 0, byAction: {} };
    if ( text !== '' ) {
        const res = await dnrRulesetFromRawLists([ { name: 'inventory', text } ], { env: ENV_UBOL, secret, extensionPaths: [] });
        for ( const rule of res.network.ruleset ) {
            if ( rule._error !== undefined ) { c.converted.withError += 1; continue; }
            c.converted.rules += 1;
            const a = rule.action?.type ?? 'none';
            c.converted.byAction[a] = (c.converted.byAction[a] ?? 0) + 1;
        }
    }
    c.hostnames = c.hostnames.size;
    c.listCount = Object.keys(c.lists).length;
    c.lists = Object.fromEntries(Object.entries(c.lists).sort((a, b) => b[1] - a[1]).slice(0, 8));
    delete c.lines;
}

const result = { schema: 1, env: ENV_REFERENCE, rulesets: rulesets.length, releaseExcluded: excluded.size, totalFilters, categories };
const outFile = resolve(arg('out'));
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, JSON.stringify(result, null, 1) + '\n');
for ( const [ name, c ] of Object.entries(categories) ) {
    console.log(`SUMMARY proxyInventory.${name}: ${JSON.stringify({ filters: c.filters, exceptions: c.exceptions, onlyInReferenceReading: c.onlyInReferenceReading, inDefaultLists: c.defaultLists, inReleaseLists: c.releaseLists, lists: c.listCount, hostnames: c.hostnames, uboLiteRules: c.converted.rules, uboLiteByAction: c.converted.byAction, uboLiteWithError: c.converted.withError })}`);
}
console.log(`SUMMARY proxyInventory.totalFilters: ${totalFilters}`);
