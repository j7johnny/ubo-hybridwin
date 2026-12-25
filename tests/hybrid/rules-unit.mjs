// HYB-UNIT-01: the rule compilers on their own, in Node, with the upstream
// engine objects. Cases a browser test would not easily reach: hostnames that
// need punycode, nested switch overrides, names in the wrong letter case.
// Usage: node tests/hybrid/rules-unit.mjs [--engine <dir>] --out <json>
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const out = resolve(arg('out'));
const engine = resolve(arg('engine') ?? `${root}/.work/engine`);
globalThis.self ??= globalThis;
const imp = p => import(pathToFileURL(p).href);
const { default: DynamicHostRuleFiltering } = await imp(`${engine}/js/dynamic-net-filtering.js`);
const { default: HnSwitches } = await imp(`${engine}/js/hnswitches.js`);
const { compileDynamicRules } = await imp(`${root}/extension/hybrid/dynrules.js`);
const { compileUrlRules, looksLikeUrlRule, URL_RULE_TYPES } = await imp(`${root}/extension/hybrid/urlrules.js`);
const { default: UrlRules } = await imp(`${engine}/js/url-net-filtering.js`);
const { compileSwitches, applyPlanToContentScripts, applyPlanToUserScripts, smallerThanPatterns } = await imp(`${root}/extension/hybrid/switches.js`);

const checks = [];
const check = (id, pass, detail) => {
    checks.push({ id, pass: pass === true, detail: detail === undefined ? undefined : String(detail).slice(0, 500) });
    console.log(`${pass === true ? 'PASS' : 'FAIL'} ${id}${pass === true ? '' : ` — ${String(detail ?? '').slice(0, 500)}`}`);
};
const ascii = v => /^[\x00-\x7f]*$/.test(JSON.stringify(v));
const switchesFrom = text => { const s = new HnSwitches(); s.fromString(text); return s; };

// Dynamic rules for a hostname that needs punycode, typed either way.
for ( const typed of [ 'xn--bcher-kva.de', 'bücher.de' ] ) {
    const r = compileDynamicRules(`${typed} * 3p block\n* * 3p-frame block`, DynamicHostRuleFiltering);
    const forSite = r.rules.filter(x => (x.condition.topDomains ?? []).includes('xn--bcher-kva.de'));
    check(`dynamic-rule-idn-${typed.startsWith('xn') ? 'punycode' : 'unicode'}`, r.accepted === 2 && forSite.length >= 1 && ascii(r.rules), JSON.stringify(r.rules).slice(0, 300));
}

// Switches: regions and rules.
{
    const c = compileSwitches(switchesFrom('no-remote-fonts: example.com true\nno-remote-fonts: sub.example.com false\nno-remote-fonts: deep.sub.example.com true'));
    const tops = c.rules.map(r => `${(r.condition.topDomains ?? [ '*' ]).join()}-${(r.condition.excludedTopDomains ?? []).join()}`).sort();
    check('switch-nested-override-rules', JSON.stringify(tops) === JSON.stringify([ 'deep.sub.example.com-', 'example.com-sub.example.com' ]), JSON.stringify(tops));
}
{
    const c = compileSwitches(switchesFrom('no-scripting: Example.COM true\nno-scripting: bücher.de true'));
    const hosts = c.rules.flatMap(r => [ ...(r.condition.topDomains ?? []), ...(r.condition.requestDomains ?? []) ]);
    check('switch-wrong-case-name-not-enforced', hosts.includes('example.com') === false);
    check('switch-idn-is-ascii-in-rules', hosts.includes('xn--bcher-kva.de') && ascii(c.rules), hosts.join());
}
{
    const c = compileSwitches(switchesFrom('no-large-media: * true\nno-large-media: example.org false'), { largeMediaKB: 0 });
    const r = c.rules[0];
    check('switch-global-with-exception', c.rules.length === 1 && r.condition.topDomains === undefined && r.condition.excludedTopDomains.join() === 'example.org' && r.condition.responseHeaders[0].excludedValues === undefined, JSON.stringify(r.condition));
    check('size-patterns', smallerThanPatterns(50).join(' ') === '???? 1???? 2???? 3???? 4???? 50??? 510?? 511??' && smallerThanPatterns(100).length > 0);
}

