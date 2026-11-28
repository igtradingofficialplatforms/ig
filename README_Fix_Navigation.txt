IGtrade AI Trading Terminal navigation fix

Files:
- Trading.jsx (6320 lines): fixes the navigation destination mismatch.
- AITrading.css: styling file required by Trading.jsx.

Why marked options were blank:
The navigation buttons used new labels/IDs (for example "AI Trading", "AI Strategy Lab", "Risk AI Center") but the JSX content panels still used the original internal tab names ("Paper Trading", "Strategy Lab", "Risk Center"). Clicking changed the tab to a name for which no render condition existed, so the page appeared empty.

Mappings fixed:
Market AI Intelligence -> AI Insights
AI Strategy Lab -> Strategy Lab
Performance AI Analytics -> Portfolio
AI Trading -> Paper Trading
Risk AI Center -> Risk Center
Trade AI Journal -> Journal
Market AI Analysis -> Overview

Install:
1. Back up your current Trading.jsx and AITrading.css.
2. Replace Trading.jsx with this package's Trading.jsx.
3. Keep AITrading.css beside Trading.jsx in the same folder.
4. Confirm Trading.jsx imports ./AITrading.css.
5. Run npm run build before deploying.

Note: This fixes the blank navigation destinations. It does not prove or resolve a browser crash without the browser console error and runtime reproduction. Downloading/replacing files does not run git push automatically.
