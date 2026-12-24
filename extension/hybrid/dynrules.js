/*
    uBO Hybrid — dynamic filtering rules ("My rules") compiled to DNR.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    Input: uBlock Origin dynamic filtering rules, one per line:
        <source hostname|*> <destination hostname|*> <type> <block|allow|noop>
    Output: declarativeNetRequest rules with the same effect.

    The meaning of a rule set is not re-implemented here. The rules are loaded
    into upstream's own DynamicHostRuleFiltering engine, and that engine is
    asked what it decides for every combination that the rules can tell apart
    (source, destination, party, resource type). Each decision that is "block"
    or "allow" becomes a DNR rule; "noop" and "no rule" become nothing, which
    leaves the request to the static rulesets exactly as in uBO.

    Inline scripts are not requests. Like uBO, a "block" decision for the
    `inline-script` pseudo-type becomes a Content-Security-Policy response
    header on the document (here through a DNR modifyHeaders rule).

    Not expressible this way and therefore reported as unsupported:
      - hostname switches (`no-scripting: example.com true`) and URL rules
    Known difference: DNR decides first/third party from the request's
    initiator (the frame), uBO from the tab's hostname. They agree for requests
    made by the top document.
*/

// Above static rulesets and user DNR rules (uBO Lite: +1,000,000), below the
// trusted-site directive (2,000,000): a trusted site is not filtered at all.
export const DYNAMIC_PRIORITY = 1900000;
// Rule IDs reserved for this feature (uBO Lite: below 5,000,000 and from
// 8,000,000; entity-domain rules: 7,000,000–7,999,999).
export const DYNAMIC_ID_BASE = 6000000;
export const DYNAMIC_ID_END = 6999999;
// The upper part of the range belongs to URL rules (urlrules.js).
const FIREWALL_ID_END = 6899999;

// Everything except main_frame: like uBO, dynamic filtering does not block
// the navigation itself.
const RESOURCE_TYPES = [
    'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object',
    'xmlhttprequest', 'ping', 'csp_report', 'media', 'websocket',
    'webtransport', 'webbundle', 'other',
];
const ACTIONS = { 1: 'block', 2: 'allow' };
// Same policy uBlock Origin injects (µb.cspNoInlineScript).
const CSP_NO_INLINE_SCRIPT = "script-src 'unsafe-eval' * blob: data:";

const isSubdomainOf = (a, b) => a.length > b.length && a.endsWith(`.${b}`);

// The part of upstream's evaluateCellZY() that deals with rules whose
// destination is `*`, in upstream's order of precedence. (The destination-
// specific part is handled separately because DNR needs it as its own rule.)
function typedDecision(engine, src, thirdParty, type) {
    const z = t => engine.evaluateCellZ(src, '*', t);
    let r;
    if ( thirdParty ) {
        if ( type === 'script' ) { if ( (r = z('3p-script')) !== 0 ) { return r; } }
        else if ( type === 'sub_frame' || type === 'object' ) { if ( (r = z('3p-frame')) !== 0 ) { return r; } }
        if ( (r = z('3p')) !== 0 ) { return r; }
    } else if ( type === 'script' ) {
        if ( (r = z('1p-script')) !== 0 ) { return r; }
    }
    if ( type === 'image' || type === 'inline-script' ) { if ( (r = z(type)) !== 0 ) { return r; } }
    return z('*');
}

