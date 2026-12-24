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
        // As stored by the engine: a name that is not in its canonical lower-case
        // form never matches a page there, so it must not be enforced here either.
        if ( m[2] !== '*' && m[2] !== m[2].toLowerCase() ) { continue; }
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
        if ( next[name] >= 19990 ) { return; }      // the id sub-range of one switch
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
// Hostnames that cannot be written as a match pattern (IPv6 literals) are left out.
const expressible = hn => hn === '*' || /^[a-z0-9._-]+$/.test(hn);
const isBelow = (a, b) => a !== b && (b === '*' || a.endsWith(`.${b}`));

const cleanRegions = regions => (regions ?? []).filter(r => expressible(r.host)).map(r => ({ host: r.host, except: r.except.filter(expressible) }));

// no-cosmetic-filtering: keep the scripts that `isCss` picks away from every
// region, and bring them back, as separate registrations, on the hostnames that
// were switched back on inside a region.
function applyCosmeticPlan(toAdd, regions, isCss) {
    const cosmetic = cleanRegions(regions);
    if ( cosmetic.length === 0 ) { return toAdd; }
    const global = cosmetic.find(r => r.host === '*');
    const local = cosmetic.filter(r => r.host !== '*');
    const localHosts = local.map(r => r.host);
    const added = [];
    for ( let i = toAdd.length - 1; i >= 0; i-- ) {
        const d = toAdd[i];
        if ( isCss(d) === false ) { continue; }
        const original = { matches: [ ...d.matches ], excludeMatches: [ ...(d.excludeMatches ?? []) ] };
        const everywhere = original.matches.includes('<all_urls>') || original.matches.includes('*://*/*');
        const hostOf = m => /^\*:\/\/\*\.([^/]+)\/\*$/.exec(m)?.[1];
        const covers = hn => everywhere || original.matches.some(m => { const h = hostOf(m); return h !== undefined && (hn === h || hn.endsWith(`.${h}`)); });
        // The part of a hostname's subtree where the script was registered: the
        // hostname itself when the script covers it, else the script's own
        // narrower hostnames below it.
        const within = hn => covers(hn) ? [ pattern(hn) ] : original.matches.filter(m => { const h = hostOf(m); return h !== undefined && isBelow(h, hn); });
        // Where the script may still run: outside every region...
        let keep = true;
        if ( global ) {
            const allowed = [ ...new Set(global.except.flatMap(within)) ];
            if ( allowed.length === 0 ) { keep = false; } else { d.matches = allowed; }
        }
        if ( keep ) {
            const ex = [ ...new Set([ ...original.excludeMatches, ...localHosts.map(pattern) ]) ];
            if ( ex.length !== 0 ) { d.excludeMatches = ex; }
        } else {
            toAdd.splice(i, 1);
        }
        // ...and on each hostname switched back on inside a local region.
        let n = 0;
        for ( const r of local ) {
            for ( const back of r.except ) {
                const matches = within(back);
                if ( matches.length === 0 ) { continue; }
                const ex = [ ...new Set([ ...original.excludeMatches, ...localHosts.filter(h => isBelow(h, back)).map(pattern) ]) ];
                added.push({ ...d, id: `${d.id}-hybrid-${n++}`, matches, ...(ex.length ? { excludeMatches: ex } : { excludeMatches: undefined }) });
            }
        }
    }
    for ( const c of added ) { if ( c.excludeMatches === undefined ) { delete c.excludeMatches; } toAdd.push(c); }
    return toAdd;
}

// The user scripts uBO Lite makes from "My filters" and from imported lists:
// `<list>-css-specific` carries the cosmetic filters, the others are scriptlets.
export function applyPlanToUserScripts(toAdd, plan) {
    return applyCosmeticPlan(toAdd, plan['no-cosmetic-filtering'], d => typeof d.id === 'string' && /-css-/.test(d.id));
}

// Apply the plan to the list of content scripts uBO Lite is about to register.
// `trusted` holds the hostnames with no filtering at all: nothing of ours runs there.
export function applyPlanToContentScripts(toAdd, plan, trusted = []) {
    const trustedPatterns = trusted.filter(h => h !== 'all-urls' && h !== '*' && expressible(h)).map(pattern);
    const clean = cleanRegions;
    applyCosmeticPlan(toAdd, plan['no-cosmetic-filtering'], d => typeof d.id === 'string' && d.id.startsWith('css-'));
    // Our own scripts: one registration per region, so that a hostname switched
    // on again below a switched-off one is not lost to the latter's exclusion.
    const own = (id, regions, directive) => {
        clean(regions).forEach((r, i) => {
            const excludeMatches = [ ...new Set([ ...r.except.map(pattern), ...trustedPatterns ]) ];
            toAdd.push({ id: `${id}-${i}`, matches: [ pattern(r.host) ], ...(excludeMatches.length ? { excludeMatches } : {}), ...directive });
        });
    };
    // Top frame only: like uBlock Origin, the switch is decided by the site shown in the tab.
    own('hybrid-noscript', plan['no-scripting'], { js: [ '/hybrid/cs/vapi-min.js', '/hybrid/cs/noscript-spoof.js' ], runAt: 'document_idle', allFrames: false });
    own('hybrid-click-watch', plan['no-popups'], { js: [ '/hybrid/cs/click-watch.js' ], runAt: 'document_start', allFrames: false });
    return toAdd;
}
