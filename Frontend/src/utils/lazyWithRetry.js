import { lazy } from "react";

const RELOAD_KEY = "chunk-reload-at";

export const isChunkLoadError = (error) =>
    /dynamically imported module|Importing a module script failed|error loading dynamically|ChunkLoadError/i.test(
        String(error?.message || error)
    );

/**
 * A new deploy removes the old hashed files, so a tab opened before it fails to load
 * the next page. Reload once to pick up the new build.
 * Returns false if a reload was already tried recently (avoids a reload loop).
 */
export const reloadForNewBuild = () => {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
    if (Date.now() - last < 30000) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    window.location.reload();
    return true;
};

export default function lazyWithRetry(factory) {
    return lazy(() =>
        factory().catch((error) => {
            // Stay on the loading spinner while the page reloads
            if (isChunkLoadError(error) && reloadForNewBuild()) return new Promise(() => {});
            throw error;
        })
    );
}
