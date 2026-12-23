// Shared browser launcher for the Chromium-family tests.
//
// Which browser:
//   BROWSER_CHANNEL=chrome   Google Chrome as installed on the machine (branded build)
//   CHROME_PATH=<exe>        a specific binary (Chrome for Testing in CI)
//   neither                  Playwright's bundled Chromium
//
// How the extension gets in:
//   Chromium and Chrome for Testing accept --load-extension.
//   Branded Chrome (137+) ignores that switch, so the extension is loaded
//   through the DevTools protocol instead (Extensions.loadUnpacked), which
//   needs --enable-unsafe-extension-debugging. HYBRID_LOAD=cdp forces this
//   path on any browser.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

export async function launch({ profile, ext, proxy, args = [], locale = 'en-US', extraOptions = {}, developerMode = false }) {
    const channel = process.env.BROWSER_CHANNEL || undefined;
    const viaCDP = Boolean(ext) && (channel === 'chrome' || process.env.HYBRID_LOAD === 'cdp');
    const allArgs = [ ...args ];
    if ( ext && viaCDP === false ) {
        allArgs.push(`--disable-extensions-except=${ext}`, `--load-extension=${ext}`);
    }
    if ( viaCDP ) { allArgs.push('--enable-unsafe-extension-debugging'); }
    const context = await chromium.launchPersistentContext(profile, {
        ...(channel ? { channel } : process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chromium' }),
        headless: process.env.HEADED !== '1',
        locale,
        ...(proxy ? { proxy } : {}),
        ...(viaCDP ? { ignoreDefaultArgs: [ '--disable-extensions' ] } : {}),
        args: allArgs,
        ...extraOptions,
    });
    const info = {
        source: channel ? `channel:${channel}` : process.env.CHROME_PATH ? 'CHROME_PATH' : 'playwright-chromium',
        loadedVia: ext ? (viaCDP ? 'cdp' : 'switch') : null,
        version: context.browser()?.version() ?? null,
    };
    // Real users of an unpacked extension have Developer mode switched on.
    // Without it Chrome (133+) disables the extension the next time it is
    // reloaded, although the initial load from the command line still works.
    if ( developerMode ) {
        const page = await context.newPage();
        await page.goto('chrome://extensions/');
        info.developerMode = await page.evaluate(() => new Promise(r => {
            chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }, () => r(chrome.runtime.lastError?.message ?? 'on'));
        })).catch(e => `error: ${String(e).slice(0, 100)}`);
        await page.close();
    }
    let extensionId = null;
    if ( viaCDP ) {
        const cdp = await context.browser().newBrowserCDPSession();
        extensionId = (await cdp.send('Extensions.loadUnpacked', { path: ext })).id;
    }
    const serviceWorker = async () => {
        const mine = () => context.serviceWorkers().find(w => extensionId === null || w.url().includes(extensionId));
        for ( let i = 0; i < 75; i++ ) {
            const w = mine();
            if ( w ) { return w; }
            await new Promise(r => setTimeout(r, 200));
        }
        throw new Error('extension service worker did not start within 15 s');
    };
    if ( ext ) {
        const sw = await serviceWorker();
        extensionId ??= new URL(sw.url()).host;
        info.userAgent = await sw.evaluate(() => navigator.userAgent);
        info.brands = await sw.evaluate(() => (navigator.userAgentData?.brands ?? []).map(b => `${b.brand} ${b.version}`));
    }
    return { context, info, extensionId, serviceWorker };
}
