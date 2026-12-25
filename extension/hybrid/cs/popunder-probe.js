/*
    uBO Hybrid — runs in a top-level document just before uBO Lite's own
    js/scripting/prevent-popup.js, with the same data: tells the background
    when a popup filter that names this document's host applies to it. The
    background closes the tab only if it is the old tab of a popunder.
    The two searches are uBO Lite's (js/scripting/prevent-popup.js, GPLv3),
    except that each hostname is searched in the whole list and that an
    excluded target is tested for being found.
    Unofficial; not affiliated with uBlock Origin. License: GPL-3.0-or-later.
*/
(( ) => {
    if ( self !== self.top ) { return; }
    const details = self.preventPopupDetails;
    const docloc = self.preventPopupTarget;
    if ( Array.isArray(details) === false || docloc === undefined ) { return; }
    const href = docloc.href;
    const targets = docloc.hostname.split('.').map((e, i, a) => a.slice(i).join('.'));
    const hostnameSearch = hostnames => {
        let l = 0, i = 0, d = 0;
        let r = hostnames.length;
        let candidate;
        for ( const target of targets ) {
            while ( l < r ) {
                i = l + r >>> 1;
                candidate = hostnames[i];
                d = target.length - candidate.length;
                if ( d === 0 ) {
                    if ( target === candidate ) { return i; }
                    d = target < candidate ? -1 : 1;
                }
                if ( d < 0 ) { r = i; } else { l = i + 1; }
            }
            l = 0;
            r = hostnames.length;
        }
        return -1;
    };
    const regexSearch = regexes => {
        for ( let i = 0; i < regexes.length; i += 2 ) {
            if ( href.includes(regexes[i+0]) === false ) { continue; }
            for ( const entry of JSON.parse(regexes[i+1]) ) {
                if ( entry.xto && hostnameSearch(entry.xto) !== -1 ) { continue; }
                if ( entry.to && hostnameSearch(entry.to) === -1 ) { continue; }
                if ( new RegExp(entry.re, entry.f).test(href) ) { return i; }
            }
        }
        return -1;
    };
    // Only filters that name the host: uBlock Origin leaves broad ones out here.
    if ( details.some(({ block }) => hostnameSearch(block.hostnames) !== -1) === false ) { return; }
    if ( details.some(({ allow }) => hostnameSearch(allow.hostnames) !== -1 || regexSearch(allow.regexes) !== -1) ) { return; }
    try { chrome.runtime.sendMessage({ what: 'hybrid:popunder:hostMatch' }).catch(( ) => {}); } catch { }
})();
