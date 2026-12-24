/*
    uBO Hybrid — dynamic URL filtering rules ("context url type action"), as in
    uBlock Origin's url-net-filtering.js, compiled to DNR rules.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    A rule applies to requests of the given type (or any type, `*`) whose
    address starts with the rule's URL, made by pages of the context hostname
    and of hostnames below it (`*`: any page).

    Which rule wins, upstream (evaluateZ): the most specific context first; in
    one context, a rule for the exact type before one for `*`; among those, the
    longest URL. Here this order becomes the DNR priority, so the browser picks
    the same rule.

    block  -> DNR block.
    allow  -> DNR allow, above the firewall rules and everything in the lists.
    noop   -> upstream: "stop here and let the lists decide". DNR has no action
              that overrules some rules and not others, so a noop rule cannot be
              enforced; it is kept in the text and reported.
*/

export const URL_ID_BASE = 6900000;
export const URL_ID_END = 6999999;
// Above dynamic hostname rules (1,900,000), below the per-site switches (1,950,000).
export const URL_PRIORITY_BASE = 1910000;
const LENGTH_RANKS = 2048;
const MAX_DEPTH = 7;

// The request types of the browser, which are the names upstream's rules use.
export const URL_RULE_TYPES = [ 'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest', 'ping', 'csp_report', 'media', 'websocket', 'webtransport', 'webbundle', 'other' ];
const KNOWN = new Set(URL_RULE_TYPES);
const ACTION_NAMES = { 1: 'block', 2: 'allow', 3: 'noop' };

const escapeRegex = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const toASCII = hn => { try { return new URL(`http://${hn}/`).hostname; } catch { return hn; } };

// A line that is meant as a URL rule (whether or not it is a valid one).
export const looksLikeUrlRule = parts => parts.length === 4 && parts[1].indexOf('://') > 0;

export function compileUrlRules(engine) {
    const report = { rules: [], unsupported: [], accepted: 0 };
    const entries = [];
    for ( const [ key, list ] of engine.rules ) {
        const hn = key.slice(0, key.indexOf(' '));
        const type = key.slice(key.lastIndexOf(' ') + 1);
        for ( const { url, action } of list ) { entries.push({ hn, type, url, action, line: `${hn} ${url} ${type} ${ACTION_NAMES[action]}` }); }
    }
    entries.sort((a, b) => a.line < b.line ? -1 : a.line > b.line ? 1 : 0);
    const lengths = [ ...new Set(entries.map(e => e.url.length)) ].sort((a, b) => a - b);
    const rankOf = new Map(lengths.map((n, i) => [ n, i ]));
    let id = URL_ID_BASE;
    for ( const e of entries ) {
        const skip = reason => { report.unsupported.push({ line: e.line, reason }); };
        if ( e.action === 3 ) { skip('a noop URL rule cannot be enforced by the browser\'s rules'); continue; }
        if ( e.type !== '*' && KNOWN.has(e.type) === false ) { skip('not a request type of this browser'); continue; }
        if ( /[^\x21-\x7e]/.test(e.url) ) { skip('the URL has characters a request address never has'); continue; }
        const context = e.hn === '*' ? '*' : toASCII(e.hn);
        if ( context !== '*' && /^[a-z0-9_.-]+$/.test(context) === false ) { skip('the context is not a hostname'); continue; }
        if ( rankOf.get(e.url.length) >= LENGTH_RANKS || id > URL_ID_END ) { skip('too many URL rules'); continue; }
        const depth = e.hn === '*' ? 0 : Math.min(e.hn.split('.').length, MAX_DEPTH);
        const condition = { resourceTypes: e.type === '*' ? URL_RULE_TYPES.slice() : [ e.type ], isUrlFilterCaseSensitive: true };
        // `*`, `^` and `|` mean something in a urlFilter and cannot be escaped there.
        if ( /[*^|]/.test(e.url) ) { condition.regexFilter = `^${escapeRegex(e.url)}`; }
        else { condition.urlFilter = `|${e.url}`; }
        if ( context !== '*' ) { condition.topDomains = [ context ]; }
        report.rules.push({
            id: id++,
            priority: URL_PRIORITY_BASE + (depth * 2 + (e.type !== '*' ? 1 : 0)) * LENGTH_RANKS + rankOf.get(e.url.length),
            action: { type: e.action === 1 ? 'block' : 'allow' },
            condition,
        });
        report.accepted += 1;
    }
    return report;
}
