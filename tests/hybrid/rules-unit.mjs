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

const failed = checks.filter(c => c.pass === false).length;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ test: 'HYB-UNIT-01', checks, failed }, null, 1));
console.log(`SUMMARY hybrid.rulesUnit: ${JSON.stringify({ checks: checks.length, failed, failedIds: checks.filter(c => c.pass === false).map(c => c.id) })}`);
process.exit(failed ? 1 : 0);
