// Android apps and the website pages each one handles
export const APPS = {
    expert: { id: "com.jaladhaara.expert", name: "Jaladhaara Expert app" },
    user: { id: "com.jaladhaara.userapp", name: "Jaladhaara app" }
};

// The apps are verified for this host, so links always use it, even from a preview site
export const APP_HOST = "www.jaladhaaraapp.in";

export const getAppForPath = (path = "") => {
    if (path.startsWith("/vendor/")) return APPS.expert;
    if (path.startsWith("/user/") || path.startsWith("/booking/")) return APPS.user;
    return null;
};

// An Android browser, not the apps' own WebView or an installed PWA
export const isAndroidBrowser = (ua = navigator.userAgent) =>
    /Android/i.test(ua) &&
    !/; wv\)/.test(ua) &&
    !window.matchMedia?.("(display-mode: standalone)").matches;

export const playStoreUrl = (app) => `https://play.google.com/store/apps/details?id=${app.id}`;

// Android opens the app at this page if it is installed, otherwise the fallback (Play Store)
export const buildAppIntentUrl = (path, app) =>
    `intent://${APP_HOST}${path}#Intent;scheme=https;package=${app.id};S.browser_fallback_url=${encodeURIComponent(playStoreUrl(app))};end`;