// Content scripts.
const lite = ( ) => [
    { id: 'css-specific', js: [ 'a.js' ], matches: [ '<all_urls>' ], excludeMatches: [ '*://*.trusted.test/*' ] },
    { id: 'css-generic-some', js: [ 'b.js' ], matches: [ '*://*.example.com/*', '*://*.other.test/*' ] },
    { id: 'scriptlets-main', js: [ 'c.js' ], matches: [ '<all_urls>' ] },
];
{
    const plan = compileSwitches(switchesFrom('no-scripting: example.com true\nno-scripting: sub.example.com false\nno-scripting: deep.sub.example.com true')).plan;
    const list = applyPlanToContentScripts(lite(), plan, [ 'trusted.test' ]);
    const ns = list.filter(d => d.id.startsWith('hybrid-noscript'));
    const deep = ns.find(d => d.matches.includes('*://*.deep.sub.example.com/*'));
    const top = ns.find(d => d.matches.includes('*://*.example.com/*'));
    check('noscript-helper-per-region', ns.length === 2 && deep !== undefined && (deep.excludeMatches ?? []).includes('*://*.sub.example.com/*') === false && top.excludeMatches.includes('*://*.sub.example.com/*') && top.excludeMatches.includes('*://*.trusted.test/*') && ns.every(d => d.allFrames === false), JSON.stringify(ns));
}
{
    const plan = compileSwitches(switchesFrom('no-cosmetic-filtering: example.com true\nno-cosmetic-filtering: sub.example.com false')).plan;
    const list = applyPlanToContentScripts(lite(), plan);
    const spec = list.find(d => d.id === 'css-specific');
    const back = list.filter(d => /^css-specific-hybrid-/.test(d.id));
    const untouched = list.find(d => d.id === 'scriptlets-main');
    check('cosmetic-off-on-site-and-back-on-subdomain', spec.excludeMatches.includes('*://*.example.com/*') && spec.excludeMatches.includes('*://*.trusted.test/*') && back.length === 1 && back[0].matches.join() === '*://*.sub.example.com/*' && back[0].excludeMatches.join() === '*://*.trusted.test/*' && untouched.excludeMatches === undefined, JSON.stringify(list.map(d => [ d.id, d.matches, d.excludeMatches ])));
    const some = list.filter(d => d.id.startsWith('css-generic-some'));
    check('copy-only-where-the-script-ran-before', some.length === 2 && some.find(d => d.id !== 'css-generic-some').matches.join() === '*://*.sub.example.com/*');
}
{
    const plan = compileSwitches(switchesFrom('no-cosmetic-filtering: * true\nno-cosmetic-filtering: example.com false\nno-cosmetic-filtering: sub.example.com true')).plan;
    const list = applyPlanToContentScripts(lite(), plan);
    const spec = list.find(d => d.id === 'css-specific');
    const some = list.find(d => d.id === 'css-generic-some');
    check('cosmetic-off-everywhere-except', spec.matches.join() === '*://*.example.com/*' && spec.excludeMatches.includes('*://*.sub.example.com/*') && some.matches.join() === '*://*.example.com/*' && list.find(d => d.id === 'scriptlets-main') !== undefined, JSON.stringify(list.map(d => [ d.id, d.matches, d.excludeMatches ])));
}
{
    // User scripts made from "My filters" and imported lists.
    const scripts = ( ) => [
        { id: 'sandbox-css-specific', world: 'USER_SCRIPT', js: [ { code: '/*css*/' } ], matches: [ '*://*.shop.example.com/*', '*://*.other.test/*' ] },
        { id: 'sandbox-main-scriptlets', world: 'MAIN', js: [ { code: '/*js*/' } ], matches: [ '<all_urls>' ] },
        { id: 'live1-css-specific', world: 'USER_SCRIPT', js: [ { code: '/*css*/' } ], matches: [ '<all_urls>' ], excludeMatches: [ '*://*.trusted.test/*' ] },
    ];
    let list = applyPlanToUserScripts(scripts(), compileSwitches(switchesFrom('no-cosmetic-filtering: example.com true')).plan);
    const css = list.filter(d => /-css-/.test(d.id));
    check('user-scripts-cosmetic-off-on-site', css.length === 2 && css.every(d => d.excludeMatches.includes('*://*.example.com/*')) &&
        list.find(d => d.id === 'sandbox-main-scriptlets').excludeMatches === undefined && list.find(d => d.id === 'live1-css-specific').excludeMatches.includes('*://*.trusted.test/*'), JSON.stringify(list.map(d => [ d.id, d.matches, d.excludeMatches ])));
    // Off everywhere, back on for example.com: a script registered only for a
    // hostname below it keeps running there, and nowhere else.
    list = applyPlanToUserScripts(scripts(), compileSwitches(switchesFrom('no-cosmetic-filtering: * true\nno-cosmetic-filtering: example.com false')).plan);
    const mine = list.find(d => d.id === 'sandbox-css-specific');
    const live = list.find(d => d.id === 'live1-css-specific');
    check('user-scripts-cosmetic-off-everywhere-except', mine?.matches.join() === '*://*.shop.example.com/*' && live?.matches.join() === '*://*.example.com/*' && list.some(d => d.id === 'sandbox-main-scriptlets'), JSON.stringify(list.map(d => [ d.id, d.matches, d.excludeMatches ])));
    list = applyPlanToUserScripts(scripts(), compileSwitches(switchesFrom('no-cosmetic-filtering: * true')).plan);
    check('user-scripts-cosmetic-off-everywhere', list.length === 1 && list[0].id === 'sandbox-main-scriptlets', JSON.stringify(list.map(d => d.id)));
    list = applyPlanToUserScripts(scripts(), compileSwitches(switchesFrom('')).plan);
    check('user-scripts-untouched-without-the-switch', JSON.stringify(list) === JSON.stringify(scripts()));
}
{
    const plan = compileSwitches(switchesFrom('no-scripting: [::1] true\nno-popups: localhost true')).plan;
    const list = applyPlanToContentScripts(lite(), plan);
    const patterns = list.flatMap(d => [ ...d.matches, ...(d.excludeMatches ?? []) ]);
    check('hostnames-that-are-not-patterns-are-left-out', patterns.every(p => p.includes('[') === false) && list.some(d => d.id.startsWith('hybrid-click-watch') && d.matches.join() === '*://*.localhost/*'), patterns.join(' '));
}

