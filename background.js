const NO_CONTAINER_ID = "firefox-default";
const SETTINGS_KEY = "groupingEnabled";
const SKIP_CONFIRM_KEY = "skipDisableConfirm";
const OVERRIDE_EXISTING_GROUPS_KEY = "overrideExistingGroups";
const AUTO_REFRESH_KEY = "autoRefreshGrouping";
const AUTO_REFRESH_DELAY_KEY = "autoRefreshDelayMs";
const TAB_GROUP_ID_NONE = browser.tabGroups?.TAB_GROUP_ID_NONE ?? -1;
const DEFAULT_AUTO_REFRESH_DELAY_MS = 300;
const TAB_GROUP_COLOR_MAP = {
  blue: "blue",
  turquoise: "cyan",
  green: "green",
  yellow: "yellow",
  orange: "orange",
  red: "red",
  pink: "pink",
  purple: "purple",
  toolbar: "grey"
};

const regroupTimers = new Map();

function ensureNativeGroupingSupport() {
  if (!browser.tabs.group || !browser.tabs.ungroup || !browser.tabGroups?.update) {
    throw new Error("This Firefox version does not support the native tab group extension API.");
  }
}

function ensureWindowId(windowId) {
  if (typeof windowId !== "number") {
    throw new Error("Could not determine the current Firefox window.");
  }
}

async function isGroupingEnabled() {
  const stored = await browser.storage.local.get(SETTINGS_KEY);
  return Boolean(stored[SETTINGS_KEY]);
}

async function shouldSkipDisableConfirm() {
  const stored = await browser.storage.local.get(SKIP_CONFIRM_KEY);
  return Boolean(stored[SKIP_CONFIRM_KEY]);
}

async function shouldOverrideExistingGroups() {
  const stored = await browser.storage.local.get(OVERRIDE_EXISTING_GROUPS_KEY);
  return Boolean(stored[OVERRIDE_EXISTING_GROUPS_KEY]);
}

async function shouldAutoRefreshGrouping() {
  const stored = await browser.storage.local.get(AUTO_REFRESH_KEY);
  return stored[AUTO_REFRESH_KEY] !== false;
}

async function getAutoRefreshDelayMs() {
  const stored = await browser.storage.local.get(AUTO_REFRESH_DELAY_KEY);
  const value = Number(stored[AUTO_REFRESH_DELAY_KEY]);

  if (!Number.isFinite(value)) {
    return DEFAULT_AUTO_REFRESH_DELAY_MS;
  }

  return Math.max(0, Math.min(5000, Math.round(value)));
}

async function setGroupingEnabled(enabled) {
  await browser.storage.local.set({ [SETTINGS_KEY]: enabled });
}

async function setSkipDisableConfirm(enabled) {
  await browser.storage.local.set({ [SKIP_CONFIRM_KEY]: enabled });
}

async function setOverrideExistingGroups(enabled) {
  await browser.storage.local.set({ [OVERRIDE_EXISTING_GROUPS_KEY]: enabled });
}

async function setAutoRefreshGrouping(enabled) {
  await browser.storage.local.set({ [AUTO_REFRESH_KEY]: enabled });
}

async function setAutoRefreshDelayMs(value) {
  const normalizedValue = Math.max(0, Math.min(5000, Math.round(Number(value) || 0)));
  await browser.storage.local.set({ [AUTO_REFRESH_DELAY_KEY]: normalizedValue });
  return normalizedValue;
}

function buildIdentityMaps(identities) {
  const identityById = new Map();

  for (const identity of identities) {
    identityById.set(identity.cookieStoreId, identity);
  }

  return { identityById };
}

function buildGroupMetadataById(tabs, identityById) {
  const tabsByGroupId = new Map();

  for (const tab of tabs) {
    if (tab.groupId === TAB_GROUP_ID_NONE) {
      continue;
    }

    const bucket = tabsByGroupId.get(tab.groupId);
    if (bucket) {
      bucket.push(tab);
    } else {
      tabsByGroupId.set(tab.groupId, [tab]);
    }
  }

  const groupMetadataById = new Map();

  for (const [groupId, groupTabs] of tabsByGroupId.entries()) {
    const containerIds = new Set(groupTabs.map((tab) => tab.cookieStoreId ?? NO_CONTAINER_ID));

    if (containerIds.size !== 1) {
      continue;
    }

    const [containerId] = [...containerIds];
    if (containerId === NO_CONTAINER_ID || !identityById.has(containerId)) {
      continue;
    }

    groupMetadataById.set(groupId, {
      containerId,
      groupId
    });
  }

  return groupMetadataById;
}

function buildExistingGroupByContainer(groupMetadataById) {
  const existingGroupByContainer = new Map();

  for (const metadata of groupMetadataById.values()) {
    if (!existingGroupByContainer.has(metadata.containerId)) {
      existingGroupByContainer.set(metadata.containerId, metadata.groupId);
    }
  }

  return existingGroupByContainer;
}

async function updateGroupAppearance(groupId, containerId, identityById) {
  const identity = identityById.get(containerId);

  await browser.tabGroups.update(groupId, {
    title: identity?.name ?? "Container",
    color: TAB_GROUP_COLOR_MAP[identity?.color] ?? "grey",
    collapsed: false
  });
}

