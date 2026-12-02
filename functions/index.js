/**
 * RestroGo v2 — Firebase Cloud Functions (Realtime Database)
 *
 * 1. expireSubscriptionsDaily: Scheduled backend job that checks every restaurant's
 *    subscription and trial expiryDate and automatically expires overdue accounts.
 * 2. adminManageSubscription: Backend-verified HTTPS callable for Super Admin actions
 *    (approvePayment, rejectPayment, bulkActivate, toggleWebsite, setSubscriptionStatus).
 */

const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const admin = require("firebase-admin");

admin.initializeApp();

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const PLAN_PRICE_INR = 1499;

/**
 * Helper: verify the caller is a Super Admin in /platformAdmins/{uid}.
 */
async function assertSuperAdmin(auth) {
  if (!auth || !auth.uid) {
    throw new HttpsError("unauthenticated", "Authentication required.");
  }
  const snap = await admin.database().ref(`platformAdmins/${auth.uid}`).get();
  if (snap.val() !== true) {
    throw new HttpsError("permission-denied", "Super Admin privileges required.");
  }
  return auth.uid;
}

/**
 * Helper: activate a 30-day paid subscription for a single restaurant.
 */
async function activateRestaurantSubscription(tenantId, adminUid, paymentInfo = {}) {
  const db = admin.database();
  const now = Date.now();
  const expiryDate = now + THIRTY_DAYS_MS;

  const updates = {};
  updates[`subscriptions/${tenantId}`] = {
    plan: "Monthly ₹1,499",
    amount: paymentInfo.amount || PLAN_PRICE_INR,
    websiteEnabled: true,
    status: "ACTIVE",
    paymentStatus: "PAID",
    startDate: now,
    expiryDate,
    lastPaymentId: paymentInfo.paymentId || null,
    lastUtr: paymentInfo.utr || null,
    updatedBy: adminUid,
    updatedAt: now
  };
  updates[`tenants/${tenantId}/siteStatus`] = {
    websiteEnabled: true,
    subscriptionStatus: "ACTIVE",
    expiresAt: expiryDate,
    updatedAt: now
  };
  updates[`tenantDirectory/${tenantId}/status`] = "active";

  await db.ref().update(updates);
  return { tenantId, startDate: now, expiryDate };
}

/**
 * PHASE 4: Scheduled Backend Job — Automatic Subscription & Trial Expiration.
 * Runs every hour in Asia/Kolkata timezone so expired restaurants are deactivated
 * automatically on the server without relying on browser timers or localStorage.
 */
exports.expireSubscriptionsDaily = onSchedule(
  {
    schedule: "every 1 hours",
    timeZone: "Asia/Kolkata",
    region: "asia-southeast1"
  },
  async () => {
    const db = admin.database();
    const now = Date.now();

    const [subsSnap, trialsSnap] = await Promise.all([
      db.ref("subscriptions").get(),
      db.ref("trials").get()
    ]);

    const subscriptions = subsSnap.val() || {};
    const trials = trialsSnap.val() || {};
    const updates = {};
    let expiredSubCount = 0;
    let expiredTrialCount = 0;

    // 1. Check paid subscriptions
    for (const [tenantId, sub] of Object.entries(subscriptions)) {
      if (!sub) continue;
      if (sub.status === "ACTIVE" && Number(sub.expiryDate) > 0 && Number(sub.expiryDate) <= now) {
        updates[`subscriptions/${tenantId}/status`] = "EXPIRED";
        updates[`subscriptions/${tenantId}/websiteEnabled`] = false;
        updates[`subscriptions/${tenantId}/updatedAt`] = now;
        updates[`subscriptions/${tenantId}/expiredAt`] = now;

        updates[`tenants/${tenantId}/siteStatus`] = {
          websiteEnabled: false,
          subscriptionStatus: "EXPIRED",
          expiresAt: Number(sub.expiryDate),
          updatedAt: now
        };
        updates[`tenantDirectory/${tenantId}/status`] = "expired";
        expiredSubCount++;
      }
    }

    // 2. Check free trials (only if no active paid subscription exists)
    for (const [tenantId, trial] of Object.entries(trials)) {
      if (!trial) continue;
      const sub = subscriptions[tenantId];
      const hasActiveSub = sub && sub.status === "ACTIVE" && Number(sub.expiryDate) > now;
      if (hasActiveSub) continue;

      if (trial.status === "active" && Number(trial.expiresAt) > 0 && Number(trial.expiresAt) <= now) {
        updates[`trials/${tenantId}/status`] = "expired";
        updates[`tenants/${tenantId}/siteStatus`] = {
          websiteEnabled: false,
          subscriptionStatus: "EXPIRED",
          expiresAt: Number(trial.expiresAt),
          updatedAt: now
        };
        updates[`tenantDirectory/${tenantId}/status`] = "expired";
        expiredTrialCount++;
      }
    }

    if (Object.keys(updates).length > 0) {
      await db.ref().update(updates);
    }

    logger.info("Scheduled expiration run completed", {
      expiredSubCount,
      expiredTrialCount,
      timestamp: now
    });
  }
);