// URL rules: the compiled rules, judged the way the browser judges DNR rules
// (highest priority among those that match), must decide as upstream's object
// does. Rule sets and requests are drawn from a small vocabulary with a fixed
// seed, so that overlaps between contexts, types and prefixes are frequent.
{
    const matches = (rule, req) => {
        const c = rule.condition;
        if ( c.resourceTypes.includes(req.type) === false ) { return false; }
        if ( c.topDomains && c.topDomains.some(d => req.top === d || req.top.endsWith(`.${d}`)) === false ) { return false; }
        if ( c.urlFilter !== undefined ) { return c.urlFilter.startsWith('|') && req.url.startsWith(c.urlFilter.slice(1)); }
        return new RegExp(c.regexFilter).test(req.url);
    };
    const decide = (rules, req) => {
        const hit = rules.filter(r => matches(r, req)).sort((a, b) => b.priority - a.priority)[0];
        return hit === undefined ? 0 : hit.action.type === 'block' ? 1 : 2;
    };
    let seed = 20261225;
    const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    const pick = list => list[rnd(list.length)];
    const contexts = [ '*', 'example.com', 'www.example.com', 'a.www.example.com', 'other.test' ];
    const urls = [ 'https://cdn.test/', 'https://cdn.test/a', 'https://cdn.test/a/', 'https://cdn.test/a/b.js', 'https://cdn.test/A/', 'http://cdn.test/', 'https://img.test/x*', 'https://img.test/x*y/', 'https://img.test/q?a=1|b^' ];
    const types = [ '*', 'script', 'image', 'xmlhttprequest' ];
    const tops = [ 'example.com', 'www.example.com', 'a.www.example.com', 'b.a.www.example.com', 'other.test', 'third.test', 'notexample.com' ];
    const targets = [ 'https://cdn.test/', 'https://cdn.test/a', 'https://cdn.test/ab', 'https://cdn.test/a/b.js', 'https://cdn.test/a/b.js?x', 'https://cdn.test/A/z', 'http://cdn.test/a/', 'https://img.test/x*y/z.png', 'https://img.test/xzy/z.png', 'https://img.test/q?a=1|b^c', 'https://else.test/' ];
    let compared = 0, differences = [], sets = 0, priorities = true;
    for ( let n = 0; n < 300; n++ ) {
        const lines = [];
        for ( let i = 0, count = 1 + rnd(7); i < count; i++ ) { lines.push(`${pick(contexts)} ${pick(urls)} ${pick(types)} ${pick([ 'block', 'allow' ])}`); }
        const e = new UrlRules();
        e.fromString(lines.join('\n'));
        const compiled = compileUrlRules(e);
        if ( compiled.unsupported.length !== 0 ) { differences.push(`unsupported: ${JSON.stringify(compiled.unsupported)}`); continue; }
        if ( compiled.rules.some(r => r.priority <= 1900000 || r.priority >= 1950000 || r.id < 6900000 || r.id > 6999999) ) { priorities = false; }
        sets += 1;
        for ( const top of tops ) {
            for ( const url of targets ) {
                for ( const type of [ 'script', 'image', 'xmlhttprequest', 'font' ] ) {
                    const want = e.evaluateZ(top, url, type);
                    const got = decide(compiled.rules, { top, url, type });
                    compared += 1;
                    if ( want !== got && differences.length < 5 ) { differences.push(`${lines.join(' | ')} :: ${top} ${url} ${type} upstream=${want} here=${got}`); }
                }
            }
        }
    }
    check('url-rules-decide-as-upstream', differences.length === 0 && compared > 50000 && sets === 300, `${compared} compared; ${differences.join(' ;; ')}`);
    check('url-rules-priorities-and-ids-in-their-range', priorities);
    const e = new UrlRules();
    e.fromString('* https://a.test/ * noop\n* https://a.test/ css block\n* https://b.test/é image block\nexample.com https://c.test/x*y script allow\nIDN.例え.jp https://d.test/ image block');
    const c = compileUrlRules(e);
    const star = c.rules.find(r => r.condition.regexFilter !== undefined);
    check('url-rules-noop-unknown-type-and-odd-urls', c.accepted === 2 && c.unsupported.length === 3 && star?.condition.regexFilter === '^https://c\\.test/x\\*y' && star.condition.resourceTypes.join() === 'script' &&
        c.rules.some(r => /^xn--/.test(r.condition.topDomains?.[0].split('.')[1] ?? '')), JSON.stringify(c));
    check('url-rule-any-type-leaves-documents-alone', URL_RULE_TYPES.includes('main_frame') === false && URL_RULE_TYPES.includes('sub_frame') && looksLikeUrlRule([ '*', 'https://x.test/', '*', 'block' ]) && looksLikeUrlRule([ '*', 'x.test', '*', 'block' ]) === false);
}

