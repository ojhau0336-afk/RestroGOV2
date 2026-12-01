/**
 * RestroGo v2 — Legacy Firebase Config Reference
 *
 * Firebase initialization is handled by core/app-config.js.
 * This file is kept clean so any legacy reference does not cause syntax errors.
 */
(function () {
  if (typeof window.isFirebaseReady !== "function") {
    window.isFirebaseReady = function () {
      return Boolean(
        window.RESTROGOV2_FIREBASE_READY &&
        typeof firebase !== "undefined" &&
        firebase.apps &&
        firebase.apps.length > 0
      );
    };
  }
})();
