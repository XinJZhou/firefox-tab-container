async function getCurrentWindowId() {
  const [activeTab] = await browser.tabs.query({
    active: true,
    currentWindow: true
  });

  return activeTab?.windowId;
}

function setBusy(toggle, skipConfirmToggle, button, busy) {
  toggle.disabled = busy;
  skipConfirmToggle.disabled = busy;
  button.disabled = busy;
}

function setStatus(statusText, message) {
  statusText.textContent = message;
}

function setConfirmVisible(confirmOverlay, visible) {
  confirmOverlay.classList.toggle("hidden", !visible);
}

document.addEventListener("DOMContentLoaded", async () => {
  const toggle = document.getElementById("grouping-toggle");
  const skipConfirmToggle = document.getElementById("skip-confirm-toggle");
  const overrideGroupsToggle = document.getElementById("override-groups-toggle");
  const autoUngroupNoContainerToggle = document.getElementById("auto-ungroup-no-container-toggle");
  const autoSortNoContainerToggle = document.getElementById("auto-sort-no-container-toggle");
  const autoRefreshToggle = document.getElementById("auto-refresh-toggle");
  const autoRefreshDelayInput = document.getElementById("auto-refresh-delay-input");
  const startupAutoRefreshDelayInput = document.getElementById("startup-auto-refresh-delay-input");
  const refreshButton = document.getElementById("refresh-button");
  const statusText = document.getElementById("status-text");
  const confirmOverlay = document.getElementById("confirm-overlay");
  const confirmDisableButton = document.getElementById("confirm-disable-button");
  const cancelDisableButton = document.getElementById("cancel-disable-button");

  const {
    enabled,
    skipDisableConfirm,
    overrideExistingGroups,
    autoUngroupNoContainerTabs,
    autoSortNoContainerTabs,
    autoRefreshGrouping,
    autoRefreshDelayMs,
    startupAutoRefreshDelayMs
  } = await browser.runtime.sendMessage({ type: "get-state" });
  toggle.checked = enabled;
  skipConfirmToggle.checked = skipDisableConfirm;
  overrideGroupsToggle.checked = overrideExistingGroups;
  autoUngroupNoContainerToggle.checked = autoUngroupNoContainerTabs;
  autoSortNoContainerToggle.checked = autoSortNoContainerTabs;
  autoRefreshToggle.checked = autoRefreshGrouping;
  autoRefreshDelayInput.value = String(autoRefreshDelayMs);
  startupAutoRefreshDelayInput.value = String(startupAutoRefreshDelayMs);
  setStatus(statusText, enabled ? "分组已开启。" : "分组已关闭。");
  setConfirmVisible(confirmOverlay, false);

  skipConfirmToggle.addEventListener("change", async () => {
    try {
      await browser.runtime.sendMessage({
        type: "set-skip-disable-confirm",
        enabled: skipConfirmToggle.checked
      });
      setStatus(
        statusText,
        skipConfirmToggle.checked ? "关闭分组时将不再提示。" : "关闭分组时会先显示确认。"
      );
    } catch (error) {
      skipConfirmToggle.checked = !skipConfirmToggle.checked;
      setStatus(statusText, `设置失败：${error.message}`);
    }
  });

  overrideGroupsToggle.addEventListener("change", async () => {
    try {
      await browser.runtime.sendMessage({
        type: "set-override-existing-groups",
        enabled: overrideGroupsToggle.checked
      });
      setStatus(
        statusText,
        overrideGroupsToggle.checked
          ? "刷新或自动分组时会无视当前分组状态。"
          : "刷新或自动分组时会保留已有分组。"
      );
    } catch (error) {
      overrideGroupsToggle.checked = !overrideGroupsToggle.checked;
      setStatus(statusText, `设置失败：${error.message}`);
    }
  });

  autoUngroupNoContainerToggle.addEventListener("change", async () => {
    try {
      await browser.runtime.sendMessage({
        type: "set-auto-ungroup-no-container-tabs",
        enabled: autoUngroupNoContainerToggle.checked
      });
      setStatus(
        statusText,
        autoUngroupNoContainerToggle.checked
          ? "刷新或自动分组时会把无身份标签移出分组。"
          : "无身份标签会保留当前分组状态。"
      );
    } catch (error) {
      autoUngroupNoContainerToggle.checked = !autoUngroupNoContainerToggle.checked;
      setStatus(statusText, `设置失败：${error.message}`);
    }
  });

  autoSortNoContainerToggle.addEventListener("change", async () => {
    try {
      await browser.runtime.sendMessage({
        type: "set-auto-sort-no-container-tabs",
        enabled: autoSortNoContainerToggle.checked
      });
      setStatus(
        statusText,
        autoSortNoContainerToggle.checked
          ? "刷新或自动分组时会把无身份标签排到分组后面。"
          : "无身份标签会保留当前顺序。"
      );
    } catch (error) {
      autoSortNoContainerToggle.checked = !autoSortNoContainerToggle.checked;
      setStatus(statusText, `设置失败：${error.message}`);
    }
  });

  autoRefreshToggle.addEventListener("change", async () => {
    try {
      await browser.runtime.sendMessage({
        type: "set-auto-refresh-grouping",
        enabled: autoRefreshToggle.checked
      });
      setStatus(
        statusText,
        autoRefreshToggle.checked
          ? "标签变化时会自动刷新分组。"
          : "已关闭自动刷新，只会在手动刷新或开启分组时处理。"
      );
    } catch (error) {
      autoRefreshToggle.checked = !autoRefreshToggle.checked;
      setStatus(statusText, `设置失败：${error.message}`);
    }
  });

  autoRefreshDelayInput.addEventListener("change", async () => {
    const previousValue = autoRefreshDelayInput.dataset.previousValue ?? autoRefreshDelayInput.value;

    try {
      const response = await browser.runtime.sendMessage({
        type: "set-auto-refresh-delay",
        value: autoRefreshDelayInput.value
      });
      autoRefreshDelayInput.value = String(response.autoRefreshDelayMs);
      autoRefreshDelayInput.dataset.previousValue = autoRefreshDelayInput.value;
      setStatus(statusText, `自动刷新延迟已设置为 ${response.autoRefreshDelayMs} ms。`);
    } catch (error) {
      autoRefreshDelayInput.value = previousValue;
      setStatus(statusText, `设置失败：${error.message}`);
    }
  });

  autoRefreshDelayInput.dataset.previousValue = autoRefreshDelayInput.value;

  startupAutoRefreshDelayInput.addEventListener("change", async () => {
    const previousValue =
      startupAutoRefreshDelayInput.dataset.previousValue ?? startupAutoRefreshDelayInput.value;

    try {
      const response = await browser.runtime.sendMessage({
        type: "set-startup-auto-refresh-delay",
        value: startupAutoRefreshDelayInput.value
      });
      startupAutoRefreshDelayInput.value = String(response.startupAutoRefreshDelayMs);
      startupAutoRefreshDelayInput.dataset.previousValue = startupAutoRefreshDelayInput.value;
      setStatus(
        statusText,
        `启动后等待窗口稳定已设置为 ${response.startupAutoRefreshDelayMs} ms。`
      );
    } catch (error) {
      startupAutoRefreshDelayInput.value = previousValue;
      setStatus(statusText, `设置失败：${error.message}`);
    }
  });

  startupAutoRefreshDelayInput.dataset.previousValue = startupAutoRefreshDelayInput.value;

  toggle.addEventListener("change", async () => {
    let shouldReleaseBusy = false;

    try {
      if (toggle.checked) {
        setBusy(toggle, skipConfirmToggle, refreshButton, true);
        overrideGroupsToggle.disabled = true;
        autoUngroupNoContainerToggle.disabled = true;
        autoSortNoContainerToggle.disabled = true;
        autoRefreshToggle.disabled = true;
        autoRefreshDelayInput.disabled = true;
        startupAutoRefreshDelayInput.disabled = true;
        shouldReleaseBusy = true;
        setConfirmVisible(confirmOverlay, false);
        const windowId = await getCurrentWindowId();
        await browser.runtime.sendMessage({ type: "enable-grouping", windowId });
        setStatus(statusText, "已开启，并按当前窗口情况补充分组。");
      } else {
        if (skipConfirmToggle.checked) {
          setBusy(toggle, skipConfirmToggle, refreshButton, true);
          overrideGroupsToggle.disabled = true;
          autoUngroupNoContainerToggle.disabled = true;
          autoSortNoContainerToggle.disabled = true;
          autoRefreshToggle.disabled = true;
          autoRefreshDelayInput.disabled = true;
          startupAutoRefreshDelayInput.disabled = true;
          shouldReleaseBusy = true;
          await browser.runtime.sendMessage({ type: "disable-grouping" });
          setStatus(statusText, "已关闭，并清除了所有窗口的分组。");
        } else {
          setConfirmVisible(confirmOverlay, true);
          setStatus(statusText, "确认后将清除所有窗口中的已有分组。");
        }
      }
    } catch (error) {
      toggle.checked = !toggle.checked;
      setStatus(statusText, `操作失败：${error.message}`);
    } finally {
      if (shouldReleaseBusy) {
        setBusy(toggle, skipConfirmToggle, refreshButton, false);
        overrideGroupsToggle.disabled = false;
        autoUngroupNoContainerToggle.disabled = false;
        autoSortNoContainerToggle.disabled = false;
        autoRefreshToggle.disabled = false;
        autoRefreshDelayInput.disabled = false;
        startupAutoRefreshDelayInput.disabled = false;
      }
    }
  });

  confirmDisableButton.addEventListener("click", async () => {
    setBusy(toggle, skipConfirmToggle, refreshButton, true);
    overrideGroupsToggle.disabled = true;
    autoUngroupNoContainerToggle.disabled = true;
    autoSortNoContainerToggle.disabled = true;
    autoRefreshToggle.disabled = true;
    autoRefreshDelayInput.disabled = true;
    startupAutoRefreshDelayInput.disabled = true;

    try {
      await browser.runtime.sendMessage({ type: "disable-grouping" });
      setConfirmVisible(confirmOverlay, false);
      setStatus(statusText, "已关闭，并清除了所有窗口的分组。");
    } catch (error) {
      toggle.checked = true;
      setStatus(statusText, `操作失败：${error.message}`);
    } finally {
      setBusy(toggle, skipConfirmToggle, refreshButton, false);
      overrideGroupsToggle.disabled = false;
      autoUngroupNoContainerToggle.disabled = false;
      autoSortNoContainerToggle.disabled = false;
      autoRefreshToggle.disabled = false;
      autoRefreshDelayInput.disabled = false;
      startupAutoRefreshDelayInput.disabled = false;
    }
  });

  cancelDisableButton.addEventListener("click", () => {
    toggle.checked = true;
    setConfirmVisible(confirmOverlay, false);
    setStatus(statusText, "已取消清除分组。");
  });

  refreshButton.addEventListener("click", async () => {
    setBusy(toggle, skipConfirmToggle, refreshButton, true);
    overrideGroupsToggle.disabled = true;
    autoUngroupNoContainerToggle.disabled = true;
    autoSortNoContainerToggle.disabled = true;
    autoRefreshToggle.disabled = true;
    autoRefreshDelayInput.disabled = true;
    startupAutoRefreshDelayInput.disabled = true;

    try {
      setConfirmVisible(confirmOverlay, false);
      const windowId = await getCurrentWindowId();
      await browser.runtime.sendMessage({ type: "refresh-grouping", windowId });
      setStatus(statusText, "已根据当前窗口现状刷新分组。");
    } catch (error) {
      setStatus(statusText, `刷新失败：${error.message}`);
    } finally {
      setBusy(toggle, skipConfirmToggle, refreshButton, false);
      overrideGroupsToggle.disabled = false;
      autoUngroupNoContainerToggle.disabled = false;
      autoSortNoContainerToggle.disabled = false;
      autoRefreshToggle.disabled = false;
      autoRefreshDelayInput.disabled = false;
      startupAutoRefreshDelayInput.disabled = false;
    }
  });
});
