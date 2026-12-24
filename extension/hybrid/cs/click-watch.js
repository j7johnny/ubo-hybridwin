// uBO Hybrid: for the "no popups" switch. As in uBlock Origin's content
// script, tell the background which link the user just pressed, so that a new
// tab opened for exactly that link is not treated as a popup.
// Runs only on sites where the switch is on. GPL-3.0-or-later.
(( ) => {
    if ( self.hybridClickWatch ) { return; }
    self.hybridClickWatch = true;
    document.addEventListener('mousedown', ev => {
        if ( ev.isTrusted === false ) { return; }
        const elem = ev.target instanceof Element ? ev.target.closest('a[href]') : null;
        if ( elem === null || typeof elem.href !== 'string' ) { return; }
        try { chrome.runtime.sendMessage({ what: 'hybrid:switch:click', url: elem.href || '' }).catch(( ) => {}); } catch { /* extension reloaded */ }
    }, true);
})();
