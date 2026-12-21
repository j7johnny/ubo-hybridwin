/*
    uBO Hybrid — thin adapter around upstream uBlock Origin's static network
    filtering engine (SNFE). Unofficial; not affiliated with uBlock Origin.

    Upstream's own platform/nodejs/index.js still expects a default-exported
    singleton and no longer loads against the class-based engine (observed at
    gorhill/uBlock 5f4b98cf). This adapter is modelled on upstream
    src/js/storage.js (compileFilters / loadFilterLists) and only wires
    upstream modules together; it contains no filtering logic of its own.

    License: GPL-3.0-or-later (same as upstream).
*/

export async function loadEngine(engineRoot, options = {}) {
    // Upstream modules reference the browser global `self` in a few places.
    globalThis.self ??= globalThis;
    const root = engineRoot.endsWith('/') ? engineRoot : `${engineRoot}/`;
    const imp = p => import(new URL(p, root).href);
    const [ sfp, io, snfeMod, ctxMod, textMod, pslMod, s14e ] = await Promise.all([
        imp('js/static-filtering-parser.js'),
        imp('js/static-filtering-io.js'),
        imp('js/static-net-filtering.js'),
        imp('js/filtering-context.js'),
        imp('js/text-utils.js'),
        imp('lib/publicsuffixlist/publicsuffixlist.js'),
        imp('js/s14e-serializer.js'),
    ]);
    return makeApi({ sfp, io, snfeMod, ctxMod, textMod, pslMod, s14e }, options);
}

// For contexts where dynamic import() is unavailable (extension service
// workers): import the upstream modules statically and pass them in.
export function makeApi(mods, { env = [] } = {}) {
    const { sfp, io, snfeMod, ctxMod, textMod, pslMod, s14e } = mods;
    const publicSuffixList = pslMod.default;
    const {
        StaticNetFilteringEngine, FilterCompiler, MAX_TOKEN_LENGTH,
    } = snfeMod;

    const toASCII = hn => {
        try { return new URL(`http://${hn}/`).hostname; } catch { return hn; }
    };

    function initPSL(raw) {
        publicSuffixList.parse(raw, toASCII);
    }

    function compileList({ name, raw, trusted = false }, errors) {
        const writer = new io.CompiledListWriter();
        if ( name ) { writer.properties.set('name', name); }
        const parser = new sfp.AstFilterParser({
            trustedSource: trusted,
            maxTokenLength: MAX_TOKEN_LENGTH,
        });
        const compiler = new FilterCompiler();
        const lineIter = new textMod.LineIterator(
            sfp.utils.preparser.prune(raw, env)
        );
        compiler.start(writer);
        while ( lineIter.eot() === false ) {
            let line = lineIter.next();
            while ( line.endsWith(' \\') ) {
                if ( lineIter.peek(4) !== '    ' ) { break; }
                line = line.slice(0, -2).trim() + lineIter.next().trim();
            }
            parser.parse(line);
            if ( parser.isFilter() === false ) { continue; }
            if ( parser.hasError() ) {
                errors?.push({ name, text: `Invalid filter: ${parser.raw}` });
                continue;
            }
            if ( parser.isNetworkFilter() === false ) { continue; }
            if ( compiler.compile(parser, writer) ) { continue; }
            if ( compiler.error !== undefined ) {
                errors?.push({ name, text: compiler.error });
            }
        }
        compiler.finish(writer);
        parser.finish();
        return writer.toString();
    }

    async function createEngine(lists, { errors } = {}) {
        const snfe = new StaticNetFilteringEngine();
        await snfe.init();
        for ( const list of lists ) {
            const compiled = list.compiled ?? compileList(list, errors);
            snfe.fromCompiled(new io.CompiledListReader(compiled));
        }
        snfe.freeze();
        snfe.optimize();
        return wrap(snfe);
    }

    // Restore an engine from a snapshot produced by serialize().
    async function restoreEngine(serialized) {
        const snfe = new StaticNetFilteringEngine();
        await snfe.init();
        const ok = await snfe.fromSelfie(s14e.deserialize(serialized));
        if ( ok !== true ) { throw new Error('Snapshot rejected by engine'); }
        return wrap(snfe);
    }

    function wrap(snfe) {
        const fctx = new ctxMod.FilteringContext();
        return {
            raw: snfe,
            // Returns 0 (no match), 1 (block), 2 (allow) — upstream semantics.
            matchRequest(details) {
                return snfe.matchRequest(fctx.fromDetails(details));
            },
            toLogData() { return snfe.toLogData(); },
            getFilterCount() { return snfe.getFilterCount(); },
            async serialize() {
                return s14e.serialize(await snfe.toSelfie(), { compress: true });
            },
        };
    }

    return { initPSL, compileList, createEngine, restoreEngine, sfp };
}