/**
 * PHASE 1, 2 & 5: Backend-verified Super Admin Action Handler.
 * Verifies /platformAdmins/{uid} on the server before modifying subscriptions,
 * website status, or payment approvals.
 */
exports.adminManageSubscription = onCall(
  { region: "asia-southeast1" },
  async (request) => {
    const adminUid = await assertSuperAdmin(request.auth);
    const { action, tenantId, tenantIds, paymentId, websiteEnabled, status } = request.data || {};
    const db = admin.database();
    const now = Date.now();

    if (action === "approvePayment") {
      if (!tenantId || !paymentId) {
        throw new HttpsError("invalid-argument", "tenantId and paymentId are required.");
      }
      const payRef = db.ref(`payments/${tenantId}/${paymentId}`);
      const paySnap = await payRef.get();
      const payment = paySnap.val();
      if (!payment) {
        throw new HttpsError("not-found", "Payment record not found.");
      }

      await payRef.update({
        approvalStatus: "APPROVED",
        adminId: adminUid,
        approvedAt: now
      });

      const res = await activateRestaurantSubscription(tenantId, adminUid, {
        paymentId,
        utr: payment.utr || "",
        amount: payment.amount || PLAN_PRICE_INR
      });
      return { ok: true, ...res };
    }

    if (action === "rejectPayment") {
      if (!tenantId || !paymentId) {
        throw new HttpsError("invalid-argument", "tenantId and paymentId are required.");
      }
      await db.ref(`payments/${tenantId}/${paymentId}`).update({
        approvalStatus: "REJECTED",
        adminId: adminUid,
        rejectedAt: now
      });
      return { ok: true };
    }

    if (action === "bulkActivate") {
      if (!Array.isArray(tenantIds) || tenantIds.length === 0) {
        throw new HttpsError("invalid-argument", "tenantIds array is required.");
      }
      const results = [];
      for (const tid of tenantIds) {
        if (typeof tid === "string" && tid.trim()) {
          results.push(await activateRestaurantSubscription(tid.trim(), adminUid));
        }
      }
      return { ok: true, count: results.length, results };
    }

    if (action === "toggleWebsite") {
      if (!tenantId || typeof websiteEnabled !== "boolean") {
        throw new HttpsError("invalid-argument", "tenantId and boolean websiteEnabled are required.");
      }
      const subSnap = await db.ref(`subscriptions/${tenantId}`).get();
      const sub = subSnap.val() || {};
      const currentStatus = sub.status || (websiteEnabled ? "ACTIVE" : "EXPIRED");
      const updates = {};
      updates[`subscriptions/${tenantId}/websiteEnabled`] = websiteEnabled;
      updates[`subscriptions/${tenantId}/status`] = sub.status || currentStatus;
      updates[`subscriptions/${tenantId}/paymentStatus`] = sub.paymentStatus || "UNPAID";
      updates[`subscriptions/${tenantId}/updatedBy`] = adminUid;
      updates[`subscriptions/${tenantId}/updatedAt`] = now;
      updates[`tenants/${tenantId}/siteStatus/websiteEnabled`] = websiteEnabled;
      updates[`tenants/${tenantId}/siteStatus/subscriptionStatus`] = currentStatus;
      updates[`tenants/${tenantId}/siteStatus/updatedAt`] = now;
      updates[`tenantDirectory/${tenantId}/status`] = websiteEnabled ? "active" : "suspended";
      await db.ref().update(updates);
      return { ok: true };
    }

    if (action === "setSubscriptionStatus") {
      if (!tenantId || !["ACTIVE", "EXPIRED"].includes(status)) {
        throw new HttpsError("invalid-argument", "Valid tenantId and status (ACTIVE|EXPIRED) required.");
      }
      if (status === "ACTIVE") {
        const res = await activateRestaurantSubscription(tenantId, adminUid);
        return { ok: true, ...res };
      }
      const updates = {};
      updates[`subscriptions/${tenantId}/status`] = "EXPIRED";
      updates[`subscriptions/${tenantId}/websiteEnabled`] = false;
      updates[`subscriptions/${tenantId}/paymentStatus`] = "UNPAID";
      updates[`subscriptions/${tenantId}/updatedBy`] = adminUid;
      updates[`subscriptions/${tenantId}/updatedAt`] = now;
      updates[`tenants/${tenantId}/siteStatus`] = {
        websiteEnabled: false,
        subscriptionStatus: "EXPIRED",
        expiresAt: now,
        updatedAt: now
      };
      updates[`tenantDirectory/${tenantId}/status`] = "expired";
      await db.ref().update(updates);
      return { ok: true };
    }

    throw new HttpsError("invalid-argument", "Unknown admin action.");
  }
);
