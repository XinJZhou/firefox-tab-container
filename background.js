const NO_CONTAINER_ID = "firefox-default";
const SETTINGS_KEY = "groupingEnabled";
const SKIP_CONFIRM_KEY = "skipDisableConfirm";
const OVERRIDE_EXISTING_GROUPS_KEY = "overrideExistingGroups";
const AUTO_UNGROUP_NO_CONTAINER_KEY = "autoUngroupNoContainerTabs";
const AUTO_SORT_NO_CONTAINER_KEY = "autoSortNoContainerTabs";
const AUTO_REFRESH_KEY = "autoRefreshGrouping";
const AUTO_REFRESH_DELAY_KEY = "autoRefreshDelayMs";
const STARTUP_AUTO_REFRESH_DELAY_KEY = "startupAutoRefreshDelayMs";
const TAB_GROUP_ID_NONE = browser.tabGroups?.TAB_GROUP_ID_NONE ?? -1;
const DEFAULT_AUTO_REFRESH_DELAY_MS = 300;
const DEFAULT_STARTUP_AUTO_REFRESH_DELAY_MS = 1000;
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
const groupingRuns = new Map();
const pendingGroupingWindows = new Set();
const windowLastActivityAt = new Map();
const startupSettledWindows = new Set();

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

async function shouldAutoUngroupNoContainerTabs() {
  const stored = await browser.storage.local.get(AUTO_UNGROUP_NO_CONTAINER_KEY);
  return Boolean(stored[AUTO_UNGROUP_NO_CONTAINER_KEY]);
}

