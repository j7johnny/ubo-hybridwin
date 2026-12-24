/*
    uBO Hybrid — per-site switches, compiled for the browser.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.

    The switches themselves live in upstream's HnSwitches object. A switch is
    inherited by subdomains and a more specific entry wins (evaluateZ). That
    is flattened here into "regions": each hostname set to true, minus the
    hostnames below it that are set to false. Regions become declarative rules
    and match patterns for content scripts.
*/

export const SWITCH_ID_BASE = 5100000;
export const SWITCH_ID_END = 5199999;
export const SWITCH_PRIORITY = 1950000;    // above dynamic filtering, below the trusted-site rule
export const SWITCH_NAMES = [ 'no-popups', 'no-large-media', 'no-cosmetic-filtering', 'no-remote-fonts', 'no-scripting', 'no-csp-reports' ];
// Same policy uBlock Origin adds for this switch (hidden setting noScriptingCSP).
export const CSP_NO_SCRIPTING = 'script-src http: https:';
// uBlock Origin's default for "block media elements larger than": 50 KB.
export const LARGE_MEDIA_KB = 50;
// ID sub-ranges, so that a matched rule tells which switch it belongs to.
const KIND_OFFSET = { 'no-remote-fonts': 0, 'no-scripting': 20000, 'no-large-media': 40000, 'no-csp-reports': 60000 };

const toASCII = hn => { try { return new URL(`http://${hn}/`).hostname; } catch { return hn; } };
const isSubdomainOf = (a, b) => a.length > b.length && a.endsWith(`.${b}`);

export function switchFromRuleId(id) {
    if ( id < SWITCH_ID_BASE || id > SWITCH_ID_END ) { return null; }
    const off = id - SWITCH_ID_BASE;
    return off >= 60000 ? 'no-csp-reports' : off >= 40000 ? 'no-large-media' : off >= 20000 ? 'no-scripting' : 'no-remote-fonts';
}

// Content-Length values (decimal text) below `kb` KB, as DNR header patterns,
// where '?' stands for zero or one character. A rule that excludes these
// matches every response whose declared length is `kb` KB or more.
export function smallerThanPatterns(kb) {
    const limit = String(kb * 1024);                 // first length that is blocked
    const out = [ '?'.repeat(limit.length - 1) ];    // anything with fewer digits
    for ( let i = 0; i < limit.length; i++ ) {
        const digit = Number(limit[i]);
        for ( let d = i === 0 ? 1 : 0; d < digit; d++ ) {
            out.push(limit.slice(0, i) + String(d) + '?'.repeat(limit.length - i - 1));
        }
    }
    return out;
}

// regions: Map(switch name -> [ { host: '*' | hostname, except: [ hostnames ] } ])
export function switchRegions(switches) {
    const on = new Map(), off = new Map();
    const unsupported = [];
    for ( const line of switches.toArray() ) {
        const m = /^([a-z-]+):\s+(\S+)\s+(true|false)$/.exec(line);
        if ( m === null ) { continue; }
        if ( SWITCH_NAMES.includes(m[1]) === false ) { unsupported.push(line); continue; }
        const target = m[3] === 'true' ? on : off;
        if ( target.has(m[1]) === false ) { target.set(m[1], []); }
        target.get(m[1]).push(m[2] === '*' ? '*' : toASCII(m[2]));
    }
    const regions = new Map();
    for ( const [ name, hosts ] of on ) {
        const offs = (off.get(name) ?? []).filter(h => h !== '*');
        regions.set(name, hosts.map(host => ({
            host,
            except: offs.filter(o => host === '*' || isSubdomainOf(o, host)),
        })));
    }
    return { regions, unsupported };
}

