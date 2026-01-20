(() => {
  "use strict";

  const log = (...a) => console.log("[TG-SPIN-CS]", ...a);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const shouldRun = () =>
    location.host === "www.tradegenius.com" && location.pathname.includes("/points/referrals");

  const waitFor = async (fn, timeoutMs) => {
    const st = Date.now();
    while (Date.now() - st < timeoutMs) {
      const v = fn();
      if (v) return v;
      await sleep(120);
    }
    return null;
  };

  const ensureExecutorReady = async () => {
    const ok = await waitFor(() => window.__TG_SPIN_EXECUTOR__?.spinOnce, 15000);
    return !!ok;
  };

  // 状态显示徽章（右下角）
  const badge = (() => {
    let el = null;
    const ensure = () => {
      if (el) return el;
      el = document.createElement("div");
      el.style.cssText =
        "position:fixed;right:12px;bottom:70px;z-index:999999;" +
        "padding:10px 14px;border-radius:8px;" +
        "background:rgba(20,20,30,.92);border:1px solid rgba(255,255,255,.15);" +
        "backdrop-filter:blur(10px);color:#fff;font:13px/1.4 -apple-system,BlinkMacSystemFont,sans-serif;" +
        "min-width:180px;box-shadow:0 8px 24px rgba(0,0,0,.4)";
      el.textContent = "TG-Spin: idle";
      document.documentElement.appendChild(el);
      return el;
    };
    return {
      set: (txt) => {
        try {
          ensure().textContent = txt;
        } catch {}
      },
      setColor: (bg) => {
        try {
          ensure().style.borderColor = bg;
        } catch {}
      },
    };
  })();

  let port = null;
  let lastHelloAt = 0;
  let reconnectTimer = null;
  let inFlightNonce = null;

  const hello = () => {
    if (!port) return;
    const t = Date.now();
    if (t - lastHelloAt < 900) return;
    lastHelloAt = t;
    try {
      port.postMessage({ type: "SPIN_HELLO", tabId: null });
    } catch {}
  };

  const connect = () => {
    if (port) return;
    try {
      port = chrome.runtime.connect({ name: "tg-spin" });
      badge.set("TG-Spin: connected");
      badge.setColor("rgba(100,200,100,.5)");
      port.onMessage.addListener(onPortMsg);
      port.onDisconnect.addListener(() => {
        port = null;
        badge.set("TG-Spin: disconnected");
        badge.setColor("rgba(255,100,100,.5)");
        if (reconnectTimer) clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(connect, 800);
      });
      hello();
    } catch (e) {
      port = null;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connect, 1200);
    }
  };

  async function onPortMsg(msg) {
    if (!msg || typeof msg !== "object") return;

    if (msg.type === "SPIN_EXECUTE") {
      const { nonce, mode } = msg; // mode: "once" | "all"
      if (inFlightNonce) {
        port?.postMessage({ type: "SPIN_RESULT", nonce, ok: false, reason: "busy" });
        return;
      }

      inFlightNonce = nonce || `no_nonce_${Date.now()}`;
      badge.set("TG-Spin: 执行中...");
      badge.setColor("rgba(255,200,50,.5)");

      const ready = await ensureExecutorReady();
      if (!ready) {
        port?.postMessage({
          type: "SPIN_RESULT",
          nonce,
          ok: false,
          step: "init",
          reason: "executor_not_ready",
        });
        inFlightNonce = null;
        badge.set("TG-Spin: executor 未就绪");
        return;
      }

      try {
        let res;
        if (mode === "all") {
          res = await window.__TG_SPIN_EXECUTOR__.spinAll();
        } else {
          res = await window.__TG_SPIN_EXECUTOR__.spinOnce();
        }
        const ok = !!res?.ok;
        badge.set(ok ? `TG-Spin: 完成 ✓ ${res.count ? `(${res.count}次)` : ""}` : `TG-Spin: 失败 - ${res?.reason || "unknown"}`);
        badge.setColor(ok ? "rgba(100,200,100,.5)" : "rgba(255,100,100,.5)");
        port?.postMessage({
          type: "SPIN_RESULT",
          nonce,
          ok,
          count: res?.count || (ok ? 1 : 0),
          step: res?.step || null,
          reason: res?.reason || null,
        });
      } catch (e) {
        badge.set(`TG-Spin: 异常 - ${e?.message || e}`);
        badge.setColor("rgba(255,100,100,.5)");
        port?.postMessage({
          type: "SPIN_RESULT",
          nonce,
          ok: false,
          step: "exception",
          reason: String(e?.message || e),
        });
      } finally {
        inFlightNonce = null;
      }
    }

    if (msg.type === "SPIN_STATUS") {
      const ready = await ensureExecutorReady();
      if (!ready) {
        port?.postMessage({ type: "SPIN_STATUS_RESULT", available: false, reason: "executor_not_ready" });
        return;
      }
      const status = window.__TG_SPIN_EXECUTOR__.getStatus();
      port?.postMessage({ type: "SPIN_STATUS_RESULT", ...status });
    }
  }

  async function boot() {
    if (!shouldRun()) return;
    badge.set("TG-Spin: idle");
    connect();

    setInterval(() => {
      if (!shouldRun()) return;
      if (!port) connect();
      hello();
    }, 2000);

    log("spin-content ready");
  }

  boot();
})();