// Popunder filters (extension/hybrid/popunder.js).
{
    const { parsePopunderFilter, popunderVerdict } = await imp(`${root}/extension/hybrid/popunder.js`);
    const P = parsePopunderFilter;
    const parsed = {
        any3p: P('*$popunder,3p,domain=bs.to|burningseries.*'),
        bare: P('$popunder,domain=a.test|b.test'),
        host: P('||ad.test^$popunder'),
        both: P('||ad.test^$popup,popunder'),
        hostFrom: P('||booking.test^$popunder,domain=michelin.*'),
        allow: P('@@||good.test^$popunder,domain=ouo.io'),
        path: P('*/bens/vinos.js$popunder'),
        negated: P('*$popunder,domain=~a.test'),
        otherOption: P('||ad.test^$popunder,script'),
        notOne: P('||ad.test^$popup'),
        cosmetic: P('a.test##+js(set, popunder, 1)'),
        comment: P('! *$popunder,domain=a.test'),
    };
    check('popunder-filters-are-read', JSON.stringify(parsed.any3p) === JSON.stringify({ to: null, p3: true, from: [ 'bs.to', 'burningseries.*' ], allow: false }) &&
        parsed.bare.to === null && parsed.bare.from.length === 2 && parsed.host.to === 'ad.test' && parsed.host.from === null && parsed.both.to === 'ad.test' &&
        parsed.hostFrom.from[0] === 'michelin.*' && parsed.allow.allow === true && parsed.allow.to === 'good.test', JSON.stringify(parsed));
    check('popunder-filters-that-cannot-be-kept-are-told-apart', parsed.path === null && parsed.negated === null && parsed.otherOption === null &&
        parsed.notOne === undefined && parsed.cosmetic === undefined && parsed.comment === undefined, JSON.stringify(parsed));
    const filters = [ parsed.any3p, parsed.host, parsed.hostFrom, parsed.allow, P('*$popunder,domain=ouo.io') ];
    const V = (site, siteDomain, target, targetDomain) => popunderVerdict(filters, { hostname: site, domain: siteDomain }, { hostname: target, domain: targetDomain });
    const v = {
        site3p: V('bs.to', 'bs.to', 'x.other.test', 'other.test'),
        site1p: V('bs.to', 'bs.to', 'www.bs.to', 'bs.to'),
        entity: V('www.burningseries.co.uk', 'burningseries.co.uk', 'x.other.test', 'other.test'),
        entityLookalike: V('burningseries.evil.test', 'evil.test', 'x.other.test', 'other.test'),
        entityPrefix: V('notburningseries.co', 'notburningseries.co', 'x.other.test', 'other.test'),
        host: V('site.test', 'site.test', 'sub.ad.test', 'ad.test'),
        hostLookalike: V('site.test', 'site.test', 'bad.test', 'bad.test'),
        hostFromMiss: V('site.test', 'site.test', 'booking.test', 'booking.test'),
        hostFromHit: V('www.michelin.fr', 'michelin.fr', 'booking.test', 'booking.test'),
        siteWide: V('ouo.io', 'ouo.io', 'x.other.test', 'other.test'),
        exception: V('ouo.io', 'ouo.io', 'good.test', 'good.test'),
        unrelated: V('site.test', 'site.test', 'x.other.test', 'other.test'),
    };
    check('popunder-verdicts', v.site3p && v.site1p === false && v.entity && v.entityLookalike === false && v.entityPrefix === false &&
        v.host && v.hostLookalike === false && v.hostFromMiss === false && v.hostFromHit && v.siteWide && v.exception === false && v.unrelated === false, JSON.stringify(v));

    // The table the build made from the lists, against uBlock Origin's own
    // engine given the same filter lines: every site a filter names (and some
    // it does not), every kind of address the old tab could go to.
    const { loadEngine } = await imp(`${root}/engine/snfe-adapter.mjs`);
    const { readFileSync } = await import('node:fs');
    const built = resolve(process.env.HYBRID_EXT ?? `${root}/dist/hybrid-chromium`);
    const data = JSON.parse(readFileSync(`${built}/hybrid/popunder.json`, 'utf8'));
    const table = Object.values(data.lists).flat();
    const api = await loadEngine(pathToFileURL(`${engine}/`).href);
    const psl = readFileSync(`${built}/hybrid/shadow/psl.dat`, 'utf8');
    api.initPSL(psl);
    const { default: publicSuffixList } = await imp(`${engine}/lib/publicsuffixlist/publicsuffixlist.js`);
    const domainOf = hn => publicSuffixList.getDomain(hn) || hn;
    const lines = [ ...table.map(f => f.raw), ...data.notRepresented.map(f => f.filter) ];
    const oracle = await api.createEngine([ { name: 'popunder', trusted: true, raw: lines.join('\n') } ]);
    const sites = new Set([ 'unlisted-site.test', 'www.unlisted-site.test' ]);
    const targets = new Set([ 'ad.third-party.test', 'unlisted-site.test' ]);
    for ( const f of table ) {
        for ( const name of f.from ?? [] ) {
            for ( const s of name.endsWith('.*') ? [ `${name.slice(0, -2)}.com`, `${name.slice(0, -2)}.co.uk`, `x${name.slice(0, -2)}.com`, `${name.slice(0, -2)}.evil.test` ] : [ name, `not${name}` ] ) {
                sites.add(s); sites.add(`www.${s}`); targets.add(`cdn.${s}`);
            }
        }
        if ( f.to !== null ) { targets.add(f.to); targets.add(`www.${f.to}`); targets.add(`not${f.to}`); }
    }
    let compared = 0;
    const differ = [];
    for ( const s of sites ) {
        for ( const t of targets ) {
            const mine = popunderVerdict(table, { hostname: s, domain: domainOf(s) }, { hostname: t, domain: domainOf(t) });
            const theirs = oracle.matchRequest({ originURL: `https://${s}/`, url: `https://${t}/landing`, type: 'popunder' }) === 1;
            compared += 1;
            if ( mine !== theirs ) { differ.push(`${s} -> ${t}: table ${mine}, engine ${theirs}`); }
        }
    }
    // What the table leaves out can only make it close less, never more.
    const tooMuch = differ.filter(d => d.includes('table true'));
    console.log(`popunder table: ${table.length} filters, ${data.notRepresented.length} not represented, ${compared} cases compared, ${differ.length} differ`);
    check('popunder-table-has-the-filter-text', table.length > 0 && table.every(f => typeof f.raw === 'string' && f.raw.includes('popunder')), table.length);
    check('popunder-table-agrees-with-the-engine', compared > 500 && tooMuch.length === 0 && differ.length === 0, `${compared} compared; ${differ.slice(0, 6).join(' | ')}`);
}

const failed = checks.filter(c => c.pass === false).length;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ test: 'HYB-UNIT-01', checks, failed }, null, 1));
console.log(`SUMMARY hybrid.rulesUnit: ${JSON.stringify({ checks: checks.length, failed, failedIds: checks.filter(c => c.pass === false).map(c => c.id) })}`);
process.exit(failed ? 1 : 0);
