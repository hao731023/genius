document.addEventListener("DOMContentLoaded", async () => {
  const $ = (id) => document.getElementById(id);

  // 兑换相关元素
  const statusDot = $("statusDot");
  const connectedStatus = $("connectedStatus");
  const connectHint = $("connectHint");
  const loopCount = $("loopCount");
  const errorCount = $("errorCount");
  const runningStatus = $("runningStatus");
  const lastResultBox = $("lastResultBox");
  const maxLoopsInput = $("maxLoops");
  const intervalSecInput = $("intervalSec");
  const cooldownSecInput = $("cooldownSec");
  const btnStart = $("btnStart");
  const btnStop = $("btnStop");
  const btnOnce = $("btnOnce");
  const remainingCount = $("remainingCount");

  // 转盘相关元素
  const spinConnectedStatus = $("spinConnectedStatus");
  const spinConnectHint = $("spinConnectHint");
  const spinCount = $("spinCount");
  const spinRunningStatus = $("spinRunningStatus");
  const spinLastResultBox = $("spinLastResultBox");
  const btnSpinAll = $("btnSpinAll");
  const btnSpinStop = $("btnSpinStop");
  const btnSpinOnce = $("btnSpinOnce");

  // 标签页切换
  const tabs = document.querySelectorAll(".tab-btn");
  const tabContents = document.querySelectorAll(".tab-content");

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const targetId = tab.dataset.tab;
      tabs.forEach((t) => t.classList.remove("active"));
      tabContents.forEach((c) => c.classList.remove("active"));
      tab.classList.add("active");
      $(`tab-${targetId}`).classList.add("active");
    });
  });

  // 停止原因映射
  const stopReasonMap = {
    manual: "已停止",
    max_loops_reached: "已达上限",
    timeout: "超时",
    error: "错误",
  };

  function updateUI(state) {
    if (!state) return;

    const connected = state.connectedTabs?.length || 0;
    loopCount.textContent = state.loopCount || 0;
    errorCount.textContent = state.errorCount || 0;

    // 计算剩余次数
    const maxLoops = state.settings?.maxLoops || 0;
    const currentLoops = state.loopCount || 0;
    if (maxLoops === 0) {
      remainingCount.textContent = "∞";
    } else {
      const remaining = Math.max(0, maxLoops - currentLoops);
      remainingCount.textContent = remaining;
    }

    // 连接状态显示
    if (connected > 0) {
      connectedStatus.textContent = "已连接";
      connectedStatus.className = "info-value connected";
      connectHint.classList.remove("show");
    } else {
      connectedStatus.textContent = "未连接";
      connectedStatus.className = "info-value disconnected";
      connectHint.classList.add("show");
    }

    if (state.running) {
      runningStatus.textContent = "运行中";
      runningStatus.className = "info-value running";
      statusDot.className = "status-indicator running";
      btnStart.disabled = true;
      btnStop.disabled = false;
    } else {
      const reason = state.stopReason
        ? stopReasonMap[state.stopReason] || state.stopReason
        : "已停止";
      runningStatus.textContent = reason;
      runningStatus.className = "info-value stopped";
      statusDot.className = connected > 0 ? "status-indicator connected" : "status-indicator";
      btnStart.disabled = connected === 0;
      btnStop.disabled = true;
    }

    if (state.lastResult) {
      const r = state.lastResult;
      lastResultBox.className = `result-toast ${r.ok ? "success" : "error"}`;
      if (r.ok) {
        lastResultBox.textContent = "上次执行成功";
      } else {
        lastResultBox.textContent = `失败: ${r.reason || "未知"} (步骤: ${r.step || "-"})`;
      }
    } else {
      lastResultBox.className = "";
      lastResultBox.textContent = "";
    }

    // 只在输入框没有焦点时更新设置值，避免用户输入时被覆盖
    if (state.settings && document.activeElement !== maxLoopsInput &&
        document.activeElement !== intervalSecInput && document.activeElement !== cooldownSecInput) {
      maxLoopsInput.value = state.settings.maxLoops ?? 100;
      // 后端存的是毫秒，UI显示为秒
      intervalSecInput.value = Math.round((state.settings.intervalMs ?? 5000) / 1000);
      cooldownSecInput.value = Math.round((state.settings.cooldownMs ?? 3000) / 1000);
    }
  }

  async function fetchState() {
    try {
      const res = await chrome.runtime.sendMessage({ type: "GET_STATE" });
      if (res?.ok) updateUI(res.state);
    } catch (e) {
      console.error("fetchState error:", e);
    }
  }

  async function saveSettings() {
    // UI输入为秒，转换为毫秒发送给后端
    const settings = {
      maxLoops: parseInt(maxLoopsInput.value) || 0,
      intervalMs: Math.max(1000, (parseInt(intervalSecInput.value) || 5) * 1000),
      cooldownMs: Math.max(0, (parseInt(cooldownSecInput.value) || 3) * 1000),
    };
    try {
      await chrome.runtime.sendMessage({ type: "UPDATE_SETTINGS", settings });
    } catch (e) {
      console.error("saveSettings error:", e);
    }
  }

  btnStart.addEventListener("click", async () => {
    await saveSettings();
    try {
      await chrome.runtime.sendMessage({ type: "START" });
      await fetchState();
    } catch (e) {
      console.error("start error:", e);
    }
  });

  btnStop.addEventListener("click", async () => {
    try {
      await chrome.runtime.sendMessage({ type: "STOP" });
      await fetchState();
    } catch (e) {
      console.error("stop error:", e);
    }
  });

  btnOnce.addEventListener("click", async () => {
    try {
      const res = await chrome.runtime.sendMessage({ type: "EXECUTE_ONCE" });
      if (!res?.ok) {
        alert(res?.error || "执行失败");
      }
    } catch (e) {
      console.error("execute once error:", e);
    }
  });

  // 设置变化时自动保存
  [maxLoopsInput, intervalSecInput, cooldownSecInput].forEach((input) => {
    input.addEventListener("change", saveSettings);
  });

  // ========== 转盘相关函数 ==========

  function updateSpinUI(state) {
    if (!state) return;

    const connected = state.spinConnectedTabs?.length || 0;
    spinCount.textContent = state.spinCount || 0;

    // 连接状态显示
    if (connected > 0) {
      spinConnectedStatus.textContent = "已连接";
      spinConnectedStatus.className = "info-value connected";
      spinConnectHint.classList.remove("show");
    } else {
      spinConnectedStatus.textContent = "未连接";
      spinConnectedStatus.className = "info-value disconnected";
      spinConnectHint.classList.add("show");
    }

    if (state.spinRunning) {
      spinRunningStatus.textContent = "运行中";
      spinRunningStatus.className = "info-value running";
      btnSpinAll.disabled = true;
      btnSpinOnce.disabled = true;
      btnSpinStop.disabled = false;
    } else {
      spinRunningStatus.textContent = "已停止";
      spinRunningStatus.className = "info-value stopped";
      btnSpinAll.disabled = connected === 0;
      btnSpinOnce.disabled = connected === 0;
      btnSpinStop.disabled = true;
    }

    if (state.spinLastResult) {
      const r = state.spinLastResult;
      spinLastResultBox.className = `result-toast ${r.ok ? "success" : "error"}`;
      if (r.ok) {
        spinLastResultBox.textContent = r.count > 1 ? `成功旋转 ${r.count} 次` : "旋转成功";
      } else {
        spinLastResultBox.textContent = `失败: ${r.reason || "未知"}`;
      }
    } else {
      spinLastResultBox.className = "";
      spinLastResultBox.textContent = "";
    }
  }

  async function fetchSpinState() {
    try {
      const res = await chrome.runtime.sendMessage({ type: "GET_SPIN_STATE" });
      if (res?.ok) updateSpinUI(res.state);
    } catch (e) {
      console.error("fetchSpinState error:", e);
    }
  }

  btnSpinAll.addEventListener("click", async () => {
    try {
      const res = await chrome.runtime.sendMessage({ type: "SPIN_START", mode: "all" });
      if (!res?.ok) {
        alert(res?.error || "启动失败");
      }
      await fetchSpinState();
    } catch (e) {
      console.error("spin all error:", e);
    }
  });

  btnSpinStop.addEventListener("click", async () => {
    try {
      await chrome.runtime.sendMessage({ type: "SPIN_STOP" });
      await fetchSpinState();
    } catch (e) {
      console.error("spin stop error:", e);
    }
  });

  btnSpinOnce.addEventListener("click", async () => {
    try {
      const res = await chrome.runtime.sendMessage({ type: "SPIN_ONCE" });
      if (!res?.ok) {
        alert(res?.error || "执行失败");
      }
    } catch (e) {
      console.error("spin once error:", e);
    }
  });

  // 初始加载
  await fetchState();
  await fetchSpinState();

  // 定时刷新状态
  setInterval(() => {
    fetchState();
    fetchSpinState();
  }, 1000);
});
