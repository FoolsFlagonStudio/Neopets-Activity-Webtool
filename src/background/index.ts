import { ACTIVITIES } from "../data/activities.js";
import { loadActivityState } from "./stateManager.js";
import {
  updateActivityState,
  markCompleted,
  incrementUse,
} from "./stateUpdates.js";
import { computeAvailability } from "./availabilityEngine.js";
import { startScheduler, checkTrainingAndNotify } from "./scheduler";
import { updateRestockSections } from "./restockListStore";
import { saveJnPrices } from "./jnPriceStore";
import { syncStampPage, resetStampStore, markStampOwned } from "./stampStore";
import { syncNeoDeck, learnCardNames, markCardOwned } from "./neodeckStore";
import {
  loadTrackerStore,
  recordTrackerEntry,
  undoLastTrackerEntry,
  deleteTrackerEntry,
  resetTracker,
  updateTrackerSettings,
} from "./trackerStore";

// ---------------- Lifecycle ----------------

chrome.runtime.onInstalled.addListener(() => {
  startScheduler();
  // Leftovers from the old background tab-scraping price refresh.
  chrome.storage.local.remove(["restockPrices", "restockFetchStatus", "nat_fetch_state"]);
  chrome.alarms.clear("nat-fetch-shop-timeout");
});

chrome.runtime.onStartup.addListener(() => {
  startScheduler();
});

// ---------------- Message Handler ----------------

type WebRequestTracker = {
  activityId: string;
  match: string;
  requires?: (url: string) => boolean;
  mode: "increment" | "complete";
};

export const WEB_REQUEST_TRACKERS: WebRequestTracker[] = [
  {
    activityId: "bagatelle",
    match: "/halloween/process_bagatelle.phtml",
    mode: "increment",
  },
  {
    activityId: "cork_gun_gallery",
    match: "/halloween/process_corkgun.phtml",
    mode: "increment",
  },
  {
    activityId: "coconut_shy",
    match: "/halloween/process_cocoshy.phtml",
    mode: "increment",
    requires: (url) => url.includes("coconut="),
  },
  {
    activityId: "qasalan_expellibox",
    match: "ncmall.neopets.com/games/giveaway/process_giveaway.phtml",
    mode: "complete",
  },
];

chrome.webRequest.onCompleted.addListener(
  async (details) => {
    for (const tracker of WEB_REQUEST_TRACKERS) {
      if (!details.url.includes(tracker.match)) continue;
      if (tracker.requires && !tracker.requires(details.url)) continue;

      await updateActivityState(tracker.activityId, (existing) => {
        if (tracker.mode === "increment") {
          return {
            ...existing,
            usesToday: (existing.usesToday ?? 0) + 1,
            lastCompletedAt: Date.now(),
          };
        }

        return {
          ...existing,
          lastCompletedAt: Date.now(),
          notificationsEnabled: true,
          lastAvailabilityStatus: "LOCKED",
        };
      });
    }
  },
  { urls: ["*://www.neopets.com/*", "*://ncmall.neopets.com/*"] }
);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // -------- GET ACTIVITIES --------
  if (message?.type === "GET_ACTIVITIES") {
    loadActivityState().then((stateMap) => {
      const now = Date.now();

      const activities = ACTIVITIES.map((definition) => {
        const state = stateMap[definition.id] ?? {
          enabled: true,
          notificationsEnabled: false,
        };

        const availability = computeAvailability({ definition, state }, now);

        return { definition, state, availability };
      });

      sendResponse({ activities });
    });

    return true;
  }

  // -------- MANUAL COMPLETION --------
  if (message?.type === "MARK_COMPLETED") {
    const { activityId } = message;

    const definition = ACTIVITIES.find((a) => a.id === activityId);
    if (!definition) return true;

    updateActivityState(activityId, (existing) => {
      if (definition.timingType === "DAILY_LIMIT") {
        return incrementUse(existing, definition.maxPerDay);
      }

      return {
        ...existing,
        lastCompletedAt: Date.now(),
      };
    }).then(() => sendResponse({ success: true }));

    return true;
  }

  // -------- AUTO COMPLETION (detectors) --------
  if (message?.type === "AUTO_MARK_COMPLETED") {
    const { activityId } = message;

    const definition = ACTIVITIES.find((a) => a.id === activityId);
    if (!definition) return true;

    updateActivityState(activityId, (existing) => {
      if (definition.timingType === "DAILY_LIMIT") {
        return {
          ...incrementUse(existing, definition.maxPerDay),
          notificationsEnabled: true,
          lastAvailabilityStatus: "LOCKED",
        };
      }

      // WINDOWED with maxPerDay > 1 tracks usesToday (same as DAILY_LIMIT)
      if (
        definition.timingType === "WINDOWED" &&
        definition.maxPerDay != null &&
        definition.maxPerDay > 1
      ) {
        return incrementUse(existing, definition.maxPerDay);
      }

      return markCompleted(existing);
    }).then(() => sendResponse({ success: true }));

    return true;
  }

  // -------- DAILY LIMIT INCREMENT (Money Tree shared pool) --------
  // Only "money_tree" is allowed here — secondhand_shoppe and rubbish_dump
  // both share this pool, so all three activities' counts are tracked under
  // the money_tree state key. Content scripts always send money_tree as the ID.
  if (message?.type === "INCREMENT_DAILY_COUNT") {
    const { activityId } = message;

    const ALLOWED_INCREMENT_IDS = new Set(["money_tree", "haunted_woods_hunt"]);

    if (!ALLOWED_INCREMENT_IDS.has(activityId)) {
      console.warn("[NAT] Blocked invalid increment:", activityId);
      return true;
    }

    const definition = ACTIVITIES.find((a) => a.id === activityId);
    if (!definition || definition.timingType !== "DAILY_LIMIT") return true;

    updateActivityState(activityId, (existing) =>
      incrementUse(existing, definition.maxPerDay)
    ).then(() => sendResponse({ success: true }));

    return true;
  }

  // -------- VARIABLE COOLDOWN --------
  if (message?.type === "SET_VARIABLE_COOLDOWN") {
    const { activityId, availableAt } = message;

    updateActivityState(activityId, (existing) => ({
      ...existing,
      lastCompletedAt: availableAt,
    })).then(() => sendResponse({ success: true }));

    return true;
  }

  // -------- FORCE LOCK --------
  if (message?.type === "AUTO_MARK_LOCKED") {
    const { activityId } = message;

    updateActivityState(activityId, (existing) => ({
      ...existing,
      lastCompletedAt: Date.now(),
    })).then(() => sendResponse({ success: true }));

    return true;
  }

  // -------- TRAINING: IMMEDIATE COMPLETION CHECK --------
  // Content script calls this after saving fresh training data so notifications
  // fire as soon as the user visits the training page rather than waiting for
  // the next scheduler tick (up to 1 minute later).
  if (message?.type === "SYNC_TRAINING") {
    checkTrainingAndNotify().then(() => sendResponse({ ok: true }));
    return true;
  }

  // -------- DEV FORCE AVAILABLE --------
  if (message?.type === "DEV_FORCE_AVAILABLE") {
    const { activityId } = message;

    updateActivityState(activityId, (existing) => ({
      ...existing,
      lastAvailabilityStatus: "LOCKED",
      notificationsEnabled: true,
      lastCompletedAt: Date.now() - 10_000_000,
    })).then(() => sendResponse({ success: true }));

    return true;
  }
});