async function applyGroupingToWindow(windowId) {
  ensureNativeGroupingSupport();
  ensureWindowId(windowId);

  const [tabs, identities, overrideExistingGroups] = await Promise.all([
    browser.tabs.query({ windowId }),
    browser.contextualIdentities.query({}),
    shouldOverrideExistingGroups()
  ]);

  if (tabs.length < 2) {
    return;
  }

  const { identityById } = buildIdentityMaps(identities);
  const groupMetadataById = buildGroupMetadataById(tabs, identityById);
  const existingGroupByContainer = buildExistingGroupByContainer(groupMetadataById);
  const tabsByContainer = new Map();

  for (const tab of tabs) {
    const containerId = tab.cookieStoreId ?? NO_CONTAINER_ID;
    if (containerId === NO_CONTAINER_ID) {
      continue;
    }

    if (!overrideExistingGroups && tab.groupId !== TAB_GROUP_ID_NONE) {
      continue;
    }

    const bucket = tabsByContainer.get(containerId);
    if (bucket) {
      bucket.push(tab.id);
    } else {
      tabsByContainer.set(containerId, [tab.id]);
    }
  }

  for (const [containerId, tabIds] of tabsByContainer.entries()) {
    let groupId = existingGroupByContainer.get(containerId);

    if (groupId !== undefined) {
      await browser.tabs.group({ groupId, tabIds });
    } else {
      groupId = await browser.tabs.group({
        createProperties: { windowId },
        tabIds
      });
      existingGroupByContainer.set(containerId, groupId);
    }

    await updateGroupAppearance(groupId, containerId, identityById);
  }
}

async function clearAllGroups() {
  ensureNativeGroupingSupport();

  const tabs = await browser.tabs.query({});
  const groupedTabIds = tabs
    .filter((tab) => tab.groupId !== TAB_GROUP_ID_NONE)
    .map((tab) => tab.id);

  if (groupedTabIds.length > 0) {
    await browser.tabs.ungroup(groupedTabIds);
  }
}

async function maybeScheduleWindowGrouping(windowId) {
  if (windowId === browser.windows.WINDOW_ID_NONE) {
    return;
  }

  const [groupingEnabled, autoRefreshGrouping, autoRefreshDelayMs] = await Promise.all([
    isGroupingEnabled(),
    shouldAutoRefreshGrouping(),
    getAutoRefreshDelayMs()
  ]);

  if (!groupingEnabled || !autoRefreshGrouping) {
    return;
  }

  const existingTimer = regroupTimers.get(windowId);
  if (existingTimer) {
    clearTimeout(existingTimer);
  }

  const timer = setTimeout(async () => {
    regroupTimers.delete(windowId);

    if (!(await isGroupingEnabled())) {
      return;
    }

    try {
      await applyGroupingToWindow(windowId);
    } catch (error) {
      console.error("Failed to auto-group tabs by container.", error);
    }
  }, autoRefreshDelayMs);

  regroupTimers.set(windowId, timer);
}

browser.tabs.onCreated.addListener((tab) => {
  maybeScheduleWindowGrouping(tab.windowId);
});

browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!changeInfo.status && !changeInfo.url) {
    return;
  }

  maybeScheduleWindowGrouping(tab.windowId);
});

browser.tabs.onAttached.addListener((tabId, attachInfo) => {
  maybeScheduleWindowGrouping(attachInfo.newWindowId);
});

browser.runtime.onMessage.addListener((message) => {
  if (!message?.type) {
    return undefined;
  }

  if (message.type === "get-state") {
    return Promise.all([
      isGroupingEnabled(),
      shouldSkipDisableConfirm(),
      shouldOverrideExistingGroups(),
      shouldAutoRefreshGrouping(),
      getAutoRefreshDelayMs()
    ]).then(([
      enabled,
      skipDisableConfirm,
      overrideExistingGroups,
      autoRefreshGrouping,
      autoRefreshDelayMs
    ]) => ({
      enabled,
      skipDisableConfirm,
      overrideExistingGroups,
      autoRefreshGrouping,
      autoRefreshDelayMs
    }));
  }

  if (message.type === "enable-grouping") {
    return setGroupingEnabled(true).then(async () => {
      await applyGroupingToWindow(message.windowId);
      return { enabled: true };
    });
  }

  if (message.type === "disable-grouping") {
    return setGroupingEnabled(false).then(async () => {
      await clearAllGroups();
      return { enabled: false };
    });
  }

  if (message.type === "refresh-grouping") {
    return applyGroupingToWindow(message.windowId).then(() => ({ ok: true }));
  }

  if (message.type === "set-skip-disable-confirm") {
    return setSkipDisableConfirm(Boolean(message.enabled)).then(() => ({
      skipDisableConfirm: Boolean(message.enabled)
    }));
  }

  if (message.type === "set-override-existing-groups") {
    return setOverrideExistingGroups(Boolean(message.enabled)).then(() => ({
      overrideExistingGroups: Boolean(message.enabled)
    }));
  }

  if (message.type === "set-auto-refresh-grouping") {
    return setAutoRefreshGrouping(Boolean(message.enabled)).then(() => ({
      autoRefreshGrouping: Boolean(message.enabled)
    }));
  }

  if (message.type === "set-auto-refresh-delay") {
    return setAutoRefreshDelayMs(message.value).then((autoRefreshDelayMs) => ({
      autoRefreshDelayMs
    }));
  }

  return undefined;
});
