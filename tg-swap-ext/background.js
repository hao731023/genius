// MV3 Service Worker
// 控制循环执行兑换操作

const log = (...a) => console.log("[TG-BG]", ...a);

const SETTINGS_KEY = "tg_swap_settings";

const DEFAULT_SETTINGS = {
  running: false,
  loopCount: 0,        // 已执行次数
  maxLoops: 100,       // 最大循环次数（0 = 无限）
  intervalMs: 5000,    // 每轮间隔时间
  cooldownMs: 3000,    // 执行完成后的冷却时间
};

const deepClone = (o) => JSON.parse(JSON.stringify(o));

async function loadSettings() {
  const res = await chrome.storage.local.get([SETTINGS_KEY]);
  return { ...DEFAULT_SETTINGS, ...(res?.[SETTINGS_KEY] || {}) };
}

async function saveSettings(next) {
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

// ========== 运行时状态 ==========
const ports = new Map(); // portId -> { port, tabId, lastHelloAt }
const spinPorts = new Map(); // portId -> { port, tabId, lastHelloAt }
let nextPortId = 1;

const state = {
  running: false,
  startedAt: null,
  stopReason: null,
  loopCount: 0,
  errorCount: 0,
  lastResult: null,
  executingNonce: null,
};

const spinState = {
  running: false,
  spinCount: 0,
  lastResult: null,
  executingNonce: null,
};

let loopTimer = null;

function getPublicState(settings) {
  return {
    running: state.running,
    startedAt: state.startedAt,
    stopReason: state.stopReason,
    loopCount: state.loopCount,
    errorCount: state.errorCount,
    lastResult: state.lastResult,
    executingNonce: state.executingNonce,
    connectedTabs: Array.from(ports.values()).map((p) => ({
      tabId: p.tabId,
      lastHelloAt: p.lastHelloAt,
    })),
    settings: {
      maxLoops: settings.maxLoops,
      intervalMs: settings.intervalMs,
      cooldownMs: settings.cooldownMs,
    },
  };
}

function getSpinPublicState() {
  return {
    spinRunning: spinState.running,
    spinCount: spinState.spinCount,
    spinLastResult: spinState.lastResult,
    spinConnectedTabs: Array.from(spinPorts.values()).map((p) => ({
      tabId: p.tabId,
      lastHelloAt: p.lastHelloAt,
    })),
  };
}

function broadcast(msg) {
  for (const { port } of ports.values()) {
    try {
      port.postMessage(msg);
    } catch {}
  }
}

function spinBroadcast(msg) {
  for (const { port } of spinPorts.values()) {
    try {
      port.postMessage(msg);
    } catch {}
  }
}

function stopLoop(reason) {
  state.running = false;
  state.stopReason = reason || "manual";
  if (loopTimer) {
    clearTimeout(loopTimer);
    loopTimer = null;
  }
  log("stopped:", reason);
}

// 所有失败都触发刷新
function shouldRefreshOnError(reason, step) {
  return true;
}

async function executeOnce(settings) {
  if (!state.running) return;
  if (ports.size === 0) {
    log("没有连接的页面");
    return;
  }

  // 检查是否达到最大次数
  if (settings.maxLoops > 0 && state.loopCount >= settings.maxLoops) {
    stopLoop("max_loops_reached");
    broadcast({ type: "STATE", payload: getPublicState(settings) });
    return;
  }

  const nonce = `swap_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  state.executingNonce = nonce;

  // 发送执行命令到 content script
  broadcast({ type: "EXECUTE", nonce });

  // 设置超时
  setTimeout(() => {
    if (state.executingNonce === nonce) {
      state.executingNonce = null;
      state.lastResult = { ok: false, reason: "timeout", at: Date.now() };
      log("执行超时");
      scheduleNext(settings);
    }
  }, 120000); // 2分钟超时
}

function scheduleNext(settings) {
  if (!state.running) return;

  const delay = settings.intervalMs || 5000;
  loopTimer = setTimeout(() => {
    executeOnce(settings).catch((e) => log("executeOnce error:", e));
  }, delay);
}

async function startLoop() {
  const settings = await loadSettings();
  state.running = true;
  state.startedAt = Date.now();
  state.stopReason = null;
  state.loopCount = 0;
  state.errorCount = 0;

  settings.running = true;
  await saveSettings(settings);

  log("started");
  executeOnce(settings).catch((e) => log("executeOnce error:", e));
}

// ========== 消息处理 ==========
chrome.runtime.onConnect.addListener((port) => {
  const portId = nextPortId++;
  const senderTabId = port?.sender?.tab?.id ?? null;

  // 区分 swap 和 spin 连接
  if (port.name === "tg-spin") {
    spinPorts.set(portId, { port, tabId: senderTabId, lastHelloAt: null });
    log("spin port connected:", portId, senderTabId);

    port.onMessage.addListener(async (msg) => {
      const p = spinPorts.get(portId);
      if (!p) return;

      if (msg?.type === "SPIN_HELLO") {
        p.tabId = p.tabId ?? msg.tabId ?? null;
        p.lastHelloAt = Date.now();
        port.postMessage({ type: "SPIN_HELLO_ACK", payload: getSpinPublicState() });
        return;
      }

      if (msg?.type === "SPIN_RESULT") {
        const { nonce, ok, reason, step, count } = msg || {};
        if (nonce && spinState.executingNonce && nonce !== spinState.executingNonce) return;

        spinState.executingNonce = null;
        spinState.lastResult = { ok: !!ok, reason: reason || null, step: step || null, count: count || 0, at: Date.now() };

        if (ok) {
          spinState.spinCount += count || 1;
          log(`转盘完成，共 ${spinState.spinCount} 次`);
        } else {
          log(`转盘失败: ${reason} (step: ${step})`);
        }

        spinState.running = false;
        spinBroadcast({ type: "SPIN_STATE", payload: getSpinPublicState() });
        return;
      }
    });

    port.onDisconnect.addListener(() => {
      spinPorts.delete(portId);
      log("spin port disconnected:", portId);
    });
    return;
  }

  // 默认是 swap 连接
  ports.set(portId, { port, tabId: senderTabId, lastHelloAt: null });
  log("port connected:", portId, "tabId:", senderTabId, "sender:", port?.sender?.tab);

  port.onMessage.addListener(async (msg) => {
    const settings = await loadSettings();
    const p = ports.get(portId);
    if (!p) return;

    if (msg?.type === "HELLO") {
      p.tabId = p.tabId ?? msg.tabId ?? null;
      p.lastHelloAt = Date.now();
      port.postMessage({ type: "HELLO_ACK", payload: getPublicState(settings) });
      return;
    }

    if (msg?.type === "RESULT") {
      const { nonce, ok, reason, step } = msg || {};
      if (nonce && state.executingNonce && nonce !== state.executingNonce) return;

      state.executingNonce = null;
      state.lastResult = { ok: !!ok, reason: reason || null, step: step || null, at: Date.now() };

      if (ok) {
        state.loopCount++;
        log(`第 ${state.loopCount} 轮完成`);
      } else {
        state.errorCount++;
        log(`执行失败 (${state.errorCount}): ${reason} (step: ${step})`);
      }

      broadcast({ type: "STATE", payload: getPublicState(settings) });

      // 继续下一轮
      if (state.running) {
        // 检查是否需要刷新页面重试
        const needsRefresh = !ok && shouldRefreshOnError(reason, step);
        log(`检查是否需要刷新: needsRefresh=${needsRefresh}, ok=${ok}, reason=${reason}, step=${step}, tabId=${p.tabId}`);

        if (needsRefresh) {
          // 获取有效的 tabId
          const tabId = p.tabId || (ports.size > 0 ? Array.from(ports.values())[0].tabId : null);

          if (tabId) {
            log(`检测到需要刷新的错误，3秒后刷新页面 (tabId: ${tabId}) 重试...`);
            setTimeout(async () => {
              try {
                await chrome.tabs.reload(tabId);
                log(`已刷新页面，等待重新连接...`);
                // 刷新后等待页面重新加载和连接
                setTimeout(() => scheduleNext(settings), 8000);
              } catch (e) {
                log(`刷新页面失败: ${e.message}`);
                scheduleNext(settings);
              }
            }, 3000);
          } else {
            log(`需要刷新但没有有效的 tabId，跳过刷新`);
            setTimeout(() => scheduleNext(settings), settings.cooldownMs || 3000);
          }
        } else {
          setTimeout(() => scheduleNext(settings), settings.cooldownMs || 3000);
        }
      }
      return;
    }
  });

  port.onDisconnect.addListener(() => {
    ports.delete(portId);
    log("port disconnected:", portId);
  });
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    const settings = await loadSettings();

    if (msg?.type === "GET_STATE") {
      sendResponse({ ok: true, state: getPublicState(settings) });
      return;
    }

    if (msg?.type === "GET_SETTINGS") {
      sendResponse({ ok: true, settings });
      return;
    }

    if (msg?.type === "UPDATE_SETTINGS") {
      const next = { ...settings, ...(msg.settings || {}) };
      await saveSettings(next);
      sendResponse({ ok: true, settings: next });
      broadcast({ type: "STATE", payload: getPublicState(next) });
      return;
    }

    if (msg?.type === "START") {
      await startLoop();
      sendResponse({ ok: true });
      broadcast({ type: "STATE", payload: getPublicState(settings) });
      return;
    }

    if (msg?.type === "STOP") {
      const s = await loadSettings();
      s.running = false;
      await saveSettings(s);
      stopLoop("manual");
      sendResponse({ ok: true });
      broadcast({ type: "STATE", payload: getPublicState(s) });
      return;
    }

    if (msg?.type === "EXECUTE_ONCE") {
      // 手动执行一次（不循环）
      if (ports.size === 0) {
        sendResponse({ ok: false, error: "没有连接的页面" });
        return;
      }
      const nonce = `manual_${Date.now()}`;
      broadcast({ type: "EXECUTE", nonce });
      sendResponse({ ok: true, nonce });
      return;
    }

    // ========== 转盘相关消息 ==========
    if (msg?.type === "GET_SPIN_STATE") {
      sendResponse({ ok: true, state: getSpinPublicState() });
      return;
    }

    if (msg?.type === "SPIN_START") {
      if (spinPorts.size === 0) {
        sendResponse({ ok: false, error: "没有连接的邀请页面" });
        return;
      }
      if (spinState.running) {
        sendResponse({ ok: false, error: "转盘正在运行中" });
        return;
      }
      spinState.running = true;
      const nonce = `spin_${Date.now()}`;
      spinState.executingNonce = nonce;
      spinBroadcast({ type: "SPIN_EXECUTE", nonce, mode: msg.mode || "all" });
      sendResponse({ ok: true, nonce });
      return;
    }

    if (msg?.type === "SPIN_STOP") {
      spinState.running = false;
      spinState.executingNonce = null;
      sendResponse({ ok: true });
      spinBroadcast({ type: "SPIN_STATE", payload: getSpinPublicState() });
      return;
    }

    if (msg?.type === "SPIN_ONCE") {
      if (spinPorts.size === 0) {
        sendResponse({ ok: false, error: "没有连接的邀请页面" });
        return;
      }
      if (spinState.running) {
        sendResponse({ ok: false, error: "转盘正在运行中" });
        return;
      }
      spinState.running = true;
      const nonce = `spin_once_${Date.now()}`;
      spinState.executingNonce = nonce;
      spinBroadcast({ type: "SPIN_EXECUTE", nonce, mode: "once" });
      sendResponse({ ok: true, nonce });
      return;
    }

    sendResponse({ ok: false, error: "unknown_message" });
  })().catch((e) => {
    sendResponse({ ok: false, error: String(e?.message || e) });
  });

  return true;
});

chrome.runtime.onInstalled.addListener(async () => {
  const cur = await loadSettings();
  await saveSettings(cur);
  log("installed; settings ready");
});
