(() => {
  "use strict";

  const log = (...a) => console.log("[TG-SPIN]", ...a);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const CFG = {
    pollMs: 200,
    waitElementMs: 10000,
    waitSpinCompleteMs: 15000,
  };

  // ========== 工具函数 ==========

  const normalize = (s) => (s || "").replace(/\s+/g, " ").trim();

  const isVisible = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  const isDisabled = (btn) =>
    !!btn && (btn.disabled || btn.getAttribute("aria-disabled") === "true");

  // 模拟鼠标事件
  const mouse = (type, el, x, y) =>
    el.dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y })
    );

  // 模拟完整点击
  const domClick = (el) => {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    mouse("mousemove", el, x, y);
    mouse("mousedown", el, x, y);
    mouse("mouseup", el, x, y);
    mouse("click", el, x, y);
  };

  // 等待条件满足
  const waitFor = async (fn, timeoutMs) => {
    const st = Date.now();
    while (Date.now() - st < timeoutMs) {
      const v = fn();
      if (v) return v;
      await sleep(CFG.pollMs);
    }
    return null;
  };

  // 查找包含特定文字的按钮
  const findBtnByText = (text, root = document) => {
    const btns = Array.from(root.querySelectorAll("button")).filter(isVisible);
    return btns.find((b) => normalize(b.textContent).includes(text)) || null;
  };

  // ========== 转盘流程步骤 ==========

  // 检查是否在邀请页面
  const isOnReferralsPage = () => {
    return location.pathname.includes("/points/referrals");
  };

  // 检查转盘卡片状态
  const checkSpinCardStatus = () => {
    // 查找 GameSpinCard 组件
    const spinCard = document.querySelector('[data-sentry-component="GameSpinCard"]');
    if (!spinCard) {
      return { available: false, reason: "找不到转盘卡片" };
    }

    // 检查按钮状态
    const btn = spinCard.querySelector("button");
    if (!btn) {
      return { available: false, reason: "找不到转盘按钮" };
    }

    const btnText = normalize(btn.textContent);
    log(`转盘按钮文本: ${btnText}`);

    if (btnText.includes("没有可用的旋转")) {
      return { available: false, reason: "没有可用的旋转" };
    }

    if (btnText.includes("转动轮盘")) {
      return { available: true, btn };
    }

    return { available: false, reason: `未知按钮状态: ${btnText}` };
  };

  // 步骤1: 点击邀请页的"转动轮盘"按钮打开弹窗
  const clickSpinCardBtn = async () => {
    log("步骤1: 点击转盘卡片按钮");

    const status = checkSpinCardStatus();
    if (!status.available) {
      return { ok: false, reason: status.reason };
    }

    domClick(status.btn);
    await sleep(800);
    return { ok: true };
  };

  // 步骤2: 等待弹窗出现并检查可用次数
  const waitForSpinModal = async () => {
    log("步骤2: 等待转盘弹窗出现");

    const modal = await waitFor(() => {
      const m = document.querySelector('[data-sentry-component="SpinWheelModal"]');
      if (m && isVisible(m)) return m;
      return null;
    }, CFG.waitElementMs);

    if (!modal) {
      return { ok: false, reason: "转盘弹窗未出现" };
    }

    await sleep(500);

    // 检查可用次数
    const availableText = modal.querySelector(".text-genius-green");
    if (availableText) {
      log(`可用次数信息: ${normalize(availableText.textContent)}`);
    }

    return { ok: true, modal };
  };

  // 步骤3: 点击弹窗内的"转动轮盘"按钮
  const clickSpinBtn = async (modal) => {
    log("步骤3: 点击弹窗内转动轮盘按钮");

    // 在弹窗内查找"转动轮盘"按钮
    const spinBtn = await waitFor(() => {
      const btns = modal.querySelectorAll("button");
      for (const btn of btns) {
        if (!isVisible(btn)) continue;
        if (isDisabled(btn)) continue;
        const text = normalize(btn.textContent);
        if (text.includes("转动轮盘")) {
          return btn;
        }
      }
      return null;
    }, CFG.waitElementMs);

    if (!spinBtn) {
      // 检查是否已经没有次数了
      const noSpinText = modal.querySelector(".text-genius-green");
      if (noSpinText && normalize(noSpinText.textContent).includes("通过")) {
        return { ok: false, reason: "没有可用旋转次数" };
      }
      return { ok: false, reason: "找不到转动轮盘按钮" };
    }

    domClick(spinBtn);
    await sleep(500);
    return { ok: true };
  };

  // 步骤4: 等待旋转完成
  const waitForSpinComplete = async (modal) => {
    log("步骤4: 等待旋转完成");

    // 等待"旋转中..."按钮出现
    const spinningBtn = await waitFor(() => {
      const btns = modal.querySelectorAll("button");
      for (const btn of btns) {
        const text = normalize(btn.textContent);
        if (text.includes("旋转中")) {
          return btn;
        }
      }
      return null;
    }, 3000);

    if (spinningBtn) {
      log("检测到旋转中状态");
    }

    // 等待旋转完成 - 检测结算画面（包含"您赢得！"或"返回转盘"按钮）
    const result = await waitFor(() => {
      // 方法1: 查找"您赢得！"文本
      const banners = modal.querySelectorAll('[data-sentry-component="SpinBanner"]');
      for (const banner of banners) {
        const text = normalize(banner.textContent);
        if (text.includes("您") && text.includes("赢得")) {
          return { type: "win", element: banner };
        }
      }

      // 方法2: 查找"返回转盘"按钮
      const btns = modal.querySelectorAll("button");
      for (const btn of btns) {
        const text = normalize(btn.textContent);
        if (text.includes("返回转盘")) {
          return { type: "return", element: btn };
        }
      }

      return null;
    }, CFG.waitSpinCompleteMs);

    if (!result) {
      return { ok: false, reason: "等待旋转结果超时" };
    }

    log(`旋转完成，检测到: ${result.type}`);
    await sleep(1000);
    return { ok: true, result };
  };

  // 步骤5: 关闭结算画面或返回转盘
  const closeResultOrReturn = async (modal, result) => {
    log("步骤5: 关闭结算画面");

    // 查找"返回转盘"按钮
    const returnBtn = await waitFor(() => {
      const btns = modal.querySelectorAll("button");
      for (const btn of btns) {
        if (!isVisible(btn)) continue;
        const text = normalize(btn.textContent);
        if (text.includes("返回转盘")) {
          return btn;
        }
      }
      return null;
    }, 3000);

    if (returnBtn) {
      log("点击返回转盘按钮");
      domClick(returnBtn);
      await sleep(800);
      return { ok: true, action: "return" };
    }

    // 如果没有返回按钮，尝试关闭弹窗
    // 查找关闭按钮（通常是 X 图标）
    const closeBtn = modal.querySelector('button[aria-label="Close"], button svg.lucide-x')?.closest("button");
    if (closeBtn) {
      log("点击关闭按钮");
      domClick(closeBtn);
      await sleep(500);
      return { ok: true, action: "close" };
    }

    // 尝试按 ESC 键关闭
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await sleep(500);

    return { ok: true, action: "esc" };
  };

  // 检查是否还有剩余次数
  const checkRemainingSpins = async (modal) => {
    log("检查剩余旋转次数");

    await sleep(500);

    // 查找可用次数提示
    const greenTexts = modal.querySelectorAll(".text-genius-green");
    for (const el of greenTexts) {
      const text = normalize(el.textContent);
      log(`绿色提示: ${text}`);
      // "1次旋转可用！" 格式
      const match = text.match(/(\d+)次旋转可用/);
      if (match) {
        return { remaining: parseInt(match[1]) };
      }
      // 如果包含"通过"，说明需要交易才能获得更多次数
      if (text.includes("通过")) {
        return { remaining: 0 };
      }
    }

    // 检查是否还有转动轮盘按钮可用
    const spinBtn = findBtnByText("转动轮盘", modal);
    if (spinBtn && !isDisabled(spinBtn)) {
      return { remaining: 1 }; // 至少还有一次
    }

    return { remaining: 0 };
  };

  // ========== 主执行函数 ==========

  let inFlight = false;

  /**
   * 执行一次转盘
   * @returns {Promise<{ok: boolean, reason?: string, reward?: string}>}
   */
  async function spinOnce() {
    if (inFlight) return { ok: false, reason: "busy" };
    inFlight = true;

    try {
      // 检查是否在正确页面
      if (!isOnReferralsPage()) {
        return { ok: false, reason: "不在邀请页面" };
      }

      // 检查转盘卡片状态
      const cardStatus = checkSpinCardStatus();
      if (!cardStatus.available) {
        return { ok: false, reason: cardStatus.reason };
      }

      // 步骤1: 点击转盘卡片按钮打开弹窗
      const step1 = await clickSpinCardBtn();
      if (!step1.ok) return { ok: false, step: "clickSpinCardBtn", reason: step1.reason };

      // 步骤2: 等待弹窗出现
      const step2 = await waitForSpinModal();
      if (!step2.ok) return { ok: false, step: "waitForSpinModal", reason: step2.reason };
      const modal = step2.modal;

      // 步骤3: 点击转动轮盘按钮
      const step3 = await clickSpinBtn(modal);
      if (!step3.ok) return { ok: false, step: "clickSpinBtn", reason: step3.reason };

      // 步骤4: 等待旋转完成
      const step4 = await waitForSpinComplete(modal);
      if (!step4.ok) return { ok: false, step: "waitForSpinComplete", reason: step4.reason };

      // 步骤5: 关闭结算画面
      const step5 = await closeResultOrReturn(modal, step4.result);
      if (!step5.ok) return { ok: false, step: "closeResult", reason: step5.reason };

      // 如果是返回转盘，检查是否还有次数
      if (step5.action === "return") {
        const remaining = await checkRemainingSpins(modal);
        return { ok: true, hasMore: remaining.remaining > 0 };
      }

      return { ok: true };
    } catch (e) {
      return { ok: false, reason: String(e?.message || e) };
    } finally {
      inFlight = false;
    }
  }

  /**
   * 执行所有可用的转盘次数
   * @returns {Promise<{ok: boolean, count: number, reason?: string}>}
   */
  async function spinAll() {
    if (inFlight) return { ok: false, count: 0, reason: "busy" };

    let count = 0;
    let hasMore = true;

    while (hasMore) {
      const result = await spinOnce();
      if (!result.ok) {
        if (result.reason === "没有可用的旋转" || result.reason === "没有可用旋转次数") {
          // 正常结束
          break;
        }
        return { ok: false, count, reason: result.reason };
      }

      count++;
      hasMore = result.hasMore || false;

      // 短暂等待再进行下一次
      await sleep(1000);
    }

    return { ok: true, count };
  }

  /**
   * 获取当前转盘状态
   * @returns {{available: boolean, reason?: string}}
   */
  function getStatus() {
    if (!isOnReferralsPage()) {
      return { available: false, reason: "不在邀请页面" };
    }
    return checkSpinCardStatus();
  }

  // 暴露给 content.js
  window.__TG_SPIN_EXECUTOR__ = {
    spinOnce,
    spinAll,
    getStatus,
    utils: {
      domClick,
      waitFor,
      findBtnByText,
      isVisible,
      isDisabled,
    },
  };

  log("spin-executor 已加载");
})();