export function compileDynamicRules(text, DynamicHostRuleFiltering) {
    const engine = new DynamicHostRuleFiltering();
    const report = { accepted: 0, rejected: [], unsupported: [], rules: [] };
    const srcs = new Set();
    const dests = new Set();
    for ( const rawLine of String(text).split(/\r?\n/) ) {
        const line = rawLine.trim();
        if ( line === '' || line.startsWith('#') || line.startsWith('!') ) { continue; }
        const parts = line.split(/\s+/);
        if ( parts[0].endsWith(':') ) { report.unsupported.push({ line, reason: 'hostname switch' }); continue; }
        if ( parts.length >= 2 && parts[1].includes('/') ) { report.unsupported.push({ line, reason: 'URL rule' }); continue; }
        if ( engine.addFromRuleParts(parts) !== true ) { report.rejected.push(line); continue; }
        report.accepted += 1;
    }
    // toArray() gives hostnames in Unicode; the engine's cells and DNR both want
    // the ASCII (punycode) form.
    const toASCII = hn => { try { return new URL(`http://${hn}/`).hostname; } catch { return hn; } };
    for ( const rule of engine.toArray() ) {
        const [ src, dest ] = rule.split(/\s+/);
        if ( src !== '*' ) { srcs.add(toASCII(src)); }
        if ( dest !== '*' ) { dests.add(toASCII(dest)); }
    }

    let id = DYNAMIC_ID_BASE;
    const emit = (action, condition) => {
        if ( id > FIREWALL_ID_END ) { throw new Error('too many dynamic filtering rules'); }
        report.rules.push({ id: id++, priority: DYNAMIC_PRIORITY, action: { type: action }, condition });
    };
    const emitNoInlineScript = condition => {
        if ( id > FIREWALL_ID_END ) { throw new Error('too many dynamic filtering rules'); }
        report.rules.push({
            id: id++, priority: DYNAMIC_PRIORITY, condition,
            action: { type: 'modifyHeaders', responseHeaders: [ { header: 'content-security-policy', operation: 'append', value: CSP_NO_INLINE_SCRIPT } ] },
        });
    };
    // The source cell a page hostname belongs to: the most specific named source.
    const cellOf = hostname => [ ...srcs ].filter(s => hostname === s || isSubdomainOf(hostname, s))
        .sort((a, b) => b.length - a.length)[0] ?? '*';

    // One "cell" per source that the rules name, plus `*` for every other site.
    // A page belongs to the most specific source that matches its hostname.
    for ( const src of [ '*', ...[ ...srcs ].sort() ] ) {
        const top = {};
        const moreSpecific = [ ...srcs ].filter(s => src === '*' || isSubdomainOf(s, src)).sort();
        if ( src !== '*' ) { top.topDomains = [ src ]; }
        if ( moreSpecific.length !== 0 ) { top.excludedTopDomains = moreSpecific; }
        const repSrc = src === '*' ? 'ubh-any-source.invalid' : src;

        // Destinations with their own decision for this source.
        const own = new Map();
        for ( const d of dests ) {
            const v = engine.evaluateCellZ(repSrc, d, '*');
            if ( v !== 0 ) { own.set(d, v); }
        }
        const ownDests = [ ...own.keys() ].sort();
        for ( const [ d, v ] of [ ...own ].sort((a, b) => a[0] < b[0] ? -1 : 1) ) {
            if ( ACTIONS[v] === undefined ) { continue; }      // noop: static rulesets decide
            const condition = { ...top, requestDomains: [ d ], resourceTypes: RESOURCE_TYPES };
            const narrower = ownDests.filter(x => isSubdomainOf(x, d));
            if ( narrower.length !== 0 ) { condition.excludedRequestDomains = narrower; }
            emit(ACTIONS[v], condition);
        }

        // Rules for any destination, by party and resource type.
        const groups = new Map();      // `${action}|${party}` -> [types]
        for ( const party of [ 'firstParty', 'thirdParty' ] ) {
            for ( const type of RESOURCE_TYPES ) {
                const v = typedDecision(engine, repSrc, party === 'thirdParty', type);
                if ( ACTIONS[v] === undefined ) { continue; }
                const key = `${ACTIONS[v]}|${party}`;
                if ( groups.has(key) === false ) { groups.set(key, []); }
                groups.get(key).push(type);
            }
        }
        for ( const action of [ 'block', 'allow' ] ) {
            const first = groups.get(`${action}|firstParty`) ?? [];
            const third = groups.get(`${action}|thirdParty`) ?? [];
            const both = first.filter(t => third.includes(t));
            const variants = [
                [ undefined, both ],
                [ 'firstParty', first.filter(t => both.includes(t) === false) ],
                [ 'thirdParty', third.filter(t => both.includes(t) === false) ],
            ];
            for ( const [ party, types ] of variants ) {
                if ( types.length === 0 ) { continue; }
                const condition = { ...top, resourceTypes: types };
                if ( party ) { condition.domainType = party; }
                if ( ownDests.length !== 0 ) { condition.excludedRequestDomains = ownDests; }
                emit(action, condition);
            }
        }

        // Inline scripts in the top document. uBO evaluates them with the page
        // as both source and destination, so a destination-specific rule for
        // the page's own hostname counts. The cell is split into regions that
        // such rules can tell apart.
        const regions = [ src, ...ownDests.filter(d => src === '*' || isSubdomainOf(d, src)) ]
            .filter(h => h === '*' || cellOf(h) === src);
        for ( const h of regions ) {
            const rep = h === '*' ? repSrc : h;
            if ( engine.evaluateCellZY(rep, rep, 'inline-script') !== 1 ) { continue; }
            const condition = { resourceTypes: [ 'main_frame' ] };
            if ( h !== '*' ) { condition.requestDomains = [ h ]; }
            const carvedOut = [ ...new Set([ ...srcs, ...ownDests ]) ]
                .filter(x => x !== h && (h === '*' || isSubdomainOf(x, h)))
                .filter(x => srcs.has(x) || regions.includes(x)).sort();
            if ( carvedOut.length !== 0 ) { condition.excludedRequestDomains = carvedOut; }
            emitNoInlineScript(condition);
        }
        // Inline scripts in frames of pages in this cell: source is the tab,
        // destination the frame. Frames whose own request is blocked need none.
        for ( const party of [ 'firstParty', 'thirdParty' ] ) {
            if ( typedDecision(engine, repSrc, party === 'thirdParty', 'inline-script') !== 1 ) { continue; }
            if ( typedDecision(engine, repSrc, party === 'thirdParty', 'sub_frame') === 1 ) { continue; }
            const condition = { ...top, resourceTypes: [ 'sub_frame' ], domainType: party };
            if ( ownDests.length !== 0 ) { condition.excludedRequestDomains = ownDests; }
            emitNoInlineScript(condition);
        }
        for ( const d of ownDests ) {
            if ( own.get(d) === 1 ) { continue; }               // the frame itself is blocked
            if ( engine.evaluateCellZY(repSrc, d, 'inline-script') !== 1 ) { continue; }
            emitNoInlineScript({ ...top, resourceTypes: [ 'sub_frame' ], requestDomains: [ d ], excludedRequestDomains: ownDests.filter(x => isSubdomainOf(x, d)) });
        }
    }
    for ( const rule of report.rules ) {
        if ( rule.condition.excludedRequestDomains?.length === 0 ) { delete rule.condition.excludedRequestDomains; }
    }
    return report;
}