// ---------------- Reward Trackers ----------------

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const type: unknown = message?.type;
  if (typeof type !== "string" || !type.startsWith("TRACKER_")) return;

  const done = (p: Promise<unknown>) => {
    p.then(
      (result) => sendResponse({ success: true, result }),
      (err) => {
        console.warn("[NAT] tracker error", err);
        sendResponse({ success: false });
      }
    );
    return true;
  };

  switch (type) {
    case "TRACKER_GET_ALL":
      return done(loadTrackerStore());
    case "TRACKER_RECORD":
      return done(recordTrackerEntry(message.payload));
    case "TRACKER_UNDO_LAST":
      return done(undoLastTrackerEntry(message.trackerId));
    case "TRACKER_DELETE_ENTRY":
      return done(deleteTrackerEntry(message.trackerId, message.entryId));
    case "TRACKER_RESET":
      return done(resetTracker(message.trackerId));
    case "TRACKER_UPDATE_SETTINGS":
      return done(updateTrackerSettings(message.trackerId, message.settings));
  }
});

// ---------------- Stamp Album ----------------

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "STAMPS_SYNC_PAGE") {
    syncStampPage(message.payload).then(
      () => sendResponse({ success: true }),
      () => sendResponse({ success: false })
    );
    return true;
  }
  if (message?.type === "STAMPS_MARK_OWNED") {
    markStampOwned(message.payload).then(
      () => sendResponse({ success: true }),
      () => sendResponse({ success: false })
    );
    return true;
  }
  if (message?.type === "STAMPS_RESET") {
    resetStampStore().then(() => sendResponse({ success: true }));
    return true;
  }
});

// ---------------- NeoDeck ----------------

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const done = (p: Promise<unknown>) => {
    p.then(
      () => sendResponse({ success: true }),
      () => sendResponse({ success: false })
    );
    return true;
  };
  switch (message?.type) {
    case "NEODECK_SYNC":
      return done(syncNeoDeck(message.payload));
    case "NEODECK_LEARN_NAMES":
      return done(learnCardNames(message.payload));
    case "NEODECK_MARK_OWNED":
      return done(markCardOwned(Number(message.payload?.id), message.payload?.name));
  }
});

// ---------------- itemdb restock lists ----------------

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "RESTOCK_LIST_UPDATE") return;
  updateRestockSections(message.payload).then(
    () => sendResponse({ success: true }),
    () => sendResponse({ success: false })
  );
  return true;
});

// ---------------- Jellyneo price checker results ----------------

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "JN_PRICES") return;
  saveJnPrices(message.rows).then(
    () => sendResponse({ success: true }),
    () => sendResponse({ success: false })
  );
  return true;
});
