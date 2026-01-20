(() => {
  "use strict";

  const log = (...a) => console.log("[TG-EXEC]", ...a);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const CFG = {
    pollMs: 150,
    waitElementMs: 15000,
    waitConfirmMs: 30000,
    waitSwapCompleteMs: 60000,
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

  const isTopClickable = (el) => {
    if (!el || !isVisible(el)) return false;
    const r = el.getBoundingClientRect();
    const x = Math.min(Math.max(r.left + r.width / 2, 0), window.innerWidth - 1);
    const y = Math.min(Math.max(r.top + r.height / 2, 0), window.innerHeight - 1);
    const top = document.elementFromPoint(x, y);
    return top === el || (top && el.contains(top));
  };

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

  // 模拟鼠标悬停
  const domHover = (el) => {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    mouse("mouseover", el, x, y);
    mouse("mouseenter", el, x, y);
    mouse("mousemove", el, x, y);
    el.dispatchEvent(new PointerEvent("pointerenter", { bubbles: true, clientX: x, clientY: y }));
    el.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: x, clientY: y }));
  };

  // ========== 输入框操作（React 兼容）==========

  // 获取 React 内部属性键
  const getReactPropsKey = (el) => {
    for (const key of Object.keys(el)) {
      if (key.startsWith("__reactProps$") || key.startsWith("__reactFiber$")) {
        return key;
      }
    }
    return null;
  };

  // 模拟输入（兼容 React 受控组件）
  const domInput = (input, value) => {
    if (!input) return false;

    // 聚焦
    input.focus();
    domClick(input);

    // 清空现有内容
    input.value = "";

    // 尝试通过 React 内部机制设置值
    const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value"
    )?.set;

    if (nativeInputValueSetter) {
      nativeInputValueSetter.call(input, value);
    } else {
      input.value = value;
    }

    // 触发各种输入事件
    input.dispatchEvent(new Event("input", { bubbles: true, cancelable: true }));
    input.dispatchEvent(new Event("change", { bubbles: true, cancelable: true }));

    // 触发键盘事件模拟真实输入
    for (const char of String(value)) {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: char, bubbles: true })
      );
      input.dispatchEvent(
        new KeyboardEvent("keypress", { key: char, bubbles: true })
      );
      input.dispatchEvent(
        new KeyboardEvent("keyup", { key: char, bubbles: true })
      );
    }

    // 触发 React 的 onChange
    const reactKey = getReactPropsKey(input);
    if (reactKey && input[reactKey]?.onChange) {
      input[reactKey].onChange({ target: input });
    }

    // 失焦触发验证
    input.dispatchEvent(new Event("blur", { bubbles: true }));

    log(`输入值: ${value}`);
    return true;
  };

  // 逐字符输入（更接近真实用户行为）
  const domInputSlow = async (input, value, delayMs = 50) => {
    if (!input) return false;

    input.focus();
    domClick(input);

    // 清空
    const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      "value"
    )?.set;

    if (nativeInputValueSetter) {
      nativeInputValueSetter.call(input, "");
    }
    input.dispatchEvent(new Event("input", { bubbles: true }));

    // 逐字符输入
    let currentValue = "";
    for (const char of String(value)) {
      currentValue += char;

      if (nativeInputValueSetter) {
        nativeInputValueSetter.call(input, currentValue);
      } else {
        input.value = currentValue;
      }

      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: char, bubbles: true })
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(
        new KeyboardEvent("keyup", { key: char, bubbles: true })
      );

      await sleep(delayMs);
    }

    input.dispatchEvent(new Event("change", { bubbles: true }));
    log(`逐字输入完成: ${value}`);
    return true;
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

  // 查找包含特定文字的元素
  const findElementByText = (selector, text, root = document) => {
    const els = Array.from(root.querySelectorAll(selector)).filter(isVisible);
    return els.find((el) => normalize(el.textContent).includes(text)) || null;
  };

  // 点击步骤（带等待和重试）
  const clickStep = async (name, finder, timeoutMs) => {
    const el = await waitFor(() => {
      const b = finder();
      if (!b) return null;
      if (isDisabled(b)) return null;
      if (!isTopClickable(b)) return null;
      return b;
    }, timeoutMs);

    if (!el) return { ok: false, reason: `超时/不可点：${name}` };
    domClick(el);
    log(`已点击: ${name}`);
    return { ok: true, el };
  };

  // ========== 兑换流程步骤 ==========

  // 步骤1: 点击被兑换币种的选择按钮（第一个"选择"按钮）
  const clickSourceTokenBtn = async () => {
    log("步骤1: 点击被兑换币种选择按钮");

    // 等待页面加载完成，查找选择按钮
    const btn = await waitFor(() => {
      const btns = Array.from(document.querySelectorAll("button")).filter(
        (b) => isVisible(b) && normalize(b.textContent).includes("选择")
      );
      return btns.length > 0 ? btns[0] : null;
    }, CFG.waitElementMs);

    if (!btn) {
      log("找不到选择按钮，页面可能未完全加载");
      return { ok: false, reason: "找不到选择按钮" };
    }

    domClick(btn);
    await sleep(500);
    return { ok: true };
  };

  // 步骤2: 在弹窗中选择 USDT 或 USDC（优先 USDT）
  const selectSourceToken = async () => {
    log("步骤2: 选择被兑换币种 (USDT/USDC)");

    // 等待弹窗出现 - 查找 SwapFromAssetSelect 组件
    const modal = await waitFor(() => {
      // 优先查找 SwapFromAssetSelect 组件
      const assetSelect = document.querySelector('[data-sentry-component="SwapFromAssetSelect"]');
      if (assetSelect && isVisible(assetSelect)) return assetSelect;

      // 备选：查找包含币种列表的滚动容器
      const scrollContainers = document.querySelectorAll('.overflow-y-auto');
      for (const c of scrollContainers) {
        if (isVisible(c) && c.textContent.includes("USDT")) return c;
      }
      return null;
    }, CFG.waitElementMs);

    if (!modal) return { ok: false, reason: "币种选择弹窗未出现" };
    await sleep(300);

    // 查找币种行 - 结构是包含 cursor-pointer 的 div
    const findTokenRow = (tokenSymbol) => {
      // 找到所有可点击的行
      const rows = modal.querySelectorAll('.cursor-pointer');
      for (const row of rows) {
        if (!isVisible(row)) continue;
        // 检查行内是否包含目标币种符号
        // 币种符号在 div.text-xs 中，如 "USDT", "USDC"
        const symbolEls = row.querySelectorAll('.text-xs, [class*="text-genius-cream"]');
        for (const el of symbolEls) {
          const text = normalize(el.textContent);
          if (text === tokenSymbol) {
            return row;
          }
        }
      }
      return null;
    };

    // 优先找 USDT，其次 USDC
    let tokenRow = findTokenRow("USDT");
    let selectedToken = "USDT";
    if (!tokenRow) {
      tokenRow = findTokenRow("USDC");
      selectedToken = "USDC";
    }

    if (!tokenRow) return { ok: false, reason: "找不到 USDT 或 USDC 行" };

    log(`选择币种: ${selectedToken}`);
    domClick(tokenRow);
    await sleep(500);
    return { ok: true, token: selectedToken };
  };

  // 步骤3: 点击目标币种的选择按钮（第二个"选择"按钮）
  const clickTargetTokenBtn = async () => {
    log("步骤3: 点击目标币种选择按钮");
    const btns = Array.from(document.querySelectorAll("button")).filter(
      (b) => isVisible(b) && normalize(b.textContent).includes("选择")
    );
    if (btns.length < 1) return { ok: false, reason: "找不到第二个选择按钮" };
    // 点击最后一个（或第二个）选择按钮
    const targetBtn = btns[btns.length - 1];
    domClick(targetBtn);
    await sleep(500);
    return { ok: true };
  };

  // 步骤4: 点击"稳定"菜单切换到稳定币
  const clickStableMenu = async () => {
    log("步骤4: 点击稳定菜单");

    // 等待 AdvancedDTSearch 弹窗出现
    const searchPanel = await waitFor(() => {
      const panel = document.querySelector('[data-sentry-component="AdvancedDTSearch"]');
      if (panel && isVisible(panel)) return panel;
      return null;
    }, CFG.waitElementMs);

    if (!searchPanel) return { ok: false, reason: "目标币种选择面板未出现" };
    await sleep(300);

    // 在面板中找到"稳定"标签
    const tabs = searchPanel.querySelectorAll('.cursor-pointer');
    let stableTab = null;
    for (const tab of tabs) {
      const text = normalize(tab.textContent);
      if (text === "稳定") {
        stableTab = tab;
        break;
      }
    }

    if (!stableTab) return { ok: false, reason: "找不到稳定菜单" };

    domClick(stableTab);
    await sleep(500);
    return { ok: true };
  };

  // 步骤5: 选择目标币种（USDC/USDT on OP 链）
  const selectTargetToken = async (sourceToken) => {
    log("步骤5: 选择目标币种");

    // 如果源是 USDT，目标选 USDC；如果源是 USDC，目标选 USDT
    const targetTokenName = sourceToken.includes("USDT") ? "USDC" : "USDT";
    log(`源币种: ${sourceToken}, 目标币种: ${targetTokenName}`);

    // 等待稳定币列表加载
    await sleep(500);

    // 在 AdvancedDTSearch 面板中查找目标币种行
    const searchPanel = document.querySelector('[data-sentry-component="AdvancedDTSearch"]');
    if (!searchPanel) return { ok: false, reason: "找不到搜索面板" };

    // 查找币种行
    const findTokenRow = (tokenSymbol) => {
      // 方法1: 查找虚拟列表中的行
      const virtualRows = searchPanel.querySelectorAll('[style*="position: absolute"]');
      log(`找到 ${virtualRows.length} 个虚拟列表行`);

      for (const row of virtualRows) {
        if (!isVisible(row)) continue;
        // 查找行内的币种符号 - 在 .text-sm.text-genius-cream 中
        const symbolEl = row.querySelector('.text-sm.text-genius-cream');
        if (symbolEl) {
          const symbol = normalize(symbolEl.textContent);
          log(`检查币种: ${symbol}`);
          if (symbol === tokenSymbol) {
            return row;
          }
        }
      }

      // 方法2: 备选 - 遍历所有可点击行
      const allRows = searchPanel.querySelectorAll('.cursor-pointer');
      for (const row of allRows) {
        if (!isVisible(row)) continue;
        // 排除排序按钮等
        if (row.closest('[data-sentry-component="AdvancedSortButton"]')) continue;
        if (row.closest('.flex.flex-row.w-full.gap-3')) continue; // 排除标签栏

        const text = normalize(row.textContent);
        // 精确匹配币种名称
        if (text.includes(tokenSymbol)) {
          // 确保是币种行而不是其他元素
          if (text.includes("Tether") || text.includes("USD Coin") || text.includes("$")) {
            log(`备选方法找到: ${tokenSymbol}`);
            return row;
          }
        }
      }

      return null;
    };

    const tokenRow = await waitFor(() => findTokenRow(targetTokenName), CFG.waitElementMs);
    if (!tokenRow) {
      log(`未找到 ${targetTokenName}，尝试列出所有可见币种...`);
      // 调试：列出所有可见币种
      const allSymbols = searchPanel.querySelectorAll('.text-sm.text-genius-cream');
      allSymbols.forEach((el) => {
        if (isVisible(el)) log(`可见币种: ${normalize(el.textContent)}`);
      });
      return { ok: false, reason: `找不到 ${targetTokenName} 行` };
    }

    log(`找到目标币种行: ${targetTokenName}`);

    // 方法1: 注入 CSS 强制显示悬浮菜单
    const forceShowPopup = () => {
      // 找到币种行的父元素（.group）
      const groupEl = tokenRow.closest('.group');
      if (groupEl) {
        // 强制添加 hover 状态的样式
        groupEl.classList.add('is-hovering');
        // 找到悬浮菜单并强制显示
        const popup = groupEl.querySelector('.genius-shadow');
        if (popup) {
          popup.style.opacity = '1';
          popup.style.pointerEvents = 'auto';
          return popup;
        }
      }
      return null;
    };

    // 悬停并尝试强制显示菜单
    domHover(tokenRow);
    await sleep(300);
    const popup = forceShowPopup();
    await sleep(500);

    if (popup && isVisible(popup)) {
      log("成功强制显示悬浮菜单");
      // 在弹窗中查找 Optimism
      const items = popup.querySelectorAll('.cursor-pointer');
      for (const item of items) {
        const text = normalize(item.textContent);
        log(`悬浮菜单选项: ${text}`);
        if (text.includes("Optimism") || text === "OP") {
          log("找到 Optimism 链选项，点击");
          domClick(item);
          await sleep(500);
          return { ok: true };
        }
      }
    }

    // 方法2: 如果强制显示失败，尝试用 dispatchEvent 模拟 mouseenter
    log("尝试模拟 mouseenter 事件");
    const groupEl = tokenRow.closest('.group') || tokenRow;
    groupEl.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
    groupEl.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await sleep(800);

    // 再次查找悬浮菜单
    const popups = document.querySelectorAll('.genius-shadow');
    for (const p of popups) {
      // 检查是否在当前行内
      if (!groupEl.contains(p)) continue;
      log(`找到行内悬浮菜单: ${p.className}`);
      const items = p.querySelectorAll('.cursor-pointer');
      for (const item of items) {
        const text = normalize(item.textContent);
        if (text.includes("Optimism") || text === "OP") {
          log("找到 Optimism，强制显示并点击");
          p.style.opacity = '1';
          p.style.pointerEvents = 'auto';
          await sleep(100);
          domClick(item);
          await sleep(500);
          return { ok: true };
        }
      }
    }

    // 方法3: 直接点击币种行（使用默认链或触发链选择弹窗）
    log("未能显示链选择菜单，直接点击币种行");
    domClick(tokenRow);
    await sleep(500);
    return { ok: true };
  };

  // 步骤6a: 点击 MAX 按钮
  const clickMaxBtn = async () => {
    log("步骤6: 点击 MAX 按钮");
    return await clickStep(
      "MAX",
      () => findBtnByText("MAX", document),
      CFG.waitElementMs
    );
  };

  // 步骤6b: 输入自定义金额
  const inputAmount = async (amount) => {
    log(`步骤6: 输入金额 ${amount}`);

    // 找到金额输入框（第一个可见的数字输入框）
    const inputs = Array.from(document.querySelectorAll('input[type="text"], input[type="number"]')).filter(
      (inp) => isVisible(inp) && !inp.disabled
    );

    // 通常第一个输入框是源币种金额
    const amountInput = inputs[0];
    if (!amountInput) {
      return { ok: false, reason: "找不到金额输入框" };
    }

    // 使用快速输入
    const success = domInput(amountInput, String(amount));
    if (!success) {
      return { ok: false, reason: "输入金额失败" };
    }

    await sleep(500);
    return { ok: true };
  };

  // 步骤6: 设置金额（支持 MAX 或自定义数值）
  const setAmount = async (amount) => {
    if (amount === "MAX" || amount === "max" || !amount) {
      return await clickMaxBtn();
    } else {
      return await inputAmount(amount);
    }
  };

  // 步骤7: 等待并点击确认按钮
  const clickConfirmBtn = async () => {
    log("步骤7: 等待确认按钮可点击");

    // 等待确认按钮变为可点击状态
    const confirmBtn = await waitFor(() => {
      // 排除"无内容可卖"等禁用状态的按钮
      const btns = Array.from(document.querySelectorAll("button")).filter((b) => {
        if (!isVisible(b)) return false;
        if (isDisabled(b)) return false;
        const text = normalize(b.textContent);
        // 确认按钮通常包含：确认、兑换、Swap、Exchange 等
        return (
          text.includes("确认") ||
          text.includes("兑换") ||
          text.includes("Swap") ||
          text.includes("Exchange") ||
          text.includes("交换")
        );
      });
      return btns[0] || null;
    }, CFG.waitConfirmMs);

    if (!confirmBtn) return { ok: false, reason: "确认按钮未变为可点击状态" };

    domClick(confirmBtn);
    await sleep(500);
    return { ok: true };
  };

  // 步骤8: 等待兑换完成并关闭结果卡片
  const waitSwapComplete = async () => {
    log("步骤8: 等待兑换完成");

    // 等待成功页面出现 - SwapSuccess 组件或包含 "Swapped to" 的内容
    const successPage = await waitFor(() => {
      // 方法1: 查找 SwapSuccess 组件
      const swapSuccess = document.querySelector('[data-sentry-component="SwapSuccess"]');
      if (swapSuccess && isVisible(swapSuccess)) return swapSuccess;

      // 方法2: 查找包含 "Swapped to" 的内容
      const containers = document.querySelectorAll('[data-sentry-component="SwapContent"]');
      for (const c of containers) {
        if (isVisible(c) && c.textContent.includes("Swapped to")) {
          return c;
        }
      }

      // 方法3: 查找成功图片
      const successImg = document.querySelector('img[alt="Success"]');
      if (successImg && isVisible(successImg)) {
        return successImg.closest('[data-sentry-component]') || successImg.parentElement;
      }

      return null;
    }, CFG.waitSwapCompleteMs);

    if (!successPage) {
      log("未检测到成功页面，可能已自动关闭或失败");
      return { ok: true };
    }

    log("检测到成功页面，查找 Close 按钮");
    await sleep(500);

    // 查找 Close 按钮 - 在 SwapSuccess 中是一个包含 "Close" 文字的按钮
    const closeBtn = await waitFor(() => {
      const btns = Array.from(document.querySelectorAll("button")).filter((b) => {
        if (!isVisible(b)) return false;
        const text = normalize(b.textContent);
        return text === "Close" || text === "关闭";
      });
      return btns[0] || null;
    }, 5000);

    if (closeBtn) {
      log("找到 Close 按钮，点击");
      domClick(closeBtn);
      await sleep(500);
    } else {
      log("未找到 Close 按钮");
    }

    return { ok: true };
  };

  // ========== 主执行函数 ==========

  let inFlight = false;

  /**
   * 执行一次兑换
   * @param {Object} options
   * @param {string|number} options.amount - 兑换金额，"MAX" 或具体数值
   */
  async function executeOnce(options = {}) {
    if (inFlight) return { ok: false, reason: "busy" };
    inFlight = true;

    const { amount = "MAX" } = options;

    try {
      // 步骤1: 点击被兑换币种选择按钮
      const step1 = await clickSourceTokenBtn();
      if (!step1.ok) return { ok: false, step: "clickSourceTokenBtn", reason: step1.reason };

      // 步骤2: 选择 USDT 或 USDC
      const step2 = await selectSourceToken();
      if (!step2.ok) return { ok: false, step: "selectSourceToken", reason: step2.reason };
      const sourceToken = step2.token || "USDT";

      // 步骤3: 点击目标币种选择按钮
      const step3 = await clickTargetTokenBtn();
      if (!step3.ok) return { ok: false, step: "clickTargetTokenBtn", reason: step3.reason };

      // 步骤4: 点击稳定菜单
      const step4 = await clickStableMenu();
      if (!step4.ok) return { ok: false, step: "clickStableMenu", reason: step4.reason };

      // 步骤5: 选择目标币种（OP 链）
      const step5 = await selectTargetToken(sourceToken);
      if (!step5.ok) return { ok: false, step: "selectTargetToken", reason: step5.reason };

      // 步骤6: 设置金额（MAX 或自定义）
      const step6 = await setAmount(amount);
      if (!step6.ok) return { ok: false, step: "setAmount", reason: step6.reason };

      // 步骤7: 点击确认按钮
      const step7 = await clickConfirmBtn();
      if (!step7.ok) return { ok: false, step: "clickConfirmBtn", reason: step7.reason };

      // 步骤8: 等待完成并关闭卡片
      const step8 = await waitSwapComplete();
      if (!step8.ok) return { ok: false, step: "waitSwapComplete", reason: step8.reason };

      return { ok: true };
    } catch (e) {
      return { ok: false, reason: String(e?.message || e) };
    } finally {
      inFlight = false;
    }
  }

  // 暴露给 content.js
  window.__TG_EXECUTOR__ = {
    executeOnce,
    // 也暴露工具函数，方便调试
    utils: {
      domClick,
      domHover,
      domInput,
      domInputSlow,
      waitFor,
      findBtnByText,
      findElementByText,
      isVisible,
      isDisabled,
    },
  };

  log("executor 已加载");
})();
