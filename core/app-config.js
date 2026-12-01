/**
 * RestroGo v2 — Firebase Configuration
 *
 * Edit FIREBASE_CONFIG below with your Firebase Web App credentials.
 * All HTML pages load this file after the Firebase compat SDKs.
 */
(function () {
  const FIREBASE_CONFIG = {
    apiKey: "AIzaSyDiSWNz6HpGEAlPqUPl8nx1G2DMlz1_8b0",
    authDomain: "restrogov2.firebaseapp.com",
    databaseURL: "https://restrogov2-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "restrogov2",
    storageBucket: "restrogov2.firebasestorage.app",
    messagingSenderId: "411405416897",
    appId: "1:411405416897:web:5733716ebdd3a1a91d1740",
    measurementId: "G-PZD1M1C1Z7"
  };

  const isConfigured = Boolean(
    FIREBASE_CONFIG.apiKey &&
    FIREBASE_CONFIG.apiKey !== "YOUR_API_KEY" &&
    FIREBASE_CONFIG.databaseURL &&
    FIREBASE_CONFIG.projectId
  );

  const sdkLoaded = typeof firebase !== "undefined";

  if (!isConfigured || !sdkLoaded) {
    if (!isConfigured) {
      console.warn(
        "[RestroGo] Firebase not configured. Edit core/app-config.js with your Firebase config. Demo mode will continue."
      );
    } else {
      console.warn(
        "[RestroGo] Firebase SDK failed to load (offline or blocked CDN). Falling back to demo/offline behavior."
      );
    }

    window.RESTROGOV2_FIREBASE_READY = false;
    window.RESTROGOV2_FIREBASE_ERROR = !isConfigured ? "NOT_CONFIGURED" : "SDK_NOT_LOADED";
    window.RESTROGOV2_CONFIG = {
      appVersion: "2.0.0",
      basePath: "/restrogov2",
      githubPages: true,
      projectId: isConfigured ? FIREBASE_CONFIG.projectId : null,
      configured: isConfigured,
      sdkLoaded
    };
    window.isFirebaseReady = function () { return false; };
    return;
  }

  try {
    if (!firebase.apps.length) {
      firebase.initializeApp(FIREBASE_CONFIG);
      console.log("[RestroGo] Firebase initialized");
    }
    window.RESTROGOV2_FIREBASE_READY = true;
    window.RESTROGOV2_FIREBASE_ERROR = null;
  } catch (err) {
    console.error("[RestroGo] Firebase initialization failed:", err);
    window.RESTROGOV2_FIREBASE_READY = false;
    window.RESTROGOV2_FIREBASE_ERROR = "INIT_FAILED";
  }

  window.RESTROGOV2_CONFIG = {
    appVersion: "2.0.0",
    basePath: "/restrogov2",
    githubPages: true,
    projectId: FIREBASE_CONFIG.projectId,
    configured: true,
    sdkLoaded: true
  };

  window.isFirebaseReady = function () {
    return Boolean(
      window.RESTROGOV2_FIREBASE_READY &&
      typeof firebase !== "undefined" &&
      firebase.apps &&
      firebase.apps.length > 0
    );
  };
})();
