# TG Auto Swap - Chrome Extension

自动在 TradeGenius 上执行 USDT/USDC 兑换的 Chrome 扩展。

## 使用前必读

- 钱包需持有 **Optimism 链（红色图标） ETH** 作为 Gas 费
- 确保钱包内有 **USDT 或 USDC** 余额
- **每次兑换会使用全部余额**，如需保留部分资金，请先在 TradeGenius「管理余额」中转出
- 首次使用建议先点「执行一次」测试
- 运行时请保持 TradeGenius 页面在前台

## 安装

1. 打开 Chrome，进入 `chrome://extensions/`
2. 右上角开启「开发者模式」
3. 点击「加载已解压的扩展程序」
4. 选择 `tg-swap-ext` 文件夹

## 使用

1. 打开 https://www.tradegenius.com/zh/trade 页面
2. 右下角会出现状态徽章 "TG-Swap: connected"
3. 点击扩展图标打开控制面板
4. 设置参数后点击 START 开始自动兑换

## 兑换流程

1. 点击被兑换币种选择按钮
2. 在弹窗中选择 USDT 或 USDC（优先 USDT）
3. 点击目标币种选择按钮
4. 点击「稳定」菜单切换到稳定币
5. 选择目标币种（如源是 USDT 则选 USDC）+ OP 链
6. 点击 MAX 按钮
7. 等待确认按钮可点击，然后点击
8. 等待兑换完成，关闭结果卡片
9. 进入下一轮

## 文件结构

```
tg-swap-ext/
├── manifest.json      # 扩展配置
├── background.js      # Service Worker，控制循环逻辑
├── content.js         # 注入页面，与 background 通信
├── executor.js        # 核心点击执行逻辑
└── ui/
    ├── popup.html     # 控制面板 UI
    └── popup.js       # 控制面板逻辑
```

## 调试

打开 DevTools Console，查看带有以下前缀的日志：
- `[TG-EXEC]` - 执行器日志
- `[TG-CS]` - Content Script 日志
- `[TG-BG]` - Background 日志

## 注意

- 需要根据实际页面结构调整 executor.js 中的选择器
- 首次使用建议先用「执行一次」按钮测试

---

## 支持作者

本工具免费开源，制作不易。如果对您有帮助，欢迎使用邀请码注册，是对作者最大的支持！

**反佣邀请码**: [tradegenius.com/ref/MO2GAW](https://www.tradegenius.com/ref/MO2GAW)

遇到 Bug 或建议请联系作者，会尽快修复。

## 联系方式

- **作者**: 岳来岳会赚
- **X (Twitter)**: [@188888_x](https://x.com/188888_x)
- **Telegram**: [@tg_188888_x](https://t.me/tg_188888_x)
- **Discord**: [discord.gg/m9A8tF9Y3G](https://discord.gg/m9A8tF9Y3G)
