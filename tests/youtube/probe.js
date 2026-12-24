// In-page measurements for the YouTube study. One function, serialised and
// run inside the page by Playwright (Chromium groups) and by WebDriver
// (Firefox group), so every group is measured the same way.
// It only reads the page; it clicks nothing except starting muted playback.
export function probe(start) {
    const w = window.wrappedJSObject || window;   // page realm in Firefox's WebDriver sandbox
    const out = { href: location.href, title: document.title.slice(0, 80) };
    const visible = el => el instanceof HTMLElement && el.offsetParent !== null && el.offsetHeight > 0;
    const count = sel => { try { return Array.from(document.querySelectorAll(sel)).filter(visible).length; } catch { return -1; } };
    try {
        const pr = w.ytInitialPlayerResponse;
        out.playerResponse = pr ? {
            status: pr.playabilityStatus?.status ?? null,
            reason: String(pr.playabilityStatus?.reason ?? '').slice(0, 80),
            adPlacements: Array.isArray(pr.adPlacements) ? pr.adPlacements.length : (pr.adPlacements === undefined ? null : 'other'),
            adSlots: Array.isArray(pr.adSlots) ? pr.adSlots.length : (pr.adSlots === undefined ? null : 'other'),
            playerAds: Array.isArray(pr.playerAds) ? pr.playerAds.length : (pr.playerAds === undefined ? null : 'other'),
        } : null;
    } catch (e) { out.playerResponse = `error:${e.name}`; }
    const player = document.querySelector('#movie_player');
    const video = document.querySelector('video');
    if ( start && video ) {
        try { video.muted = true; const p = video.play(); if ( p && p.catch ) { p.catch(() => {}); } } catch { /* reported through paused */ }
    }
    out.player = player ? {
        adShowing: player.classList.contains('ad-showing'),
        adInterrupting: player.classList.contains('ad-interrupting'),
        unstarted: player.classList.contains('unstarted-mode'),
        error: count('.ytp-error') > 0,
    } : null;
    out.video = video ? {
        currentTime: Math.round(video.currentTime * 10) / 10,
        duration: Number.isFinite(video.duration) ? Math.round(video.duration) : null,
        paused: video.paused, readyState: video.readyState,
        hasSrc: Boolean(video.currentSrc),
    } : null;
    out.elements = {
        playerAdOverlay: count('.ytp-ad-player-overlay, .ytp-ad-player-overlay-layout, .ytp-ad-skip-button-container, .ytp-ad-text'),
        enforcement: count('ytd-enforcement-message-view-model, .ytd-enforcement-message-view-model'),
        playerError: count('#player-error-message-container, .ytp-error'),
        adSlot: count('ytd-ad-slot-renderer'),
        inFeedAd: count('ytd-in-feed-ad-layout-renderer, ytd-promoted-sparkles-web-renderer, ytd-promoted-video-renderer, ytd-search-pyv-renderer'),
        mastheadAd: count('#masthead-ad, ytd-video-masthead-ad-v3-renderer, ytd-banner-promo-renderer'),
        playerAds: count('#player-ads > *'),
        engagementAd: count('ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-ads"]'),
        consent: count('ytd-consent-bump-v2-lightbox, tp-yt-paper-dialog #consent-bump'),
        videoItems: count('ytd-rich-item-renderer, ytd-video-renderer, ytd-compact-video-renderer, yt-lockup-view-model'),
    };
    const errorText = document.querySelector('#player-error-message-container, .ytp-error');
    out.errorText = errorText ? errorText.textContent.replace(/\s+/g, ' ').trim().slice(0, 120) : null;
    const entries = performance.getEntriesByType('resource').map(e => e.name);
    const n = re => entries.filter(u => re.test(u)).length;
    out.resources = {
        total: entries.length,
        videoplayback: n(/\.googlevideo\.com\/videoplayback/),
        adHosts: n(/^https:\/\/([^/]*\.)?(doubleclick\.net|googlesyndication\.com|googleadservices\.com|google-analytics\.com|googletagmanager\.com|googletagservices\.com|adservice\.google\.[a-z.]+)\//),
        pagead: n(/youtube\.com\/(pagead|ptracking)\b|\/pagead\//),
        adStats: n(/youtube\.com\/api\/stats\/ads|\/get_midroll_info|[?&]adformat=|\/ad_break/),
        youtubei: n(/\/youtubei\/v1\//),
    };
    return out;
}