async function shouldAutoSortNoContainerTabs() {
  const stored = await browser.storage.local.get(AUTO_SORT_NO_CONTAINER_KEY);
  return Boolean(stored[AUTO_SORT_NO_CONTAINER_KEY]);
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

async function getStartupAutoRefreshDelayMs() {
  const stored = await browser.storage.local.get(STARTUP_AUTO_REFRESH_DELAY_KEY);
  const value = Number(stored[STARTUP_AUTO_REFRESH_DELAY_KEY]);

  if (!Number.isFinite(value)) {
    return DEFAULT_STARTUP_AUTO_REFRESH_DELAY_MS;
  }

  return Math.max(0, Math.min(60000, Math.round(value)));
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

async function setAutoUngroupNoContainerTabs(enabled) {
  await browser.storage.local.set({ [AUTO_UNGROUP_NO_CONTAINER_KEY]: enabled });
}

async function setAutoSortNoContainerTabs(enabled) {
  await browser.storage.local.set({ [AUTO_SORT_NO_CONTAINER_KEY]: enabled });
}

async function setAutoRefreshGrouping(enabled) {
  await browser.storage.local.set({ [AUTO_REFRESH_KEY]: enabled });
}

async function setAutoRefreshDelayMs(value) {
  const normalizedValue = Math.max(0, Math.min(5000, Math.round(Number(value) || 0)));
  await browser.storage.local.set({ [AUTO_REFRESH_DELAY_KEY]: normalizedValue });
  return normalizedValue;
}

async function setStartupAutoRefreshDelayMs(value) {
  const normalizedValue = Math.max(0, Math.min(60000, Math.round(Number(value) || 0)));
  await browser.storage.local.set({ [STARTUP_AUTO_REFRESH_DELAY_KEY]: normalizedValue });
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

function isNoContainerTab(tab) {
  return (tab.cookieStoreId ?? NO_CONTAINER_ID) === NO_CONTAINER_ID;
}

async function sortNoContainerTabsBelowContainerTabs(windowId) {
  const tabs = await browser.tabs.query({ windowId });
  const movableTabs = tabs.filter((tab) => !tab.pinned);
  const noContainerTabs = movableTabs.filter(isNoContainerTab);

  if (noContainerTabs.length === 0 || noContainerTabs.length === movableTabs.length) {
    return;
  }

  const lastContainerTab = [...movableTabs].reverse().find((tab) => !isNoContainerTab(tab));
  if (!lastContainerTab) {
    return;
  }

  const alreadyBelowContainers = noContainerTabs.every((tab) => tab.index > lastContainerTab.index);
  if (alreadyBelowContainers) {
    return;
  }

  await browser.tabs.move(
    noContainerTabs.map((tab) => tab.id),
    { windowId, index: lastContainerTab.index + 1 }
  );
}

async function applyGroupingToWindow(windowId) {
  ensureNativeGroupingSupport();
  ensureWindowId(windowId);

  const [
    tabs,
    identities,
    overrideExistingGroups,
    autoUngroupNoContainerTabs,
    autoSortNoContainerTabs
  ] = await Promise.all([
    browser.tabs.query({ windowId }),
    browser.contextualIdentities.query({}),
    shouldOverrideExistingGroups(),
    shouldAutoUngroupNoContainerTabs(),
    shouldAutoSortNoContainerTabs()
  ]);

  if (tabs.length === 0) {
    return;
  }

  const noContainerGroupedTabIds = autoUngroupNoContainerTabs
    ? tabs
        .filter(isNoContainerTab)
        .filter((tab) => tab.groupId !== TAB_GROUP_ID_NONE)
        .map((tab) => tab.id)
    : [];

  if (noContainerGroupedTabIds.length > 0) {
    await browser.tabs.ungroup(noContainerGroupedTabIds);
  }

  const noContainerGroupedTabIdSet = new Set(noContainerGroupedTabIds);
  const effectiveTabs = noContainerGroupedTabIds.length > 0
    ? tabs.map((tab) => (
        noContainerGroupedTabIdSet.has(tab.id)
          ? { ...tab, groupId: TAB_GROUP_ID_NONE }
          : tab
      ))
    : tabs;

  const { identityById } = buildIdentityMaps(identities);
  const groupMetadataById = buildGroupMetadataById(effectiveTabs, identityById);
  const existingGroupByContainer = buildExistingGroupByContainer(groupMetadataById);
  const tabsByContainer = new Map();

  for (const tab of effectiveTabs) {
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

  if (autoSortNoContainerTabs) {
    await sortNoContainerTabsBelowContainerTabs(windowId);
  }
}

async function runGroupingForWindow(windowId) {
  const activeRun = groupingRuns.get(windowId);
  if (activeRun) {
    pendingGroupingWindows.add(windowId);
    await activeRun;
    return;
  }

  const run = (async () => {
    try {
      await applyGroupingToWindow(windowId);
    } finally {
      groupingRuns.delete(windowId);
    }
  })();

  groupingRuns.set(windowId, run);
  await run;

  if (pendingGroupingWindows.has(windowId)) {
    pendingGroupingWindows.delete(windowId);
    await runGroupingForWindow(windowId);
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

function noteWindowActivity(windowId) {
  if (windowId === browser.windows.WINDOW_ID_NONE) {
    return;
  }

  windowLastActivityAt.set(windowId, Date.now());
}

async function maybeScheduleWindowGrouping(windowId) {
  if (windowId === browser.windows.WINDOW_ID_NONE) {
    return;
  }

  const [
    groupingEnabled,
    autoRefreshGrouping,
    autoRefreshDelayMs,
    startupAutoRefreshDelayMs
  ] = await Promise.all([
    isGroupingEnabled(),
    shouldAutoRefreshGrouping(),
    getAutoRefreshDelayMs(),
    getStartupAutoRefreshDelayMs()
  ]);

  if (!groupingEnabled || !autoRefreshGrouping) {
    return;
  }

  const existingTimer = regroupTimers.get(windowId);
  if (existingTimer) {
    clearTimeout(existingTimer);
  }

  const lastActivityAt = windowLastActivityAt.get(windowId) ?? Date.now();
  const startupPending = !startupSettledWindows.has(windowId);
  const msSinceLastActivity = Date.now() - lastActivityAt;
  const startupWaitMs = startupPending
    ? Math.max(0, startupAutoRefreshDelayMs - msSinceLastActivity)
    : 0;
  const nextDelayMs = Math.max(autoRefreshDelayMs, startupWaitMs);

  const timer = setTimeout(async () => {
    regroupTimers.delete(windowId);

    if (!(await isGroupingEnabled())) {
      return;
    }

    try {
      const currentLastActivityAt = windowLastActivityAt.get(windowId) ?? Date.now();
      if (
        !startupSettledWindows.has(windowId) &&
        Date.now() - currentLastActivityAt < startupAutoRefreshDelayMs
      ) {
        await maybeScheduleWindowGrouping(windowId);
        return;
      }

      startupSettledWindows.add(windowId);
      await runGroupingForWindow(windowId);
    } catch (error) {
      console.error("Failed to auto-group tabs by container.", error);
    }
  }, nextDelayMs);

  regroupTimers.set(windowId, timer);
}

browser.tabs.onCreated.addListener((tab) => {
  noteWindowActivity(tab.windowId);
  maybeScheduleWindowGrouping(tab.windowId);
});

browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!changeInfo.status && !changeInfo.url) {
    return;
  }

  noteWindowActivity(tab.windowId);
  maybeScheduleWindowGrouping(tab.windowId);
});

browser.tabs.onAttached.addListener((tabId, attachInfo) => {
  noteWindowActivity(attachInfo.newWindowId);
  maybeScheduleWindowGrouping(attachInfo.newWindowId);
});

async function initializeAutoGrouping() {
  const tabs = await browser.tabs.query({});
  const windowIds = new Set(
    tabs
      .map((tab) => tab.windowId)
      .filter((windowId) => typeof windowId === "number" && windowId !== browser.windows.WINDOW_ID_NONE)
  );

  for (const windowId of windowIds) {
    noteWindowActivity(windowId);
    maybeScheduleWindowGrouping(windowId);
  }
}

browser.runtime.onMessage.addListener((message) => {
  if (!message?.type) {
    return undefined;
  }

  if (message.type === "get-state") {
    return Promise.all([
      isGroupingEnabled(),
      shouldSkipDisableConfirm(),
      shouldOverrideExistingGroups(),
      shouldAutoUngroupNoContainerTabs(),
      shouldAutoSortNoContainerTabs(),
      shouldAutoRefreshGrouping(),
      getAutoRefreshDelayMs(),
      getStartupAutoRefreshDelayMs()
    ]).then(([
      enabled,
      skipDisableConfirm,
      overrideExistingGroups,
      autoUngroupNoContainerTabs,
      autoSortNoContainerTabs,
      autoRefreshGrouping,
      autoRefreshDelayMs,
      startupAutoRefreshDelayMs
    ]) => ({
      enabled,
      skipDisableConfirm,
      overrideExistingGroups,
      autoUngroupNoContainerTabs,
      autoSortNoContainerTabs,
      autoRefreshGrouping,
      autoRefreshDelayMs,
      startupAutoRefreshDelayMs
    }));
  }

  if (message.type === "enable-grouping") {
    return setGroupingEnabled(true).then(async () => {
      startupSettledWindows.add(message.windowId);
      await runGroupingForWindow(message.windowId);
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
    return runGroupingForWindow(message.windowId).then(() => ({ ok: true }));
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

  if (message.type === "set-auto-ungroup-no-container-tabs") {
    return setAutoUngroupNoContainerTabs(Boolean(message.enabled)).then(() => ({
      autoUngroupNoContainerTabs: Boolean(message.enabled)
    }));
  }

  if (message.type === "set-auto-sort-no-container-tabs") {
    return setAutoSortNoContainerTabs(Boolean(message.enabled)).then(() => ({
      autoSortNoContainerTabs: Boolean(message.enabled)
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

  if (message.type === "set-startup-auto-refresh-delay") {
    return setStartupAutoRefreshDelayMs(message.value).then((startupAutoRefreshDelayMs) => ({
      startupAutoRefreshDelayMs
    }));
  }

  return undefined;
});

initializeAutoGrouping().catch((error) => {
  console.error("Failed to initialize auto-grouping.", error);
});
