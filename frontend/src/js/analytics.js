import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAnalytics, isSupported, logEvent } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-analytics.js";

const firebaseConfig = {
  apiKey: "AIzaSyC9pgeM_2EB1F4eosdyDiFZL2Szf3Q4Oso",
  authDomain: "clipown.firebaseapp.com",
  projectId: "clipown",
  storageBucket: "clipown.firebasestorage.app",
  messagingSenderId: "687803673013",
  appId: "1:687803673013:web:30133f1c2ecc084fd1d1fc",
  measurementId: "G-H70Q77433E"
};

let analyticsInstance = null;

async function initFirebaseAnalytics() {
  if (analyticsInstance) return analyticsInstance;
  try {
    const supported = await isSupported();
    if (!supported) return null;
    const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
    analyticsInstance = getAnalytics(app);
    return analyticsInstance;
  } catch (_) {
    return null;
  }
}

const initPromise = initFirebaseAnalytics();

window.__CLIPOWN_ANALYTICS__ = Object.freeze({
  trackEvent(eventName, params = {}) {
    if (!eventName) return;
    initPromise
      .then((analytics) => {
        if (!analytics) return;
        try {
          logEvent(analytics, eventName, params);
        } catch (_) {
          // Never interrupt application workflows on analytics failure
        }
      })
      .catch(() => {});
  }
});