export function compileSwitches(switches, { largeMediaKB = LARGE_MEDIA_KB } = {}) {
    const { regions, unsupported } = switchRegions(switches);
    const rules = [];
    const next = { 'no-remote-fonts': 0, 'no-scripting': 0, 'no-large-media': 0, 'no-csp-reports': 0 };
    const emit = (name, action, condition) => {
        rules.push({ id: SWITCH_ID_BASE + KIND_OFFSET[name] + next[name]++, priority: SWITCH_PRIORITY, action, condition });
    };
    // Requests made by pages of the region (any frame of a tab showing the site).
    const inPages = r => ({
        ...(r.host !== '*' ? { topDomains: [ r.host ] } : {}),
        ...(r.except.length ? { excludedTopDomains: r.except } : {}),
    });
    // The top-level document of the region itself.
    const documents = r => ({
        resourceTypes: [ 'main_frame' ],
        ...(r.host !== '*' ? { requestDomains: [ r.host ] } : {}),
        ...(r.except.length ? { excludedRequestDomains: r.except } : {}),
    });
    const csp = { type: 'modifyHeaders', responseHeaders: [ { header: 'content-security-policy', operation: 'append', value: CSP_NO_SCRIPTING } ] };
    for ( const r of regions.get('no-remote-fonts') ?? [] ) {
        emit('no-remote-fonts', { type: 'block' }, { resourceTypes: [ 'font' ], ...inPages(r) });
    }
    for ( const r of regions.get('no-csp-reports') ?? [] ) {
        emit('no-csp-reports', { type: 'block' }, { resourceTypes: [ 'csp_report' ], ...inPages(r) });
    }
    for ( const r of regions.get('no-scripting') ?? [] ) {
        emit('no-scripting', { type: 'block' }, { resourceTypes: [ 'script' ], ...inPages(r) });
        emit('no-scripting', csp, documents(r));
        emit('no-scripting', csp, { resourceTypes: [ 'sub_frame' ], ...inPages(r) });
    }
    for ( const r of regions.get('no-large-media') ?? [] ) {
        emit('no-large-media', { type: 'block' }, {
            resourceTypes: [ 'image', 'media' ], ...inPages(r),
            responseHeaders: [ largeMediaKB === 0
                ? { header: 'content-length' }
                : { header: 'content-length', excludedValues: smallerThanPatterns(largeMediaKB) } ],
        });
    }
    // What content scripts need: plain data, comparable as JSON.
    const plan = {};
    for ( const name of [ 'no-cosmetic-filtering', 'no-scripting', 'no-popups' ] ) {
        plan[name] = (regions.get(name) ?? []).map(r => ({ host: r.host, except: [ ...r.except ].sort() }))
            .sort((a, b) => a.host < b.host ? -1 : a.host > b.host ? 1 : 0);
    }
    return { rules, plan, unsupported, count: [ ...regions.values() ].reduce((n, list) => n + list.length, 0) };
}

const pattern = hn => hn === '*' ? '<all_urls>' : `*://*.${hn}/*`;

// Apply the plan to the list of content scripts uBO Lite is about to register.
// `trusted` holds the hostnames with no filtering at all: nothing of ours runs there.
export function applyPlanToContentScripts(toAdd, plan, trusted = []) {
    const trustedPatterns = trusted.filter(h => h !== 'all-urls' && h !== '*').map(pattern);
    // no-cosmetic-filtering: keep uBO Lite's css-* scripts away from the region.
    const cosmetic = plan['no-cosmetic-filtering'] ?? [];
    if ( cosmetic.length !== 0 ) {
        const isCss = d => typeof d.id === 'string' && d.id.startsWith('css-');
        const global = cosmetic.find(r => r.host === '*');
        const clones = [];
        for ( let i = toAdd.length - 1; i >= 0; i-- ) {
            const d = toAdd[i];
            if ( isCss(d) === false ) { continue; }
            if ( global ) {
                // Off everywhere except where it was switched back on.
                const everywhere = d.matches.includes('<all_urls>') || d.matches.includes('*://*/*');
                const keep = global.except.filter(h => everywhere || d.matches.includes(pattern(h)));
                if ( keep.length === 0 ) { toAdd.splice(i, 1); continue; }
                d.matches = keep.map(pattern);
                continue;
            }
            const before = d.excludeMatches ?? [];
            d.excludeMatches = [ ...new Set([ ...before, ...cosmetic.map(r => pattern(r.host)) ]) ];
            // A hostname switched back on below a switched-off one needs its own copy.
            const back = cosmetic.flatMap(r => r.except);
            if ( back.length !== 0 ) {
                clones.push({ ...d, id: `${d.id}-hybrid-on`, matches: back.map(pattern), excludeMatches: before.length ? before : undefined });
            }
        }
        for ( const c of clones ) { if ( c.excludeMatches === undefined ) { delete c.excludeMatches; } toAdd.push(c); }
    }
    const own = (id, regions, directive) => {
        if ( regions.length === 0 ) { return; }
        const matches = [ ...new Set(regions.map(r => pattern(r.host))) ];
        const excludeMatches = [ ...new Set([ ...regions.flatMap(r => r.except).map(pattern), ...trustedPatterns ]) ];
        toAdd.push({ id, matches, ...(excludeMatches.length ? { excludeMatches } : {}), ...directive });
    };
    own('hybrid-noscript', plan['no-scripting'] ?? [], { js: [ '/hybrid/cs/vapi-min.js', '/hybrid/cs/noscript-spoof.js' ], runAt: 'document_idle', allFrames: true });
    own('hybrid-click-watch', plan['no-popups'] ?? [], { js: [ '/hybrid/cs/click-watch.js' ], runAt: 'document_start', allFrames: false });
    return toAdd;
}
