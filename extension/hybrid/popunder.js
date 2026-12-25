/*
    uBO Hybrid — popunders: pure functions (also used by the unit tests).
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    A "popunder" is the tab a page leaves behind when it opens itself again in
    a new tab and sends the old tab to an advertiser. uBlock Origin closes the
    old tab (src/js/tab.js, popunderMatch) when a filter of type `popunder`
    matches the old tab's new address, in the context of the new tab's site.
    This file holds those filters' logic; the filters themselves are extracted
    from the lists when the extension is built (tools/build-shadow-data.mjs),
    and the unit tests compare the outcome with uBlock Origin's own engine.

    Upstream's code has a second condition (a `popup` filter that touches the
    host of the old tab's new address). As measured with uBlock Origin 1.78.2
    on Firefox it does not close anything (differential case PU-001; in
    mapPopunderResult() the test `fctxt.filter !== 'static'` compares an
    object with a string and so always bails out). This build follows what the
    reference does, not what that code was meant to do.
*/

// A filter line -> { to, p3, from, allow }, or undefined if it is not a
// popunder filter, or null if it is one this build cannot represent.
//   to    hostname the old tab's new address must be at or under; null = any
//   p3    the address must be third-party to the new tab's site
//   from  hostnames ("name.*" for any suffix) of the new tab's site; null = any
export function parsePopunderFilter(line) {
    const text = line.trim();
    if ( text === '' || text.startsWith('!') || /#[@?$%]?#/.test(text) ) { return; }
    const at = text.lastIndexOf('$');
    if ( at === -1 ) { return; }
    const options = text.slice(at + 1).split(',');
    if ( options.includes('popunder') === false ) { return; }
    let pattern = text.slice(0, at);
    const allow = pattern.startsWith('@@');
    if ( allow ) { pattern = pattern.slice(2); }
    const out = { to: null, p3: false, from: null, allow };
    if ( pattern !== '' && pattern !== '*' ) {
        const m = /^\|\|([a-z0-9.-]+)\^$/.exec(pattern);
        if ( m === null ) { return null; }
        out.to = m[1];
    }
    for ( const option of options ) {
        if ( option === 'popunder' || option === 'popup' ) { continue; }
        if ( option === '3p' || option === 'third-party' ) { out.p3 = true; continue; }
        const d = /^(?:domain|from)=(.+)$/.exec(option);
        if ( d === null ) { return null; }
        const names = d[1].split('|');
        if ( names.some(n => /^[a-z0-9.-]+(\.\*)?$/.test(n) === false) ) { return null; }
        out.from = names;
    }
    return out;
}

const under = (hostname, name) => hostname === name || hostname.endsWith(`.${name}`);

// "name.*": the name followed by any public suffix. Without the suffix list at
// hand: the label must be the one right before what `domainOf` calls the suffix.
function entityMatch(hostname, domain, entity) {
    const base = entity.slice(0, -2);
    const label = domain.slice(0, domain.indexOf('.'));
    if ( label === '' ) { return false; }
    const prefix = hostname.slice(0, hostname.length - domain.length) + label;
    return under(prefix, base);
}

// site: { hostname, domain } of the new tab; target: the same for the old
// tab's new address. Exceptions win, as everywhere.
export function popunderVerdict(filters, site, target) {
    return popunderMatch(filters, site, target)?.allow === false;
}

// The filter that decides: an exception if one applies, else the first that
// blocks, else undefined.
export function popunderMatch(filters, site, target) {
    let block;
    for ( const f of filters ) {
        if ( f.to !== null && under(target.hostname, f.to) === false ) { continue; }
        if ( f.p3 && target.domain === site.domain ) { continue; }
        if ( f.from !== null ) {
            const hit = f.from.some(n => n.endsWith('.*') ? entityMatch(site.hostname, site.domain, n) : under(site.hostname, n));
            if ( hit === false ) { continue; }
        }
        if ( f.allow ) { return f; }
        block ??= f;
    }
    return block;
}
