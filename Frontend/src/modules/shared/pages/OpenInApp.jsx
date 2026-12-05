import { useEffect, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { getAppForPath, isAndroidBrowser, buildAppIntentUrl, playStoreUrl } from "../../../utils/appLinks";

/**
 * Landing page for links in emails: /open?to=/user/dashboard
 * Android opens the matching app, or the Play Store if it is not installed.
 * Everywhere else (iPhone, computer, inside the app) it continues to the page.
 */
export default function OpenInApp() {
    const [searchParams] = useSearchParams();
    const requested = searchParams.get("to") || "";
    // Only our own pages, never another site
    const target = /^\/(?!\/)/.test(requested) && !requested.includes("\\") ? requested : "/";
    const app = getAppForPath(target);
    const useApp = Boolean(app) && isAndroidBrowser();
    const [showOptions, setShowOptions] = useState(false);

    useEffect(() => {
        if (!useApp) return undefined;
        window.location.replace(buildAppIntentUrl(target, app));
        // If the browser blocked the automatic switch, let the user tap instead
        const timer = setTimeout(() => setShowOptions(true), 1500);
        return () => clearTimeout(timer);
    }, [useApp, target, app]);

    if (!useApp) return <Navigate to={target} replace />;

    return (
        <div className="min-h-screen flex items-center justify-center bg-[#F6F7F9] p-6">
            <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-sm border border-slate-200">
                <h1 className="text-base font-extrabold text-slate-900">Opening the {app.name}…</h1>
                {showOptions && (
                    <div className="mt-5 space-y-2.5">
                        <a href={buildAppIntentUrl(target, app)} className="block rounded-xl bg-[#0A84FF] px-4 py-3 text-sm font-extrabold text-white">
                            Open in app
                        </a>
                        <a href={playStoreUrl(app)} className="block rounded-xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-800">
                            Get it on Google Play
                        </a>
                        <a href={target} className="block px-4 py-2 text-xs font-semibold text-slate-500 underline">
                            Continue on website
                        </a>
                    </div>
                )}
            </div>
        </div>
    );
}
