// Build rule templates for filters restricted to an "entity" domain
// (domain=name.* — any public suffix). DNR cannot express such a condition, so
// upstream's converter drops it. The Hybrid extension instead installs the
// rule for the concrete site when the user navigates to one that matches.
//
// Usage: node tools/build-entity-rules.mjs --engine <dir> --snapshot <mv3-data dir>
//        --rulesets <rulesets.json> --out <package dir>
// Output: <out>/hybrid/entity/data.js (names + rule templates), index.json (statistics)
// The filters are converted by upstream's own filter-to-DNR converter.
// Deterministic; no network access.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

globalThis.self ??= globalThis;
const arg = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
const engineURL = pathToFileURL(resolve(arg('engine')) + '/').href;
const snap = resolve(arg('snapshot'));
const out = resolve(arg('out'));
const rulesets = JSON.parse(readFileSync(resolve(arg('rulesets')), 'utf8'));
const sfp = await import(new URL('js/static-filtering-parser.js', engineURL).href);
const { dnrRulesetFromRawLists } = await import(new URL('js/static-dnr-filtering.js', engineURL).href);

// Same preprocessor environment as upstream's uBO Lite build for Chromium.
const env = [ 'chromium', 'native_css_has', 'mv3', 'ublock', 'ubol' ];
const PLACEHOLDER = '.hybrid-entity.invalid';
const SAFE_ACTIONS = new Set([ 'block', 'allow', 'allowAllRequests' ]);
const reOption = /^(.*\$(?:[^$]*,)?(?:domain|from)=)([^,]+)(.*)$/;
const reCosmetic = /#@?[#?$%]|#@?\+js\(/;

function rewrite(line, stats) {
    if ( line === '' || line.startsWith('!') || line.startsWith('[') ) { return; }
    if ( reCosmetic.test(line) ) { return; }
    const m = reOption.exec(line);
    if ( m === null ) { return; }
    const domains = m[2].split('|');
    if ( domains.some(d => d.includes('/')) ) { return; }          // regex-based domains: not handled
    const isEntity = d => d.endsWith('.*');
    const negatedEntities = domains.filter(d => d.startsWith('~') && isEntity(d));
    if ( negatedEntities.length !== 0 ) { stats.filtersWithNegatedEntity += 1; }
    const entities = domains.filter(d => d.startsWith('~') === false && isEntity(d));
    if ( entities.length === 0 ) { return; }
    // Keep only what the static rule cannot cover: the positive entities
    // (as placeholder hostnames) plus plain exclusions.
    const kept = entities.map(d => d.slice(0, -2) + PLACEHOLDER)
        .concat(domains.filter(d => d.startsWith('~') && isEntity(d) === false));
    stats.filters += 1;
    return `${m[1]}${kept.join('|')}${m[3]}`;
}

const dir = `${out}/hybrid/entity`;
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const index = { schema: 1, placeholder: PLACEHOLDER, rulesets: {} };
const allNames = new Set();
const byRuleset = {};
for ( const r of rulesets ) {
    const file = `${snap}/chromium/${r.id}`;
    if ( existsSync(file) === false ) { continue; }
    const stats = { filters: 0, filtersWithNegatedEntity: 0, rules: 0, skippedUnsupported: 0, skippedAction: 0, skippedRegex: 0, entityConditions: 0 };
    const lines = sfp.utils.preparser.prune(readFileSync(file, 'utf8'), env).split(/\r?\n/);
    const picked = [];
    for ( const raw of lines ) {
        const line = rewrite(raw.trim(), stats);
        if ( line ) { picked.push(line); }
    }
    const templates = [];
    if ( picked.length !== 0 ) {
        const result = await dnrRulesetFromRawLists([ { name: r.id, text: picked.join('\n') } ], { env });
        for ( const rule of result.network.ruleset ) {
            const inits = rule.condition?.initiatorDomains;
            if ( Array.isArray(inits) === false || inits.every(d => d.endsWith(PLACEHOLDER)) === false ) { continue; }
            if ( rule._error ) { stats.skippedUnsupported += 1; continue; }
            if ( SAFE_ACTIONS.has(rule.action?.type) === false ) { stats.skippedAction += 1; continue; }
            if ( rule.condition.regexFilter !== undefined ) { stats.skippedRegex += 1; continue; }
            const names = inits.map(d => d.slice(0, -PLACEHOLDER.length)).sort();
            const condition = { ...rule.condition };
            delete condition.initiatorDomains;
            templates.push({ names, rule: { priority: rule.priority, action: rule.action, condition } });
            stats.entityConditions += names.length;
            for ( const n of names ) { allNames.add(n); }
        }
    }
    stats.rules = templates.length;
    index.rulesets[r.id] = stats;
    if ( templates.length !== 0 ) { byRuleset[r.id] = templates; }
}
const names = [ ...allNames ].sort();
index.names = names.length;
writeFileSync(`${dir}/index.json`, JSON.stringify(index, null, 1) + '\n');
// One JS module, imported statically by the service worker: the navigation
// filters must be registered synchronously at start-up, and having the
// templates in memory keeps the time between a navigation and the rule being
// installed as short as possible.
writeFileSync(`${dir}/data.js`,
    '// Generated by tools/build-entity-rules.mjs. Do not edit.\n' +
    `export const ENTITY_DATA_ID = ${JSON.stringify(createHash('sha256').update(JSON.stringify(byRuleset)).digest('hex').slice(0, 16))};\n` +
    `export const ENTITY_NAMES = ${JSON.stringify(names)};\n` +
    `export const ENTITY_RULES = ${JSON.stringify(byRuleset)};\n`);
const tot = k => Object.values(index.rulesets).reduce((a, s) => a + s[k], 0);
console.log(`entity-rules: ${tot('filters')} filters -> ${tot('rules')} rule templates, ${names.length} distinct names; skipped ${tot('skippedAction')} (action), ${tot('skippedRegex')} (regex), ${tot('skippedUnsupported')} (unsupported); ${tot('filtersWithNegatedEntity')} filters with negated entities not handled`);
