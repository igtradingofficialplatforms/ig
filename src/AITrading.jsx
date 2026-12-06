import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { createPortal } from "react-dom";
import "./AITrading.css";

const TF = ["1m", "5m", "15m", "30m", "1h", "4h", "1D"];

const NAV_GROUPS = [
  {
    title: "WORKSPACE",
    items: [
      { id: "Overview", label: "Overview", icon: "◫" },
      {
        id: "Market AI Intelligence",
        label: "Market AI Intelligence",
        icon: "◈",
      },
      { id: "AI Scanner", label: "AI Scanner", icon: "⌕" },
      { id: "Pro Terminal", label: "PRO TERMINAL", icon: "◉" },
      { id: "Market AI Analysis", label: "Market AI Analysis", icon: "⌁" },
    ],
  },
  {
    title: "RESEARCH",
    items: [
      { id: "AI Strategy Lab", label: "AI Strategy Lab", icon: "⌘" },
      {
        id: "Performance AI Analytics",
        label: "Performance AI Analytics",
        icon: "▥",
      },
    ],
  },
  {
    title: "PORTFOLIO",
    items: [
      { id: "AI Trading", label: "AI Trading", icon: "⇄" },
      { id: "Portfolio", label: "Portfolio", icon: "▣" },
      { id: "Risk AI Center", label: "Risk AI Intelligence", icon: "◇" },
      { id: "AI Journal", label: "Trade AI Journal", icon: "☷" },
    ],
  },
];
const TABS = [
  "Overview",
  "AI Scanner",
  "Strategy Lab",
  "Paper Trading",
  "Portfolio",
  "Risk Center",
  "Journal",
];

const fmt = (v, d = 2) =>
  Number.isFinite(Number(v))
    ? Number(v).toLocaleString("en-US", { maximumFractionDigits: d })
    : "—";

const sma = (a, n) =>
  a.map((_, i) =>
    i + 1 < n ? null : a.slice(i + 1 - n, i + 1).reduce((x, y) => x + y, 0) / n,
  );

function EMA(a, n) {
  const o = Array(a.length).fill(null);
  if (a.length < n) return o;

  let v = a.slice(0, n).reduce((x, y) => x + y, 0) / n;
  o[n - 1] = v;

  for (let i = n; i < a.length; i++) {
    v = (a[i] * 2) / (n + 1) + v * (1 - 2 / (n + 1));
    o[i] = v;
  }

  return o;
}

function RSI(a, n = 14) {
  const o = Array(a.length).fill(null);
  if (a.length <= n) return o;

  let g = 0;
  let l = 0;

  for (let i = 1; i <= n; i++) {
    const d = a[i] - a[i - 1];
    g += Math.max(0, d);
    l += Math.max(0, -d);
  }

  g /= n;
  l /= n;
  o[n] = l === 0 ? 100 : 100 - 100 / (1 + g / l);

  for (let i = n + 1; i < a.length; i++) {
    const d = a[i] - a[i - 1];
    g = (g * (n - 1) + Math.max(0, d)) / n;
    l = (l * (n - 1) + Math.max(0, -d)) / n;
    o[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l);
  }

  return o;
}

function MACD(a) {
  const f = EMA(a, 12);
  const s = EMA(a, 26);
  const line = a.map((_, i) =>
    f[i] == null || s[i] == null ? null : f[i] - s[i],
  );

  const compact = line.filter((x) => x != null);
  const sig = EMA(compact, 9);
  let j = 0;

  return {
    line,
    signal: line.map((x) => (x == null ? null : sig[j++])),
  };
}

function BB(a) {
  return a.map((_, i) => {
    if (i < 19) return null;

    const v = a.slice(i - 19, i + 1);
    const m = v.reduce((x, y) => x + y, 0) / 20;
    const sd = Math.sqrt(v.reduce((x, y) => x + (y - m) ** 2, 0) / 20);

    return {
      mid: m,
      upper: m + 2 * sd,
      lower: m - 2 * sd,
    };
  });
}

function normalizeSymbol(symbol = "") {
  return String(symbol)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}
function getMarketPrice(livePrices, market) {
  const aliases = [market?.symbol, market?.pair, market?.ticker].filter(
    Boolean,
  );

  const key = Object.keys(livePrices || {}).find((item) =>
    aliases.some((alias) => normalizeSymbol(item) === normalizeSymbol(alias)),
  );

  const value = key ? livePrices[key] : null;

  return Number(value?.price ?? value?.close ?? market?.price ?? 0);
}

function getCandleTimestamp(value) {
  if (value == null) return 0;

  const parsed =
    typeof value === "number"
      ? value < 1000000000000
        ? value * 1000
        : value
      : Date.parse(value);

  return Number.isFinite(parsed) ? parsed : 0;
}

function getPaperSymbolAliases(symbol = "") {
  const target = normalizeSymbol(symbol);
  const aliases = new Set([target]);

  if (["XAU", "XAUUSD", "GOLD", "GOLDUSD"].includes(target)) {
    ["XAU", "XAUUSD", "GOLD", "GOLDUSD"].forEach((item) => aliases.add(item));
  } else if (target.endsWith("USDT")) {
    aliases.add(target.slice(0, -4));
  } else if (target.endsWith("USD")) {
    aliases.add(target.slice(0, -3));
  } else if (target) {
    aliases.add(`${target}USDT`);
    aliases.add(`${target}USD`);
  }

  return aliases;
}

function getPaperLivePrice(livePrices, symbol) {
  const aliases = getPaperSymbolAliases(symbol);

  const key = Object.keys(livePrices || {}).find((item) =>
    aliases.has(normalizeSymbol(item)),
  );

  if (!key) return null;

  const value = livePrices[key];
  const live = Number(value?.price ?? value?.close ?? value);

  return Number.isFinite(live) && live > 0 ? live : null;
}

function getPaperPrice(livePrices, symbol, fallback = 0) {
  const live = getPaperLivePrice(livePrices, symbol);

  if (live !== null) return live;

  const backup = Number(fallback);

  return Number.isFinite(backup) && backup > 0 ? backup : 0;
}
function getWarningSecondsForAmount(amount) {
  const value = Number(amount);

  if (value >= 20 && value <= 10000) return 31;
  if (value >= 12000 && value <= 30000) return 60;
  if (value >= 35000 && value <= 99000) return 120;

  return null;
}
function getLocalDayKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function getConfiguredPaperPnl(position, now = Date.now(), currentPrice = null) {
  // 4th and later LIVE trades: market price + selected leverage
  if (String(position.tradeMode || "").toUpperCase() === "LIVE") {
    const entry = Number(position.entry || 0);
    const amount = Number(position.amount || 0);
    const leverage = Number(position.leverage || 1);

    const marketPrice =
      Number(currentPrice) > 0 ? Number(currentPrice) : entry;

    const isBuy = ["BUY", "LONG"].includes(
      String(position.side).toUpperCase()
    );

    const rawPnl =
      entry > 0 && marketPrice > 0
        ? amount *
          leverage *
          (isBuy
            ? (marketPrice - entry) / entry
            : (entry - marketPrice) / entry)
        : 0;

    const pnl = Math.max(-amount, rawPnl);
    const percent = amount > 0 ? (pnl / amount) * 100 : 0;

    return { percent, pnl };
  }

  // Legacy fourth-and-later records without a LIVE trade_mode
  if (Number(position.dailyTradeNumber) > 3) {
    const entry = Number(position.entry || 0);
    const marketPrice =
      Number(currentPrice) > 0 ? Number(currentPrice) : entry;

    const qty = Number(position.qty || 0);
    const isBuy = ["BUY", "LONG"].includes(
      String(position.side).toUpperCase()
    );

    const pnl = isBuy
      ? (marketPrice - entry) * qty
      : (entry - marketPrice) * qty;

    const percent =
      Number(position.amount) > 0
        ? (pnl / Number(position.amount)) * 100
        : 0;

    return { percent, pnl };
  }

  // First 3 VIRTUAL trades: preserve the existing calculation
  const demoBalance = Number(position.demoBalanceAtOpen || 0);

  let demoRate = 0;
  let peakSeconds = 0;

  if (demoBalance >= 20 && demoBalance <= 15000) {
    demoRate = 2;
    peakSeconds = 33;
  } else if (demoBalance > 15000 && demoBalance <= 50000) {
    demoRate = 3;
    peakSeconds = 60;
  } else if (demoBalance > 50000 && demoBalance <= 99000) {
    demoRate = 5;
    peakSeconds = 120;
  }

  const openedAt = new Date(position.openedAt).getTime();

  const elapsedSeconds = Number.isFinite(openedAt)
    ? Math.max(0, Math.floor((now - openedAt) / 1000))
    : 0;

  const elapsedSteps = Math.floor(elapsedSeconds / 3);
  const peakSteps = Math.floor(peakSeconds / 3);

  const risingSteps = Math.min(elapsedSteps, peakSteps);
  const fallingSteps = Math.max(0, elapsedSteps - peakSteps);

  const percent = (risingSteps - fallingSteps) * demoRate;
  const pnl = (Number(position.amount || 0) * percent) / 100;

  return { percent, pnl };
}
function getMarketCandles(liveCandles, symbols) {
  const aliases = (Array.isArray(symbols) ? symbols : [symbols])
    .filter(Boolean)
    .map(normalizeSymbol);

  const key = Object.keys(liveCandles || {}).find((item) =>
    aliases.includes(normalizeSymbol(item)),
  );

  const raw = key ? liveCandles[key] : [];

  return Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.candles)
      ? raw.candles
      : [];
}

function getCandleCloses(candles) {
  if (!Array.isArray(candles)) return [];

  return candles
    .map((c) => {
      if (Array.isArray(c)) {
        return Number(c[4]);
      }

      return Number(c?.close ?? c?.c);
    })
    .filter((value) => Number.isFinite(value) && value > 0);
}

function CorrelationMatrix({ markets = [], liveCandles = {} }) {
  const assets = useMemo(() => {
    const seen = new Set();

    return (markets || [])
      .map((market) => {
        const symbol = String(
          market.symbol || market.pair || market.ticker || "",
        ).toUpperCase();

        const key = normalizeSymbol(symbol);

        if (!key || seen.has(key)) return null;
        seen.add(key);

        const raw = getMarketCandles(liveCandles, [
          market.symbol,
          market.pair,
          market.ticker,
        ]);

        const closes = raw
          .map((candle) => {
            if (Array.isArray(candle)) {
              return Number(candle[4]);
            }

            return Number(candle?.close ?? candle?.c);
          })
          .filter((value) => Number.isFinite(value) && value > 0);

        const returns = [];

        for (let i = 1; i < closes.length; i++) {
          returns.push((closes[i] - closes[i - 1]) / closes[i - 1]);
        }

        return {
          symbol,
          name: market.name || market.label || symbol,
          returns,
        };
      })
      .filter((item) => item && item.returns.length >= 20)
      .slice(0, 6);
  }, [markets, liveCandles]);

  const correlation = (a, b) => {
    const length = Math.min(a.length, b.length);

    if (length < 20) return null;

    const x = a.slice(-length);
    const y = b.slice(-length);

    const meanX = x.reduce((sum, value) => sum + value, 0) / length;

    const meanY = y.reduce((sum, value) => sum + value, 0) / length;

    let numerator = 0;
    let varianceX = 0;
    let varianceY = 0;

    for (let i = 0; i < length; i++) {
      const dx = x[i] - meanX;
      const dy = y[i] - meanY;

      numerator += dx * dy;
      varianceX += dx * dx;
      varianceY += dy * dy;
    }

    const denominator = Math.sqrt(varianceX * varianceY);

    if (!denominator) return null;

    return Math.max(-1, Math.min(1, numerator / denominator));
  };

  const getColorClass = (value) => {
    if (value == null) return "ait-corr-na";
    if (value >= 0.65) return "ait-corr-high";
    if (value >= 0.25) return "ait-corr-medium";
    if (value <= -0.65) return "ait-corr-negative";
    if (value <= -0.25) return "ait-corr-low";
    return "ait-corr-neutral";
  };

  return (
   <section className="ait-panel ait-correlation-panel">
  <div className="ait-panelhead">
    <div className="ait-correlation-heading">
      <span className="ait-correlation-icon">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
          <circle cx="7" cy="7" r="3" stroke="currentColor" strokeWidth="1.7"/>
          <circle cx="17" cy="7" r="3" stroke="currentColor" strokeWidth="1.7"/>
          <circle cx="12" cy="17" r="3" stroke="currentColor" strokeWidth="1.7"/>
          <path d="M9.5 8.5L10.8 14M14.5 8.5L13.2 14M10 7H14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
        </svg>
      </span>
      <h2>Portfolio Correlation Matrix</h2>
    </div>

        <b className="ait-paper">RESEARCH</b>
      </div>

      {assets.length < 2 ? (
        <div className="ait-empty">No record</div>
      ) : (
        <>
          <div className="ait-correlation-scroll">
            <table className="ait-correlation-table">
              <thead>
                <tr>
                  <th>Market</th>

                  {assets.map((asset) => (
                    <th key={asset.symbol}>{asset.symbol}</th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {assets.map((row, rowIndex) => (
                  <tr key={row.symbol}>
                    <th>
                      <span>{row.name}</span>
                      <small>{row.symbol}</small>
                    </th>

                    {assets.map((column, columnIndex) => {
                      const value =
                        rowIndex === columnIndex
                          ? 1
                          : correlation(row.returns, column.returns);

                      return (
                        <td
                          key={column.symbol}
                          className={getColorClass(value)}
                          title={
                            value == null
                              ? "Insufficient data"
                              : `${row.symbol} / ${column.symbol}: ${value.toFixed(3)}`
                          }
                        >
                          {value == null ? "—" : value.toFixed(2)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="ait-correlation-legend">
            <span>
              <i className="ait-corr-high" />
              Strong positive
            </span>

            <span>
              <i className="ait-corr-neutral" />
              Weak relationship
            </span>

            <span>
              <i className="ait-corr-negative" />
              Strong negative
            </span>
          </div>
        </>
      )}
    </section>
  );
}
function fallback(price, symbol) {
  if (!(price > 0)) return [];

  let seed = [...symbol].reduce(
    (a, c) => a + c.charCodeAt(0),
    Math.floor(price),
  );

  const rand = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };

  let last = price * 0.985;

  return Array.from({ length: 65 }, (_, i) => {
    const open = last;
    const close = open * (1 + (rand() - 0.49) * 0.006);
    const high = Math.max(open, close) * (1 + rand() * 0.002);
    const low = Math.min(open, close) * (1 - rand() * 0.002);

    last = close;

    return {
      time: i,
      open,
      high,
      low,
      close,
      volume: 100 + rand() * 900,
    };
  });
}

function EquityChart({ history }) {
  if (!history || history.length < 2) {
    return (
      <div className="ait-empty">
        Equity graph will appear after portfolio updates
      </div>
    );
  }

  const W = 800;
  const H = 220;
  const P = 30;

  const values = history.map((x) => x.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;

  const points = values
    .map((value, index) => {
      const x = P + (index / (values.length - 1)) * (W - P * 2);
      const y = H - P - ((value - min) / range) * (H - P * 2);
      return `${x},${y}`;
    })
    .join(" ");

  return (
    <div className="ait-chart">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Virtual portfolio equity graph"
      >
        {[0, 1, 2, 3].map((i) => {
          const y = P + (i * (H - P * 2)) / 3;

          return (
            <line
              key={i}
              x1={P}
              x2={W - P}
              y1={y}
              y2={y}
              className="ait-grid"
            />
          );
        })}

        <polyline
          points={points}
          fill="none"
          stroke="#2dd4a0"
          strokeWidth="3"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

function CandleChart({ data, e20, e50, bb, volume }) {
  const [hover, setHover] = useState(null);
  const [drawMode, setDrawMode] = useState("off");
  const [drawPoints, setDrawPoints] = useState([]);
  const [drawings, setDrawings] = useState([]);

  if (!data || !data.length) {
    return <div className="ait-empty">data volatile</div>;
  }

  const W = 900;
  const H = 310;
  const L = 12;
  const R = 68;
  const T = 12;
  const B = volume ? 45 : 15;

  const bandValues = (bb || []).filter(Boolean);

  const allHighs = [
    ...data.map((c) => c.high),
    ...bandValues.map((x) => x.upper),
  ];

  const allLows = [
    ...data.map((c) => c.low),
    ...bandValues.map((x) => x.lower),
  ];

  const hi = Math.max(...allHighs);
  const lo = Math.min(...allLows);
  const range = hi - lo || 1;
  const step = (W - L - R) / data.length;

  const y = (value) => T + ((hi - value) / range) * (H - T - B);

  const x = (index) => L + index * step + step / 2;

  const linePath = (values) => {
    let path = "";
    let started = false;

    values.forEach((value, index) => {
      if (value == null || !Number.isFinite(Number(value))) {
        started = false;
        return;
      }

      path += `${started ? "L" : "M"} ${x(index)} ${y(Number(value))} `;
      started = true;
    });

    return path;
  };

  const vmax = Math.max(1, ...data.map((c) => c.volume || 0));

  const selectedIndex = hover?.index ?? data.length - 1;
  const selected = data[selectedIndex];
  const currentPrice = Number(data[data.length - 1]?.close || 0);

  const formatTime = (value) => {
    if (value == null) return "Time unavailable";

    let date;

    if (typeof value === "number") {
      date = new Date(value < 1000000000000 ? value * 1000 : value);
    } else {
      date = new Date(value);
    }

    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
  };

  const handlePointerMove = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();

    const svgX = (event.clientX - rect.left) * (W / rect.width);

    const index = Math.max(
      0,
      Math.min(data.length - 1, Math.floor((svgX - L) / step)),
    );

    setHover({
      index,
      x: x(index),
    });
  };

  const handleChartClick = (event) => {
    if (drawMode === "off") return;
    const rect = event.currentTarget.getBoundingClientRect();
    const px = (event.clientX - rect.left) * (W / rect.width);
    const py = (event.clientY - rect.top) * (H / rect.height);
    const point = {
      x: Math.max(L, Math.min(W - R, px)),
      y: Math.max(T, Math.min(H - B, py)),
    };
    setDrawPoints((previous) => {
      const next = [...previous, point];
      if (next.length === 2) {
        setDrawings((items) => [...items, { type: drawMode, points: next }]);
        setDrawMode("off");
        return [];
      }
      return next;
    });
  };
  return (
    <div className="ait-chart-shell">
      {/* SELECTED CANDLE DETAILS */}

      <div className="ait-chart-ohlc">
        <div>
          <small>TIME</small>
          <strong>{formatTime(selected.time)}</strong>
        </div>

        <div>
          <small>OPEN</small>
          <strong className={
  selected.close >= selected.open ? "ait-up" : "ait-down"
}>
  {fmt(selected.open, 6)}
</strong>
        </div>

        <div>
          <small>HIGH</small>
          <strong className="ait-up">{fmt(selected.high, 6)}</strong>
        </div>

        <div>
          <small>LOW</small>
          <strong className="ait-down">{fmt(selected.low, 6)}</strong>
        </div>

        <div>
          <small>CLOSE</small>
          <strong className={
  selected.close >= selected.open ? "ait-up" : "ait-down"
}>
  {fmt(selected.close, 6)}
</strong>
        </div>

        <div>
          <small>VOLUME</small>
          <strong>
  {selected.volume == null || !Number.isFinite(selected.volume)
    ? "N/A"
    : fmt(selected.volume, 2)}
</strong>
        </div>
      </div>

      <div className="ait-drawing-toolbar">
        <span>DRAW</span>
        <button
          type="button"
          className={drawMode === "trend" ? "active" : ""}
          onClick={() => {
            setDrawPoints([]);
            setDrawMode("trend");
          }}
        >
          Trendline
        </button>
        <button
          type="button"
          className={drawMode === "fib" ? "active" : ""}
          onClick={() => {
            setDrawPoints([]);
            setDrawMode("fib");
          }}
        >
          Fibonacci
        </button>
        <button
          type="button"
          onClick={() => {
            setDrawings([]);
            setDrawPoints([]);
            setDrawMode("off");
          }}
        >
          Clear drawings
        </button>
        {drawMode !== "off" && (
          <small>
            Click two points on chart to finish{" "}
            {drawMode === "fib" ? "Fibonacci" : "trendline"}.
          </small>
        )}
      </div>
      <div className="ait-chart">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label="Interactive candlestick chart with OHLC crosshair"
          onPointerMove={handlePointerMove}
          onClick={handleChartClick}
          onPointerLeave={() => setHover(null)}
          style={{
            touchAction: "pan-y",
            cursor: "crosshair",
          }}
        >
          {/* PRICE GRID */}

          {[0, 1, 2, 3, 4].map((i) => {
            const value = hi - (i * range) / 4;
            const yy = T + (i * (H - T - B)) / 4;

            return (
              <g key={i}>
                <line className="ait-grid" x1={L} x2={W - R} y1={yy} y2={yy} />

                <text className="ait-axis" x={W - R + 6} y={yy + 4}>
                  {fmt(value, 4)}
                </text>
              </g>
            );
          })}

          {/* CURRENT PRICE LINE */}

          {currentPrice > 0 && (
            <>
              <line
                x1={L}
                x2={W - R}
                y1={y(currentPrice)}
                y2={y(currentPrice)}
                stroke="#d6ad55"
                strokeWidth="1.2"
                strokeDasharray="5 4"
              />

              <text
                x={W - R + 5}
                y={y(currentPrice) - 7}
                fill="#d6ad55"
                fontSize="11"
                fontWeight="700"
              >
                {fmt(currentPrice, 4)}
              </text>
            </>
          )}

          {/* CANDLESTICKS AND VOLUME */}

          {data.map((c, i) => {
            const up = c.close >= c.open;
            const color = up ? "#2dd4a0" : "#f06470";

            const top = Math.min(y(c.open), y(c.close));

            const bodyHeight = Math.max(1.5, Math.abs(y(c.open) - y(c.close)));

            const barWidth = Math.max(3, step * 0.6);

            const volumeHeight = volume ? ((c.volume || 0) / vmax) * 30 : 0;

            return (
              <g key={`${c.time}-${i}`}>
                <line
                  x1={x(i)}
                  x2={x(i)}
                  y1={y(c.high)}
                  y2={y(c.low)}
                  stroke={color}
                  strokeWidth="1.3"
                />

                <rect
                  x={x(i) - barWidth / 2}
                  y={top}
                  width={barWidth}
                  height={bodyHeight}
                  fill={color}
                  rx="0.5"
                />

                {volume && (
                  <rect
                    x={x(i) - barWidth / 2}
                    y={H - 6 - volumeHeight}
                    width={barWidth}
                    height={volumeHeight}
                    fill={color}
                    opacity=".35"
                  />
                )}
              </g>
            );
          })}

          {/* BOLLINGER BANDS */}

          {bb && (
            <>
              <path
                d={linePath(bb.map((v) => v?.upper ?? null))}
                className="ait-bb-upper"
              />

              <path
                d={linePath(bb.map((v) => v?.mid ?? null))}
                className="ait-bb-mid"
              />

              <path
                d={linePath(bb.map((v) => v?.lower ?? null))}
                className="ait-bb-lower"
              />
            </>
          )}

          {/* EMA LINES */}

          {e20 && <path d={linePath(e20)} className="ait-ema" />}

          {e50 && <path d={linePath(e50)} className="ait-sma" />}

          {/* CROSSHAIR */}

          {drawings.map((drawing, drawingIndex) => {
            const [a, b] = drawing.points;
            if (drawing.type === "trend") {
              return <line key={drawingIndex} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#f5c451" strokeWidth="2.2" strokeDasharray="7 4" />;
            }
            return [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1].map(level => {
              const yy = a.y + (b.y - a.y) * level;
              return <g key={`${drawingIndex}-${level}`}><line x1={Math.min(a.x,b.x)} x2={Math.max(a.x,b.x)} y1={yy} y2={yy} stroke={level === 0.618 ? "#f5c451" : "#60a5fa"} strokeWidth="1" strokeDasharray="4 3" /><text x={Math.max(a.x,b.x)-4} y={yy-3} fill="#d9e5f5" fontSize="9" textAnchor="end">{(level*100).toFixed(1)}%</text></g>;
            });
          })}
          {drawPoints.map((point, pointIndex) => (
            <circle
              key={pointIndex}
              cx={point.x}
              cy={point.y}
              r="4"
              fill="#f5c451"
              stroke="#101827"
              strokeWidth="2"
            />
          ))}

          {hover && (
            <>
              <line
                x1={hover.x}
                x2={hover.x}
                y1={T}
                y2={H - B}
                stroke="#ffffff"
                strokeWidth="1"
                strokeDasharray="4 4"
                opacity=".75"
                pointerEvents="none"
              />

              <circle
                cx={hover.x}
                cy={y(selected.close)}
                r="4"
                fill="#ffffff"
                stroke="#d6ad55"
                strokeWidth="2"
                pointerEvents="none"
              />
            </>
          )}
        </svg>
      </div>

      <div className="ait-chart-footer">
  <span className="ait-legend-bull">● Bull candle</span>
  <span className="ait-legend-bear">● Bear candle</span>
  <span className="ait-legend-ema20">━ EMA 20</span>
  <span className="ait-legend-ema50">━ EMA 50</span>
  <span className="ait-legend-bb">━ Bollinger Bands</span>
  <span className="ait-legend-price">━ Current Price</span>
</div>
    </div>
  );
}
function CoinMark({ symbol }) {
  const raw = String(symbol || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

  const assets = {
    BTC: {
      name: "Bitcoin",
      color: "#f7931a",
      logo: "https://cryptologos.cc/logos/bitcoin-btc-logo.svg?v=040",
    },
    ETH: {
      name: "Ethereum",
      color: "#627eea",
      logo: "https://cryptologos.cc/logos/ethereum-eth-logo.svg?v=040",
    },
    SOL: {
      name: "Solana",
      color: "#9945ff",
      logo: "https://cryptologos.cc/logos/solana-sol-logo.svg?v=040",
    },
    BNB: {
      name: "BNB",
      color: "#f3ba2f",
      logo: "https://cryptologos.cc/logos/bnb-bnb-logo.svg?v=040",
    },
    XRP: {
      name: "XRP",
      color: "#ffffff",
      logo: "https://cryptologos.cc/logos/xrp-xrp-logo.svg?v=040",
    },
    USDT: {
      name: "Tether",
      color: "#26a17b",
      logo: "https://cryptologos.cc/logos/tether-usdt-logo.svg?v=040",
    },
   XAU: {
  name: "Gold",
  color: "#d6ad55",
},
HYPE: {
  name: "Hyperliquid",
  color: "#00d1b2",
},
  };

  const known = ["USDT", "BTC", "ETH", "SOL", "BNB", "XRP"];

  const code =
    known.find((item) => raw.startsWith(item)) ||
    (raw.startsWith("XAU")
      ? "XAU"
      : raw.startsWith("AAPL")
        ? "AAPL"
        : raw.startsWith("NVDA")
          ? "NVDA"
          : raw.startsWith("TSLA")
            ? "TSLA"
            : raw.startsWith("GBP")
              ? "GBP"
              : raw.startsWith("EUR")
                ? "EUR"
                : raw.startsWith("JPY")
                  ? "JPY"
                  : raw.startsWith("SPX")
                    ? "SPX"
                    : raw.startsWith("NDX")
                      ? "NDX"
                      : raw.startsWith("DAX")
                        ? "DAX"
                        : raw.startsWith("DJI")
                          ? "DJI"
                          : raw.slice(0, 4));

  const asset = assets[code];

  const brandColors = {
    XAU: "#d6ad55",
    HYPE: "#00d1b2",
    AAPL: "#a5a5a5",
    NVDA: "#76b900",
    TSLA: "#e82127",
    GBP: "#4b6cb7",
    EUR: "#3468b2",
    JPY: "#bc4040",
    SPX: "#3b82f6",
    NDX: "#2563eb",
    DAX: "#e5a000",
    DJI: "#64748b",
  };

  const color = asset?.color || brandColors[code] || "#64748b";

  return (
    <span
      className={`ait-coin-mark ${code === "XAU" ? "ait-coin-mark-gold" : ""}`}
      title={asset?.name || code}
      style={{ "--coin-color": color }}
    >
      {asset?.logo ? (
        <img
          src={asset.logo}
          alt={asset.name}
          loading="lazy"
          onError={(e) => {
            e.currentTarget.style.display = "none";
            e.currentTarget.nextSibling.style.display = "flex";
          }}
        />
      ) : null}

      <span
        className="ait-coin-fallback"
        style={{ display: asset?.logo ? "none" : "flex" }}
      >
        {code === "XAU" ? "Au" : code}
      </span>
    </span>
  );
}

function ProTerminal({
  markets = [],
  livePrices = {},
  liveCandles = {},
  historicalCandles = {},
  scanner = [],
  data = [],
  sym = "BTC",
  price = 0,
  setNotice,
}) {
  const [layout, setLayout] = useState("2x2");
  const [depthMode, setDepthMode] = useState("both");
  const [pushStatus, setPushStatus] = useState(
    typeof Notification === "undefined"
      ? "Unsupported"
      : Notification.permission,
  );
  const [backtestWindow, setBacktestWindow] = useState("all");
  const [selectedSymbol, setSelectedSymbol] = useState(sym);

  const cryptoMarkets = markets
    .filter(
      (m) =>
        m &&
        m.symbol &&
        (m.kind === "Crypto" ||
          /BTC|ETH|SOL|BNB|XRP|USDT/.test(String(m.symbol).toUpperCase())),
    )
    .slice(0, 12);
  const chartMarkets = markets
    .filter((m) => m && m.symbol)
    .slice(0, layout === "1" ? 1 : layout === "2" ? 2 : 4);
  const getRows = (market) => {
    const raw = getMarketCandles(liveCandles, [
      market.symbol,
      market.pair,
      market.ticker,
    ]);
    const historical = historicalCandles[market.symbol] || [];
    const rows = raw.length >= 3 ? raw : historical;
    return rows
      .map((c, i) =>
        Array.isArray(c)
          ? {
              time: c[0] ?? i,
              open: Number(c[1]),
              high: Number(c[2]),
              low: Number(c[3]),
              close: Number(c[4]),
              volume: c[5] == null ? null : Number(c[5]),
            }
          : {
              time: c.time ?? i,
              open: Number(c.open ?? c.o),
              high: Number(c.high ?? c.h),
              low: Number(c.low ?? c.l),
              close: Number(c.close ?? c.c),
              volume: Number(c.volume ?? c.v ?? 0),
            },
      )
      .filter(
        (c) =>
          [c.open, c.high, c.low, c.close].every(Number.isFinite) &&
          c.close > 0,
      );
  };
  const selectedMarket =
    cryptoMarkets.find((m) => m.symbol === selectedSymbol) ||
    cryptoMarkets.find((m) => m.symbol === sym) ||
    cryptoMarkets[0];
  const selectedRows = selectedMarket ? getRows(selectedMarket) : data;
  const selectedPrice = Number(
    livePrices[selectedSymbol]?.price ??
      livePrices[selectedSymbol] ??
      selectedMarket?.price ??
      (selectedSymbol === sym ? price : 0),
  );
  const closes = selectedRows.map((c) => c.close);
  const fast = EMA(closes, 10);
  const slow = EMA(closes, 25);
  const lastFast = fast.at(-1);
  const lastSlow = slow.at(-1);
  const lastClose = closes.at(-1);
  const modelSignal =
    closes.length < 30 ||
    !Number.isFinite(lastFast) ||
    !Number.isFinite(lastSlow)
      ? "WAIT"
      : lastFast > lastSlow && lastClose > lastFast
        ? "BUY"
        : lastFast < lastSlow && lastClose < lastFast
          ? "SELL"
          : "WAIT";
  const explanation =
    closes.length < 30
      ? "At least 30 valid candles are required. No directional call is made."
      : `EMA 10 is ${lastFast > lastSlow ? "above" : "below"} EMA 25; last close is ${lastClose > lastFast ? "above" : "below"} EMA 10. This is a transparent indicator rule, not a trained machine-learning model or a guaranteed forecast.`;

  const backtest = useMemo(() => {
    const sample =
      backtestWindow === "30"
        ? selectedRows.slice(-30)
        : backtestWindow === "100"
          ? selectedRows.slice(-100)
          : selectedRows;
    const values = sample.map((c) => c.close);
    const f = EMA(values, 10);
    const sl = EMA(values, 25);
    let wins = 0,
      losses = 0,
      net = 0,
      entry = null,
      direction = 0;
    for (let i = 25; i < values.length; i++) {
      const nextDirection = f[i] > sl[i] ? 1 : -1;
      if (direction && nextDirection !== direction && entry != null) {
        const result =
          (((values[i] - entry) * direction) / Math.max(entry, 1e-12)) * 100 -
          0.15;
        net += result;
        if (result > 0) wins++;
        else losses++;
        entry = values[i];
      } else if (!direction) entry = values[i];
      direction = nextDirection;
    }
    return {
      trades: wins + losses,
      wins,
      losses,
      net,
      winRate: wins + losses ? (wins / (wins + losses)) * 100 : 0,
      candles: sample.length,
    };
  }, [selectedRows, backtestWindow]);

  const depth = useMemo(() => {
    const p = Number(selectedPrice) > 0 ? Number(selectedPrice) : 1;
    return Array.from({ length: 8 }, (_, i) => ({
      level: i + 1,
      bid: p * (1 - (i + 1) * 0.0008),
      ask: p * (1 + (i + 1) * 0.0008),
      bidSize: 0.15 + i * 0.11,
      askSize: 0.12 + i * 0.13,
    }));
  }, [selectedPrice, selectedMarket]);

  const enablePush = async () => {
    if (typeof Notification === "undefined") {
      setPushStatus("Unsupported");
      return;
    }
    try {
      const permission = await Notification.requestPermission();
      setPushStatus(permission);
      if (permission === "granted")
        new Notification("IGtrade alerts enabled", {
          body: "Browser notifications are enabled on this device.",
        });
    } catch {
      setPushStatus("Unavailable");
    }
  };

  const signalColor =
    modelSignal === "BUY"
      ? "ait-up"
      : modelSignal === "SELL"
        ? "ait-down"
        : "ait-warning";

  return (
    <div className="ait-pro-terminal">
      <div className="ait-pro-heading">
        <div>
          <span className="ait-kicker">ADVANCED WORKSPACE</span>
          <h2>Professional Market Terminal</h2>
        </div>
        <span className="ait-demo-chip">AI RESEARCH</span>
      </div>

      <section className="ait-panel ait-pro-market-strip">
        
<div className="ait-panelhead">
  <div className="ait-crypto-title">
    <span className="ait-crypto-icon">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.5"/>
        <path d="M8 8.5H13.5C16 8.5 16 12 13.5 12H8M8 12H14C17 12 17 15.5 14 15.5H8M10 6.5V17.5M13 6.5V17.5"
          stroke="currentColor" strokeWidth="1.6"
          strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
    </span>
    <h3>Crypto Watchlist</h3>
  </div>
</div>
        <div className="ait-coin-grid">
          {cryptoMarkets.slice(0, 8).map((m) => {
            const p = Number(
              livePrices[m.symbol]?.price ??
                livePrices[m.symbol] ??
                m.price ??
                0,
            );
            const ch = Number(livePrices[m.symbol]?.change ?? m.change ?? 0);
            return (
              <button
                type="button"
                key={m.symbol}
                className={`ait-coin-card ${selectedSymbol === m.symbol ? "selected" : ""}`}
                onClick={() => setSelectedSymbol(m.symbol)}
              >
                <CoinMark symbol={m.symbol} />
                <span>
                  <b>{m.symbol}</b>
                  <small>{m.name || m.symbol}</small>
                </span>
                <strong>{p > 0 ? fmt(p, 6) : "—"}</strong>
                <em className={ch >= 0 ? "ait-up" : "ait-down"}>
                  {ch >= 0 ? "+" : ""}
                  {fmt(ch, 2)}%
                </em>
              </button>
            );
          })}
        </div>
      </section>

     
<section className="ait-panel ait-xau-layout-panel">
  <div className="ait-panelhead ait-layout-header">
    <div className="ait-layout-title">
      <span className="ait-layout-icon">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
          <rect x="3" y="3" width="18" height="18" rx="4"
            stroke="currentColor" strokeWidth="1.5"/>
          <path d="M6.5 15.5L10 12L13 14L18 8.5"
            stroke="currentColor" strokeWidth="1.8"
            strokeLinecap="round" strokeLinejoin="round"/>
          <path d="M15 8.5H18V11.5"
            stroke="currentColor" strokeWidth="1.5"
            strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </span>
      <h3>Multi-chart Layout</h3>
    </div>

    <div className="ait-layout-switch">
      {["1", "2", "2x2"].map((v) => (
        <button
          type="button"
          key={v}
          className={layout === v ? "active" : ""}
          onClick={() => setLayout(v)}
        >
          {v === "1" ? "1 Chart" : v === "2" ? "2 Charts" : "2 × 2"}
        </button>
      ))}
    </div>
  </div>

  <div className="ait-multi-chart ait-xau-only-chart">
    {chartMarkets
      .filter((m) => m.symbol === "XAU")
      .map((m) => {
        const rows = getRows(m).slice(-48);
        const vals = rows.map((c) => c.close);
        const min = Math.min(...vals);
        const max = Math.max(...vals);

        const path = vals
          .map(
            (v, i) =>
              `${i ? "L" : "M"}${8 + (i / Math.max(vals.length - 1, 1)) * 284},${76 - ((v - min) / (max - min || 1)) * 62}`,
          )
          .join(" ");

        const live =
          getMarketCandles(liveCandles, [m.symbol, m.pair, m.ticker])
            .length >= 3;

        return (
          <div className="ait-mini-chart ait-xau-mini-chart" key={m.symbol}>
            <div className="ait-mini-head">
              <span className="ait-xau-chart-name">
                <CoinMark symbol={m.symbol} />
                <b>XAU/USD</b>
              </span>
              <small className={live ? "ait-up" : "ait-warning"}>
                {live ? "LIVE" : "HISTORY / WAITING"}
              </small>
            </div>

            {vals.length >= 2 ? (
              <svg
                viewBox="0 0 300 86"
                role="img"
                aria-label="XAU USD live gold price chart"
              >
                <path
                  d={path}
                  fill="none"
                  stroke={vals.at(-1) >= vals[0] ? "#0ecb81" : "#f6465d"}
                  strokeWidth="2.4"
                />
                <line x1="8" x2="292" y1="80" y2="80" stroke="#344256" />
              </svg>
            ) : (
              <div className="ait-empty">Waiting for market data</div>
            )}

            
<strong className={
  vals.length >= 2 && vals.at(-1) >= vals[0]
    ? "ait-xau-price-up"
    : "ait-xau-price-down"
}>
  {fmt(
    Number(
      livePrices[m.symbol]?.price ??
        livePrices[m.symbol] ??
        m.price,
    ),
    6,
  )}
</strong>
          </div>
        );
      })}
  </div>
</section>
      <div className="ait-pro-columns">
        <section className="ait-panel">
         
<div className="ait-panelhead ait-depth-header">
  <div className="ait-depth-title">
    <span className="ait-depth-icon">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
        <path d="M4 6H20M4 10H16M8 14H20M8 18H20"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"/>
        <circle cx="6" cy="14" r="1.5" fill="currentColor"/>
        <circle cx="6" cy="18" r="1.5" fill="currentColor"/>
      </svg>
    </span>
    <h3>Order Book / Market Depth</h3>
  </div>
  <span className="ait-demo-chip">LIVE AI</span>
</div>
          <div className="ait-depth-toolbar">
            <button
              type="button"
              className={depthMode === "both" ? "active" : ""}
              onClick={() => setDepthMode("both")}
            >
              Both
            </button>
            <button
              type="button"
              className={depthMode === "bid" ? "active" : ""}
              onClick={() => setDepthMode("bid")}
            >
              Bids
            </button>
            <button
              type="button"
              className={depthMode === "ask" ? "active" : ""}
              onClick={() => setDepthMode("ask")}
            >
              Asks
            </button>
          </div>
          <div className="ait-depth-head">
            <span>PRICE ({selectedSymbol})</span>
            <span>SIZE</span>
          </div>
          {depth
            .slice()
            .reverse()
            .map((d) => (
              <div className="ait-depth-row" key={d.level}>
                {depthMode !== "ask" && (
                  <div className="bid">
                    <i style={{ width: `${Math.min(92, d.bidSize * 18)}%` }} />
                    <b>{fmt(d.bid, 6)}</b>
                    <span>{fmt(d.bidSize, 3)}</span>
                  </div>
                )}
                {depthMode !== "bid" && (
                  <div className="ask">
                    <i style={{ width: `${Math.min(92, d.askSize * 18)}%` }} />
                    <b>{fmt(d.ask, 6)}</b>
                    <span>{fmt(d.askSize, 3)}</span>
                  </div>
                )}
              </div>
            ))}
        </section>

       
<section className="ait-panel ait-prediction-panel">
  <div className="ait-panelhead">
    <div className="ait-prediction-title">
      <span className="ait-ai-official-icon">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
          <path d="M12 2.8L14.6 9.4L21.2 12L14.6 14.6L12 21.2L9.4 14.6L2.8 12L9.4 9.4L12 2.8Z"
            stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/>
          <path d="M18.5 2.5V6.5M16.5 4.5H20.5"
            stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
        </svg>
      </span>
      <h3>Advanced AI Prediction</h3>
    </div>
  </div>

  <div className={`ait-model-signal ait-model-signal-compact ${signalColor}`}>
    {modelSignal}
  </div>

  <div className="ait-row ait-market-row">
    <span>Selected market</span>
    
<b className={selectedSymbol === "XAU" ? "ait-gold-market" : ""}>
  {selectedSymbol === "XAU" && (
    <svg className="ait-gold-icon" viewBox="0 0 24 24" width="19" height="19" fill="none">
      <path d="M5 8L8 4H17L20 8L17 19H7L4 8Z"
        fill="currentColor" fillOpacity=".2"
        stroke="currentColor" strokeWidth="1.6"
        strokeLinejoin="round"/>
      <path d="M5 8H20M8 4L10 8L8 19M17 4L15 8L17 19"
        stroke="currentColor" strokeWidth="1.2"/>
    </svg>
  )}
  {selectedSymbol}
</b>
  </div>

  <div className="ait-row ait-ema-row">
    <span>EMA 10</span>
    <b className="ait-ema-value">{fmt(lastFast, 6)}</b>
  </div>

  <div className="ait-row ait-ema-row">
    <span>EMA 25</span>
    <b className="ait-ema-value">{fmt(lastSlow, 6)}</b>
  </div>
</section>
      </div>

      
<section className="ait-panel ait-backtest-panel">
  <div className="ait-panelhead ait-backtest-header">
    <div className="ait-backtest-title">
      <span className="ait-backtest-icon">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
          <path d="M4 19V5M4 19H21" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>
          <path d="M7 15L11 11L14 13L20 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
          <path d="M16 7H20V11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </span>
      <h3>Advanced Strategy Backtesting</h3>
    </div>

    <select
      className="ait-backtest-select"
      value={backtestWindow}
      onChange={(e) => setBacktestWindow(e.target.value)}
    >
      <option value="30">Last 30 candles</option>
      <option value="100">Last 100 candles</option>
      <option value="all">All loaded candles</option>
    </select>
  </div>

  <div className="ait-backtest-metrics">
    <div className="ait-backtest-card">
      <small>Closed AI Trade</small>
      <strong className="ait-backtest-number">
        {backtest.trades}
      </strong>
      <span className="ait-backtest-caption">Completed trades</span>
    </div>

    <div className="ait-backtest-card">
      <small>Win rate</small>
      <strong className="ait-backtest-number ait-backtest-green">
        {fmt(backtest.winRate, 1)}%
      </strong>
      <span className="ait-backtest-caption">Winning trades</span>
    </div>

    <div className="ait-backtest-card">
      <small>Net return estimate</small>
      <strong className={`ait-backtest-number ${backtest.net >= 0 ? "ait-backtest-green" : "ait-backtest-red"}`}>
        {backtest.net > 0 ? "+" : ""}{fmt(backtest.net, 2)}%
      </strong>
      <span className="ait-backtest-caption">Estimated performance</span>
    </div>
  </div>
</section>
    </div>
  );
}
function IndicatorChart({ title, lines, min, max }) {
  const W = 900;
  const H = 125;
  const P = 12;

  const values = lines.flatMap((line) =>
    line.values.filter((v) => v != null && Number.isFinite(Number(v))),
  );

  if (!values.length) {
    return (
      <section className="ait-panel">
       <h3 className="ait-indicator-title">
  <span
    className={
      title.startsWith("RSI")
        ? "ait-rsi-icon"
        : "ait-macd-icon"
    }
  >
    {title.startsWith("RSI") ? "◉" : "〽"}
  </span>
  {title}
</h3>
        <div className="ait-empty">Insufficient indicator data</div>
      </section>
    );
  }

  const low = min ?? Math.min(...values);
  const high = max ?? Math.max(...values);
  const range = high - low || 1;
  const count = Math.max(...lines.map((line) => line.values.length), 1);

  const x = (index) => P + (index / Math.max(count - 1, 1)) * (W - P * 2);
  const y = (value) => H - P - ((value - low) / range) * (H - P * 2);

  const makePath = (source) => {
    let path = "";
    let started = false;

    source.forEach((value, index) => {
      if (value == null || !Number.isFinite(Number(value))) {
        started = false;
        return;
      }

      path += `${started ? "L" : "M"} ${x(index)} ${y(Number(value))} `;
      started = true;
    });

    return path;
  };

  return (
    <section className="ait-panel ait-indicator-chart">
      <h3 className="ait-indicator-title">
  <span
    className={
      title.startsWith("RSI")
        ? "ait-rsi-icon"
        : "ait-macd-icon"
    }
  >
    {title.startsWith("RSI") ? "◉" : "〽"}
  </span>
  {title}
</h3>

      <div className="ait-chart">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
          {[0, 1, 2, 3].map((i) => {
            const yy = P + (i * (H - P * 2)) / 3;

            return (
              <line
                key={i}
                className="ait-grid"
                x1={P}
                x2={W - P}
                y1={yy}
                y2={yy}
              />
            );
          })}

          {lines.map((line) => (
            <path
              key={line.name}
              d={makePath(line.values)}
              fill="none"
              stroke={line.color}
              strokeWidth="2.5"
            />
          ))}
        </svg>
      </div>

     <div className="ait-legend">
  {lines.map((line) => (
    <span
      key={line.name}
      className="ait-indicator-legend-item"
    >
      <i
        style={{
          background: line.color,
          boxShadow: `0 0 7px ${line.color}`,
        }}
      />
      {line.name}
    </span>
  ))}
</div>
    </section>
  );
}

function RiskAnalyticsPanel({
  positions = [],
  cash = 0,
  price = 0,
  sym = "BTC",
  markets = [],
  livePrices = {},
}) {
  const [scenario, setScenario] = useState(-5);

  const money = (value) =>
    Number(value || 0).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const analytics = useMemo(() => {
    const safePositions = Array.isArray(positions) ? positions : [];

    const rows = safePositions.map((p) => {
      const entry = Number(p.entry || 0);
      const qty = Number(p.qty || 0);
      const mark = p.symbol === sym && price > 0 ? price : entry;

      const exposure = Math.abs(qty * mark);
      const stopRisk = p.stopPrice
        ? Math.abs(entry - Number(p.stopPrice)) * qty
        : 0;

      const direction = p.side === "SELL" ? -1 : 1;

      return {
        symbol: p.symbol || "Unknown",
        side: p.side || "BUY",
        exposure,
        stopRisk,
        scenarioImpact: exposure * (scenario / 100) * direction,
      };
    });

    const grossExposure = rows.reduce(
      (total, item) => total + item.exposure,
      0,
    );

    const plannedRisk = rows.reduce((total, item) => total + item.stopRisk, 0);

    const scenarioImpact = rows.reduce(
      (total, item) => total + item.scenarioImpact,
      0,
    );

    const grouped = rows.reduce(
      (result, item) => {
        result[item.symbol] = (result[item.symbol] || 0) + item.exposure;
        return result;
      },
      {
        BTC: 0,
        XAUUSD: 0,
      },
    );

    const concentration = Object.entries(grouped).map(([symbol, exposure]) => ({
      symbol,
      exposure,
      percentage: grossExposure > 0 ? (exposure / grossExposure) * 100 : 0,
    }));

    return {
      rows,
      grossExposure,
      plannedRisk,
      scenarioImpact,
      concentration,
    };
  }, [positions, price, sym, scenario]);

  return (
    <section className="ait-panel ait-risk-analytics">
      <div className="ait-panelhead">
        <div>
          <small>Artificial Intelligence(AI)</small>
          <h2>Institutional Risk Analytics</h2>
        </div>
        <span className="ait-signal">Live</span>
      </div>

      <div className="ait-metrics">
        <div className="ait-metric">
          <span>Gross Exposure</span>
          <strong>${money(analytics.grossExposure)}</strong>
          <small>Total position value</small>
        </div>

        <div className="ait-metric">
          <span>Planned Position Risk</span>
          <strong>${money(analytics.plannedRisk)}</strong>
          <small>Estimated loss & stops</small>
        </div>

        <div className="ait-metric">
          <span>Open Positions</span>
          <strong>{positions.length}</strong>
          <small>positions</small>
        </div>

        <div className="ait-metric">
          <span>Available balance</span>
          <strong>${money(cash)}</strong>
          <small>Unallocated balance</small>
        </div>
      </div>

      <div className="ait-panel ait-market-intelligence">
        <div className="ait-panelhead">
          <div>
            <h3>Asset Market Intelligence</h3>
          </div>
          <b className="ait-market-live">MARKETS</b>
        </div>
        {(markets || []).length === 0 ? (
          <p>No market data available.</p>
        ) : (
          (markets || [])
            .filter((mkt) => {
              const symbol = (mkt.symbol || "").toUpperCase();

              const excluded = [
                "GBPUSD",
                "EURUSD",
                "USDJPY",
                "AAPL",
                "NVDA",
                "TSLA",
                "SPX",
                "NDX",
                "DAX",
                "DJI",
              ];

              if (excluded.includes(symbol)) return false;

              const search = "";

              if (search) {
                return (
                  symbol.toLowerCase().includes(search) ||
                  (mkt.name || "").toLowerCase().includes(search)
                );
              }

              const pinned = [
                "XAU",
                "BTC",
                "ETH",
                "SOL",
                "BNB",
                "XRP",
                "USDT",
                "HYPE",
              ];

              return pinned.some((item) => symbol.includes(item));
            })
            .sort((a, b) => {
              const order = [
                "XAU",
                "BTC",
                "ETH",
                "SOL",
                "BNB",
                "XRP",
                "USDT",
                "HYPE",
              ];

              const getRank = (mkt) => {
                const symbol = (mkt.symbol || "").toUpperCase();
                const index = order.findIndex((item) => symbol.includes(item));
                return index === -1 ? 99 : index;
              };

              return getRank(a) - getRank(b);
            })
            .map((mkt) => {
              const symbol = mkt.symbol || "";
              const upperSymbol = symbol.toUpperCase();

              const marketPrice = Number(
                livePrices[symbol]?.price ?? mkt.price ?? 0,
              );
              const marketChange = Number(
                livePrices[symbol]?.change ?? mkt.change ?? 0,
              );
              const concentration = analytics.concentration.find(
                (item) => item.symbol.toUpperCase() === upperSymbol,
              );

              const percentage = concentration?.percentage || 0;

              const marketName =
                mkt.name ||
                mkt.label ||
                (upperSymbol === "XAU" || upperSymbol.includes("XAU")
                  ? "Gold"
                  : upperSymbol);

              const category =
                mkt.category ||
                (upperSymbol.includes("XAU") ? "Commodity" : "Market");

              const fallbackLogo = upperSymbol.includes("BTC")
                ? "₿"
                : upperSymbol.includes("ETH")
                  ? "Ξ"
                  : upperSymbol.includes("BNB")
                    ? "◆"
                    : upperSymbol.includes("SOL")
                      ? "◎"
                      : upperSymbol.includes("XRP")
                        ? "✕"
                        : upperSymbol.includes("HYPE")
                          ? "H"
                          : upperSymbol.includes("DOGE")
                            ? "Ð"
                            : upperSymbol.includes("TRX")
                              ? "T"
                              : upperSymbol.includes("XAU")
                                ? "Au"
                                : upperSymbol.slice(0, 2);

              return (
               <div className="ait-market-item" key={symbol}>
  <div className="ait-market-identity">
    <div
      className="ait-market-logo"
      style={
        upperSymbol.includes("XAU")
          ? {
              background:
                "radial-gradient(circle at 30% 25%, #fff2bd, #f5d477 35%, #d6a638 70%, #8f6015)",
              border: "2px solid #f5d477",
              color: "#382400",
              boxShadow: "0 0 14px rgba(214,173,85,0.45)",
            }
          : undefined
      }
    >
      {upperSymbol.includes("XAU") ? (
        <span
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: "100%",
            height: "100%",
            color: "#382400",
            fontSize: "13px",
            fontWeight: 1000,
          }}
        >
          Au
        </span>
      ) : mkt.logo || mkt.image ? (
        <img
          src={mkt.logo || mkt.image}
          alt={marketName}
          onError={(e) => {
            e.currentTarget.style.display = "none";
          }}
        />
      ) : (
        <span>{fallbackLogo}</span>
      )}
    </div>

                    <div className="ait-market-name">
                      <strong>{marketName}</strong>
                      <small>
                        {upperSymbol} · {category}
                      </small>
                    </div>
                  </div>

                  <div className="ait-market-exposure">
                    <strong>
                      {marketPrice > 0
                        ? `$${marketPrice.toLocaleString("en-US", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 6,
                          })}`
                        : "Price unavailable"}
                    </strong>

                    <small
                      className={marketChange >= 0 ? "ait-up" : "ait-down"}
                    >
                      {marketChange >= 0 ? "+" : ""}
                      {marketChange.toFixed(2)}%
                    </small>

                    <small className="ait-exposure-value">
                      Exposure: {percentage.toFixed(1)}%
                    </small>
                  </div>
                </div>
              );
            })
        )}
      </div>
      <div className="ait-panel">
        <div className="ait-panelhead">
          <h3>Portfolio Stress Testing</h3>
          <span>Hypothetical price shock</span>
        </div>
        <div className="ait-actions">
          {[-10, -5, -2, 2, 5, 10].map((value) => (
            <button
              key={value}
              type="button"
              className={scenario === value ? "ait-primary" : "ait-secondary"}
              onClick={() => setScenario(value)}
            >
              {value > 0 ? "+" : ""}
              {value}%
            </button>
          ))}
        </div>

        <div className="ait-row">
          <span>Selected Scenario</span>
          <b>
            {scenario > 0 ? "+" : ""}
            {scenario}%
          </b>
        </div>

        <div className="ait-row">
          <span>Estimated Position Impact</span>
          <b
            style={{
              color: analytics.scenarioImpact >= 0 ? "#35c98b" : "#ef7777",
            }}
          >
            {analytics.scenarioImpact >= 0 ? "+" : ""}$
            {money(analytics.scenarioImpact)}
          </b>
        </div>
      </div>

      <div className="ait-panel">
        <div className="ait-panelhead">
          <h3>Position Risk Breakdown</h3>
          <span>Open positions</span>
        </div>

        {analytics.rows.length === 0 ? (
          <p>Open AI Live Trading position to see its risk breakdown</p>
        ) : (
          analytics.rows.map((item, index) => (
            <div className="ait-row" key={`${item.symbol}-${index}`}>
              <span>
                {item.symbol} · {item.side}
              </span>
              <span>
                Exposure: ${money(item.exposure)}
                {" · "}
                Stop risk: ${money(item.stopRisk)}
              </span>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

function RiskPerformancePanel({
  equityHistory = [],
  journal = [],
  equity = 0,
  cash = 0,
  unrealized = 0,
  closed = 0,
  drawdown = 0,
  dailyNetPnl = 0,
  positions = [],
}) {
  const money = (value) =>
    Number(value || 0).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const safePositions = Array.isArray(positions) ? positions : [];

  const history = (Array.isArray(equityHistory) ? equityHistory : [])
    .filter(
      (item) => Number.isFinite(Number(item.value)) && Number(item.value) >= 0,
    )
    .slice(-60);

  const dailyTrades = (Array.isArray(journal) ? journal : [])
    .filter((item) => String(item.type || "").toUpperCase() === "CLOSE")
    .slice(-14);

  const values = history.map((item) => Number(item.value));

  const maxEquity = Math.max(...values, Number(equity || 0), 1);
  const minEquity = Math.min(...values, Number(equity || 0));
  const equityRange = Math.max(maxEquity - minEquity, 1);

  const maxDaily = Math.max(
    1,
    ...dailyTrades.map((item) => Math.abs(Number(item.pnl || 0))),
  );

  const exposure = safePositions.reduce(
    (total, position) => total + Math.abs(Number(position.amount || 0)),
    0,
  );

  const exposurePct = equity > 0 ? (exposure / equity) * 100 : 0;

  const riskStatus =
    drawdown >= 10
      ? "Review required"
      : drawdown >= 5
        ? "Monitor closely"
        : "Within display limits";

  return (
    <section className="ait-panel ait-performance-risk">
      <div className="ait-panelhead">
        <div>
          <h2>Portfolio Performance Intelligence</h2>
        </div>
        <b className="ait-paper">LIVE TRADE</b>
      </div>

      <div className="ait-metrics ait-two">
        <div className="ait-metric">
          <small>Total Account Equity</small>
          <strong>${money(equity)}</strong>
          <span>Account balance</span>
        </div>

        <div className="ait-metric">
          <small>Balance</small>
          <strong>${money(cash)}</strong>
          <span>Available balance</span>
        </div>

        <div
          className={`ait-metric ${unrealized >= 0 ? "ait-profit" : "ait-loss"}`}
        >
          <small>Unrealized P/L</small>
          <strong>
            {unrealized >= 0 ? "+" : "-"}${money(Math.abs(unrealized))}
          </strong>
          <span>Open positions</span>
        </div>

        <div
          className={`ait-metric ${closed >= 0 ? "ait-profit" : "ait-loss"}`}
        >
          <small>Realized P/L</small>
          <strong>
            {closed >= 0 ? "+" : "-"}${money(Math.abs(closed))}
          </strong>
          <span>Closed AI trades</span>
        </div>
      </div>

      <div className="ait-risk-graph-panel">
        <div className="ait-panelhead">
          <div>
            <h3>Portfolio Equity Curve</h3>
            <span>Recorded AI trade account snapshots</span>
          </div>
          <b>${money(equity)}</b>
        </div>

        {history.length > 1 ? (
          <div className="ait-equity-bars">
            {history.map((item, index) => {
              const value = Number(item.value);
              const height = Math.max(
                8,
                ((value - minEquity) / equityRange) * 100,
              );

              return (
                <div
                  className="ait-equity-bar-wrap"
                  key={`${item.time || index}-${index}`}
                  title={`Equity: $${money(value)}`}
                >
                  <div
                    className="ait-equity-bar"
                    style={{ height: `${height}%` }}
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <div className="ait-empty">Waiting for more equity history</div>
        )}

        <div className="ait-graph-footer">
          <span>Earlier</span>
          <span>Latest</span>
        </div>
      </div>

      <div className="ait-risk-graph-panel">
        <div className="ait-panelhead">
          <div>
            <h3>Closed Trade Performance</h3>
            <span>Latest recorded trades</span>
          </div>
          <b>{dailyTrades.length} trades</b>
        </div>

        {dailyTrades.length > 0 ? (
          <div className="ait-daily-bars">
            {dailyTrades.map((item, index) => {
              const pnl = Number(item.pnl || 0);
              const height = Math.max(5, (Math.abs(pnl) / maxDaily) * 100);

              return (
                <div
                  className="ait-daily-bar-item"
                  key={`${item.id || index}-${index}`}
                  title={`${item.symbol || "Market"}: ${pnl >= 0 ? "+" : "-"}$${money(Math.abs(pnl))}`}
                >
                  <div className="ait-daily-bar-space">
                    <div
                      className={`ait-daily-bar ${pnl >= 0 ? "positive" : "negative"}`}
                      style={{ height: `${height}%` }}
                    />
                  </div>
                  <small>{index + 1}</small>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="ait-empty">
            No closed AI LIVE trades available yet
          </div>
        )}

        <div className="ait-graph-footer">
          <span>Earlier AI trades</span>
          <span>Latest AI trades</span>
        </div>
      </div>

      <div className="ait-risk-summary">
        <h3>Portfolio Risk Overview</h3>

        <div className="ait-row">
          <span>Open Position Exposure</span>
          <b>${money(exposure)}</b>
        </div>

        <div className="ait-row">
          <span>Exposure / Equity</span>
          <b>{exposurePct.toFixed(2)}%</b>
        </div>

        <div className="ait-row">
          <span>Current Drawdown</span>
          <b className={drawdown >= 5 ? "ait-value-orange" : "ait-value-green"}>
            {Number(drawdown || 0).toFixed(2)}%
          </b>
        </div>

        <div className="ait-row">
          <span>Risk Monitoring Status</span>
          <b
            className={
              drawdown >= 10
                ? "ait-value-red"
                : drawdown >= 5
                  ? "ait-value-orange"
                  : "ait-value-green"
            }
          >
            {riskStatus}
          </b>
        </div>

        <div className="ait-row">
          <span>P/L</span>
          <b className={dailyNetPnl >= 0 ? "ait-up" : "ait-down"}>
            {dailyNetPnl >= 0 ? "+" : "-"}${money(Math.abs(dailyNetPnl))}
          </b>
        </div>

        <div className="ait-row">
          <span>Open Positions</span>
          <b>{safePositions.length}</b>
        </div>
      </div>
    </section>
  );
}

function RiskPortfolioAnalytics({
  positions = [],
  livePrices = {},
  markets = [],
}) {
  const money = (value) =>
    Number(value || 0).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const analytics = useMemo(() => {
    const safePositions = Array.isArray(positions) ? positions : [];

    const grouped = {};

    safePositions.forEach((position) => {
      const symbol = String(position.symbol || "UNKNOWN").toUpperCase();

      const livePrice = Number(
        livePrices[position.symbol]?.price ??
          livePrices[symbol]?.price ??
          position.currentPrice ??
          position.entry ??
          0,
      );

      const qty = Math.abs(Number(position.qty || 0));
      const amount = Math.abs(Number(position.amount || 0));

      const exposure = qty > 0 && livePrice > 0 ? qty * livePrice : amount;

      if (!grouped[symbol]) {
        grouped[symbol] = {
          symbol,
          exposure: 0,
          positions: 0,
          buyPositions: 0,
          sellPositions: 0,
          price: livePrice,
        };
      }

      grouped[symbol].exposure += exposure;
      grouped[symbol].positions += 1;

      if (String(position.side).toUpperCase() === "SELL") {
        grouped[symbol].sellPositions += 1;
      } else {
        grouped[symbol].buyPositions += 1;
      }
    });

    const rows = Object.values(grouped).sort((a, b) => b.exposure - a.exposure);

    const totalExposure = rows.reduce((sum, item) => sum + item.exposure, 0);

    const largestExposure = rows.length ? rows[0].exposure : 0;

    const concentrationIndex =
      totalExposure > 0
        ? rows.reduce((sum, item) => {
            const share = item.exposure / totalExposure;
            return sum + share * share;
          }, 0)
        : 0;

    const diversificationScore =
      rows.length > 1 ? Math.round((1 - concentrationIndex) * 100) : 0;

    const largestPercentage =
      totalExposure > 0 ? (largestExposure / totalExposure) * 100 : 0;

    return {
      rows,
      totalExposure,
      largestExposure,
      largestPercentage,
      concentrationIndex,
      diversificationScore,
    };
  }, [positions, livePrices]);

  const marketName = (symbol) => {
    const market = (markets || []).find(
      (item) => String(item.symbol || "").toUpperCase() === symbol,
    );

    return market?.name || market?.label || symbol;
  };

  return (
    <section className="ait-panel ait-portfolio-analytics">
      <div className="ait-panelhead">
        <div>
          <h2>Advanced Portfolio Analytics</h2>
        </div>
        <b className="ait-paper">LIVE TRADE PORTFOLIO</b>
      </div>

      <div className="ait-metrics">
        <div className="ait-metric">
          <span>Total Portfolio Exposure</span>
          <strong>${money(analytics.totalExposure)}</strong>
          <small>Estimated open-position value</small>
        </div>

        <div className="ait-metric">
          <span>Markets Held</span>
          <strong>{analytics.rows.length}</strong>
          <small>Markets with open positions</small>
        </div>

        <div className="ait-metric">
          <span>Largest Market Exposure</span>
          <strong>{money(analytics.largestPercentage)}%</strong>
          <small>Share of total exposure</small>
        </div>

        <div className="ait-metric">
          <span>Diversification Indicator</span>
          <strong>{analytics.diversificationScore}/100</strong>
          <small>Illustrative concentration measure</small>
        </div>
      </div>

      <div className="ait-portfolio-section">
        <div className="ait-panelhead">
          <div>
            <h3>Asset Allocation</h3>
            <p>Distribution of open positions</p>
          </div>
        </div>

       {analytics.rows.length === 0 ? (
  <p className="ait-empty">No open positions to display.</p>
) : (
          <div className="ait-allocation-list">
            {analytics.rows.map((item) => {
              const percentage =
                analytics.totalExposure > 0
                  ? (item.exposure / analytics.totalExposure) * 100
                  : 0;

              return (
                <div className="ait-allocation-item" key={item.symbol}>
                  <div className="ait-allocation-heading">
                    <div>
                      <strong>{marketName(item.symbol)}</strong>
                      <small>{item.symbol}</small>
                    </div>

                    <div className="ait-allocation-value">
                      <strong>${money(item.exposure)}</strong>
                      <small>{percentage.toFixed(1)}%</small>
                    </div>
                  </div>

                  <div className="ait-allocation-track">
                    <div
                      className="ait-allocation-fill"
                      style={{ width: `${percentage}%` }}
                    />
                  </div>

                  <div className="ait-allocation-meta">
                    <span>{item.positions} open position(s)</span>
                    <span>
                      BUY: {item.buyPositions} · SELL: {item.sellPositions}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="ait-portfolio-section">
        <div className="ait-panelhead">
          <div>
            <h3>Portfolio Concentration</h3>
            <p>Exposure distribution across held markets</p>
          </div>
        </div>

        <div className="ait-concentration-card">
          <div className="ait-concentration-row">
            <span>Largest market share</span>
            <strong>{money(analytics.largestPercentage)}%</strong>
          </div>

          <div className="ait-concentration-row">
            <span>Concentration index</span>
            <strong>{(analytics.concentrationIndex * 100).toFixed(1)}%</strong>
          </div>

          <div className="ait-concentration-row">
            <span>Diversification indicator</span>
            <strong>{analytics.diversificationScore}/100</strong>
          </div>

          <p>
            {analytics.rows.length === 0
              ? "Open paper positions to begin portfolio analysis."
              : analytics.rows.length === 1
                ? "All current exposure is concentrated in one market."
                : analytics.largestPercentage >= 70
                  ? "A large share of current exposure is concentrated in one market."
                  : "Exposure is distributed across multiple markets."}
          </p>
        </div>
      </div>

      <div className="ait-portfolio-section">
        <div className="ait-panelhead">
          <div>
            <h3>Position Breakdown</h3>
            <p>Open positions by market</p>
          </div>
        </div>

        {analytics.rows.length === 0 ? (
          <p className="ait-empty">No open positions to display.</p>
        ) : (
          <div className="ait-position-table">
            <div className="ait-position-table-head">
              <span>Market</span>
              <span>Positions</span>
              <span>Exposure</span>
              <span>Allocation</span>
            </div>

            {analytics.rows.map((item) => {
              const percentage =
                analytics.totalExposure > 0
                  ? (item.exposure / analytics.totalExposure) * 100
                  : 0;

              return (
                <div className="ait-position-table-row" key={item.symbol}>
                  <strong>{item.symbol}</strong>
                  <span>{item.positions}</span>
                  <span>${money(item.exposure)}</span>
                  <span>{percentage.toFixed(1)}%</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

function AdvancedRiskEngine({
  positions = [],
  livePrices = {},
  liveCandles = {},
  candles = [],
  sym = "BTC",
  equity = 0,
  peakEquity = 0,
}) {
  const [scenario, setScenario] = useState(-5);

  const money = (value) =>
    Number(value || 0).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const getCandles = (symbol) => {
    const source = liveCandles?.[symbol] || (symbol === sym ? candles : []);

    const list = Array.isArray(source)
      ? source
      : Array.isArray(source?.candles)
        ? source.candles
        : [];

    return list
      .map((item) => {
        const close = Array.isArray(item)
          ? Number(item[4])
          : Number(item?.close ?? item?.c);

        return close;
      })
      .filter((value) => Number.isFinite(value) && value > 0);
  };

  const analytics = useMemo(() => {
    const safePositions = Array.isArray(positions) ? positions : [];

    const rows = safePositions.map((position, index) => {
      const symbol = String(position.symbol || "UNKNOWN");
      const entry = Number(position.entry || 0);
      const qty = Math.abs(Number(position.qty || 0));

      const currentPrice = Number(
        livePrices?.[symbol]?.price ??
          livePrices?.[symbol.toUpperCase()]?.price ??
          (symbol === sym ? livePrices?.[sym]?.price : null) ??
          entry,
      );

      const side =
        String(position.side || "BUY").toUpperCase() === "SELL"
          ? "SELL"
          : "BUY";

      const exposure =
        qty > 0 ? qty * currentPrice : Number(position.amount || 0);
      const amount = Number(position.amount || 0);
      const leverage = Number(position.leverage || 1);

      const rawLivePnl =
        entry > 0 && currentPrice > 0
          ? position.side === "BUY"
            ? amount * leverage * ((currentPrice - entry) / entry)
            : amount * leverage * ((entry - currentPrice) / entry)
          : 0;
                const pnl =
        position.tradeMode === "LIVE"
          ? Math.max(-amount, rawLivePnl)
          : getConfiguredPaperPnl(position, Date.now(), currentPrice).pnl;
      const plannedRisk = position.stopPrice
        ? Math.abs(entry - Number(position.stopPrice)) * qty
        : 0;

      const pnlPercent = entry > 0 && qty > 0 ? (pnl / (entry * qty)) * 100 : 0;

      return {
        id: position.id || `${symbol}-${index}`,
        symbol,
        side,
        entry,
        currentPrice,
        qty,
        exposure,
        pnl,
        pnlPercent,
        plannedRisk,
      };
    });

    const totalExposure = rows.reduce((sum, item) => sum + item.exposure, 0);

    const totalUnrealized = rows.reduce((sum, item) => sum + item.pnl, 0);

    const totalPlannedRisk = rows.reduce(
      (sum, item) => sum + item.plannedRisk,
      0,
    );

    const grouped = {};

    rows.forEach((item) => {
      grouped[item.symbol] = (grouped[item.symbol] || 0) + item.exposure;
    });

    const concentration = Object.entries(grouped)
      .map(([symbol, exposure]) => ({
        symbol,
        exposure,
        percentage: totalExposure > 0 ? (exposure / totalExposure) * 100 : 0,
      }))
      .sort((a, b) => b.percentage - a.percentage);

    const highestMarketShare = concentration[0]?.percentage || 0;

    const currentEquity = Number(equity || 0);
    const highestEquity = Math.max(Number(peakEquity || 0), currentEquity);

    const drawdown =
      highestEquity > 0
        ? Math.max(0, ((highestEquity - currentEquity) / highestEquity) * 100)
        : 0;

    const stressImpact = rows.reduce((sum, item) => {
      const direction = item.side === "SELL" ? -1 : 1;

      return sum + item.exposure * (scenario / 100) * direction;
    }, 0);

    const allCandles = getCandles(sym);
    const returns = [];

    for (let i = 1; i < allCandles.length; i += 1) {
      const previous = allCandles[i - 1];
      const current = allCandles[i];

      if (previous > 0) {
        returns.push((current - previous) / previous);
      }
    }

    const mean = returns.length
      ? returns.reduce((sum, value) => sum + value, 0) / returns.length
      : 0;

    const variance =
      returns.length > 1
        ? returns.reduce((sum, value) => sum + Math.pow(value - mean, 2), 0) /
          (returns.length - 1)
        : 0;

    const volatility = Math.sqrt(variance) * 100;

    return {
      rows,
      totalExposure,
      totalUnrealized,
      totalPlannedRisk,
      concentration,
      highestMarketShare,
      drawdown,
      stressImpact,
      volatility,
      candleCount: allCandles.length,
      returnCount: returns.length,
    };
  }, [
    positions,
    livePrices,
    liveCandles,
    candles,
    sym,
    equity,
    peakEquity,
    scenario,
  ]);
  const exposurePct = equity > 0 ? (analytics.totalExposure / equity) * 100 : 0;

  const plannedRiskPct =
    equity > 0 ? (analytics.totalPlannedRisk / equity) * 100 : 0;

  const exposureBarWidth = Math.min(exposurePct, 100);
  const plannedRiskBarWidth = Math.min(plannedRiskPct, 100);

  const portfolioRiskStatus =
    plannedRiskPct >= 5
      ? "HIGH RISK"
      : plannedRiskPct >= 3
        ? "ELEVATED"
        : plannedRiskPct >= 1.5
          ? "MODERATE"
          : "WITHIN LIMITS";
  const alerts = [];

  if (analytics.drawdown >= 10) {
    alerts.push("Portfolio drawdown has reached the 10% review threshold.");
  } else if (analytics.drawdown >= 5) {
    alerts.push("Portfolio drawdown has reached the 5% monitoring threshold.");
  }

  if (analytics.highestMarketShare >= 70) {
    alerts.push("One market represents 70% or more of portfolio exposure.");
  }

  if (analytics.totalPlannedRisk > Number(equity || 0) * 0.05) {
    alerts.push("Combined planned position risk exceeds 5% of virtual equity.");
  }

  if (analytics.candleCount < 20) {
    alerts.push(
      "Not enough candle history for a reliable volatility estimate.",
    );
  }

  const riskStatus =
    alerts.length === 0 ? "threshold alerts" : `${alerts.length} risk alert(s)`;

  return (
    <section className="ait-panel ait-advanced-risk">
      <div className="ait-panelhead">
        <div>
          <h2>Advanced Risk Engine</h2>
          <p>Position valuation, volatility and portfolio risk monitoring</p>
        </div>
        <b className="ait-paper">LIVE TRADE</b>
      </div>

      <div className="ait-metrics">
        <div className="ait-metric">
          <span>Live Position Exposure</span>
          <strong>${money(analytics.totalExposure)}</strong>
          <small>Estimated open-position value</small>
        </div>

        <div className="ait-metric">
          <span>Open Position P/L</span>
          <strong
            className={analytics.totalUnrealized >= 0 ? "ait-up" : "ait-down"}
          >
            {analytics.totalUnrealized >= 0 ? "+" : "-"}$
            {money(Math.abs(analytics.totalUnrealized))}
          </strong>
          <small>Mark-to-market estimate</small>
        </div>

        <div className="ait-metric">
          <span>Portfolio Drawdown</span>
          <strong>{money(analytics.drawdown)}%</strong>
          <small>From recorded peak equity</small>
        </div>

        <div className="ait-metric">
          <span>Historical Volatility</span>
          <strong>{money(analytics.volatility)}%</strong>
          <small>Standard deviation of candle returns</small>
        </div>
      </div>

      <div className="ait-risk-graph-panel">
        <div className="ait-panelhead">
          <div>
            <h3>Position-wise Live Valuation</h3>
            <div className="ait-risk-overview">
              <div className="ait-risk-overview-head">
                <div>
                  <h3>Portfolio Risk Overview</h3>
                  <p>Live account exposure and risk utilization</p>
                </div>

                <span
                  className={
                    plannedRiskPct >= 5
                      ? "ait-risk-status high"
                      : plannedRiskPct >= 3
                        ? "ait-risk-status elevated"
                        : "ait-risk-status normal"
                  }
                >
                  {portfolioRiskStatus}
                </span>
              </div>

              <div className="ait-risk-overview-grid">
                <div className="ait-risk-overview-card">
                  <span>Total Exposure</span>

                  <strong>{money(analytics.totalExposure)}</strong>

                  <small>{money(exposurePct)}% of equity</small>

                  <div className="ait-risk-progress">
                    <div
                      className="ait-risk-progress-fill exposure"
                      style={{ width: `${exposureBarWidth}%` }}
                    />
                  </div>
                </div>

                <div className="ait-risk-overview-card">
                  <span>Combined Planned Risk</span>

                  <strong>{money(analytics.totalPlannedRisk)}</strong>

                  <small>{money(plannedRiskPct)}% of equity</small>

                  <div className="ait-risk-progress">
                    <div
                      className="ait-risk-progress-fill planned"
                      style={{ width: `${plannedRiskBarWidth}%` }}
                    />
                  </div>
                </div>

                <div className="ait-risk-overview-card">
                  <span>Unrealized P/L</span>

                  <strong
                    className={
                      analytics.totalUnrealized >= 0 ? "ait-up" : "ait-down"
                    }
                  >
                    {analytics.totalUnrealized >= 0 ? "+" : "-"}$
                    {money(Math.abs(analytics.totalUnrealized))}
                  </strong>

                  <small>Open positions</small>
                </div>

                <div className="ait-risk-overview-card">
                  <span>Largest Market Exposure</span>

                  <strong>{money(analytics.highestMarketShare)}%</strong>

                  <small>Highest single-market concentration</small>
                </div>
              </div>
            </div>
          </div>
          <strong>{analytics.rows.length} positions</strong>
        </div>

        {analytics.rows.length === 0 ? (
          <p className="ait-empty">No open paper positions available.</p>
        ) : (
          <div className="ait-position-table">
            <div className="ait-position-table-head">
              <span>Market</span>
              <span>Side</span>
              <span>Value</span>
              <span>Unrealized P/L</span>
            </div>

            {analytics.rows.map((item) => (
              <div className="ait-position-table-row" key={item.id}>
                <strong>{item.symbol}</strong>
                <span>
  {item.side === "BUY" ? "BUY / LONG" : "SELL / SHORT"}
</span>
                <span>${money(item.exposure)}</span>
                <strong className={item.pnl >= 0 ? "ait-up" : "ait-down"}>
                  {item.pnl >= 0 ? "+" : "-"}${money(Math.abs(item.pnl))}
                </strong>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="ait-risk-graph-panel">
        <div className="ait-panelhead">
          <div>
            <h3>Portfolio Drawdown Monitoring</h3>
            <p>Current equity compared with recorded peak equity</p>
          </div>
          <strong>{money(analytics.drawdown)}%</strong>
        </div>

        <div className="ait-risk-limit-track">
          <div
            className="ait-risk-limit-fill"
            style={{
              width: `${Math.min(analytics.drawdown, 100)}%`,
            }}
          />
        </div>

        <div className="ait-graph-footer">
          <span>0%</span>
          <span>5% monitoring</span>
          <span>10% review</span>
        </div>
      </div>

      <div className="ait-risk-graph-panel">
        <div className="ait-panelhead">
          <div>
            <h3>Historical Volatility Analysis</h3>
          </div>
          <strong>{money(analytics.volatility)}%</strong>
        </div>

        <div className="ait-row">
          <span>Available closing prices</span>
          <strong>{analytics.candleCount}</strong>
        </div>

        <div className="ait-row">
          <span>Calculated returns</span>
          <strong>{analytics.returnCount}</strong>
        </div>

        <div className="ait-row">
          <span>Volatility estimate</span>
          <strong>{money(analytics.volatility)}%</strong>
        </div>
      </div>

      <div className="ait-risk-graph-panel">
        <div className="ait-panelhead">
          <div>
            <h3>Market Concentration Alerts</h3>
          </div>
        </div>

        {analytics.concentration.length === 0 ? (
          <p className="ait-empty">
            IG AI market concentration data available
          </p>
        ) : (
          analytics.concentration.map((item) => (
            <div className="ait-allocation-item" key={item.symbol}>
              <div className="ait-allocation-heading">
                <strong>{item.symbol}</strong>
                <strong>{money(item.percentage)}%</strong>
              </div>

              <div className="ait-allocation-track">
                <div
                  className="ait-allocation-fill"
                  style={{ width: `${item.percentage}%` }}
                />
              </div>
            </div>
          ))
        )}
      </div>

      <div className="ait-risk-graph-panel">
        <div className="ait-panelhead">
          <div>
            <h3>Portfolio Stress Testing</h3>
            <p>Hypothetical uniform price movement</p>
          </div>
        </div>

        <div className="ait-stress-buttons">
          {[-10, -5, -2, 2, 5, 10].map((value) => (
            <button
              type="button"
              key={value}
              className={scenario === value ? "active" : ""}
              onClick={() => setScenario(value)}
            >
              {value > 0 ? "+" : ""}
              {value}%
            </button>
          ))}
        </div>

        <div className="ait-row">
          <span>Selected hypothetical shock</span>
          <strong>
            {scenario > 0 ? "+" : ""}
            {scenario}%
          </strong>
        </div>

        <div className="ait-row">
          <span>Estimated portfolio impact</span>
          <strong
            className={analytics.stressImpact >= 0 ? "ait-up" : "ait-down"}
          >
            {analytics.stressImpact >= 0 ? "+" : "-"}$
            {money(Math.abs(analytics.stressImpact))}
          </strong>
        </div>
      </div>

      <div className="ait-risk-summary">
        <h3>Risk Limit Monitoring</h3>

        <div className="ait-row">
          <span>Risk monitoring status</span>
          <strong>{riskStatus}</strong>
        </div>

        <div className="ait-row">
          <span>Drawdown display threshold</span>
          <strong>5% / 10%</strong>
        </div>

        <div className="ait-row">
          <span>Concentration alert threshold</span>
          <strong>70%</strong>
        </div>

        <div className="ait-row">
          <span>Combined planned risk threshold</span>
          <strong>5% of equity</strong>
        </div>

        {alerts.length === 0 ? (
          <p className="ait-risk-note">Risk thresholds have been crossed</p>
        ) : (
          <div className="ait-risk-alert-list">
            {alerts.map((alert, index) => (
              <div key={index} className="ait-risk-alert">
                <strong>Review</strong>
                <span>{alert}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
// Safely load Paper Trading data from localStorage
function load(key, fallback) {
  try {
    const saved = localStorage.getItem(key);

    if (saved === null) {
      return fallback;
    }

    return JSON.parse(saved);
  } catch (error) {
    console.error(`Failed to load ${key}:`, error);
    return fallback;
  }
}

function PerformanceAttribution({ journal = [] }) {
  const report = useMemo(() => {
    const closed = (Array.isArray(journal) ? journal : []).filter(
      (item) => item.type === "CLOSE" && Number.isFinite(Number(item.pnl)),
    );

    const grouped = {};

    closed.forEach((item) => {
      const symbol = String(item.symbol || "UNKNOWN");
      const pnl = Number(item.pnl || 0);

      if (!grouped[symbol]) {
        grouped[symbol] = {
          symbol,
          trades: 0,
          wins: 0,
          losses: 0,
          netPnl: 0,
          grossProfit: 0,
          grossLoss: 0,
        };
      }

      const row = grouped[symbol];

      row.trades += 1;
      row.netPnl += pnl;

      if (pnl > 0) {
        row.wins += 1;
        row.grossProfit += pnl;
      } else if (pnl < 0) {
        row.losses += 1;
        row.grossLoss += Math.abs(pnl);
      }
    });

    const rows = Object.values(grouped)
      .map((row) => ({
        ...row,
        winRate: row.trades ? (row.wins / row.trades) * 100 : 0,
        averagePnl: row.trades ? row.netPnl / row.trades : 0,
      }))
      .sort((a, b) => b.netPnl - a.netPnl);

    const totalPnl = rows.reduce((sum, row) => sum + row.netPnl, 0);

    return {
      rows,
      totalPnl,
      totalTrades: closed.length,
      bestMarket: [...rows].sort((a, b) => b.netPnl - a.netPnl)[0] || null,
      worstMarket: [...rows].sort((a, b) => a.netPnl - b.netPnl)[0] || null,
    };
  }, [journal]);

  const money = (value) =>
    Number(value || 0).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const maxAbs = Math.max(1, ...report.rows.map((row) => Math.abs(row.netPnl)));

  return (
    <section className="ait-panel ait-attribution-panel">
      <div className="ait-panelhead">
        <div>
          <h2>Performance Attribution</h2>
          <p>Closed AI LIVE-trade results by market</p>
        </div>

        <b className="ait-paper">AI ANALYTICS</b>
      </div>

      <div className="ait-metrics ait-two">
        <div className="ait-metric">
          <small>Total Closed Trades</small>
          <strong>{report.totalTrades}</strong>
          <span>Recorded results</span>
        </div>

        <div
          className={`ait-metric ${
            report.totalPnl >= 0 ? "ait-profit" : "ait-loss"
          }`}
        >
          <small>Net Closed P/L</small>
          <strong>
            {report.totalPnl >= 0 ? "+" : ""}${money(report.totalPnl)}
          </strong>
          <span>Across all markets</span>
        </div>

        
<div className="ait-metric ait-best-market">
  <small>Best Market</small>

  <strong className="ait-market-symbol">
    {report.bestMarket?.symbol || "—"}
  </strong>

  <span
    className={
      !report.bestMarket
        ? "ait-market-neutral"
        : report.bestMarket.netPnl > 0
          ? "ait-market-positive"
          : report.bestMarket.netPnl < 0
            ? "ait-market-negative"
            : "ait-market-neutral"
    }
  >
    {report.bestMarket
      ? `${report.bestMarket.netPnl > 0 ? "+" : report.bestMarket.netPnl < 0 ? "-" : ""}$${money(Math.abs(report.bestMarket.netPnl))}`
      : "No closed trades"}
  </span>
</div>

<div className="ait-metric ait-worst-market">
  <small>Lowest Market Result</small>

  <strong className="ait-market-symbol">
    {report.worstMarket?.symbol || "—"}
  </strong>

  <span
    className={
      !report.worstMarket
        ? "ait-market-neutral"
        : report.worstMarket.netPnl > 0
          ? "ait-market-positive"
          : report.worstMarket.netPnl < 0
            ? "ait-market-negative"
            : "ait-market-neutral"
    }
  >
    {report.worstMarket
      ? `${report.worstMarket.netPnl > 0 ? "+" : report.worstMarket.netPnl < 0 ? "-" : ""}$${money(Math.abs(report.worstMarket.netPnl))}`
      : "No closed trades"}
  </span>
</div>
      </div>

      {!report.rows.length ? (
        <div className="ait-empty">
          No closed AI LIVE trades available for attribution yet
        </div>
      ) : (
        <div className="ait-attribution-list">
          {report.rows.map((row) => {
            const width = Math.max(2, (Math.abs(row.netPnl) / maxAbs) * 100);

            return (
              <div className="ait-attribution-row" key={row.symbol}>
                <div className="ait-attribution-heading">
                  <div>
                    <strong>{row.symbol}</strong>
                    
<small className="ait-trade-counts">
  <span className="ait-trades-count">
    {row.trades} closed trades
  </span>
  <span className="ait-wins-count">
    {row.wins} wins
  </span>
  <span className="ait-losses-count">
    {row.losses} losses
  </span>
</small>

                  </div>

                  <strong
                    className={
                      row.netPnl >= 0 ? "ait-profit-text" : "ait-loss-text"
                    }
                  >
                    {row.netPnl >= 0 ? "+" : ""}${money(row.netPnl)}
                  </strong>
                </div>

                <div className="ait-attribution-track">
                  <div
                    className={
                      row.netPnl >= 0
                        ? "ait-attribution-fill positive"
                        : "ait-attribution-fill negative"
                    }
                    style={{ width: `${width}%` }}
                  />
                </div>

                
<div className="ait-attribution-stats">
  <span>
    Win rate:
    <b className="ait-stat-positive">{money(row.winRate)}%</b>
  </span>

  <span>
    Average P/L:
    <b className={row.averagePnl >= 0 ? "ait-stat-positive" : "ait-stat-negative"}>
      {row.averagePnl >= 0 ? "+" : ""}${money(row.averagePnl)}
    </b>
  </span>

  <span>
    Gross profit:
    <b className="ait-stat-positive">${money(row.grossProfit)}</b>
  </span>

  <span>
    Gross loss:
    <b className="ait-stat-negative">${money(row.grossLoss)}</b>
  </span>
</div>

              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
function HistoricalRiskModel({
  sym = "BTC",
  candles = [],
  liveCandles = {},
  equity = 0,
}) {
  const money = (value) =>
    Number(value || 0).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const report = useMemo(() => {
    const source =
      liveCandles?.[sym] || liveCandles?.[String(sym).toUpperCase()] || candles;

    const list = Array.isArray(source)
      ? source
      : Array.isArray(source?.candles)
        ? source.candles
        : [];

    const closes = list
      .map((item) => {
        const value = Array.isArray(item)
          ? Number(item[4])
          : Number(item?.close ?? item?.c);

        return value;
      })
      .filter((value) => Number.isFinite(value) && value > 0);

    const returns = [];

    for (let i = 1; i < closes.length; i += 1) {
      returns.push((closes[i] - closes[i - 1]) / closes[i - 1]);
    }

    const losses = returns.map((value) => -value).sort((a, b) => a - b);

    const count = losses.length;

    if (count < 30) {
      return {
        ready: false,
        count,
        var95: 0,
        cvar95: 0,
        volatility: 0,
        downsideVolatility: 0,
        worstReturn: 0,
        bestReturn: 0,
        lossSamples: [],
      };
    }

    const mean = returns.reduce((sum, value) => sum + value, 0) / count;

    const variance =
      returns.reduce((sum, value) => sum + Math.pow(value - mean, 2), 0) /
      (count - 1);

    const negativeReturns = returns.filter((value) => value < 0);

    const downsideVariance = negativeReturns.length
      ? negativeReturns.reduce((sum, value) => sum + value * value, 0) /
        negativeReturns.length
      : 0;

    const index = Math.min(count - 1, Math.ceil(count * 0.95) - 1);

    const var95 = Math.max(0, losses[index]);

    const tailLosses = losses.filter((value) => value >= var95);

    const cvar95 = tailLosses.length
      ? tailLosses.reduce((sum, value) => sum + value, 0) / tailLosses.length
      : var95;

    const worstReturn = Math.min(...returns);
    const bestReturn = Math.max(...returns);

    const lossSamples = [
      { label: "Normal", min: 0, max: 0.005 },
      { label: "Moderate", min: 0.005, max: 0.01 },
      { label: "Elevated", min: 0.01, max: 0.02 },
      { label: "High", min: 0.02, max: Infinity },
    ].map((group) => ({
      ...group,
      count: losses.filter((value) => value >= group.min && value < group.max)
        .length,
    }));

    return {
      ready: true,
      count,
      var95,
      cvar95,
      volatility: Math.sqrt(variance),
      downsideVolatility: Math.sqrt(downsideVariance),
      worstReturn,
      bestReturn,
      lossSamples,
    };
  }, [sym, candles, liveCandles]);

  const virtualEquity = Math.max(0, Number(equity || 0));

  const varAmount = virtualEquity * report.var95;
  const cvarAmount = virtualEquity * report.cvar95;

  const maxSample = Math.max(
    1,
    ...report.lossSamples.map((item) => item.count),
  );

  return (
    <section className="ait-panel ait-historical-risk">
      <div className="ait-panelhead">
        <div>
          <small>Artificial Intelligence(AI)</small>
          <h2>Historical Risk Model</h2>
          <p>Historical return distribution and downside exposure</p>
        </div>
        <b className="ait-paper">AI ANALYTICS</b>
      </div>

      <div className="ait-risk-model-status">
        <span>Market sample: {sym}</span>
        <strong className={report.ready ? "ready" : "waiting"}>
          {report.ready ? "DATA AVAILABLE" : "INSUFFICIENT DATA"}
        </strong>
        <span>{report.count} observed returns</span>
      </div>

      {!report.ready ? (
        <div className="ait-empty">
          At least 30 valid candle returns are required. Current sample:{" "}
          {report.count}.
        </div>
      ) : (
        <>
          <div className="ait-metrics ait-two">
            <div className="ait-metric">
              <small>Historical VaR · 95%</small>
              <strong>${money(varAmount)}</strong>
              <span>{(report.var95 * 100).toFixed(3)}% of equity</span>
            </div>

            <div className="ait-metric">
              <small>Historical CVaR · 95%</small>
              <strong>${money(cvarAmount)}</strong>
              <span>{(report.cvar95 * 100).toFixed(3)}% average tail loss</span>
            </div>

            <div className="ait-metric">
              <small>Observed Volatility</small>
              <strong>{(report.volatility * 100).toFixed(3)}%</strong>
              <span>Per candle return standard deviation</span>
            </div>

            <div className="ait-metric">
              <small>Downside Volatility</small>
              <strong>{(report.downsideVolatility * 100).toFixed(3)}%</strong>
              <span>Negative-return observations only</span>
            </div>
          </div>

          <div className="ait-risk-graph-panel">
            <div className="ait-panelhead">
              <div>
                <h3>Historical Loss Distribution</h3>
                <p>Observed negative candle-return ranges</p>
              </div>
            </div>

            <div className="ait-loss-distribution">
              {report.lossSamples.map((item) => (
                <div className="ait-loss-row" key={item.label}>
                  <span>{item.label}</span>

                  <div className="ait-loss-track">
                    <div
                      className="ait-loss-fill"
                      style={{
                        width: `${(item.count / maxSample) * 100}%`,
                      }}
                    />
                  </div>

                  <strong>{item.count}</strong>
                </div>
              ))}
            </div>
          </div>

          <div className="ait-risk-model-summary">
            <div className="ait-row">
              <span>Worst observed candle return</span>
              <strong className="ait-down">
                {(report.worstReturn * 100).toFixed(3)}%
              </strong>
            </div>

            <div className="ait-row">
              <span>Best observed candle return</span>
              <strong className="ait-up">
                +{(report.bestReturn * 100).toFixed(3)}%
              </strong>
            </div>

            <div className="ait-row">
              <span>Historical observations</span>
              <strong>{report.count}</strong>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
export default function Trading({
  asset,
  fundingBalance = 0,
  onPaperPnl = () => Promise.resolve(true),
  supabaseClient,
  userId,
  userEmail = "",
  userCountry = "",
  language = "en",
  onFundingBalanceChange = () => {},
  markets = [],
  livePrices = {},
  liveCandles = {},
  candles = [],
  timeframe = "1m",
  onTimeframeChange = () => {},
  onSelectAsset = () => {},
  connection = "unknown",
  onEnablePush,
}) {
  const [tab, setTab] = useState("Overview");
  const [tabHistory, setTabHistory] = useState([]);
  const [selectedOpenTrade, setSelectedOpenTrade] = useState(null);
  const [closedTradeReport, setClosedTradeReport] = useState(null);
  useEffect(() => {
    console.log("SELECTED OPEN TRADE:", selectedOpenTrade?.id ?? null);
  }, [selectedOpenTrade]);
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);
  const [closingTrade, setClosingTrade] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(true);
  const [historicalCryptoCandles, setHistoricalCryptoCandles] = useState({});
  const [cryptoLivePrices, setCryptoLivePrices] = useState({});
  const combinedLivePrices = useMemo(() => ({
  ...(livePrices || {}),
  ...Object.fromEntries(
    Object.entries(cryptoLivePrices || {}).map(([symbol, price]) => [
      symbol,
      { price: Number(price) },
    ])
  ),
}), [livePrices, cryptoLivePrices]);
  const [filter, setFilter] = useState("All");
  const allowedAiSymbols = [
    "XAU",
    "BTC",
    "ETH",
    "SOL",
    "BNB",
    "XRP",
    "USDT",
    "HYPE",
  ];

  const getAiMarketCode = (market) => {
    const candidates = [market?.symbol, market?.pair, market?.ticker]
      .filter(Boolean)
      .map((value) =>
        String(value)
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, ""),
      );

    for (const base of allowedAiSymbols) {
      const matched = candidates.some((value) => {
        if (value === base) return true;

        if (base === "USDT") {
          return value === "USDTUSD";
        }

        return (
          value === `${base}USDT` ||
          value === `${base}USD` ||
          value === `${base}PERP`
        );
      });

      if (matched) return base;
    }

    return "";
  };

  const isAllowedAiMarket = (market) => Boolean(getAiMarketCode(market));

  const aiMarkets = allowedAiSymbols
    .map((symbol) =>
      markets.find((market) => getAiMarketCode(market) === symbol),
    )
    .filter(Boolean);
  const cryptoMarketKey = markets
  .filter(
    (m) =>
      m.kind === "Crypto" &&
      typeof m.pair === "string" &&
      m.pair.endsWith("USDT"),
  )
    .map((m) => m.pair)
    .join("|");
  const [volume, setVolume] = useState(true);
  const [show20, setShow20] = useState(true);
  const [show50, setShow50] = useState(true);
  const [showBB, setShowBB] = useState(true);
  const [marketSearch, setMarketSearch] = useState("");
  const [clock, setClock] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const formatDuration = (openedAt) => {
    const seconds = Math.max(
      0,
      Math.floor((clock - new Date(openedAt || Date.now()).getTime()) / 1000),
    );

    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;

    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  const [cash, setCash] = useState(
    () => Math.max(0, Number(fundingBalance) || 0),
  );

  const [positions, setPositions] = useState(() =>
    load("ig-ai-positions", []),
  );

  const [activeTradePopupId, setActiveTradePopupId] = useState(null);

  const [journal, setJournal] = useState(() =>
    load("ig-ai-journal", []),
  );

  const [journalFilter, setJournalFilter] = useState("ALL");
  const [journalSearch, setJournalSearch] = useState("");

  const paperTradeDayKey = new Date().toDateString();

  const [dailyTradeUsage, setDailyTradeUsage] = useState(() => {
    const saved = load("ig-ai-daily-trade-usage", null);

    return saved?.date === new Date().toDateString()
      ? saved
      : { date: new Date().toDateString(), count: 0 };
  });

  const dailyTradeUsageRef = useRef(dailyTradeUsage);

  const [volatileAlerts, setVolatileAlerts] = useState({});
  const volatileAlertFiredRef = useRef(new Set());
  const volatileAlertTimersRef = useRef(new Map());

  const positionsRef = useRef(positions);
  const closingIdsRef = useRef(new Set());
const closingAllRef = useRef(false);
const [closingAll, setClosingAll] = useState(false);
  useEffect(() => {
    dailyTradeUsageRef.current = dailyTradeUsage;
  }, [dailyTradeUsage]);

  useEffect(() => {
    if (dailyTradeUsage.date !== paperTradeDayKey) {
      const reset = { date: paperTradeDayKey, count: 0 };
      dailyTradeUsageRef.current = reset;
      setDailyTradeUsage(reset);
    }
  }, [dailyTradeUsage.date, paperTradeDayKey]);

  useEffect(() => {
    positionsRef.current = positions;
  }, [positions]);
const [supabaseTradingReady, setSupabaseTradingReady] = useState(false);

// Convert Supabase position rows into the existing UI format.
const mapSupabasePosition = useCallback((row) => {
  const tradeMode = String(row.trade_mode || "VIRTUAL").toUpperCase();

  return {
    id: row.id,
    symbol: row.symbol,
    side: row.side,
    entry: Number(row.entry_price || 0),
    qty: Number(row.qty || 0),
    amount: Number(row.amount || 0),

    stopPct: Number(row.stop_pct || 0),
    targetPct: Number(row.target_pct || 0),
    stopPrice: Number(row.stop_price || 0),
    targetPrice: Number(row.target_price || 0),

    demoBalanceAtOpen: Number(row.demo_balance_at_open || 0),
    demoTierTrade: tradeMode === "VIRTUAL",

    openedAt: row.opened_at || row.created_at || null,
    closedAt: row.closed_at || null,

    tradeCode: row.trade_code || "",
    leverage: row.leverage ?? null,
    tradeMode,

    dailyTradeNumber: Number(row.daily_trade_number || 0),
    durationSeconds: Number(row.duration_seconds || 0),

    aiSignal: row.ai_signal || row.side,
    aiConfidence: row.ai_confidence ?? null,

    strategy: row.strategy || "",
    marketCondition: row.market_condition || "",
    riskLevel: row.risk_level || "",

    exitPrice: Number(row.exit_price || 0),
    pnl: Number(row.pnl || 0),

    exitReason: row.exit_reason || row.close_reason || "",
    tradingFee: Number(row.trading_fee || 0),

    previousBalance: Number(row.previous_balance || 0),
    balanceAfter: Number(row.balance_after || 0),

    status: String(row.status || "").toLowerCase(),
  };
}, []);

const loadSupabaseTradingData = useCallback(async () => {
  if (!supabaseClient || !userId) {
    setSupabaseTradingReady(false);
    return;
  }

  try {
    const [positionsResult, ledgerResult] = await Promise.all([
      supabaseClient
        .from("ai_trading_positions")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false }),

      supabaseClient
        .from("ai_trading_ledger")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false }),
    ]);

    if (positionsResult.error) {
      throw positionsResult.error;
    }

    const dbRows = Array.isArray(positionsResult.data)
      ? positionsResult.data
      : [];

    const mappedPositions = dbRows.map(mapSupabasePosition);

    // Only open positions are restored to the active portfolio.
    const openPositions = mappedPositions.filter(
      (position) => position.status === "open",
    );

    positionsRef.current = openPositions;
    setPositions(openPositions);

    // Restore the daily trade counter from Supabase.
    const todayIso = getLocalDayKey();

    const todayRows = dbRows.filter((row) => {
      if (row.trade_day) {
        return String(row.trade_day).slice(0, 10) === todayIso;
      }

      const created = row.opened_at || row.created_at;

      return created
        ? new Date(created).toDateString() === paperTradeDayKey
        : false;
    });

    const dbDailyCount = Math.max(
      todayRows.length,
      ...todayRows.map((row) =>
        Number(row.daily_trade_number || 0),
      ),
      0,
    );

    const restoredUsage = {
      date: paperTradeDayKey,
      count: dbDailyCount,
    };

    dailyTradeUsageRef.current = restoredUsage;
    setDailyTradeUsage(restoredUsage);
    setDailyTradeCount(dbDailyCount);

    // Rebuild journal events from the existing ledger and positions tables.
    const ledgerRows = ledgerResult.error
      ? []
      : Array.isArray(ledgerResult.data)
        ? ledgerResult.data
        : [];

    if (ledgerResult.error) {
      console.error(
        "AI trading ledger load failed:",
        ledgerResult.error,
      );
    }

    const positionMap = new Map(
      mappedPositions.map((position) => [
        String(position.id),
        position,
      ]),
    );

    const journalMap = new Map();

    const addJournalEvent = (event) => {
      const key = `${String(event.positionId)}:${event.type}`;

      if (!journalMap.has(key)) {
        journalMap.set(key, event);
      }
    };

    ledgerRows.forEach((event) => {
      const eventType = String(event.event_type || "").toUpperCase();

      const isClose =
        eventType.includes("CLOSE") ||
        eventType.includes("EXIT");

      const isOpen =
        eventType.includes("OPEN") ||
        eventType.includes("ENTRY");

      if (!isOpen && !isClose) return;

      const position = positionMap.get(
        String(event.position_id),
      );

      const type = isClose ? "CLOSE" : "OPEN";

      const entryPrice = Number(position?.entry || 0);
      const exitPrice = Number(position?.exitPrice || 0);

      addJournalEvent({
        id: event.id || `${event.position_id}-${type}`,
        positionId: event.position_id,

        type,
        tradeCode: position?.tradeCode || "",

        symbol: position?.symbol || event.symbol || "",
        side: position?.side || event.side || "",

        entryPrice,
        exitPrice,

        price: isClose ? exitPrice : entryPrice,

        qty: Number(position?.qty || 0),
        amount: Number(event.amount ?? position?.amount ?? 0),

        pnl: isClose
          ? Number(event.pnl ?? position?.pnl ?? 0)
          : 0,

        reason: isClose
          ? position?.exitReason || "CLOSE"
          : "OPEN",

        time:
          event.created_at ||
          (isClose ? position?.closedAt : position?.openedAt),

        tradeMode: position?.tradeMode || "",
        leverage: position?.leverage ?? null,
      });
    });

    // Fallback: retain trade history even if an event is missing
    // from the ledger.
    mappedPositions.forEach((position) => {
      addJournalEvent({
        id: `${position.id}-OPEN`,
        positionId: position.id,
        type: "OPEN",
        tradeCode: position.tradeCode,
        symbol: position.symbol,
        side: position.side,
        entryPrice: position.entry,
        exitPrice: 0,
        price: position.entry,
        qty: position.qty,
        amount: position.amount,
        pnl: 0,
        reason: "OPEN",
        time: position.openedAt,
        tradeMode: position.tradeMode,
        leverage: position.leverage,
      });

      if (position.status === "closed") {
        addJournalEvent({
          id: `${position.id}-CLOSE`,
          positionId: position.id,
          type: "CLOSE",
          tradeCode: position.tradeCode,
          symbol: position.symbol,
          side: position.side,
          entryPrice: position.entry,
          exitPrice: position.exitPrice,
          price: position.exitPrice,
          qty: position.qty,
          amount: position.amount,
          pnl: position.pnl,
          reason: position.exitReason || "CLOSE",
          time: position.closedAt,
          tradeMode: position.tradeMode,
          leverage: position.leverage,
        });
      }
    });

    const restoredJournal = Array.from(journalMap.values()).sort(
      (a, b) =>
        new Date(b.time || 0).getTime() -
        new Date(a.time || 0).getTime(),
    );

    setJournal(restoredJournal);

    setSupabaseTradingReady(true);
  } catch (error) {
    console.error("Supabase trading data load failed:", error);
    setNotice(
      error?.message || "Could not load Supabase trading history.",
    );
  }
}, [
  supabaseClient,
  userId,
  mapSupabasePosition,
  paperTradeDayKey,
]);

// Initial load and real-time synchronization.
useEffect(() => {
  if (!supabaseClient || !userId) {
    positionsRef.current = [];
    setPositions([]);
    setJournal([]);
    setSupabaseTradingReady(false);
    return;
  }

  let cancelled = false;

  const refreshTradingData = () => {
    if (!cancelled) {
      loadSupabaseTradingData();
    }
  };

  refreshTradingData();

  let channel = null;

  if (typeof supabaseClient.channel === "function") {
    channel = supabaseClient
      .channel(`ai-trading-sync-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "ai_trading_positions",
          filter: `user_id=eq.${userId}`,
        },
        refreshTradingData,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "ai_trading_ledger",
          filter: `user_id=eq.${userId}`,
        },
        refreshTradingData,
      )
      .subscribe();
  }

  return () => {
    cancelled = true;

    if (channel) {
      supabaseClient.removeChannel(channel);
    }
  };
}, [supabaseClient, userId, loadSupabaseTradingData]);
  useEffect(() => {
    positions.forEach((p) => {
      const id = String(p.id);

      if (volatileAlertFiredRef.current.has(id)) return;

      const demoBalance = Number(p.demoBalanceAtOpen || 0);

      let alertSeconds = 0;

      if (demoBalance >= 20 && demoBalance <= 15000) {
        alertSeconds = 31;
      } else if (demoBalance > 15000 && demoBalance <= 50000) {
        alertSeconds = 61;
      } else if (demoBalance > 50000 && demoBalance <= 99000) {
        alertSeconds = 121;
      }

      if (!alertSeconds || !p.openedAt) return;

      const openedTime = new Date(p.openedAt).getTime();
      if (!Number.isFinite(openedTime)) return;

      const elapsed = Math.floor((clock - openedTime) / 1000);

      if (elapsed < alertSeconds) return;

      volatileAlertFiredRef.current.add(id);

      const isBuy = String(p.side).toUpperCase() === "BUY";

      setVolatileAlerts((previous) => ({
        ...previous,
        [id]: {
          message: isBuy
            ? "Volatile market SELL / SHORT"
            : "Volatile market BUY / LONG",
          color: isBuy ? "#ff5555" : "#35c98b",
        },
      }));

      try {
        const AudioContextClass =
          window.AudioContext || window.webkitAudioContext;

        if (AudioContextClass) {
          const audio = new AudioContextClass();

          [880, 660, 880].forEach((frequency, index) => {
            const oscillator = audio.createOscillator();
            const gain = audio.createGain();

            oscillator.frequency.value = frequency;
            oscillator.type = "sine";

            gain.gain.setValueAtTime(0.001, audio.currentTime);
            gain.gain.exponentialRampToValueAtTime(
              0.15,
              audio.currentTime + 0.03,
            );
            gain.gain.exponentialRampToValueAtTime(
              0.001,
              audio.currentTime + 0.22,
            );

            oscillator.connect(gain);
            gain.connect(audio.destination);

            oscillator.start(audio.currentTime + index * 0.28);
            oscillator.stop(audio.currentTime + index * 0.28 + 0.23);
          });

          setTimeout(() => audio.close(), 1500);
        }
      } catch (error) {
        console.warn("Alert sound unavailable:", error);
      }

      const timer = setTimeout(() => {
        setVolatileAlerts((previous) => {
          const updated = { ...previous };
          delete updated[id];
          return updated;
        });

        volatileAlertTimersRef.current.delete(id);
      }, 8000);

      volatileAlertTimersRef.current.set(id, timer);
    });
  }, [positions, clock]);

  useEffect(() => {
    return () => {
      volatileAlertTimersRef.current.forEach((timer) => {
        clearTimeout(timer);
      });

      volatileAlertTimersRef.current.clear();
    };
  }, []);
  const [equityHistory, setEquityHistory] = useState(() =>
    load("ig-ai-equity-history", []),
  );

  const [side, setSide] = useState("BUY");
  const [amount, setAmount] = useState("250");
  const [leverage, setLeverage] = useState(10);
  const [dailyTradeCount, setDailyTradeCount] = useState(0);
  const [risk, setRisk] = useState("1");
  const [stop, setStop] = useState("1.5");
  const [target, setTarget] = useState("3");
  const [notice, setNotice] = useState("");
  // Supabase SQL-এর Auto Leverage নিয়ম
const isAutoLeverageTrade =
  Number(dailyTradeUsage?.count || 0) < 3;

const autoLeverage =
  cash >= 20 && cash <= 15000
    ? 2
    : cash > 15000 && cash <= 50000
      ? 3
      : cash > 50000 && cash <= 99000
        ? 5
        : null;
  const [botRunning, setBotRunning] = useState(false);
  const botLastSignal = useRef("WAIT");
  const [dailyLossLimit, setDailyLossLimit] = useState(() =>
    load("ig-ai-daily-loss-limit", 100),
  );

  const [feeBps, setFeeBps] = useState(() => load("ig-ai-fee-bps", 10));

  const [spreadBps, setSpreadBps] = useState(() => load("ig-ai-spread-bps", 5));

  const [priceAlertTarget, setPriceAlertTarget] = useState("");
  const [priceAlertDirection, setPriceAlertDirection] = useState("ABOVE");

  const [alertsEnabled, setAlertsEnabled] = useState(() =>
    load("ig-ai-alerts-enabled", true),
  );
  const [alertHistory, setAlertHistory] = useState(() =>
    load("ig-ai-alert-history", []),
  );

  const lastPriceAlertRef = useRef("");
 
  // Save AI alert history
  useEffect(() => {
    localStorage.setItem(
      "ig-ai-alert-history",
      JSON.stringify(alertHistory.slice(0, 100))
    );
  }, [alertHistory]);

  // Save AI equity history
  useEffect(() => {
    localStorage.setItem(
      "ig-ai-equity-history",
      JSON.stringify(equityHistory)
    );
  }, [equityHistory]);

  // Load historical Binance crypto candles
  useEffect(() => {
    const controller = new AbortController();

    const loadCryptoHistory = async () => {
      const cryptoAssets = markets.filter(
  (m) =>
    m.kind === "Crypto" &&
    typeof m.pair === "string" &&
    m.pair.endsWith("USDT")
);

      const results = {};

      for (let i = 0; i < cryptoAssets.length; i += 5) {
        if (controller.signal.aborted) return;

        const batch = cryptoAssets.slice(i, i + 5);

        await Promise.all(
          batch.map(async (market) => {
            try {
              const response = await fetch(
                `https://api.binance.com/api/v3/klines?symbol=${market.pair}&interval=${timeframe}&limit=500`,
                { signal: controller.signal }
              );

              if (!response.ok) return;

              const rows = await response.json();

              if (!Array.isArray(rows)) return;

              results[market.symbol] = rows.map((k) => ({
                time: Number(k[0]),
                open: Number(k[1]),
                high: Number(k[2]),
                low: Number(k[3]),
                close: Number(k[4]),
                volume: Number(k[5]),
                up: Number(k[4]) >= Number(k[1]),
              }));
            } catch (error) {
              if (error.name !== "AbortError") {
                console.warn(
                  `Crypto history unavailable: ${market.symbol}`,
                  error
                );
              }
            }
          })
        );
      }

      if (!controller.signal.aborted) {
        setHistoricalCryptoCandles((prev) => ({
          ...prev,
          ...results,
        }));
      }
    };

    loadCryptoHistory();

    return () => controller.abort();
  }, [cryptoMarketKey, timeframe]);

  // Update crypto live prices without overlapping requests
  useEffect(() => {
    let cancelled = false;
    let running = false;
    let timer;

    const controller = new AbortController();

    const updateCryptoPrices = async () => {
      if (running || cancelled) return;

      running = true;

      try {
        const cryptoAssets = markets.filter(
  (m) =>
    m.kind === "Crypto" &&
    typeof m.pair === "string" &&
    m.pair.endsWith("USDT")
);

        const results = {};

        for (let i = 0; i < cryptoAssets.length; i += 5) {
          if (cancelled) break;

          const batch = cryptoAssets.slice(i, i + 5);

          await Promise.all(
            batch.map(async (market) => {
              try {
                const response = await fetch(
  `https://data-api.binance.vision/api/v3/ticker/price?symbol=${market.pair}`,
  { signal: controller.signal }
);

                if (!response.ok) return;

                const data = await response.json();
                const value = Number(data.price);

                if (Number.isFinite(value) && value > 0) {
                  results[market.symbol] = value;
                }
              } catch (error) {
                if (error.name !== "AbortError") {
                  console.warn(
                    `Live price unavailable: ${market.symbol}`,
                    error
                  );
                }
              }
            })
          );
        }

        if (!cancelled && Object.keys(results).length > 0) {
          setCryptoLivePrices((prev) => ({
            ...prev,
            ...results,
          }));
        }
      } finally {
        running = false;
      }
    };

    updateCryptoPrices();

    timer = setInterval(updateCryptoPrices, 15000);

    return () => {
      cancelled = true;
      clearInterval(timer);
      controller.abort();
    };
  }, [cryptoMarketKey]);

  const sym = asset?.symbol || "BTC";

const price = getPaperPrice(
  combinedLivePrices,
  sym,
  asset?.price ?? 0
);

  const change = Number(
    livePrices[sym]?.change ?? asset?.change ?? 0
  );

  const raw = candles?.length
    ? candles
    : getMarketCandles(liveCandles, sym);

  // Normalize chart candles
  const data = useMemo(() => {
    const normalized = (raw || [])
      .map((c, i) => {
        if (Array.isArray(c)) {
          return {
            time: c[0] ?? i,
            open: Number(c[1]),
            high: Number(c[2]),
            low: Number(c[3]),
            close: Number(c[4]),
            volume: Number(c[5] || 0),
          };
        }

        return {
          time: c.time ?? i,
          open: Number(c.open),
          high: Number(c.high),
          low: Number(c.low),
          close: Number(c.close),
          volume:
  c.volume == null && c.v == null
    ? null
    : Number(c.volume ?? c.v),
        };
      })
      .filter(
        (c) =>
          [c.open, c.high, c.low, c.close].every(Number.isFinite) &&
          c.high >= c.low &&
          c.low > 0
      );

    return normalized.length >= 3
      ? normalized.slice(-100)
      : fallback(price, sym);
  }, [raw, price, sym]);

  
  // Technical indicators
  const closes = data.map((c) => c.close);

  // Bollinger Bands - 20 period, 2 standard deviations
  const bb = closes.map((_, i) => {
    if (i < 19) return null;

    const window = closes.slice(i - 19, i + 1);

    const mid =
      window.reduce((sum, value) => sum + value, 0) / 20;

    const variance =
      window.reduce(
        (sum, value) => sum + Math.pow(value - mid, 2),
        0,
      ) / 20;

    const standardDeviation = Math.sqrt(variance);

    return {
      upper: mid + 2 * standardDeviation,
      mid,
      lower: mid - 2 * standardDeviation,
    };
  });

  const e20 = EMA(closes, 20);
  const e50 = EMA(closes, 50);
  const rsi = RSI(closes);
  const macd = MACD(closes);

  const last = (arr) =>
    [...arr].reverse().find((v) => v != null);

  const r = last(rsi);
  const m = last(macd.line);
  const ms = last(macd.signal);
  const a20 = last(e20);
  const a50 = last(e50);

  const votes = [
    a20 != null && a50 != null
      ? a20 > a50 ? 1 : -1
      : 0,

    r != null
      ? r < 35 ? 1 : r > 65 ? -1 : 0
      : 0,

    m != null && ms != null
      ? m > ms ? 1 : -1
      : 0,

    a20 != null
      ? closes.at(-1) > a20 ? 1 : -1
      : 0,
  ];

  const valid = votes.filter(Boolean);
  const score = valid.reduce((x, y) => x + y, 0);

  const hasLiveSignalData =
    Array.isArray(raw) &&
    raw.length >= 50 &&
    data.length >= 50;

  const signal = !hasLiveSignalData
    ? "WAIT"
    : score >= 3
      ? "BUY"
      : score <= -3
        ? "SELL"
        : "WAIT";

  const agreement =
    valid.length && score !== 0
      ? Math.round(
          (valid.filter(
            (v) => v === Math.sign(score)
          ).length / valid.length) * 100
        )
      : 0;

  // AI Market Scanner
  const scanner = useMemo(() => {
    return aiMarkets.map((mkt) => {
      const liveMarketCandles = getMarketCandles(
  liveCandles,
  [mkt.symbol, mkt.pair]
);

const liveCandleCount = getCandleCloses(liveMarketCandles).length;

const historyCandles =
  mkt.kind === "Crypto"
    ? historicalCryptoCandles[mkt.symbol] || []
    : [];

const historyCandleCount = getCandleCloses(historyCandles).length;

const usingHistoricalCandles =
  liveCandleCount < 50 && historyCandleCount >= 50;

const marketCandles =
  liveCandleCount >= 50
    ? liveMarketCandles
    : usingHistoricalCandles
      ? historyCandles
      : liveMarketCandles;

const c = getCandleCloses(marketCandles);

const marketPrice =
  mkt.kind === "Crypto" && mkt.symbol !== "BTC"
    ? Number(
        cryptoLivePrices[mkt.symbol] ??
        getMarketPrice(livePrices, mkt)
      )
    : getMarketPrice(livePrices, mkt);

const lastCandle = marketCandles.at(-1);

const lastCandleTime = Array.isArray(lastCandle)
  ? lastCandle[0]
  : (
      lastCandle?.time ??
      lastCandle?.timestamp ??
      lastCandle?.t
    );

const lastCandleTimestamp = marketCandles.length
  ? getCandleTimestamp(lastCandleTime)
  : 0;

const timeframeMs = {
  "1m": 60_000,
  "5m": 300_000,
  "15m": 900_000,
  "30m": 1_800_000,
  "1h": 3_600_000,
  "4h": 14_400_000,
  "1D": 86_400_000,
}[timeframe] || 60_000;

const stale =
  !usingHistoricalCandles &&
  lastCandleTimestamp > 0 &&
  Date.now() - lastCandleTimestamp > timeframeMs * 3;

      const baseResult = {
        ...mkt,
        price: marketPrice,
        dataQuality: c.length,
        agreement: 0,
      };

      // Check live price
      if (
        !Number.isFinite(marketPrice) ||
        marketPrice <= 0
      ) {
        return {
          ...baseResult,
          signal: "WAIT",
          trend: "Price unavailable",
          dataStatus: "PRICE UNAVAILABLE",
          reason: "Live market price is unavailable",
        };
      }

      // Check candle quantity
      if (c.length < 50) {
        return {
          ...baseResult,
          signal: "WAIT",
          trend: "Insufficient data",
          dataStatus: "NEED MORE CANDLES",
          reason: "At least 50 valid candles are required",
        };
      }

      // Check stale market data
      if (stale) {
        return {
          ...baseResult,
          signal: "WAIT",
          trend: "Stale feed",
          dataStatus: "STALE DATA",
          reason: "Latest candle is older than expected",
        };
      }

      // Calculate indicators for THIS market
      const fast = EMA(c, 20);
      const slow = EMA(c, 50);
      const rsiValues = RSI(c);
      const macdValues = MACD(c);

      const f = fast.at(-1);
      const s = slow.at(-1);
      const rr = rsiValues.at(-1);
      const mm = macdValues.line.at(-1);
      const ms = macdValues.signal.at(-1);
      const current = c.at(-1);

      if (
        [f, s, rr, mm, ms, current].some(
          (value) => !Number.isFinite(value)
        )
      ) {
        return {
          ...baseResult,
          signal: "WAIT",
          trend: "Insufficient data",
          dataStatus: "INDICATOR DATA MISSING",
          reason: "Indicators could not be calculated",
        };
      }

      // Market-specific signal votes
      const votes = [
        f > s ? 1 : -1,
        rr < 35 ? 1 : rr > 65 ? -1 : 0,
        mm > ms ? 1 : -1,
        current > f ? 1 : -1,
      ];

      const validVotes = votes.filter(Boolean);

      const score = validVotes.reduce(
        (a, b) => a + b,
        0
      );

      // Agreement belongs to this market's data
      const agreement =
        validVotes.length > 0 && score !== 0
          ? Math.round(
              (
                validVotes.filter(
                  (v) => v === Math.sign(score)
                ).length / validVotes.length
              ) * 100
            )
          : 0;

      const signal =
  validVotes.length >= 3 && agreement >= 60
    ? score > 0
      ? "BUY"
      : "SELL"
    : "WAIT";

      const reasons = [];

      reasons.push(
        f > s
          ? "EMA20 above EMA50"
          : "EMA20 below EMA50"
      );

      reasons.push(
        rr < 35
          ? "RSI is in a lower zone"
          : rr > 65
            ? "RSI is in an upper zone"
            : "RSI is neutral"
      );

      reasons.push(
        mm > ms
          ? "MACD above signal"
          : "MACD below signal"
      );

     
  return {
    ...mkt,
    signal,
    trend: f > s ? "Bullish" : "Bearish",
    dataStatus: usingHistoricalCandles
  ? "LIVE PRICE · HISTORICAL CANDLES"
  : "CONNECTED",
    dataQuality: c.length,
    agreement,
    rsi: rr,
    ema20: f,
    ema50: s,
    reason: reasons.join(" · "),
  };
  });

  }, [
    aiMarkets,
    liveCandles,
    historicalCryptoCandles,
    cryptoLivePrices,
    livePrices,
  ]);

const volatileMarketWarning = positions.some((p) => {
  if (!p.demoTierTrade) return false;

  const openedAt = new Date(p.openedAt).getTime();
  const elapsed = Number.isFinite(openedAt)
    ? Math.max(0, Math.floor((clock - openedAt) / 1000))
    : 0;

  const demoBalance = Number(p.demoBalanceAtOpen || 0);

  if (demoBalance >= 20 && demoBalance <= 15000) {
    return elapsed >= 31;
  }

  if (demoBalance > 15000 && demoBalance <= 50000) {
    return elapsed >= 61;
  }

  if (demoBalance > 50000 && demoBalance <= 99000) {
    return elapsed >= 122;
  }

  return false;
});

// Keep only one unrealized P/L and equity calculation.
const unrealized = positions.reduce((sum, p) => {
  if (p.tradeMode === "LIVE") {
    const entry = Number(p.entry || 0);
    const amount = Number(p.amount || 0);
    const leverageValue = Number(p.leverage || 1);
    const markPrice = getPaperLivePrice(combinedLivePrices, p.symbol);

    if (
      !Number.isFinite(entry) ||
      !Number.isFinite(amount) ||
      !Number.isFinite(leverageValue) ||
      !(entry > 0) ||
      !(amount >= 0) ||
      !(markPrice > 0)
    ) {
      return sum;
    }

    const rawPnl =
      p.side === "BUY"
        ? amount * leverageValue * ((markPrice - entry) / entry)
        : amount * leverageValue * ((entry - markPrice) / entry);

    // A position cannot lose more than its allocated amount.
    return sum + Math.max(-amount, rawPnl);
  }

  return sum + getConfiguredPaperPnl(p, clock).pnl;
}, 0);

const equity =
  Number(cash || 0) +
  positions.reduce(
    (sum, p) => sum + Number(p.amount || 0),
    0,
  ) +
  unrealized;

const equityRef = useRef(equity);

useEffect(() => {
  equityRef.current = equity;
}, [equity]);

useEffect(() => {
  const timer = setInterval(() => {
    setEquityHistory((previous) => [
      ...previous.slice(-59),
      {
        time: Date.now(),
        value: equityRef.current,
      },
    ]);
  }, 8000);

  return () => clearInterval(timer);
}, []);

const closed = journal
  .filter((x) => x.type === "CLOSE")
  .reduce((sum, x) => sum + Number(x.pnl || 0), 0);

const closedTrades = journal.filter((x) => x.type === "CLOSE");
const winningTrades = closedTrades.filter((x) => Number(x.pnl) > 0);
const losingTrades = closedTrades.filter((x) => Number(x.pnl) < 0);

const winRate = closedTrades.length
  ? (winningTrades.length / closedTrades.length) * 100
  : 0;

const averageWin = winningTrades.length
  ? winningTrades.reduce((sum, x) => sum + Number(x.pnl), 0) /
    winningTrades.length
  : 0;

const averageLoss = losingTrades.length
  ? losingTrades.reduce((sum, x) => sum + Number(x.pnl), 0) /
    losingTrades.length
  : 0;

const todayKey = new Date().toDateString();

const dailyNetPnl = closedTrades
  .filter((x) => new Date(x.time).toDateString() === todayKey)
  .reduce((sum, x) => sum + Number(x.pnl || 0), 0);

const peakEquity = Math.max(
  equity,
  ...equityHistory.map((x) => Number(x.value) || 0),
);

const drawdown =
  peakEquity > 0
    ? Math.max(0, ((peakEquity - equity) / peakEquity) * 100)
    : 0;

const recentHighs = data.slice(-20).map((x) => Number(x.high) || 0);
const recentLows = data.slice(-20).map((x) => Number(x.low) || 0);

const resistance = recentHighs.length ? Math.max(...recentHighs) : 0;
const support = recentLows.length ? Math.min(...recentLows) : 0;

const lastCandle = raw.length ? raw[raw.length - 1] : null;

const rawCandleTime =
  lastCandle?.time ??
  lastCandle?.timestamp ??
  lastCandle?.t ??
  null;

const parsedCandleTime =
  typeof rawCandleTime === "number"
    ? rawCandleTime < 1000000000000
      ? rawCandleTime * 1000
      : rawCandleTime
    : rawCandleTime
      ? Date.parse(rawCandleTime)
      : NaN;

const lastCandleTimestamp = Number.isFinite(parsedCandleTime)
  ? parsedCandleTime
  : 0;

const feedAgeSeconds =
  lastCandleTimestamp > 0
    ? Math.max(
        0,
        Math.floor((Date.now() - lastCandleTimestamp) / 1000),
      )
    : null;

const marketDataQuality = !price
  ? "Price unavailable"
  : !raw.length
    ? "Fallback candles · AI analysis"
    : feedAgeSeconds === null
      ? "Candle timestamp unavailable"
      : feedAgeSeconds > 300
        ? "Stale AI data"
        : "Recent";

const estimatedRoundTripCost = positions.reduce((sum, p) => {
  const estimatedCostRate =
    (Number(feeBps || 0) * 2 + Number(spreadBps || 0)) / 10000;

  const positionAmount = Number(p.amount || 0);

  if (!Number.isFinite(estimatedCostRate) || !Number.isFinite(positionAmount)) {
    return sum;
  }

  return sum + positionAmount * estimatedCostRate;
}, 0);

const dailyRiskWarning =
  dailyNetPnl <= -Math.abs(Number(dailyLossLimit))
    ? "Daily loss limit reached"
    : dailyNetPnl < 0
      ? "Daily P/L is negative"
      : "Daily loss limit not reached";

const signalReasons = [
  {
    name: "EMA 20 / EMA 50",
    result:
      a20 != null && a50 != null
        ? a20 > a50
          ? "Bullish"
          : "Bearish"
        : "Unavailable",
  },
  {
    name: "RSI",
    result:
      r == null
        ? "Unavailable"
        : r < 35
          ? "Bullish momentum zone"
          : r > 65
            ? "Bearish momentum zone"
            : "Neutral",
  },
  {
    name: "MACD",
    result:
      m == null || ms == null
        ? "Unavailable"
        : m > ms
          ? "Positive momentum"
          : "Negative momentum",
  },
  {
    name: "Price vs EMA 20",
    result:
      a20 == null
        ? "Unavailable"
        : closes.at(-1) > a20
          ? "Above EMA 20"
          : "Below EMA 20",
  },
];

const priceAlertTriggered =
  alertsEnabled &&
  Number(priceAlertTarget) > 0 &&
  price > 0 &&
  (priceAlertDirection === "ABOVE"
    ? price >= Number(priceAlertTarget)
    : price <= Number(priceAlertTarget));

useEffect(() => {
  if (!priceAlertTriggered) {
    lastPriceAlertRef.current = "";
    return;
  }

  const alertKey = `${sym}-${priceAlertDirection}-${priceAlertTarget}`;

  if (lastPriceAlertRef.current === alertKey) return;

  lastPriceAlertRef.current = alertKey;

  setAlertHistory((previous) =>
    [
      {
        id: `${Date.now()}-${alertKey}`,
        type: "PRICE",
        symbol: sym,
        message: `${sym} reached ${fmt(price, 6)}`,
        price: Number(price),
        time: new Date().toISOString(),
        status: "TRIGGERED",
      },
      ...previous,
    ].slice(0, 100),
  );
}, [
  priceAlertTriggered,
  sym,
  priceAlertDirection,
  priceAlertTarget,
  price,
]);

const activePositionAlerts = positions.map((p) => {
  const currentPrice = getPaperPrice(
  combinedLivePrices,
  p.symbol,
  p.symbol === sym ? price : p.entry,
);

  const stopPriceValue = Number(p.stopPrice || 0);
  const targetPriceValue = Number(p.targetPrice || 0);

  const slTriggered =
    currentPrice > 0 &&
    stopPriceValue > 0 &&
    (p.side === "BUY"
      ? currentPrice <= stopPriceValue
      : currentPrice >= stopPriceValue);

  const tpTriggered =
    currentPrice > 0 &&
    targetPriceValue > 0 &&
    (p.side === "BUY"
      ? currentPrice >= targetPriceValue
      : currentPrice <= targetPriceValue);

  return {
    ...p,
    currentPrice,
    status: !alertsEnabled
      ? "Alerts disabled"
      : slTriggered
        ? "Stop Loss condition"
        : tpTriggered
          ? "Take Profit condition"
          : "Monitoring",
  };
});
const open = async (botOrder = null) => {
  const usedToday =
    dailyTradeUsageRef.current.date === paperTradeDayKey
      ? Number(dailyTradeUsageRef.current.count || 0)
      : 0;

  const isDemoTierTrade = usedToday < 3;
  const isFirstThreeTrades = isDemoTierTrade;

  const isLiveTrade = usedToday >= 3;

  const entryScannerRow = scanner.find((row) =>
    getPaperSymbolAliases(sym).has(
      normalizeSymbol(row.symbol || row.pair || row.ticker),
    ),
  );

  const aiSignalAtEntry = String(
    entryScannerRow?.signal || "WAIT",
  ).toUpperCase();

  const orderSide = isLiveTrade
    ? aiSignalAtEntry === "WAIT"
      ? side
      : aiSignalAtEntry
    : botOrder?.side || side;

  const amt = Number(botOrder?.amount ?? amount);
  const stopDistance = Number(stop);
  const targetDistance = stopDistance * 2;

  const liveEntryPrice = getPaperLivePrice(
    combinedLivePrices,
    sym,
  );
  if (!supabaseClient || !userId) {
    setNotice("Please sign in before opening a position.");
    return false;
  }
if (!supabaseTradingReady) {
  setNotice("Syncing Supabase trading history. Please wait.");
  return false;
}
  if (!Number.isFinite(amt) || amt <= 0 || amt > Number(cash)) {
    setNotice("Order value must be within available balance.");
    return false;
  }
  if (
    !validRiskInputs ||
    !Number.isFinite(stopDistance) ||
    stopDistance <= 0 ||
    stopDistance >= 100 ||
    !Number.isFinite(targetDistance) ||
    targetDistance <= 0 ||
    targetDistance >= 100
  ) {
    setNotice("Check your Risk Center, Stop Loss and Take Profit settings.");
    return false;
  }

  if (!(liveEntryPrice > 0)) {
    setNotice("Live market feed unavailable. Position was not opened.");
    return false;
  }

  if (orderSide !== "BUY" && orderSide !== "SELL") {
    setNotice("Invalid order side. Please select BUY or SELL.");
    return false;
  }

  const stopPrice =
    orderSide === "BUY"
      ? liveEntryPrice * (1 - stopDistance / 100)
      : liveEntryPrice * (1 + stopDistance / 100);

  const targetPrice =
    orderSide === "BUY"
      ? liveEntryPrice * (1 + targetDistance / 100)
      : liveEntryPrice * (1 - targetDistance / 100);

  const requestId = crypto.randomUUID();
  const now = new Date().toISOString();

  // Calculate this BEFORE adding the new position.
  const demoBalanceAtOpen =
    Number(cash || 0) +
    positionsRef.current.reduce(
      (total, item) => total + Number(item.amount || 0),
      0,
    );

  const warningAtSeconds = isFirstThreeTrades
    ? getWarningSecondsForAmount(amt)
    : null;

  const nextUsage = {
    date: paperTradeDayKey,
    count: usedToday + 1,
  };

  setNotice("Opening position securely...");

  console.log("AI OPEN METADATA CHECK:", {
    agreement,
    researchRegime,
    riskAssessment,
   p_ai_confidence: Number(entryScannerRow?.agreement ?? agreement ?? 0),
    p_strategy: "EMA 20/50 + RSI 14 + MACD + Price/EMA20",
    p_market_condition: `${researchRegime.trendState} · ${researchRegime.volatilityState} · ${researchRegime.momentumState}`,
    p_risk_level:
      riskAssessment === "Elevated risk conditions"
        ? "High"
        : riskAssessment === "Moderate risk conditions"
          ? "Moderate"
          : "Low",
  });

  try {
    const { data, error } = await supabaseClient.rpc(
      "ai_open_funding_trade",
      {
        p_request_id: requestId,
        p_symbol: sym,
        p_side: orderSide,
        p_entry_price: liveEntryPrice,
        p_qty: amt / liveEntryPrice,
        p_amount: amt,
        p_demo_balance_at_open: demoBalanceAtOpen,
        p_stop_pct: stopDistance,
        p_target_pct: targetDistance,
        p_stop_price: stopPrice,
        p_target_price: targetPrice,
        p_leverage: Number(leverage) || 10,
      p_ai_confidence: Number(
  entryScannerRow?.agreement ?? agreement ?? 0,
),
        p_strategy: "EMA 20/50 + RSI 14 + MACD + Price/EMA20",
        p_market_condition: `${researchRegime.trendState} · ${researchRegime.volatilityState} · ${researchRegime.momentumState}`,
        p_risk_level:
          riskAssessment === "Elevated risk conditions"
            ? "High"
            : riskAssessment === "Moderate risk conditions"
              ? "Moderate"
              : "Low",
      },
    );

    if (error) throw error;

    const saved = data?.position;

    console.log("OPEN RPC FULL RESPONSE:", JSON.stringify(data, null, 2));
    console.log("OPENED POSITION DATA:", saved);
    console.log("UPDATED FUNDING BALANCE:", data?.balance);

    if (!saved?.id) {
      throw new Error("Supabase did not return the opened position.");
    }
    // Save the actual AI scanner signal with the position.
const { error: signalUpdateError } = await supabaseClient
  .from("ai_trading_positions")
  .update({
    ai_signal: aiSignalAtEntry,
  })
  .eq("id", saved.id)
  .eq("user_id", userId);

if (signalUpdateError) {
  console.error(
    "AI entry signal save failed:",
    signalUpdateError,
  );
}
    const savedPosition = {
      id: saved.id,
      symbol: saved.symbol,
      side: saved.side,
      entry: Number(saved.entry_price),
      qty: Number(saved.qty),
      amount: Number(saved.amount),
      stopPct: Number(saved.stop_pct || 0),
      targetPct: Number(saved.target_pct || 0),
      stopPrice: Number(saved.stop_price || 0),
      targetPrice: Number(saved.target_price || 0),
      demoBalanceAtOpen: Number(saved.demo_balance_at_open || 0),
      demoTierTrade: isDemoTierTrade,
      openedAt: saved.opened_at || saved.created_at || now,
      tradeCode: saved.trade_code || "",
      leverage: saved.leverage ?? null,
      tradeMode:
  saved.trade_mode ||
  (isDemoTierTrade ? "VIRTUAL" : "LIVE"),

dailyTradeNumber: Number(
  saved.daily_trade_number || usedToday + 1,
),
      durationSeconds: saved.duration_seconds ?? 0,
      aiSignal: aiSignalAtEntry,
      aiConfidence: saved.ai_confidence ?? null,
      strategy: saved.strategy || "",
      marketCondition: saved.market_condition || "",
      riskLevel: saved.risk_level || "",
      tierWarningEligible: isFirstThreeTrades,
      tierWarningAtSeconds: warningAtSeconds,
    };

    if (
      !Number.isFinite(savedPosition.entry) ||
      !Number.isFinite(savedPosition.amount) ||
      savedPosition.entry <= 0 ||
      savedPosition.amount <= 0
    ) {
      throw new Error("Supabase returned invalid position values.");
    }

    // Update local UI only AFTER Supabase confirms the trade.
    const nextPositions = [
      savedPosition,
      ...positionsRef.current.filter(
        (item) => item.id !== savedPosition.id,
      ),
    ];

    positionsRef.current = nextPositions;
    setPositions(nextPositions);

    dailyTradeUsageRef.current = nextUsage;
    setDailyTradeUsage(nextUsage);

    setDailyTradeCount((previous) =>
      Math.max(
        Number(previous || 0) + 1,
        Number(saved.daily_trade_number || 0),
      ),
    );

    setActiveTradePopupId(savedPosition.id);

    if (!botOrder) {
      setSelectedOpenTrade(savedPosition);
      setMobileMenuOpen(false);
    }

    // Do not guess the RPC balance response structure here.
    // The server remains the source of truth for the Funding balance.

    setJournal((previous) => [
      {
        id: savedPosition.id,
        type: "OPEN",
        tradeCode: savedPosition.tradeCode,
         tradeMode: savedPosition.tradeMode,
        symbol: savedPosition.symbol,
        side: savedPosition.side,
        price: savedPosition.entry,
        amount: savedPosition.amount,
        stopPrice: savedPosition.stopPrice,
        targetPrice: savedPosition.targetPrice,
        pnl: 0,
        time: savedPosition.openedAt,
      },
      ...previous,
    ]);

    setNotice(
      botOrder
        ? `AI Bot opened ${orderSide} position on ${sym}.`
        : `AI position opened. SL: ${fmt(stopPrice, 6)} | TP: ${fmt(targetPrice, 6)}`,
    );

    return true;
  } catch (error) {
    console.error("AI Open Error:", error);
    setNotice(error?.message || "Unable to open position.");
    return false;
  }
};

const close = useCallback(
  async (id, forcedExitPrice, reason = "MANUAL") => {
    const p = positionsRef.current.find((x) => x.id === id);

    if (!p || closingIdsRef.current.has(id)) return false;

    if (!supabaseClient || !userId) {
      setNotice("Please sign in before closing this position.");
      return false;
    }

   const liveExitPrice = getPaperLivePrice(combinedLivePrices, p.symbol);
    const exitPrice = Number(forcedExitPrice ?? liveExitPrice);

    if (!Number.isFinite(exitPrice) || exitPrice <= 0) {
      setNotice("Live exit price unavailable. Position remains open.");
      return false;
    }

    closingIdsRef.current.add(id);
    setNotice("Closing position securely...");
      try {
        const { data, error } = await supabaseClient.rpc(
          "ai_close_funding_trade",
          {
            p_trade_id: id,
            p_exit_price: exitPrice,
            p_reason: reason,
          },
        );

        if (error) throw error;

        const { data: saved, error: fetchError } = await supabaseClient
          .from("ai_trading_positions")
          .select("*")
          .eq("id", id)
          .eq("user_id", userId)
          .single();

        if (fetchError) throw fetchError;

        if (!saved?.id || saved.status !== "closed") {
          throw new Error("Trade was not confirmed as closed in Supabase.");
        }

        const { data: profile, error: profileError } = await supabaseClient
          .from("profiles")
          .select("virtual_balance")
          .eq("id", userId)
          .single();

        if (profileError) throw profileError;

        const pnl = Number(saved.pnl || 0);
const finalExitPrice = Number(saved.exit_price || exitPrice);
const nextPositions = positionsRef.current.filter((x) => x.id !== id);

positionsRef.current = nextPositions;

const newBalance = Number(profile.virtual_balance);
setPositions(nextPositions);

const tradingFee = Number(saved.trading_fee || 0);
const tradeAmount = Number(saved.amount || 0);
const realizedPnl = Number(saved.pnl || 0);

setClosedTradeReport({
  ...saved,
  exit_price: Number(saved.exit_price || finalExitPrice),
  entry_price: Number(saved.entry_price || 0),
  amount: tradeAmount,
  qty: Number(saved.qty || 0),
  pnl: realizedPnl,
  trading_fee: tradingFee,
  previous_balance: Number(saved.previous_balance || 0),
  balance_after: Number(saved.balance_after ?? newBalance),
  current_balance: newBalance,
  investment_returned: tradeAmount,
  ai_confidence: saved.ai_confidence ?? null,
  strategy: saved.strategy || "N/A",
  exit_reason:
    saved.exit_reason || saved.close_reason || reason,
});
onFundingBalanceChange(newBalance);
        setJournal((v) => [
          {
            id: saved.id,
            type: "CLOSE",
            tradeCode: saved.trade_code || "",
            reason: saved.exit_reason || saved.close_reason || reason,
            exitReason: saved.exit_reason || saved.close_reason || reason,
            symbol: saved.symbol,
            side: saved.side,
            entryPrice: Number(saved.entry_price || 0),
            exitPrice: Number(saved.exit_price || 0),
            price: Number(saved.exit_price || 0),
            openedAt: saved.opened_at,
            closedAt: saved.closed_at,
            qty: Number(saved.qty || 0),
            amount: Number(saved.amount || 0),
            pnl: Number(saved.pnl || 0),
            tradingFee: Number(saved.trading_fee || 0),
            previousBalance: Number(saved.previous_balance || 0),
            balanceAfter: Number(saved.balance_after ?? newBalance),
          aiSignal: saved.ai_signal ?? "",
            aiConfidence: saved.ai_confidence ?? null,
            strategy: saved.strategy || "",
            marketCondition: saved.market_condition || "",
            riskLevel: saved.risk_level || "",
            time: saved.closed_at || new Date().toISOString(),
          },
          ...v.filter((item) => item.id !== saved.id),
        ]);
        setNotice(
          `${saved.symbol} closed. P/L: ${pnl < 0 ? "-" : "+"}$${fmt(Math.abs(pnl))}`,
        );

        setSelectedOpenTrade(null);
        setShowCloseConfirm(false);
        return true;
      } catch (error) {
        console.error("AI position close error:", error);
        setNotice(error.message || "Could not close position.");
        return false;
      } finally {
        closingIdsRef.current.delete(id);
      }
    },
    [
  combinedLivePrices,
  supabaseClient,
  userId,
  onFundingBalanceChange,
],
  );
const closeAllOpenTrades = useCallback(async () => {
  if (closingAllRef.current) return;

  if (!supabaseClient || !userId) {
    setNotice("Please sign in before closing trades.");
    return;
  }

  const openTrades = positionsRef.current.filter(
    (p) => p.status !== "closed"
  );

  if (!openTrades.length) {
    setNotice("No open trades to close.");
    return;
  }

  const confirmed = window.confirm(
    `Are you sure you want to close all ${openTrades.length} open trades?`
  );

  if (!confirmed) return;

  closingAllRef.current = true;
  setClosingAll(true);

  let successCount = 0;
  let failedCount = 0;

  try {
    for (const trade of openTrades) {
      if (!positionsRef.current.some((p) => p.id === trade.id)) {
        continue;
      }

      if (closingIdsRef.current.has(trade.id)) {
        failedCount++;
        continue;
      }

      try {
        const result = await close(
          trade.id,
          undefined,
          "MANUAL"
        );

        if (result) {
          successCount++;
        } else {
          failedCount++;
        }
      } catch (error) {
        console.error("Close All trade error:", trade.id, error);
        failedCount++;
      }
    }

    setNotice(
      `CLOSE ALL FINISHED: ${successCount} closed, ${failedCount} failed.`
    );
  } finally {
    closingAllRef.current = false;
    setClosingAll(false);
  }
}, [close, supabaseClient, userId]);
  /* PAPER TRADE HISTORY & REPORT */

  const closedHistory = journal.filter((item) => item.type === "CLOSE");

  const historyWins = closedHistory.filter((item) => Number(item.pnl) > 0);

  const historyLosses = closedHistory.filter((item) => Number(item.pnl) < 0);

  const historyNetPnl = closedHistory.reduce(
    (total, item) => total + Number(item.pnl || 0),
    0,
  );

  const historyWinRate = closedHistory.length
    ? (historyWins.length / closedHistory.length) * 100
    : 0;

  const filteredJournal = journal.filter((item) => {
    const matchesType = journalFilter === "ALL" || item.type === journalFilter;

    const search = journalSearch.trim().toUpperCase();

    const matchesSearch =
      !search ||
      String(item.symbol || "")
        .toUpperCase()
        .includes(search) ||
      String(item.side || "")
        .toUpperCase()
        .includes(search) ||
      String(item.reason || "")
        .toUpperCase()
        .includes(search);

    return matchesType && matchesSearch;
  });

  const exportPaperHistory = () => {
    if (!journal.length) {
      setNotice("No AI trading history to export.");
      return;
    }

    const headers = [
  "Event",
  "Trade ID",
  "Market",
  "Side",
  "Entry Price",
  "Exit Price",
  "Quantity",
  "Amount",
  "P/L",
  "Reason",
  "Time",
];
const rows = journal.map((item) => [
  item.type || "",
  item.tradeCode || "",
  item.symbol || "",
  item.side || "",
  item.entryPrice ?? item.price ?? "",
  item.type === "CLOSE" ? (item.price ?? "") : "",
  item.qty ?? "",
  item.amount ?? "",
  item.type === "CLOSE" ? (item.pnl ?? 0) : "",
  item.reason || "",
  item.time || "",
]);
    const escapeCSV = (value) => `"${String(value ?? "").replace(/"/g, '""')}"`;

    const csv = [headers, ...rows]
      .map((row) => row.map(escapeCSV).join(","))
      .join("\n");

    const blob = new Blob(["\uFEFF" + csv], {
      type: "text/csv;charset=utf-8;",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `IGTRADE-AI Trade-History-${new Date().toISOString().slice(0, 10)}.csv`;

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    URL.revokeObjectURL(url);
  };
  const exportPaperHistoryPDF = async () => {
  const doc = new jsPDF("landscape", "mm", "a4");

  // IGtrade Brand Logo
  const logoResponse = await fetch("/ig-logo.png");

  if (!logoResponse.ok) {
    throw new Error("IGtrade logo could not be loaded.");
  }

  const logoBlob = await logoResponse.blob();

  const logoData = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(logoBlob);
  });

  const pdfFonts = [
  {
    file: "NotoSans-Regular.ttf",
    family: "NotoSans",
  },
  {
    file: "NotoSansBengali-Regular.ttf",
    family: "NotoBengali",
  },
  {
    file: "NotoSansArabic-Regular.ttf",
    family: "NotoArabic",
  },
  {
    file: "NotoSansDevanagari-Regular.ttf",
    family: "NotoHindi",
  },
  {
    file: "NotoSansSC[wght].ttf",
    family: "NotoChinese",
  },
];

for (const font of pdfFonts) {
  const response = await fetch(`/fonts/${font.file}`);

  if (!response.ok) {
    throw new Error(`Font file missing: ${font.file}`);
  }

  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";

  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }

  const base64 = btoa(binary);

  doc.addFileToVFS(`${font.family}.ttf`, base64);
  doc.addFont(`${font.family}.ttf`, font.family, "normal");
}
const pdfLanguage = "en";
const pdfLocale = "en-US";
const pdfFont = "NotoSans";
const pdfText = {
  en: {
    title: "AI TRADING HISTORY",
    generated: "Generated",
    userId: "User ID",
    email: "Email",
    country: "Country",
    total: "TOTAL TRADES",
    closed: "CLOSED TRADES",
    wins: "WINNING TRADES",
    losses: "LOSING TRADES",
    winRate: "WIN RATE",
    netPnl: "NET P/L",
    event: "Event",
    tradeId: "Trade ID",
    market: "Market",
    side: "Side",
    entry: "Entry Price",
    exit: "Exit Price",
    quantity: "Quantity",
    amount: "Amount",
    pnl: "P/L",
    reason: "Reason",
    date: "Date & Time",
    buy: "Buy",
    sell: "Sell",
    open: "Open",
    close: "Close",
    footer: "IGtrade | AI Trading History",
  },
  bn: {
    title: "এআই ট্রেডিং ইতিহাস",
    generated: "রিপোর্ট তৈরির সময়",
    userId: "ইউজার আইডি",
    email: "ইমেইল",
    country: "দেশ",
    total: "মোট ট্রেড",
    closed: "বন্ধ ট্রেড",
    wins: "লাভের ট্রেড",
    losses: "ক্ষতির ট্রেড",
    winRate: "জয়ের হার",
    netPnl: "নিট লাভ/ক্ষতি",
    event: "ইভেন্ট",
    tradeId: "ট্রেড আইডি",
    market: "মার্কেট",
    side: "ধরন",
    entry: "এন্ট্রি মূল্য",
    exit: "এক্সিট মূল্য",
    quantity: "পরিমাণ",
    amount: "অ্যামাউন্ট",
    pnl: "লাভ/ক্ষতি",
    reason: "কারণ",
    date: "তারিখ ও সময়",
    buy: "কিনুন",
    sell: "বিক্রয়",
    open: "ওপেন",
    close: "ক্লোজ",
    footer: "IGtrade | এআই ট্রেডিং ইতিহাস",
  },
  ar: {
    title: "سجل تداول الذكاء الاصطناعي",
    generated: "تاريخ إنشاء التقرير",
    userId: "معرّف المستخدم",
    email: "البريد الإلكتروني",
    country: "الدولة",
    total: "إجمالي الصفقات",
    closed: "الصفقات المغلقة",
    wins: "الصفقات الرابحة",
    losses: "الصفقات الخاسرة",
    winRate: "نسبة الفوز",
    netPnl: "صافي الربح والخسارة",
    event: "الحدث",
    tradeId: "معرّف الصفقة",
    market: "السوق",
    side: "النوع",
    entry: "سعر الدخول",
    exit: "سعر الخروج",
    quantity: "الكمية",
    amount: "المبلغ",
    pnl: "الربح والخسارة",
    reason: "السبب",
    date: "التاريخ والوقت",
    buy: "شراء",
    sell: "بيع",
    open: "فتح",
    close: "إغلاق",
    footer: "IGtrade | سجل التداول",
  },
  hi: {
    title: "एआई ट्रेडिंग इतिहास",
    generated: "रिपोर्ट बनाने का समय",
    userId: "यूज़र आईडी",
    email: "ईमेल",
    country: "देश",
    total: "कुल ट्रेड",
    closed: "बंद ट्रेड",
    wins: "लाभ वाले ट्रेड",
    losses: "हानि वाले ट्रेड",
    winRate: "जीत दर",
    netPnl: "कुल लाभ/हानि",
    event: "इवेंट",
    tradeId: "ट्रेड आईडी",
    market: "मार्केट",
    side: "प्रकार",
    entry: "एंट्री मूल्य",
    exit: "एक्ज़िट मूल्य",
    quantity: "मात्रा",
    amount: "राशि",
    pnl: "लाभ/हानि",
    reason: "कारण",
    date: "तारीख और समय",
    buy: "खरीदें",
    sell: "बेचें",
    open: "ओपन",
    close: "क्लोज़",
    footer: "IGtrade | एआई ट्रेडिंग इतिहास",
  },
  ur: {
    title: "اے آئی ٹریڈنگ کی تاریخ",
    generated: "رپورٹ بنانے کا وقت",
    userId: "صارف آئی ڈی",
    email: "ای میل",
    country: "ملک",
    total: "کل ٹریڈز",
    closed: "بند ٹریڈز",
    wins: "منافع والی ٹریڈز",
    losses: "نقصان والی ٹریڈز",
    winRate: "جیت کی شرح",
    netPnl: "خالص منافع/نقصان",
    event: "واقعہ",
    tradeId: "ٹریڈ آئی ڈی",
    market: "مارکیٹ",
    side: "قسم",
    entry: "داخلے کی قیمت",
    exit: "اخراج کی قیمت",
    quantity: "مقدار",
    amount: "رقم",
    pnl: "منافع/نقصان",
    reason: "وجہ",
    date: "تاریخ اور وقت",
    buy: "خریدیں",
    sell: "فروخت",
    open: "کھولیں",
    close: "بند کریں",
    footer: "IGtrade | اے آئی ٹریڈنگ کی تاریخ",
  },
  zh: {
    title: "AI交易历史",
    generated: "报告生成时间",
    userId: "用户编号",
    email: "电子邮箱",
    country: "国家",
    total: "交易总数",
    closed: "已平仓交易",
    wins: "盈利交易",
    losses: "亏损交易",
    winRate: "胜率",
    netPnl: "净盈亏",
    event: "事件",
    tradeId: "交易编号",
    market: "市场",
    side: "方向",
    entry: "入场价格",
    exit: "出场价格",
    quantity: "数量",
    amount: "金额",
    pnl: "盈亏",
    reason: "原因",
    date: "日期和时间",
    buy: "买入",
    sell: "卖出",
    open: "开仓",
    close: "平仓",
    footer: "IGtrade | AI交易历史",
  },
  es: {
    title: "HISTORIAL DE TRADING CON IA",
    generated: "Generado",
    userId: "ID de usuario",
    email: "Correo electrónico",
    country: "País",
    total: "TOTAL DE OPERACIONES",
    closed: "OPERACIONES CERRADAS",
    wins: "OPERACIONES GANADORAS",
    losses: "OPERACIONES PERDEDORAS",
    winRate: "TASA DE ÉXITO",
    netPnl: "RESULTADO NETO",
    event: "Evento",
    tradeId: "ID de operación",
    market: "Mercado",
    side: "Tipo",
    entry: "Precio de entrada",
    exit: "Precio de salida",
    quantity: "Cantidad",
    amount: "Importe",
    pnl: "Ganancia/Pérdida",
    reason: "Motivo",
    date: "Fecha y hora",
    buy: "Comprar",
    sell: "Vender",
    open: "Abrir",
    close: "Cerrar",
    footer: "IGtrade | Historial de trading con IA",
  },
  fr: {
    title: "HISTORIQUE DU TRADING IA",
    generated: "Généré le",
    userId: "ID utilisateur",
    email: "E-mail",
    country: "Pays",
    total: "TOTAL DES TRADES",
    closed: "TRADES FERMÉS",
    wins: "TRADES GAGNANTS",
    losses: "TRADES PERDANTS",
    winRate: "TAUX DE RÉUSSITE",
    netPnl: "RÉSULTAT NET",
    event: "Événement",
    tradeId: "ID du trade",
    market: "Marché",
    side: "Type",
    entry: "Prix d'entrée",
    exit: "Prix de sortie",
    quantity: "Quantité",
    amount: "Montant",
    pnl: "Profit/Perte",
    reason: "Motif",
    date: "Date et heure",
    buy: "Acheter",
    sell: "Vendre",
    open: "Ouvrir",
    close: "Fermer",
    footer: "IGtrade | Historique du trading IA",
  },
  pt: {
    title: "HISTÓRICO DE TRADING COM IA",
    generated: "Gerado em",
    userId: "ID do usuário",
    email: "E-mail",
    country: "País",
    total: "TOTAL DE OPERAÇÕES",
    closed: "OPERAÇÕES FECHADAS",
    wins: "OPERAÇÕES COM LUCRO",
    losses: "OPERAÇÕES COM PERDA",
    winRate: "TAXA DE ACERTO",
    netPnl: "RESULTADO LÍQUIDO",
    event: "Evento",
    tradeId: "ID da operação",
    market: "Mercado",
    side: "Tipo",
    entry: "Preço de entrada",
    exit: "Preço de saída",
    quantity: "Quantidade",
    amount: "Valor",
    pnl: "Lucro/Prejuízo",
    reason: "Motivo",
    date: "Data e hora",
    buy: "Comprar",
    sell: "Vender",
    open: "Abrir",
    close: "Fechar",
    footer: "IGtrade | Histórico de trading com IA",
  },
  ru: {
    title: "ИСТОРИЯ AI-ТРЕЙДИНГА",
    generated: "Создано",
    userId: "ID пользователя",
    email: "Электронная почта",
    country: "Страна",
    total: "ВСЕГО СДЕЛОК",
    closed: "ЗАКРЫТЫЕ СДЕЛКИ",
    wins: "ПРИБЫЛЬНЫЕ СДЕЛКИ",
    losses: "УБЫТОЧНЫЕ СДЕЛКИ",
    winRate: "ПРОЦЕНТ ПОБЕД",
    netPnl: "ЧИСТЫЙ РЕЗУЛЬТАТ",
    event: "Событие",
    tradeId: "ID сделки",
    market: "Рынок",
    side: "Тип",
    entry: "Цена входа",
    exit: "Цена выхода",
    quantity: "Количество",
    amount: "Сумма",
    pnl: "Прибыль/Убыток",
    reason: "Причина",
    date: "Дата и время",
    buy: "Покупка",
    sell: "Продажа",
    open: "Открыть",
    close: "Закрыть",
    footer: "IGtrade | История AI-трейдинга",
  },
  tr: {
    title: "YAPAY ZEKA İŞLEM GEÇMİŞİ",
    generated: "Oluşturulma",
    userId: "Kullanıcı Kimliği",
    email: "E-posta",
    country: "Ülke",
    total: "TOPLAM İŞLEM",
    closed: "KAPANAN İŞLEMLER",
    wins: "KÂRLI İŞLEMLER",
    losses: "ZARARLI İŞLEMLER",
    winRate: "KAZANMA ORANI",
    netPnl: "NET KÂR/ZARAR",
    event: "Olay",
    tradeId: "İşlem Kimliği",
    market: "Piyasa",
    side: "Yön",
    entry: "Giriş Fiyatı",
    exit: "Çıkış Fiyatı",
    quantity: "Miktar",
    amount: "Tutar",
    pnl: "Kâr/Zarar",
    reason: "Neden",
    date: "Tarih ve Saat",
    buy: "Alış",
    sell: "Satış",
    open: "Aç",
    close: "Kapat",
    footer: "IGtrade | Yapay Zeka İşlem Geçmişi",
  },
};

const L = pdfText[pdfLanguage];

const formatPdfDate = (value) =>
  value
    ? new Intl.DateTimeFormat(pdfLocale, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(value))
    : "—";

const formatPdfNumber = (value, digits = 2) =>
  new Intl.NumberFormat(pdfLocale, {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  }).format(Number(value) || 0);
  const pageWidth = doc.internal.pageSize.getWidth();
  const today = new Date().toLocaleDateString();

/* PAPER TRADE HISTORY & REPORT */

const closedHistory = journal.filter(
  item => item.type === "CLOSE"
);

const historyWins = closedHistory.filter(
  item => Number(item.pnl) > 0
);

const historyLosses = closedHistory.filter(
  item => Number(item.pnl) < 0
);

const historyNetPnl = closedHistory.reduce(
  (total, item) => total + Number(item.pnl || 0),
  0
);

const historyWinRate = closedHistory.length
  ? (historyWins.length / closedHistory.length) * 100
  : 0;

const filteredJournal = journal.filter(item => {
  const matchesType =
    journalFilter === "ALL" ||
    item.type === journalFilter;

  const search = journalSearch.trim().toUpperCase();

  const matchesSearch =
    !search ||
    String(item.symbol || "").toUpperCase().includes(search) ||
    String(item.side || "").toUpperCase().includes(search) ||
    String(item.reason || "").toUpperCase().includes(search);

  return matchesType && matchesSearch;
});
  // Performance Summary
  const summaryY = 48;

  const summaryItems = [
    [L.total, String(journal.length)],
    [L.closed, String(closedHistory.length)],
    [L.wins, String(historyWins.length)],
    [L.losses, String(historyLosses.length)],
    [L.winRate, `${formatPdfNumber(historyWinRate, 1)}%`],
    [
      L.netPnl,
      `${historyNetPnl >= 0 ? "+" : "-"}$${formatPdfNumber(Math.abs(historyNetPnl))}`,
    ],
  ];

  const cardGap = 4;
  const cardWidth = (pageWidth - 28 - cardGap * 5) / 6;

  summaryItems.forEach(([label, value], index) => {
    const x = 14 + index * (cardWidth + cardGap);
    const isNetPnl = label === L.netPnl;
    const isPositive = historyNetPnl >= 0;

    doc.setFillColor(244, 246, 250);
    doc.roundedRect(x, summaryY, cardWidth, 20, 2, 2, "F");

    doc.setFont(pdfFont, "normal");
    doc.setFontSize(7);
    doc.setTextColor(100, 110, 125);
    doc.text(label, x + 3, summaryY + 7);

    if (isNetPnl) {
      doc.setTextColor(
        isPositive ? 22 : 220,
        isPositive ? 155 : 55,
        isPositive ? 95 : 65,
      );
    } else {
      doc.setTextColor(25, 35, 55);
    }

    doc.setFontSize(11);
    doc.text(value, x + 3, summaryY + 15);
    if (!isNetPnl) {
  const numberValue = Number(value.replace(/[^0-9.-]/g, ""));

  if (label === L.wins) {
    doc.setTextColor(22, 155, 95);
  } else if (label === L.losses) {
    doc.setTextColor(220, 55, 65);
  } else if (label === L.winRate) {
    doc.setTextColor(35, 130, 190);
  } else {
    doc.setTextColor(31, 41, 58);
  }
}
  });
  // Table
 
  const rows = journal.map((item) => {
    const sideValue = String(item.side || "").toUpperCase();
    const eventValue = String(item.type || "").toUpperCase();

    const localizedSide =
      sideValue === "BUY" || sideValue === "LONG"
        ? L.buy
        : sideValue === "SELL" || sideValue === "SHORT"
          ? L.sell
          : item.side || "—";

    const localizedEvent =
      eventValue === "OPEN"
        ? L.open
        : eventValue === "CLOSE"
          ? L.close
          : item.type || "—";

    return [
      localizedEvent,
      item.tradeCode || item.id || "—",
      item.symbol || "—",
      localizedSide,
      item.entryPrice != null
        ? formatPdfNumber(Number(item.entryPrice))
        : item.price != null
          ? formatPdfNumber(Number(item.price))
          : "—",
      eventValue === "CLOSE" && item.price != null
        ? formatPdfNumber(Number(item.price))
        : "—",
      item.qty != null
        ? formatPdfNumber(Number(item.qty), 8)
        : "—",
      item.amount != null
        ? `$${formatPdfNumber(Number(item.amount))}`
        : "—",
      eventValue === "CLOSE"
        ? `${Number(item.pnl) >= 0 ? "+" : "-"}$${formatPdfNumber(Math.abs(Number(item.pnl) || 0))}`
        : "—",
      item.reason || "—",
      item.time ? formatPdfDate(new Date(item.time)) : "—",
    ];
  });
  autoTable(doc, {
    startY: 76,
    
head: [[
  L.event,
  L.tradeId,
  L.market,
  L.side,
  L.entry,
  L.exit,
  L.quantity,
  L.amount,
  L.pnl,
  L.reason,
  L.date,
]],

    body: rows,
    theme: "grid",
    margin: { left: 14, right: 14, bottom: 18 },
   styles: {
  font: pdfFont,
  fontSize: 8,
  cellPadding: 3.5,
      textColor: [45, 52, 65],
      lineColor: [225, 229, 235],
      lineWidth: 0.2,
      overflow: "linebreak",
    },
    headStyles: {
      fillColor: [31, 41, 58],
      textColor: [255, 255, 255],
      fontStyle: "normal",
      fontSize: 8,
    },
    alternateRowStyles: {
      fillColor: [247, 249, 252],
    },
    columnStyles: {
      0: { cellWidth: 14 },
      1: { cellWidth: 25 },
      2: { cellWidth: 18 },
      3: { cellWidth: 15 },
      4: { cellWidth: 22 },
      5: { cellWidth: 22 },
      6: { cellWidth: 17 },
      7: { cellWidth: 19 },
      8: { cellWidth: 19 },
      9: { cellWidth: 30 },
10: { cellWidth: 35 },
},

didParseCell: (data) => {
  if (data.section !== "body") return;

  const cellValue = String(data.cell.raw || "");

  // Open / Close color
  if (data.column.index === 0) {
    if (cellValue === L.open) {
      data.cell.styles.textColor = [35, 130, 190];
    } else if (cellValue === L.close) {
      data.cell.styles.textColor = [125, 95, 180];
    }
  }

  // Buy / Sell color
  if (data.column.index === 3) {
    if (cellValue === L.buy) {
      data.cell.styles.textColor = [22, 155, 95];
    } else if (cellValue === L.sell) {
      data.cell.styles.textColor = [220, 55, 65];
    }
  }

  // Profit / Loss color
  if (data.column.index === 8) {
    if (cellValue.startsWith("+")) {
      data.cell.styles.textColor = [22, 155, 95];
    } else if (cellValue.startsWith("-")) {
      data.cell.styles.textColor = [220, 55, 65];
    }
  }
},

didDrawPage: () => {
  const pageHeight = doc.internal.pageSize.getHeight();

  doc.setFont(pdfFont, "normal");
  doc.setFontSize(8);
  doc.setTextColor(120, 128, 140);

  doc.text(`IGtrade | ${L.title}`, 14, pageHeight - 9);

  doc.text(
    `${doc.internal.getNumberOfPages()}`,
    pageWidth - 14,
    pageHeight - 9,
     { align: "right" },
  );
},
});

doc.save(
    `IGtrade-AI-Trading-History-${new Date().toISOString().slice(0, 10)}.pdf`,
  );
};
  const riskPct = Number(risk);

  useEffect(() => {
    if (!positions.length) return;

    positions.forEach((p) => {
      const currentPrice = Number(
        livePrices[p.symbol]?.price ?? (p.symbol === sym ? price : p.entry),
      );

      if (!Number.isFinite(currentPrice) || currentPrice <= 0) return;

      const stopPrice = Number(p.stopPrice);
      const targetPrice = Number(p.targetPrice);

      if (!Number.isFinite(stopPrice) || !Number.isFinite(targetPrice)) {
        return;
      }

      let closeReason = null;

      if (p.side === "BUY") {
        if (currentPrice <= stopPrice) closeReason = "STOP_LOSS";
        else if (currentPrice >= targetPrice) closeReason = "TAKE_PROFIT";
      }

      if (p.side === "SELL") {
        if (currentPrice >= stopPrice) closeReason = "STOP_LOSS";
        else if (currentPrice <= targetPrice) closeReason = "TAKE_PROFIT";
      }

      if (closeReason) close(p.id, currentPrice, closeReason);
    });
  }, [positions, livePrices, price, sym, close]);

  const stopPct = Number(stop);
  const targetPct = Number(target);

  const validRiskInputs =
    Number.isFinite(riskPct) &&
    riskPct > 0 &&
    riskPct <= 5 &&
    Number.isFinite(stopPct) &&
    stopPct > 0 &&
    stopPct < 100 &&
    Number.isFinite(targetPct) &&
    targetPct > 0 &&
    targetPct < 100;

  const riskCash = validRiskInputs ? (equity * riskPct) / 100 : 0;

  const positionValue =
    validRiskInputs && stopPct > 0 ? riskCash / (stopPct / 100) : 0;

  const potentialProfit = validRiskInputs
    ? (positionValue * targetPct) / 100
    : 0;

  const rr = validRiskInputs ? targetPct / stopPct : 0;

  const estimatedUnits = price > 0 ? positionValue / price : 0;

  const atrWindow = data.slice(-15);

  const trueRanges = atrWindow.slice(1).map((c, i) => {
    const previousClose = atrWindow[i].close;

    return Math.max(
      c.high - c.low,
      Math.abs(c.high - previousClose),
      Math.abs(c.low - previousClose),
    );
  });

  const atr = trueRanges.length
    ? trueRanges.reduce((sum, value) => sum + value, 0) / trueRanges.length
    : 0;

  const atrPercent = price > 0 ? (atr / price) * 100 : 0;

  const stopAtrRatio = atrPercent > 0 ? stopPct / atrPercent : 0;

  const riskAssessment = !validRiskInputs
    ? "Check your calculator inputs"
    : equity <= 0
      ? "Live"
      : riskPct > 2.5 || rr < 1
        ? "Elevated risk conditions"
        : riskPct > 1.5 || rr < 1.5
          ? "Moderate risk conditions"
          : "Risk limits";

  const riskExplanation = !validRiskInputs
    ? "Enter a risk between 0 and 5%, with positive stop and target distances below 100%."
    : equity <= 0
      ? "The account has no positive equity available for this calculation."
      : riskPct > 2.5
        ? "The selected percentage exposes a relatively large portion of virtual equity."
        : rr < 1
          ? "The target distance is smaller than the stop distance."
          : stopAtrRatio > 0 && stopAtrRatio < 1
            ? "The stop distance is smaller than one recent ATR. Review the volatility context."
            : "Review the calculated exposure, target and recent market volatility.";

  const applyRiskToPaper = () => {
    if (!validRiskInputs) {
      setNotice("Please correct your Risk Center inputs.");
      return;
    }

    if (!(price > 0)) {
      setNotice("Current market price is unavailable.");
      return;
    }

    if (positionValue <= 0 || positionValue > cash) {
      setNotice(
        `Calculated position value $${fmt(positionValue)} exceeds available virtual cash $${fmt(cash)}.`,
      );
      return;
    }

    setAmount(positionValue.toFixed(2));
    setTab("LIVE AI Trading");
  };

  // AI BOT: RULE-BASED PAPER TRADING
  useEffect(() => {
    if (!botRunning) {
      botLastSignal.current = "WAIT";
      return;
    }

    if (signal === "WAIT") {
      botLastSignal.current = "WAIT";
      return;
    }

    if (signal === botLastSignal.current) {
      return;
    }

    // Require at least 50 actual feed candles
    if (raw.length < 50 || !(price > 0) || !validRiskInputs) {
      return;
    }

    const botAmount = Number(amount);

    if (!Number.isFinite(botAmount) || botAmount <= 0 || botAmount > cash) {
      return;
    }
    botLastSignal.current = signal;

    open({
      side: signal,
      amount: botAmount,
    }).then((opened) => {
      if (!opened) {
        botLastSignal.current = "WAIT";
      }
    });
  }, [
    botRunning,
    signal,
    raw.length,
    price,
    validRiskInputs,
    amount,
    cash,
    positions,
    sym,
  ]);

  const backtest = useMemo(() => {
    if (data.length < 30) {
      return { trades: 0, wins: 0, pnl: 0, rate: 0 };
    }

    const c = data.map((x) => x.close);
    const f = EMA(c, 10);
    const s = EMA(c, 25);

    let dir = 0;
    let entry = 0;
    let trades = 0;
    let wins = 0;
    let pnl = 0;

    for (let i = 26; i < c.length; i++) {
      const nd = f[i] > s[i] ? 1 : -1;

      if (dir && nd !== dir) {
        const p = (c[i] - entry) * dir;
        pnl += p;
        trades++;
        if (p > 0) wins++;
      }

      if (nd !== dir) {
        dir = nd;
        entry = c[i];
      }
    }

    return {
      trades,
      wins,
      pnl,
      rate: trades ? (wins / trades) * 100 : 0,
    };
  }, [data]);

  const demoAssessment = {
    signal,
    trend:
      a20 != null && a50 != null
        ? a20 > a50
          ? "Bullish"
          : "Bearish"
        : "Insufficient data",
    rsi:
      r == null
        ? "Unavailable"
        : r < 30
          ? "Oversold"
          : r > 70
            ? "Overbought"
            : "Neutral",
    momentum:
      m == null || ms == null
        ? "Insufficient data"
        : m > ms
          ? "Positive"
          : "Negative",
    agreement,
    explanation:
      signal === "BUY"
        ? "Available indicators lean bullish."
        : signal === "SELL"
          ? "bearish."
          : "Indicators",
  };
  const researchRegime = useMemo(() => {
    const closes = data
      .map((item) => Number(item.close))
      .filter((value) => Number.isFinite(value) && value > 0);

    const validTrend =
      Number.isFinite(Number(a20)) &&
      Number.isFinite(Number(a50)) &&
      Number(price) > 0;

    const trendSpread = validTrend
      ? Math.abs((Number(a20) - Number(a50)) / Number(price)) * 100
      : 0;

    const trendStrength = Math.min(100, trendSpread * 100);

    let trendState = "Unavailable";

    if (validTrend) {
      if (trendSpread < 0.0005) {
        trendState = "Sideways";
      } else {
        trendState = a20 > a50 ? "Bullish Trend" : "Bearish Trend";
      }
    }

    const volatility = Number(atrPercent);

    let volatilityState = "Unavailable";

    if (Number.isFinite(volatility) && volatility >= 0) {
      volatilityState =
        volatility < 0.5
          ? "Low Volatility"
          : volatility < 1.5
            ? "Moderate Volatility"
            : "High Volatility";
    }

    const momentumState =
      r == null || m == null || ms == null
        ? "Insufficient data"
        : r > 55 && m > ms
          ? "Positive Momentum"
          : r < 45 && m < ms
            ? "Negative Momentum"
            : "Mixed Momentum";

    const recent = closes.slice(-20);

    const rangePercent =
      recent.length >= 2
        ? ((Math.max(...recent) - Math.min(...recent)) /
            Math.max(recent[recent.length - 1], 0.0000001)) *
          100
        : null;

    const dataStatus =
      closes.length >= 50
        ? "Research sample available"
        : closes.length >= 20
          ? "Limited research sample"
          : "Insufficient candle history";

    return {
      trendState,
      trendStrength,
      volatilityState,
      volatility,
      momentumState,
      rangePercent,
      dataStatus,
      candleCount: closes.length,
    };
  }, [data, a20, a50, price, atrPercent, r, m, ms]);
  const metric = (name, value, sub) => {
    const n = String(name).toLowerCase();
    const v = String(value).toLowerCase();

    let color = "neutral";

    if (n.includes("selected market")) color = "gold";
    else if (n.includes("price") || n.includes("atr") || n.includes("units"))
      color = "blue";
    else if (n.includes("trend") || n.includes("signal")) {
      color =
        v.includes("bullish") || v.includes("buy")
          ? "green"
          : v.includes("bearish") || v.includes("sell")
            ? "red"
            : "yellow";
    } else if (n.includes("agreement") || n.includes("reward / risk"))
      color = "purple";
    else if (n.includes("profit") || n.includes("win")) {
      color = /-\$|\$-/.test(v) ? "red" : "green";
    } else if (n.includes("loss") || n.includes("drawdown")) color = "red";
    else if (n.includes("cash") || n.includes("equity")) color = "green";
    else if (n.includes("position")) color = "blue";

    return (
      <div className={`ait-metric ait-metric-${color}`} key={name}>
        <small>{name}</small>
        <strong className="ait-metric-value">
          {n.includes("selected market") && (
            <span className="ait-gold-logo">Au</span>
          )}
          {value}
        </strong>
        <span>{sub}</span>
      </div>
    );
  };

  const status =
    connection === "connected" || connection === "live"
      ? "Feed connected"
      : `Feed: ${connection}`;
  const resetPaperAccount = () => {
    const confirmed = window.confirm("AI LIVE TRADING");

    if (!confirmed) return;

    positionsRef.current = [];

    setCash(Math.max(0, Number(fundingBalance) || 0));
    setPositions([]);
    setJournal([]);
    setEquityHistory([]);
    setBotRunning(false);

    setNotice("account reset successfully.");
  };
  const resetSettings = () => {
    setDailyLossLimit(100);
    setFeeBps(10);
    setSpreadBps(5);
    setAlertsEnabled(true);
    setNotice("AI Trading settings restored to defaults.");
  };

  return (
    <div className="ait-root"> 
      <div
        className={`ait-navigation ${
          mobileMenuOpen ? "ait-mobile-menu-active" : "ait-mobile-menu-hidden"
        }`}
      >
        {NAV_GROUPS.map((group) => (
          <div className="ait-nav-group" key={group.title}>
            <div className="ait-nav-heading">{group.title}</div>

            <div className="ait-nav-items">
              {group.items.map((item) => {
                const destination = {
                  "Market AI Intelligence": "AI Insights",
                  "Market AI Analysis": "Overview",
                  "AI Strategy Lab": "Strategy Lab",
                  "Performance AI Analytics": "Portfolio",
                  "AI Trading": "Paper Trading",
                  "Risk AI Center": "Risk Center",
                  "AI Journal": "Journal",
                };

                const targetTab = destination[item.id] || item.id;

                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`ait-nav-item ${
                      tab === targetTab ? "active" : ""
                    }`}
                    onClick={() => {
  if (targetTab !== tab) {
    setTabHistory((prev) => [...prev, tab]);
  }
  setTab(targetTab);
  setMobileMenuOpen(false);
  window.scrollTo({ top: 0, behavior: "instant" });
}}
                  >
                    <span className="ait-nav-icon">{item.icon}</span>
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {notice && (
        <div className="ait-notice">
          {notice}
          <button onClick={() => setNotice("")}>×</button>
        </div>
      )}
      {/* COMMON BACK BUTTON FOR ALL OTHER PAGES */}
      {!mobileMenuOpen && tab !== "Paper Trading" && (
        <button
          type="button"
          className="ait-mobile-back"
          onClick={() => {
            const previousTab = tabHistory[tabHistory.length - 1];

            if (previousTab) {
              setTabHistory((prev) => prev.slice(0, -1));
              setTab(previousTab);
              setMobileMenuOpen(false);
            } else {
              setMobileMenuOpen(true);
            }

            window.scrollTo({ top: 0, behavior: "instant" });
          }}
        >
          ← Back
        </button>
      )}
      {tab === "Pro Terminal" && (
        <ProTerminal
          markets={markets}
          livePrices={combinedLivePrices}
          liveCandles={liveCandles}
          historicalCandles={historicalCryptoCandles}
          scanner={scanner}
          data={data}
          sym={sym}
          price={price}
          setNotice={setNotice}
        />
      )}
    
      {tab === "AI Scanner" && (
        <section className="ait-panel ait-scanner-panel">
          <div className="ait-panelhead">
            <div>
              <h2>Available scanner</h2>
            </div>
            <select value={filter} onChange={e => setFilter(e.target.value)}>
             {["All", "Crypto", "Commodity"].map(x => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </div>
           <div className="ait-tablewrap ait-scanner-tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Market</th>
                  <th>Type</th>
                  <th>Price</th>
                  <th>Trend</th>
                  <th>Signal</th>
                  <th></th>
                </tr>
              </thead>

              <tbody>
                {scanner
  .filter(x =>
    isAllowedAiMarket(x) &&
    (filter === "All" || x.kind === filter)
  )
                  .map(x => (
                    <tr key={x.symbol}>
                      <td>
                        <b>{x.name || x.symbol}</b>
                        <small>{x.symbol}</small>
                      </td>
                      <td>{x.kind}</td>
                      <td className="ait-scanner-price">
  {x.price > 0 ? fmt(x.price, 6) : "Unavailable"}
</td>
   <td className={
  x.trend === "Bullish"
    ? "ait-trend-green"
    : x.trend === "Bearish"
      ? "ait-trend-red"
      : "ait-trend-yellow"
}>
  {x.trend}
</td>
                      <td>
                        <span className={`ait-signal ${x.signal.toLowerCase()}`}>
                          {x.signal}
                        </span>
                      </td>
                      <td>
                        <button
                          className="ait-smallbtn"
                          onClick={() => {
                            onSelectAsset(x.symbol);
                            setTab("Overview");
                          }}
                        >
                          Analyze
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === "Strategy Lab" && (
        <div className="ait-columns">
          <section className="ait-panel">     
<div className="ait-lab-title">
  <span className="ait-lab-icon">
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
      <path d="M9 3H15M10 3V9L5 18C4.3 19.3 5.2 21 6.7 21H17.3C18.8 21 19.7 19.3 19 18L14 9V3"
        stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M7.5 16H16.5M9 13H15"
        stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
    </svg>
  </span>
  <h2>Strategy Laboratory</h2>
</div>
            <p>
              Transparent EMA crossover historical data
            </p>

            <div className="ait-callout">
              <b>EMA 10 / EMA 25 crossover</b>
            
            </div>
          </section>

          <section className="ait-panel">
            
<div className="ait-history-title">
  <span className="ait-history-icon">
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
      <path d="M4 5V19H21"
        stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>
      <path d="M7 15L11 11L14 13L19 7"
        stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M16 7H19V10"
        stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
    </svg>
  </span>
  <h2>Historical Data</h2>
</div>
           <div className="ait-metrics ait-two ait-history-metrics">
              {metric("Closed test trades", backtest.trades, "Loaded")}
              {metric("Win rate", `${fmt(backtest.rate, 1)}%`, "Historical")}
              {metric("Net price points", fmt(backtest.pnl, 5), "Before costs")}
              {metric("Winning trades", backtest.wins, "Past")}
            </div>
          </section>

          
<div className="ait-callout ait-cost-model">
  <div className="ait-cost-title">
    <span className="ait-cost-icon">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
        <rect x="4" y="3" width="16" height="18" rx="3"
          stroke="currentColor" strokeWidth="1.6"/>
        <path d="M8 7H16M8 11H9M12 11H13M16 11H16.1M8 15H9M12 15H13M16 15H16.1"
          stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
        <path d="M8 18H16"
          stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
      </svg>
    </span>
    <b>Estimated Trading Cost Model</b>
  </div>

  <div className="ait-row">
    <span>Fee per side</span>
    <b>{fmt(Number(feeBps) / 100, 3)}%</b>
  </div>

  <div className="ait-row">
    <span>Estimated spread</span>
    <b>{fmt(Number(spreadBps) / 100, 3)}%</b>
  </div>

  <div className="ait-row">
    <span>Estimated round-trip cost rate</span>
    <b>{fmt((Number(feeBps) * 2 + Number(spreadBps)) / 100, 3)}%</b>
  </div>
</div>
        </div>
      )}
     {tab === "Paper Trading" && (
  <>
<div className="ait-ai-entry-page">
 
{/* AI TRADE ENTRY HEADER */}
<section className="ait-panel ait-trade-live-chart">
  {/* Back button on top */}
  <button
    type="button"
    className="ait-mobile-back"
    onClick={() => {
  const previousTab = tabHistory[tabHistory.length - 1];

  if (previousTab) {
    setTabHistory((prev) => prev.slice(0, -1));
    setTab(previousTab);
    setMobileMenuOpen(false);
  } else {
    setMobileMenuOpen(true);
  }

  window.scrollTo({ top: 0, behavior: "instant" });
}}
  >
    ← Back
  </button>

  {/* Title and status on the same line */}
  <div className="ait-entry-heading">
    <h2>AI Trade Entry</h2>
    <b className="ait-up">● AI ONLINE</b>
  </div>
</section>
  {/* RESPONSIVE ENTRY GRID */}
  <div
    style={{
      display: "grid",
      gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
      gap: "16px",
      alignItems: "start",
    }}
  >
    {/* AI MARKET ANALYSIS */}
    <section className="ait-panel">
      <div className="ait-panelhead">
        <div>
          <h2>AI Market Analysis</h2>
          <p>{asset?.name || sym} · {sym}</p>
        </div>
        <CoinMark symbol={sym} />
      </div>
      <div className="ait-row">
        <span>Live Market Price</span>
        <b>{price > 0 ? `$${fmt(price, 6)}` : "Unavailable"}</b>
      </div>
      <div className="ait-row">
        <span>AI Signal</span>
        <b className={`ait-signal ${signal.toLowerCase()}`}>
          {signal}
        </b>
      </div>
      <div className="ait-row">
  <span>AI Confidence / Agreement</span>
  <b
    className={
      agreement >= 70
        ? "ait-value-green"
        : agreement >= 50
          ? "ait-value-orange"
          : "ait-value-red"
    }
  >
    {agreement}%
  </b>
</div>
      <div className="ait-row">
        <span>Market Trend</span>
        <b
          className={
            a20 != null && a50 != null
              ? a20 > a50
                ? "ait-value-green"
                : "ait-value-red"
              : "ait-value-neutral"
          }
        >
          {a20 != null && a50 != null
            ? a20 > a50
              ? "Bullish"
              : "Bearish"
            : "Insufficient data"}
        </b>
      </div>
     <div className="ait-row">
  <span>RSI (14)</span>
  <b
    className={
      r == null
        ? "ait-value-neutral"
        : r >= 70
          ? "ait-value-red"
          : r <= 30
            ? "ait-value-green"
            : "ait-value-orange"
    }
  >
    {r == null ? "Unavailable" : fmt(r, 2)}
  </b>
</div>
      <div className="ait-row">
        <span>MACD</span>
        <b
          className={
            m == null || ms == null
              ? "ait-value-neutral"
              : m > ms
                ? "ait-value-green"
                : "ait-value-red"
          }
        >
          {m == null || ms == null
            ? "Unavailable"
            : m > ms
              ? "Positive"
              : "Negative"}
        </b>
      </div>
     <div className="ait-row">
  <span>Risk Level</span>
  <b className="ait-value-orange">Medium</b>
</div>
      <div className="ait-row">
        <span>Signal Strength</span>
        <b
          className={
            agreement >= 75
              ? "ait-value-green"
              : agreement >= 50
                ? "ait-value-orange"
                : "ait-value-red"
          }
        >
          {agreement >= 75
            ? "STRONG"
            : agreement >= 50
              ? "MODERATE"
              : "WEAK"}
        </b>
      </div>
    </section>
    {/* TRADE SETUP */}
<section className="ait-panel">
  <div className="ait-panelhead">
    <h2>Trade Setup</h2>
    <b className="ait-paper">● LIVE MARKET</b>
  </div>

  <label>Select Market</label>
  <select
    value={sym}
    onChange={(e) => onSelectAsset(e.target.value)}
  >
    {aiMarkets.map((market) => (
      <option key={market.symbol} value={market.symbol}>
        {market.name || market.symbol} ({market.symbol})
      </option>
    ))}
  </select>

  <label>Trade Direction</label>
  <div className="ait-side">
    <button
      type="button"
      className={side === "BUY" ? "buy active" : "buy"}
      onClick={() => setSide("BUY")}
    >
      BUY / LONG
    </button>
    <button
      type="button"
      className={side === "SELL" ? "sell active" : "sell"}
      onClick={() => setSide("SELL")}
    >
      SELL / SHORT
    </button>
  </div>

  <label>Investment Amount (USD)</label>
  <input
    type="number"
    min="1"
    step="any"
    value={amount}
    onChange={(e) => setAmount(e.target.value)}
    placeholder="Enter investment amount"
  />
      <div className="ait-row">
        <span>Available Funding Balance</span>
        <b>${fmt(cash)}</b>
      </div>
      <div className="ait-row">
        <span>Estimated Quantity</span>
        <b>
          {price > 0 && Number(amount) > 0
            ? fmt(Number(amount) / price, 8)
            : "—"}
        </b>
      </div>
    </section>
    {/* TRADE PARAMETERS */}
    <section className="ait-panel">
      <div className="ait-panelhead">
        <h2>Trade Parameters</h2>
      </div>
      <div className="ait-row">
        <span>Entry Price</span>
        <b>{price > 0 ? fmt(price, 6) : "—"}</b>
      </div>
      <label>Stop Loss Distance (%)</label>
      <input
        type="number"
        min="0.1"
        max="99.9"
        step="0.1"
        value={stop}
        onChange={(e) => setStop(e.target.value)}
      />
      <div className="ait-row">
        <span>Stop Loss Price</span>
        <b className="ait-down">
          {price > 0 && Number(stop) > 0
            ? fmt(
                (dailyTradeCount >= 3 && signal !== "WAIT"
                  ? signal
                  : side) === "BUY"
                  ? price * (1 - Number(stop) / 100)
                  : price * (1 + Number(stop) / 100),
                6,
              )
            : "—"}
        </b>
      </div>
      <label>Take Profit Distance (%)</label>
      <input
        type="number"
        min="0.1"
        max="99.9"
        step="0.1"
        value={target}
        onChange={(e) => setTarget(e.target.value)}
      />
      <div className="ait-row">
        <span>Take Profit Price</span>
        <b className="ait-up">
          {price > 0 && Number(target) > 0
            ? fmt(
                (dailyTradeCount >= 3 && signal !== "WAIT"
                  ? signal
                  : side) === "BUY"
                  ? price * (1 + Number(target) / 100)
                  : price * (1 - Number(target) / 100),
                6,
              )
            : "—"}
        </b>
      </div>
      <div className="ait-divider" />
     {dailyTradeCount < 3 ? (
  <div className="ait-row">
    <span>Leverage</span>
    <b className="ait-value-green">
      {cash >= 20 && cash <= 15000
        ? "2x"
        : cash > 15000 && cash <= 50000
          ? "3x"
          : cash > 50000 && cash <= 99000
            ? "5x"
            : "Unavailable"}
    </b>
  </div>
) : (
  <>
    <label>Select Leverage (1x–100x)</label>
    <input
      type="number"
      min="1"
      max="100"
      step="1"
      value={leverage}
      onChange={(e) => setLeverage(e.target.value)}
    />
  </>
)}
     <div className="ait-row">
  <span>Daily Trade Number</span>
  <b className="ait-value-green">{dailyTradeCount + 1}</b>
</div>

<div className="ait-row">
  <span>Trade Mode</span>
  <b className={dailyTradeCount < 3 ? "ait-value-green" : "ait-value-green"}>
    {dailyTradeCount < 3 ? "● LIVE" : "● LIVE"}
  </b>
</div>
    </section>
  </div>
  {/* CONFIRM TRADE */}
  <section className="ait-panel">
    <div className="ait-panelhead">
      <div>
        <h2>Confirm & Start Trade</h2>
      </div>
    </div>
   <div className="ait-row">
  <span>Execution Direction</span>
  <b className={
    (dailyTradeCount >= 3 && signal !== "WAIT"
      ? signal
      : side) === "BUY"
      ? "ait-value-green"
      : "ait-value-red"
  }>
    {dailyTradeCount >= 3 && signal !== "WAIT"
      ? signal
      : side}
  </b>
</div>
    <div className="ait-row">
  <span>Investment</span>
  <b className="ait-value-orange">${fmt(Number(amount))}</b>
</div>
    <div className="ait-row">
      <span>Market</span>
      <b>{sym}</b>
    </div>
    <button
      type="button"
      className="ait-primary"
      style={{ width: "100%", marginTop: "16px" }}
      disabled={
        !(price > 0) ||
        !(Number(amount) > 0) ||
        Number(amount) > cash ||
        !validRiskInputs ||
        (dailyTradeCount < 3 && !(cash >= 20 && cash <= 99000)) ||
        (dailyTradeCount >= 3 &&
          !(Number(leverage) >= 1 && Number(leverage) <= 100))
      }
      onClick={() => open()}
    >
      CONFIRM & START TRADE
    </button>
  </section>
</div>

         {activeTradePopupId && (
  <div className="ait-trade-modal-backdrop">
    <section className="ait-panel ait-open-trade-popup">
  <h2>Open AI trade</h2>

{positions.length > 0 && (
  <button
    type="button"
    className="ait-close-all-mobile"
    onClick={closeAllOpenTrades}
    disabled={closingAll}
  >
    <span className="ait-close-all-icon">
      {closingAll ? "⏳" : "✕"}
    </span>
    <span>
      {closingAll
        ? "CLOSING ALL TRADES..."
        : `CLOSE ALL OPEN TRADES (${positions.length})`}
    </span>
  </button>
)}

          {positions.length ? positions
  .filter(p => !activeTradePopupId || p.id === activeTradePopupId)
  .map(p => {
 const livePositionPrice = getPaperLivePrice(
  combinedLivePrices,
  p.symbol
);

const px = livePositionPrice ?? p.entry;

const feedAvailable = livePositionPrice !== null;
const { pnl: pl, percent: demoPercent } =
 getConfiguredPaperPnl(p, clock, livePositionPrice);

const plPercent = Number(p.amount) > 0
  ? (pl / Number(p.amount)) * 100
  : 0;
const marketLogo =
  p.symbol.includes("BTC") ? "₿" :
  p.symbol.includes("ETH") ? "Ξ" :
  p.symbol.includes("BNB") ? "◆" :
  p.symbol.includes("SOL") ? "◎" :
  p.symbol.includes("XRP") ? "✕" :
  p.symbol.includes("DOGE") ? "Ð" :
  p.symbol.includes("TRX") ? "T" :
  p.symbol.includes("XAU") ? "Au" :
  p.symbol.slice(0, 2);

const tradeRaw = getMarketCandles(liveCandles, p.symbol);

const tradeChartData = tradeRaw
  .map((c, i) => {
    if (Array.isArray(c)) {
      return {
        time: c[0] ?? i,
        open: Number(c[1]),
        high: Number(c[2]),
        low: Number(c[3]),
        close: Number(c[4]),
        volume: Number(c[5] || 0)
      };
    }

    return {
      time: c.time ?? i,
      open: Number(c.open ?? c.o),
      high: Number(c.high ?? c.h),
      low: Number(c.low ?? c.l),
      close: Number(c.close ?? c.c),
      volume: Number(c.volume ?? c.v ?? 0)
    };
  })
  .filter(c =>
    [c.open, c.high, c.low, c.close].every(Number.isFinite) &&
    c.low > 0 &&
    c.high >= c.low
  )
  .slice(-45);

const tradeCloses = tradeChartData.map(c => c.close);
const tradeE20 = EMA(tradeCloses, 20);
const tradeE50 = EMA(tradeCloses, 50);
const tradeBB = BB(tradeCloses);

              return (
  <div className="ait-position ait-paper-position" key={p.id}>

    <div className="ait-paper-position-main">

      <div className="ait-paper-position-title">

        <div className="ait-market-logo">
          <span>{marketLogo}</span>
        </div>

        <div>
          <b>{p.symbol}</b>
          <small className={p.side === "BUY" ? "ait-up" : "ait-down"}>
            {p.side === "BUY" ? "BUY / LONG" : "SELL / SHORT"}
          </small>
        </div>

      </div>

      <div className="ait-paper-position-details">

        <div>
          <small>Entry Price</small>
          <strong>{fmt(p.entry, 6)}</strong>
        </div>

        <div>
          <small>Current Price</small>
          <strong>{fmt(px, 6)}</strong>
        </div>

        <div>
          <small>Position Value</small>
          <strong>${fmt(p.amount)}</strong>
        </div>

        <div>
          <small>Quantity</small>
          <strong>{fmt(p.qty, 8)}</strong>
        </div>

        <div>
          <small>Stop Loss</small>
          <strong>{fmt(p.stopPrice, 6)}</strong>
        </div>

        <div>
          <small>Take Profit</small>
          <strong>{fmt(p.targetPrice, 6)}</strong>
        </div>

        <div>
          <small>Duration</small>
          <strong>{formatDuration(p.openedAt)}</strong>
        </div>

      </div>
{(() => {
  const elapsedSeconds = Math.max(
    0,
    Math.floor(
      (clock - new Date(p.openedAt).getTime()) / 1000
    )
  );

  const warningAt = Number(p.tierWarningAtSeconds);

  const showWarning =
    p.tierWarningEligible &&
    (
      (warningAt === 31 && elapsedSeconds >= 31 && elapsedSeconds < 45) ||
      (warningAt === 60 && elapsedSeconds === 60) ||
      (warningAt === 120 && elapsedSeconds === 120)
    );

  return showWarning ? (
    <div className="ait-volatile-warning">
      <strong>⚠ VOLATILE MARKET</strong>
      <span>
        {p.symbol} · {elapsedSeconds}s
      </span>
    </div>
  ) : null;
})()}
    </div>

<div className="ait-trade-chart">
  <div className="ait-trade-chart-head">
    <div>
      <b>{p.symbol} LIVE CHART</b>
      <small>Live market movement</small>
    </div>
    <span className="ait-chart-live-dot">LIVE</span>
  </div>

  <div className="ait-trade-chart-price">
    <strong>{fmt(px, 6)}</strong>
    <small>{timeframe} · {tradeChartData.length} candles</small>
  </div>

  {tradeChartData.length >= 3 ? (
    <CandleChart
      data={tradeChartData}
      e20={tradeE20}
      e50={tradeE50}
      bb={tradeBB}
      volume={true}
    />
  ) : (
    <div className="ait-trade-chart-wait">
      Waiting for AI live candle data
    </div>
  )}

  <div className="ait-trade-chart-watermark">
    IGTRADE
  </div>
</div>

    <div className="ait-paper-position-result">

      <div>
  <small>P/L</small>

    <strong className={pl >= 0 ? "ait-up" : "ait-down"}>
  {pl >= 0 ? "+" : "-"}${fmt(Math.abs(pl))}
</strong>

<small className={demoPercent >= 0 ? "ait-up" : "ait-down"}>
  {demoPercent >= 0 ? "+" : ""}
  {fmt(demoPercent, 2)}%
</small>
</div>

      <span className={pl >= 0 ? "ait-up" : "ait-down"}>
        {plPercent >= 0 ? "+" : ""}
        {fmt(plPercent, 2)}%
      </span>
      
      <button
        type="button"
        className="ait-smallbtn ait-manual-close"
        onClick={() =>
          close(
            p.id,
            feedAvailable ? px : undefined,
            "MANUAL",
            pl
          )
        }
      >
        Close Position
      </button>
    </div>
  </div>
  );
})
: (
  <div className="ait-empty">
    No open positions
  </div>
)}
    </section>
  </div>
)}
      <div
        className={`ait-mobile-page ${
          mobileMenuOpen ? "ait-mobile-page-hidden" : ""
        }`}
      >
        {notice && (
          <div className="ait-notice">
            {notice}
            <button onClick={() => setNotice("")}>×</button>
          </div>
        )}
{selectedOpenTrade ? (
  createPortal(
    (() => {
      const p =
        positions.find((x) => x.id === selectedOpenTrade.id) ||
        selectedOpenTrade;

      const livePrice = getPaperLivePrice(combinedLivePrices, p.symbol);
      const currentPrice = livePrice ?? Number(p.entry || 0);

      const chartData =
        getMarketCandles(liveCandles, [p.symbol]) || [];

      const rawPnl =
  Number(p.entry || 0) > 0 && currentPrice > 0
    ? Number(p.amount || 0) *
      Number(p.leverage || 1) *
      (p.side === "BUY"
        ? (currentPrice - Number(p.entry)) / Number(p.entry)
        : (Number(p.entry) - currentPrice) / Number(p.entry))
    : 0;

const isLiveTrade = p.tradeMode === "LIVE";

const pnl = isLiveTrade
  ? Math.max(-Number(p.amount || 0), rawPnl)
  : getConfiguredPaperPnl(p, clock, currentPrice).pnl;

const percent =
  Number(p.amount || 0) > 0
    ? (pnl / Number(p.amount)) * 100
    : 0;
      return (
        <section className="ait-panel ait-trade-detail-screen ait-trade-detail-overlay">

          <div className="ait-panelhead">
            <div>
              <h2>Trade Details</h2>
            </div>
            <button
              type="button"
              className="ait-smallbtn"
              onClick={() => {
                setSelectedOpenTrade(null);
                setShowCloseConfirm(false);
                setTab("Paper Trading");
              }}
            >
              Back to Open Positions
            </button>
          </div>
          <div className="ait-trade-detail-heading ait-detail-heading-compact">
  <div className="ait-detail-asset-info">
    <CoinMark symbol={p.symbol} />
    <div>
      <h2>{p.symbol}</h2>
    </div>
  </div>
  <b className={p.side === "BUY" ? "ait-up" : "ait-down"}>
    {p.side === "BUY" ? "BUY / LONG" : "SELL / SHORT"}
  </b>
</div>
          <div className="ait-detail-live-chart">
            {chartData.length > 0 ? (
              <CandleChart data={chartData} />
            ) : (
              <div className="ait-detail-chart-loading">
                Waiting for market data
              </div>
            )}
          </div>
          <div className="ait-panel ait-floating-panel ait-floating-panel-compact">
            <div className="ait-panelhead">
              <h2>Floating P/L</h2>
              <b className={pnl > 0 ? "ait-up" : pnl < 0 ? "ait-down" : ""}>
                {pnl < 0 ? "-" : "+"}${fmt(Math.abs(pnl))}
              </b>
            </div>
            <div className="ait-trade-detail-grid ait-compact-grid">
              <div>
                <small>Trade ID</small>
                <strong>{p.tradeCode || "—"}</strong>
              </div>
              <div>
                <small>Entry Time</small>
                <strong>
                  {p.openedAt
                    ? new Date(p.openedAt).toLocaleString()
                    : "—"}
                </strong>
              </div>
              <div>
                <small>Entry Price</small>
                <strong>${fmt(p.entry, 6)}</strong>
              </div>
              <div>
                <small>Current Market Price</small>
                <strong>${fmt(currentPrice, 6)}</strong>
              </div>
              <div>
                <small>Position Amount</small>
                <strong>${fmt(p.amount)}</strong>
              </div>
              <div>
                <small>Current P/L</small>
                <strong className={pnl > 0 ? "ait-up" : pnl < 0 ? "ait-down" : ""}>
                  {pnl < 0 ? "-" : "+"}${fmt(Math.abs(pnl))}
                </strong>
              </div>

              <div>
                <small>P/L Percentage</small>
                <strong className={percent < 0 ? "ait-down" : "ait-up"}>
                  {percent > 0 ? "+" : ""}
                  {fmt(percent, 2)}%
                </strong>
              </div>
              <div>
                <small>AI Confidence</small>
                <strong>
                  {p.aiConfidence ??
                    p.confidence ??
                    p.ai_confidence ??
                    "—"}
                </strong>
              </div>
              <div>
                <small>AI Signal</small>
                <strong>
                  {p.aiSignal ?? p.signal ?? p.ai_signal ?? "—"}
                </strong>
              </div>
              <div>
                <small>Stop Loss</small>
                <strong>${fmt(p.stopPrice, 6)}</strong>
              </div>
              <div>
                <small>Take Profit</small>
                <strong>${fmt(p.targetPrice, 6)}</strong>
              </div>
            </div>
          </div>
          <div className="ait-confirm-actions ait-detail-close-actions">
  <button
    type="button"
    className="ait-confirm-submit ait-close-red-button"
    onClick={() => setShowCloseConfirm(true)}
  >
    CLOSE POSITION
  </button>
  <small>Close the entire open position</small>
</div>
          {showCloseConfirm && (
            <div className="ait-confirm-overlay">
              <div className="ait-confirm-box ait-close-modal">

                <h2>Confirm Close Position</h2>

                <div className="ait-close-warning">
                  CONFIRMATION REQUIRED
                </div>

                <div className="ait-close-details">
                  <div className="ait-close-row">
                    <span>Market</span>
                    <strong>{p.symbol}</strong>
                  </div>

                  <div className="ait-close-row">
                    <span>Direction</span>
                    <strong>
  {p.side === "BUY" ? "BUY / LONG" : "SELL / SHORT"}
</strong>
                  </div>

                  <div className="ait-close-row">
                    <span>Current P/L</span>
                    <strong className={pnl > 0 ? "ait-up" : pnl < 0 ? "ait-down" : ""}>
                      {pnl < 0 ? "-" : "+"}${fmt(Math.abs(pnl))}
                    </strong>
                  </div>

                  <div className="ait-close-row">
                    <span>Closing Price</span>
                    <strong>${fmt(currentPrice, 6)}</strong>
                  </div>
                </div>

                <div className="ait-confirm-actions">
                  <button
                    type="button"
                    className="ait-confirm-cancel"
                    onClick={() => setShowCloseConfirm(false)}
                  >
                    CANCEL
                  </button>

                  <button
                    type="button"
                    className="ait-confirm-submit ait-close-red-button"
                    onClick={async () => {
                      await close(
                        p.id,
                        currentPrice > 0 ? currentPrice : undefined,
                        "MANUAL"
                      );
                    }}
                  >
                    CONFIRM CLOSE
                  </button>
                </div>

              </div>
            </div>
          )}

        </section>
      );
    })(),
    document.body
  )
     ) : null}
     {closedTradeReport &&
  createPortal(
    <div className="ait-closed-report-overlay">
      <div className="ait-closed-report">
        <div className="ait-closed-report-header">
          <div>
            <span className="ait-closed-report-kicker">TRADE EXECUTION REPORT</span>
            <h2>TRADE CLOSED</h2>
          </div>
          
<button
  type="button"
  className="ait-closed-report-dismiss"
  onClick={() => {
    setClosedTradeReport(null);
    setTab("Trade");
  }}
>
  CLOSE REPORT
</button>

        </div>

        <div className="ait-closed-report-result">
          <small>REALIZED PROFIT / LOSS</small>
          <strong
            className={
              Number(closedTradeReport.pnl) >= 0
                ? "ait-up"
                : "ait-down"
            }
          >
            {Number(closedTradeReport.pnl) >= 0 ? "+" : "-"}$
            {fmt(Math.abs(Number(closedTradeReport.pnl || 0)))}
          </strong>
          <span>
            {Number(closedTradeReport.pnl) >= 0 ? "PROFIT" : "LOSS"}
          </span>
        </div>

        <div className="ait-closed-report-section">
          <h3>TRADE SUMMARY</h3>
          <div className="ait-closed-report-grid">
            <div><small>Trade ID</small><strong>{closedTradeReport.trade_code || closedTradeReport.id || "—"}</strong></div>
            <div><small>Asset</small><strong>{closedTradeReport.symbol || "—"}</strong></div>
            <div>
  <small>Direction</small>
  <strong>
    {closedTradeReport.side === "BUY"
      ? "BUY / LONG"
      : closedTradeReport.side === "SELL"
        ? "SELL / SHORT"
        : "—"}
  </strong>
</div>
            <div><small>Investment</small><strong>${fmt(closedTradeReport.amount, 2)}</strong></div>
            <div><small>Position Size</small><strong>{fmt(closedTradeReport.qty, 6)}</strong></div>
            <div><small>Entry Price</small><strong>${fmt(closedTradeReport.entry_price, 6)}</strong></div>
            <div><small>Closing Price</small><strong>${fmt(closedTradeReport.exit_price, 6)}</strong></div>
            <div>
              <small>Recorded P/L</small>
              <strong className={Number(closedTradeReport.pnl) >= 0 ? "ait-up" : "ait-down"}>
                {Number(closedTradeReport.pnl) >= 0 ? "+" : "-"}$
                {fmt(Math.abs(Number(closedTradeReport.pnl || 0)))}
              </strong>
            </div>
            <div><small>Trading Fee</small><strong>${fmt(closedTradeReport.trading_fee, 6)}</strong></div>
            <div>
              <small>Return</small>
              <strong>
                {Number(closedTradeReport.amount) > 0
                  ? `${fmt((Number(closedTradeReport.pnl || 0) / Number(closedTradeReport.amount)) * 100, 2)}%`
                  : "—"}
              </strong>
            </div>
            <div><small>Status</small><strong className="ait-up">CLOSED</strong></div>
            <div><small>Exit Reason</small><strong>{closedTradeReport.exit_reason || "MANUAL"}</strong></div>
            <div><small>Open Time</small><strong>{closedTradeReport.opened_at ? new Date(closedTradeReport.opened_at).toLocaleString() : "—"}</strong></div>
            <div><small>Close Time</small><strong>{closedTradeReport.closed_at ? new Date(closedTradeReport.closed_at).toLocaleString() : "—"}</strong></div>
            <div>
              <small>Duration</small>
              <strong>
                {closedTradeReport.opened_at && closedTradeReport.closed_at
                  ? (() => {
                      const seconds = Math.max(
                        0,
                        Math.floor(
                          (new Date(closedTradeReport.closed_at).getTime() -
                            new Date(closedTradeReport.opened_at).getTime()) / 1000
                        )
                      );
                      const days = Math.floor(seconds / 86400);
                      const hours = Math.floor((seconds % 86400) / 3600);
                      const minutes = Math.floor((seconds % 3600) / 60);
                      const secs = seconds % 60;
                      return `${days ? `${days}d ` : ""}${hours}h ${minutes}m ${secs}s`;
                    })()
                  : "—"}
              </strong>
            </div>
          </div>
        </div>

        <div className="ait-closed-report-section">
          <h3>AI PERFORMANCE REPORT</h3>
          <div className="ait-closed-report-grid">
            <div><small>Entry Confidence</small><strong>{closedTradeReport.ai_confidence ?? "—"}</strong></div>
            <div><small>Strategy</small><strong>{closedTradeReport.strategy || "—"}</strong></div>
            <div><small>Result</small><strong>{Number(closedTradeReport.pnl) >= 0 ? "PROFIT" : "LOSS"}</strong></div>
            <div><small>Exit Reason</small><strong>{closedTradeReport.exit_reason || "MANUAL"}</strong></div>
          </div>
        </div>

        <div className="ait-closed-report-section">
          <h3>BALANCE SUMMARY</h3>
          <div className="ait-closed-report-grid">
            <div><small>Previous Funding Balance</small><strong>${fmt(closedTradeReport.previous_balance, 2)}</strong></div>
            <div><small>Position Investment</small><strong>${fmt(closedTradeReport.amount, 2)}</strong></div>
            <div><small>New Funding Balance</small><strong>${fmt(closedTradeReport.current_balance ?? closedTradeReport.balance_after, 2)}</strong></div>
          </div>
        </div>

        <div className="ait-closed-report-success">
          <strong>✓ Trade Successfully Closed</strong>
          <span>Your position has been closed and saved to trading history.</span>
        </div>

        <div className="ait-closed-report-actions">
          <button
            type="button"
            onClick={() => {
              setClosedTradeReport(null);
              setTab("Journal");
            }}
          >
            VIEW TRADE HISTORY
          </button>
          <button
            type="button"
            className="ait-closed-report-dismiss"
            onClick={() => {
  setClosedTradeReport(null);
  setTab("Trade");
}}
          >
            CLOSE REPORT
          </button>
        </div>
      </div>
    </div>,
    document.body
  )}
           </div>
        </>
       )}
          {tab === "Portfolio" && (
              <>
                <div className="ait-metrics">
                  {metric("Balance", `$${fmt(cash)}`, "Live account")}
                  {metric("Open positions", positions.length, "")}

                  <div
                    className={`ait-metric ${unrealized >= 0 ? "ait-profit" : "ait-loss"}`}
                  >
                    <small>Unrealized P/L</small>
                    <strong>
                      {unrealized >= 0 ? "+" : ""}${fmt(unrealized)}
                    </strong>
                    <span>Available prices</span>
                  </div>

                  <div
                    className={`ait-metric ${closed >= 0 ? "ait-profit" : "ait-loss"}`}
                  >
                    <small>Closed P/L</small>
                    <strong>
                      {closed >= 0 ? "+" : ""}${fmt(closed)}
                    </strong>
                    <span>Live journal</span>
                  </div>
                </div>
                         
<section className="ait-panel ait-equity-panel">
  <div className="ait-panelhead ait-equity-header">
    <div className="ait-equity-heading">
      <span className="ait-equity-icon">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
          <path
            d="M3 3V20H21"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M6 15L10 11L13 13L19 6"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M15 6H19V10"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <h2>Portfolio Equity Curve</h2>
    </div>

    <b className="ait-equity-value">${fmt(equity)}</b>
  </div>

  <p className="ait-disclaimer">Account equity</p>

  <EquityChart history={equityHistory} />

  <div className="ait-equity-market">
    <span>Market</span>
    <b>{marketDataQuality}</b>
  </div>
</section>           

<section className="ait-panel">
  <div className="ait-allocation-title">
    <span className="ait-allocation-icon">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
        <path
          d="M11 3.1A9 9 0 1 0 20.9 13H11V3.1Z"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
        <path
          d="M14 3.5A8 8 0 0 1 20.5 10H14V3.5Z"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
      </svg>
    </span>
    <h2>Portfolio allocation</h2>
  </div>

  {positions.length ? (
    positions.map((p) => (
      <div className="ait-position" key={p.id}>
        <div>
          <b>
            {p.symbol} · {p.side === "BUY" ? "BUY / LONG" : "SELL / SHORT"}
            <small>{p.tradeCode || "TRADE ID PENDING"}</small>
          </b>
          <small>
            {fmt(p.qty, 8)} units · Entry ${fmt(p.entry, 6)}
          </small>
        </div>
        <strong>${fmt(p.amount)}</strong>
      </div>
    ))
  ) : (
    <div className="ait-empty">Your portfolio is empty</div>
  )}
</section>
                <section className="ait-panel">
                  <CorrelationMatrix
                    markets={aiMarkets}
                    liveCandles={liveCandles}
                  />
                  <h2>Performance Analytics</h2>

                  <div className="ait-metrics ait-two">
                    {metric(
                      "Closed trades",
                      closedTrades.length,
                      "Completed positions",
                    )}
                    {metric(
                      "Win rate",
                      `${fmt(winRate, 1)}%`,
                      "Historical results",
                    )}
                    {metric(
                      "Average win",
                      `$${fmt(averageWin)}`,
                      "Winning positions",
                    )}
                    {metric(
                      "Average loss",
                      `$${fmt(averageLoss)}`,
                      "Losing positions",
                    )}
                    {metric(
                      "Current drawdown",
                      `${fmt(drawdown, 2)}%`,
                      "From recorded equity peak",
                    )}
                    {metric(
                      "Estimated open-position costs",
                      `$${fmt(estimatedRoundTripCost)}`,
                      "Illustrative fees and spread",
                    )}
                  </div>
                </section>
                <PerformanceAttribution journal={journal} />
              </>
            )}

      {tab === "Risk Center" && (
  <>
    <div className="ait-columns">
          <section className="ait-panel">
            <div className="ait-panelhead">
              <div>
                <h2>AI Risk Intelligence</h2>
                <p>Position sizing and risk analysis</p>
              </div>
              <b className="ait-paper">LIVE TRADE</b>
            </div>
<div className="ait-bot-control">

  <div className="ait-bot-info">
    <span>AI STATUS</span>

    <strong className={botRunning ? "ait-bot-running" : "ait-bot-stopped"}>
      {botRunning ? "● RUNNING" : "● STOPPED"}
    </strong>
  </div>

  {botRunning ? (

    <button
      className="ait-bot-stop"
      onClick={() => {
        setBotRunning(false);
        setNotice("AI Bot stopped");
      }}
    >
      STOP AI
    </button>

  ) : (

    <button
      className="ait-bot-start"
      disabled={
        !validRiskInputs ||
        !(price > 0) ||
        raw.length < 50 ||
        !(Number(amount) > 0) ||
        Number(amount) > cash
      }
      onClick={() => {
        botLastSignal.current = "WAIT";
        setBotRunning(true);
        setNotice("AI Bot started");
      }}
    >
      START AI
    </button>

  )}

</div>
            <div className="ait-metrics ait-two">
              {metric("Account", `$${fmt(equity)}`, "Total balance")}
              {metric("Maximum Planned Loss", validRiskInputs ? `$${fmt(riskCash)}` : "—", "At the selected stop distance")}
            </div>

            <h3>Risk Configuration</h3>

            <label>AI LIVE Trading Direction</label>

            <div className="ait-side">
              <button
                className={side === "BUY" ? "buy active" : "buy"}
                onClick={() => setSide("BUY")}
              >
                BUY / LONG
              </button>

              <button
                className={side === "SELL" ? "sell active" : "sell"}
                onClick={() => setSide("SELL")}
              >
                SELL / SHORT
              </button>
            </div>

            <label>Risk per idea (%)</label>
            <input
              type="number"
              min="0.1"
              max="5"
              step="0.1"
              value={risk}
              onChange={e => setRisk(e.target.value)}
            />

            <label>Stop Distance (%)</label>
            <input
              type="number"
              min="0.1"
              max="99.9"
              step="0.1"
              value={stop}
              onChange={e => setStop(e.target.value)}
            />

            <label>Target Distance (%)</label>
            <input
              type="number"
              min="0.1"
              max="99.9"
              step="0.1"
              value={target}
              onChange={e => setTarget(e.target.value)}
            />

            <h3>Position Analysis</h3>

            <div className="ait-metrics ait-two">
              {metric("Illustrative Position Value", validRiskInputs ? `$${fmt(positionValue)}` : "—", "Calculated from planned loss and stop distance")}
              {metric("Potential Profit", validRiskInputs ? `$${fmt(potentialProfit)}` : "—", "If target is reached, before costs")}
              {metric("Reward / Risk", validRiskInputs ? `1 : ${fmt(rr)}` : "—", "Target distance divided by stop distance")}
              {metric("Estimated Units", validRiskInputs && price > 0 ? fmt(estimatedUnits, 8) : "—", "Based on current displayed price")}
              {metric("Recent ATR", atr > 0 ? fmt(atr, 6) : "—", "Average True Range · 14 periods")}
              {metric("ATR / Price", atrPercent > 0 ? `${fmt(atrPercent, 3)}%` : "—", "Recent volatility reference")}
            </div>

            <div className="ait-callout">
              <b>Risk Intelligence Assessment</b>
              <p>{riskExplanation}</p>

             
<div className="ait-row">
  <span>Assessment</span>
  <b className={
    riskAssessment === "Within configured risk limits"
      ? "ait-value-green"
      : "ait-value-orange"
  }>
    {riskAssessment}
  </b>
</div>

<div className="ait-row">
  <span>Stop / ATR ratio</span>
  <b className={
    validRiskInputs && stopAtrRatio > 0
      ? stopAtrRatio > 3
        ? "ait-value-red"
        : stopAtrRatio > 1.5
          ? "ait-value-orange"
          : "ait-value-green"
      : "ait-value-neutral"
  }>
    {validRiskInputs && stopAtrRatio > 0
      ? `${fmt(stopAtrRatio, 2)}x`
      : "Unavailable"}
  </b>
</div>

<div className="ait-row">
  <span>Current market</span>
  <b className="ait-value-cyan">{sym}</b>
</div>

<div className="ait-row">
  <span>Current price</span>
  <b className="ait-value-blue">
    {price > 0 ? fmt(price, 6) : "Unavailable"}
  </b>
</div>
            </div>

            <button className="ait-primary" onClick={applyRiskToPaper}>
              Use Calculator in AI LIVE Trading
            </button>
          </section>

          <section className="ait-panel">
            <h2>Professional Risk Checklist</h2>

            {[
              "Understand the maximum planned loss",
              "Compare stop distance with recent volatility",
              "Check reward-to-risk ratio",
              "Review market data quality",
              "Use AI LIVE only"
            ].map(x => (
              <div className="ait-check" key={x}>
                ✓ <span>{x}</span>
              </div>
            ))}
          </section>
               </div>

        <RiskAnalyticsPanel
  positions={positions}
  cash={cash}
  price={price}
  sym={sym}
  markets={aiMarkets}
  livePrices={livePrices}
/>

<RiskPerformancePanel
  equityHistory={equityHistory}
  journal={journal}
  equity={equity}
  cash={cash}
  unrealized={unrealized}
  closed={closed}
  drawdown={drawdown}
  dailyNetPnl={dailyNetPnl}
  positions={positions}
/>

<RiskPortfolioAnalytics
  positions={positions}
  livePrices={combinedLivePrices}
  markets={aiMarkets}
/>

<AdvancedRiskEngine
  positions={positions}
  livePrices={combinedLivePrices}
  liveCandles={liveCandles}
  candles={raw}
  sym={sym}
  equity={equity}
  peakEquity={peakEquity}
/>
<HistoricalRiskModel
  sym={sym}
  candles={raw}
  liveCandles={liveCandles}
  equity={equity}
/>
  </>
      )}

      {tab === "Journal" && (
  <section className="ait-panel ait-history-panel">

    <div className="ait-panelhead">
      <div>
        <h2>AI Trading History</h2>
    
      </div>

      <button
        type="button"
        className="ait-smallbtn"
        onClick={exportPaperHistory}
      >
        Export CSV
      </button>
            <button
        type="button"
        className="ait-smallbtn"
        onClick={exportPaperHistoryPDF}
      >
        Export PDF
      </button>
    </div>

    {/* PERFORMANCE SUMMARY */}

    <div className="ait-metrics ait-two">

      <div className="ait-metric">
        <small>Closed Trades</small>
        <strong>{closedHistory.length}</strong>
        <span>Completed AI trade positions</span>
      </div>

      <div className="ait-metric ait-profit">
        <small>Winning Trades</small>
        <strong>{historyWins.length}</strong>
        <span>Positive P/L</span>
      </div>

      <div className="ait-metric ait-loss">
        <small>Losing Trades</small>
        <strong>{historyLosses.length}</strong>
        <span>Negative P/L</span>
      </div>

      <div className="ait-metric">
        <small>Win Rate</small>
        <strong>{fmt(historyWinRate, 1)}%</strong>
        <span>Historical AI results</span>
      </div>

      <div className={`ait-metric ${historyNetPnl >= 0 ? "ait-profit" : "ait-loss"}`}>
        <small>Net P/L</small>
        <strong>
          {historyNetPnl >= 0 ? "+" : "-"}$
          {fmt(Math.abs(historyNetPnl))}
        </strong>
        <span>Closed positions only</span>
      </div>

      <div className="ait-metric">
        <small>Total Journal Events</small>
        <strong>{journal.length}</strong>
        <span>Open and close records</span>
      </div>

    </div>

    {/* FILTERS */}

    <div className="ait-history-toolbar">

      <input
        type="text"
        value={journalSearch}
        onChange={e => setJournalSearch(e.target.value)}
        placeholder="Search market, side or reason..."
      />

      <select
        value={journalFilter}
        onChange={e => setJournalFilter(e.target.value)}
      >
        <option value="ALL">All Events</option>
        <option value="OPEN">Open Events</option>
        <option value="CLOSE">Close Events</option>
      </select>

    </div>

    {/* HISTORY TABLE */}

    {filteredJournal.length > 0 ? (

      <div className="ait-tablewrap">

        <table className="ait-history-table">

          <thead>
            <tr>
             <th>Event</th>
             <th>Trade ID</th>
             <th>Market</th>
              <th>Side</th>
              <th>Entry Price</th>
              <th>Exit Price</th>
              <th>Amount</th>
              <th>P/L</th>
              <th>Reason</th>
              <th>Date & Time</th>
            </tr>
          </thead>

          <tbody>

            {filteredJournal.map(item => (

              <tr key={item.id}>

                <td>
                  <span className={
                    item.type === "CLOSE"
                      ? "ait-history-close"
                      : "ait-history-open"
                  }>
                    {item.type}
                  </span>
                               </td>

                <td>
                  <strong className="ait-trade-code">
                    {item.tradeCode || "—"}
                  </strong>
                </td>

                <td>{item.symbol}</td>

                <td>
                  {item.side === "BUY" ? "BUY / LONG" : "SELL / SHORT"}
                </td>
                <td>
                  {fmt(
                    item.entryPrice ?? item.price,
                    6
                  )}
                </td>

                <td>
                  {item.type === "CLOSE"
                    ? fmt(item.price, 6)
                    : "—"}
                </td>

                <td>${fmt(item.amount)}</td>

                <td>
                  {item.type === "CLOSE" ? (
                    <strong className={
                      Number(item.pnl) >= 0
                        ? "ait-up"
                        : "ait-down"
                    }>
                      {Number(item.pnl) >= 0 ? "+" : "-"}$
                      {fmt(Math.abs(Number(item.pnl)))}
                    </strong>
                  ) : (
                    "—"
                  )}
                </td>

                <td>
                  {item.reason || "—"}
                </td>

                <td>
                  {item.time
                    ? new Date(item.time).toLocaleString()
                    : "—"}
                </td>

              </tr>

            ))}

          </tbody>

        </table>

      </div>

    ) : (

      <div className="ait-empty">
        {journal.length
          ? "No records match your search or filter."
          : "No AI trading activity recorded yet."}
      </div>

    )}

  </section>
)}
            {tab === "Overview" && (
              <>
                <div className="ait-metrics">
                  {metric(
                    "Selected market",
                    `${asset?.name || sym} · ${sym}`,
                    asset?.kind || "Market",
                  )}
                  {metric(
                    "Last price",
                    price ? fmt(price, 6) : "Unavailable",
                    asset?.pair || sym,
                  )}
                  {metric(
                    "Trend",
                    a20 != null && a50 != null
                      ? a20 > a50
                        ? "Bullish"
                        : "Bearish"
                      : "Insufficient data",
                    "EMA 20 / EMA 50",
                  )}
                  {metric(
                    "Indicator agreement",
                    `${agreement}%`,
                    "Indicator votes, not profit probability",
                  )}
                </div>
               <section className="ait-panel ait-feed-health">
  <div className="ait-panelhead">
    <div>
      <h3>🧠 Market AI Analysis</h3>
      <p>Market-specific AI direction and signal strength</p>
    </div>
    <b className="ait-paper">AI LIVE SCANNER</b>
  </div>

  <div className="ait-feed-grid">
    {scanner.map((mkt) => {
      const signal = String(mkt.signal || "WAIT").toUpperCase();

      const signalClass =
        signal === "BUY"
          ? "ait-signal-buy"
          : signal === "SELL"
            ? "ait-signal-sell"
            : "ait-signal-wait";

      const signalLabel =
        signal === "BUY"
          ? "BUY / LONG"
          : signal === "SELL"
            ? "SELL / SHORT"
            : "WAIT";

      return (
        <div className="ait-feed-item" key={mkt.symbol}>
          <div className="ait-feed-coin">
            <CoinMark symbol={mkt.symbol} />

            <div>
              <strong>{mkt.name || mkt.symbol}</strong>
              <small>{mkt.symbol}</small>
            </div>
          </div>

          <div className="ait-feed-signal">
            <b className={signalClass}>
              {signalLabel}
            </b>

            <small>
              {mkt.agreement != null
                ? `${mkt.agreement}% agreement`
                : "Agreement unavailable"}
            </small>
          </div>
        </div>
      );
    })}
  </div>
</section>
                <section className="ait-panel">
                  <div className="ait-panelhead">
                    <div>
                      <h2>
                        {asset?.name || sym} <span>{sym}</span>
                      </h2>
                      <b className={change >= 0 ? "ait-up" : "ait-down"}>
                        {price ? fmt(price, 6) : "Price unavailable"}
                        {price && ` ${change >= 0 ? "+" : ""}${fmt(change)}%`}
                      </b>
                    </div>

                    <div className="ait-tf">
                      {TF.map((t) => (
                        <button
                          key={t}
                          className={timeframe === t ? "active" : ""}
                          onClick={() => onTimeframeChange(t)}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="ait-tools">
                    <label>
                      <input
                        type="checkbox"
                        checked={show20}
                        onChange={(e) => setShow20(e.target.checked)}
                      />
                      EMA 20
                    </label>

                    <label>
                      <input
                        type="checkbox"
                        checked={show50}
                        onChange={(e) => setShow50(e.target.checked)}
                      />
                      EMA 50
                    </label>

                    <label>
                      <input
                        type="checkbox"
                        checked={showBB}
                        onChange={(e) => setShowBB(e.target.checked)}
                      />
                      Bollinger Bands
                    </label>

                    <label>
                      <input
                        type="checkbox"
                        checked={volume}
                        onChange={(e) => setVolume(e.target.checked)}
                      />
                      Volume
                    </label>
                  </div>

                  <CandleChart
                    data={data}
                    e20={show20 ? e20 : null}
                    e50={show50 ? e50 : null}
                    bb={showBB ? bb : null}
                    volume={volume}
                  />

                  <IndicatorChart
                    title="RSI · 14 Period"
                    lines={[{ name: "RSI 14", values: rsi, color: "#a78bfa" }]}
                    min={0}
                    max={100}
                  />

                  <IndicatorChart
                    title="MACD · 12 / 26 / 9"
                    lines={[
                      { name: "MACD", values: macd.line, color: "#38bdf8" },
                      { name: "Signal", values: macd.signal, color: "#f5c451" },
                    ]}
                  />

                  <div className="ait-legend">
                    <span>● Bull candle</span>
                    <span>● Bear candle</span>
                    <span>━ EMA 20</span>
                    <span>━ EMA 50</span>
                    <span>━ Bollinger Bands</span>
                  </div>
                </section>

                <div className="ait-columns">
                  <section className="ait-panel">
                    <div className="ait-panelhead">
                      <h2>Indicator intelligence</h2>
                      <b className={`ait-signal ${signal.toLowerCase()}`}>
                        {signal}
                      </b>
                    </div>

                    <div className="ait-indicators">
                      {[
                        [
                          "RSI (14)",
                          fmt(r, 1),
                          r == null
                            ? "Insufficient candles"
                            : r < 30
                              ? "Oversold zone"
                              : r > 70
                                ? "Overbought zone"
                                : "Neutral zone",
                          r == null
                            ? "ait-value-neutral"
                            : r < 30
                              ? "ait-value-orange"
                              : r > 70
                                ? "ait-value-red"
                                : "ait-value-blue",
                        ],
                        [
                          "MACD",
                          fmt(m, 5),
                          m > ms ? "Above signal line" : "Below signal line",
                          m > ms ? "ait-value-green" : "ait-value-red",
                        ],
                        [
                          "EMA 20",
                          fmt(a20, 6),
                          "Short-term reference",
                          "ait-value-blue",
                        ],
                        [
                          "EMA 50",
                          fmt(a50, 6),
                          "Longer-term reference",
                          "ait-value-purple",
                        ],
                        [
                          "Bollinger upper",
                          fmt(last(bb)?.upper, 6),
                          "20-period, 2 SD",
                          "ait-value-orange",
                        ],
                        [
                          "Bollinger lower",
                          fmt(last(bb)?.lower, 6),
                          "20-period, 2 SD",
                          "ait-value-cyan",
                        ],
                      ].map((x) => (
                        <div key={x[0]}>
                          <small>{x[0]}</small>
                          <b className={x[3]}>{x[1]}</b>
                          <span>{x[2]}</span>
                        </div>
                      ))}
                    </div>
                  </section>

                  <section className="ait-panel">
                    <h2>Analysis summary</h2>

                    <div className="ait-row">
                      <span>Trend</span>
                      <b
                        className={
                          a20 != null && a50 != null
                            ? a20 > a50
                              ? "ait-value-green"
                              : "ait-value-red"
                            : "ait-value-neutral"
                        }
                      >
                        {a20 != null && a50 != null
                          ? a20 > a50
                            ? "Bullish"
                            : "Bearish"
                          : "Insufficient data"}
                      </b>
                    </div>

                    <div className="ait-row">
                      <span>Agreement</span>
                      <b
                        className={
                          agreement >= 60
                            ? "ait-value-green"
                            : agreement >= 30
                              ? "ait-value-orange"
                              : "ait-value-red"
                        }
                      >
                        {agreement}%
                      </b>
                    </div>

                    <div className="ait-row">
                      <b className="ait-value-cyan">{status}</b>
                    </div>

                    <div className="ait-callout">
                      <b>AI Market Assessment</b>
                      <p>{demoAssessment.explanation}</p>

                      <div className="ait-row">
                        <span>AI Signal</span>
                        <b
                          className={`ait-signal ${demoAssessment.signal.toLowerCase()}`}
                        >
                          {demoAssessment.signal}
                        </b>
                      </div>

                      <div className="ait-row">
                        <span>Trend</span>
                        <b
                          className={
                            demoAssessment.trend === "Bullish"
                              ? "ait-value-green"
                              : demoAssessment.trend === "Bearish"
                                ? "ait-value-red"
                                : "ait-value-neutral"
                          }
                        >
                          {demoAssessment.trend}
                        </b>
                      </div>

                      <div className="ait-row">
                        <span>RSI condition</span>
                        <b className="ait-value-orange">{demoAssessment.rsi}</b>
                      </div>

                      <div className="ait-row">
                        <span>Momentum</span>
                        <b
                          className={
                            demoAssessment.momentum === "Positive"
                              ? "ait-value-green"
                              : demoAssessment.momentum === "Negative"
                                ? "ait-value-red"
                                : "ait-value-neutral"
                          }
                        >
                          {demoAssessment.momentum}
                        </b>
                      </div>

                      <div className="ait-row">
                        <span>Indicator agreement</span>
                        <b
                          className={
                            demoAssessment.agreement >= 60
                              ? "ait-value-green"
                              : demoAssessment.agreement >= 30
                                ? "ait-value-orange"
                                : "ait-value-red"
                          }
                        >
                          {demoAssessment.agreement}%
                        </b>
                      </div>
                    </div>
                  </section>
                </div>
              </>
            )}
            {tab === "AI Insights" && (
              <div className="ait-columns">
                <section className="ait-panel">
                  <div className="ait-panelhead">
                    <h2>AI Market Intelligence</h2>
                    <b className={`ait-signal ${signal.toLowerCase()}`}>
                      {signal}
                    </b>
                  </div>

                  <div className="ait-metrics ait-two">
                    <div className="ait-metric">
                      <small>Market</small>
                      <strong className="ait-value-cyan">{sym}</strong>
                      <span>Selected instrument</span>
                    </div>

                    <div className="ait-metric">
                      <small>Current price</small>
                      <strong className="ait-value-blue">
                        {price ? fmt(price, 6) : "Unavailable"}
                      </strong>
                      <span>Current</span>
                    </div>

                    <div className="ait-metric">
                      <small>RSI</small>
                      <strong
                        className={
                          r == null
                            ? "ait-value-neutral"
                            : r < 30
                              ? "ait-value-orange"
                              : r > 70
                                ? "ait-value-red"
                                : "ait-value-blue"
                        }
                      >
                        {fmt(r, 2)}
                      </strong>
                      <span>RSI</span>
                    </div>

                    <div className="ait-metric">
                      <small>MACD</small>
                      <strong
                        className={m >= 0 ? "ait-value-green" : "ait-value-red"}
                      >
                        {fmt(m, 6)}
                      </strong>
                      <span>MACD line</span>
                    </div>

                    <div className="ait-metric">
                      <small>Support</small>
                      <strong className="ait-value-green">
                        {support ? fmt(support, 6) : "Unavailable"}
                      </strong>
                    </div>

                    <div className="ait-metric">
                      <small>Resistance</small>
                      <strong className="ait-value-orange">
                        {resistance ? fmt(resistance, 6) : "Unavailable"}
                      </strong>
                    </div>
                  </div>

                  <h3>Indicator Explanation</h3>

                  {signalReasons.map((item) => (
                    <div className="ait-row" key={item.name}>
                      <span>{item.name}</span>
                      <b
                        className={
                          item.result === "Bullish" ||
                          item.result === "Positive momentum" ||
                          item.result === "Above EMA 20"
                            ? "ait-value-green"
                            : item.result === "Bearish" ||
                                item.result === "Negative momentum" ||
                                item.result === "Below EMA 20"
                              ? "ait-value-red"
                              : "ait-value-orange"
                        }
                      >
                        {item.result}
                      </b>
                    </div>
                  ))}

                  <div className="ait-callout">
                    <b>Signal Interpretation</b>
                    <div className="ait-row">
                      <span>Indicator agreement</span>
                      <b
                        className={
                          agreement >= 60
                            ? "ait-value-green"
                            : agreement >= 30
                              ? "ait-value-orange"
                              : "ait-value-red"
                        }
                      >
                        {agreement}%
                      </b>
                    </div>

                    <div className="ait-row">
                      <span>Trend</span>
                      <b
                        className={
                          a20 != null && a50 != null
                            ? a20 > a50
                              ? "ait-value-green"
                              : "ait-value-red"
                            : "ait-value-neutral"
                        }
                      >
                        {a20 != null && a50 != null
                          ? a20 > a50
                            ? "Bullish"
                            : "Bearish"
                          : "Unavailable"}
                      </b>
                    </div>

                    <div className="ait-row">
                      <span>Momentum</span>
                      <b
                        className={
                          demoAssessment.momentum === "Positive"
                            ? "ait-value-green"
                            : demoAssessment.momentum === "Negative"
                              ? "ait-value-red"
                              : "ait-value-orange"
                        }
                      >
                        {demoAssessment.momentum}
                      </b>
                    </div>
                  </div>
                </section>
                
<section className="ait-panel ait-market-structure">
  <div className="ait-market-heading">
    <div className="ait-market-title">
      <span className="ait-market-icon">◈</span>
      <div>
        <h2>Market Structure</h2>
        <p>Technical market overview</p>
      </div>
    </div>
    <span className="ait-market-live">LIVE DATA</span>
  </div>

  <div className="ait-market-grid">
    <div className="ait-market-stat support">
      <span className="ait-stat-icon">↗</span>
      <span className="ait-stat-label">Recent Support</span>
      <b>{fmt(support, 6)}</b>
    </div>

    <div className="ait-market-stat resistance">
      <span className="ait-stat-icon">↘</span>
      <span className="ait-stat-label">Recent Resistance</span>
      <b>{fmt(resistance, 6)}</b>
    </div>

    <div className="ait-market-stat atr">
      <span className="ait-stat-icon">⌁</span>
      <span className="ait-stat-label">ATR</span>
      <b>{fmt(atr, 6)}</b>
    </div>

    <div className="ait-market-stat atr-percent">
      <span className="ait-stat-icon">%</span>
      <span className="ait-stat-label">ATR Percentage</span>
      <b>{fmt(atrPercent, 3)}%</b>
    </div>

    <div className="ait-market-stat quality">
      <span className="ait-stat-icon">◉</span>
      <span className="ait-stat-label">Market Data Quality</span>
      <b>{marketDataQuality}</b>
    </div>

    <div className="ait-market-stat candles">
      <span className="ait-stat-icon">▥</span>
      <span className="ait-stat-label">Candle Count</span>
      <b>{data.length}</b>
    </div>
  </div>

  <div className="ait-callout ait-research-note">
    <span className="ait-research-icon">✦</span>
    <div>
      <b>Research Note</b>
      <p>Market structure and volatility metrics based on recent candle data.</p>
    </div>
  </div>
</section>

                
<section className="ait-panel ait-regime-panel ait-regime-pro">
  <div className="ait-regime-brand">
    <div className="ait-regime-brand-icon">◈</div>
    <div className="ait-regime-brand-text">
      <span><i /> AI LIVE INTELLIGENCE</span>
    </div>
    <b className="ait-paper">RESEARCH MODE</b>
  </div>

  <div className="ait-regime-heading">
    <h2>Market Regime Intelligence</h2>
  </div>

  <div className="ait-metrics ait-two ait-regime-metrics">
    <div className="ait-metric ait-regime-card regime-trend">
      <span className="ait-regime-card-icon">↘</span>
      <small>Market Regime</small>
      <strong>{researchRegime.trendState}</strong>
    </div>

    <div className="ait-metric ait-regime-card regime-strength">
      <span className="ait-regime-card-icon">◉</span>
      <small>Trend Strength Index</small>
      <strong>{fmt(researchRegime.trendStrength, 2)}</strong>
    </div>

    <div className="ait-metric ait-regime-card regime-volatility">
      <span className="ait-regime-card-icon">⌁</span>
      <small>Volatility Regime</small>
      <strong>{researchRegime.volatilityState}</strong>
    </div>

    <div className="ait-metric ait-regime-card regime-momentum">
      <span className="ait-regime-card-icon">⇣</span>
      <small>Momentum Regime</small>
      <strong>{researchRegime.momentumState}</strong>
    </div>
  </div>

  <div className="ait-risk-graph-panel ait-regime-monitor">
    <div className="ait-panelhead">
      <div>
        <h3>Trend Strength Monitor</h3>
        <small>Directional strength measurement</small>
      </div>
      <strong>{fmt(researchRegime.trendStrength, 2)} <span>/ 100</span></strong>
    </div>

    <div className="ait-regime-track">
      <div
        className="ait-regime-fill"
        style={{
          width: `${Math.max(0, Math.min(100, Number(researchRegime.trendStrength) || 0))}%`,
        }}
      />
    </div>

    <div className="ait-graph-footer">
      <span>Weak</span>
      <span>Moderate</span>
      <span>Strong</span>
    </div>
  </div>

 
<div className="ait-regime-stats-grid">
  <div className="ait-regime-stat">
    <span className="ait-regime-stat-label">Recent range</span>
    <strong className="ait-regime-stat-value">
      {researchRegime.rangePercent == null
        ? "Unavailable"
        : `${fmt(researchRegime.rangePercent, 3)}%`}
    </strong>
    <small className="ait-regime-stat-caption">Price range</small>
  </div>

  <div className="ait-regime-stat">
    <span className="ait-regime-stat-label">ATR percentage</span>
    <strong className="ait-regime-stat-value ait-stat-blue">
      {fmt(researchRegime.volatility, 3)}%
    </strong>
    <small className="ait-regime-stat-caption">Market volatility</small>
  </div>

  <div className="ait-regime-stat">
    <span className="ait-regime-stat-label">Available candle history</span>
    <strong className="ait-regime-stat-value ait-stat-purple">
      {researchRegime.candleCount}
    </strong>
    <small className="ait-regime-stat-caption">Candles loaded</small>
  </div>

  <div className="ait-regime-stat">
    <span className="ait-regime-stat-label">Research data status</span>
    <strong className="ait-regime-status">
      <span className="ait-regime-status-dot"></span>
      {researchRegime.dataStatus}
    </strong>
    <small className="ait-regime-stat-caption">Data availability</small>
  </div>
</div>


  <div className="ait-callout ait-regime-interpretation">
    <div className="ait-interpretation-icon">✦</div>
    <div>
      <b>Research Interpretation</b>
      <p>
        {researchRegime.trendState === "Unavailable"
          ? "Trend analysis is unavailable because the required price or EMA data is missing."
          : researchRegime.trendState === "Sideways"
            ? "The selected market currently shows limited separation between EMA 20 and EMA 50."
            : researchRegime.trendState === "Bullish Trend"
              ? "EMA structure currently shows a bullish directional bias"
              : "EMA structure currently shows a bearish directional bias"}
      </p>
    </div>
  </div>
</section>

              </div>
            )}
               {tab === "Risk Center" && (   
                <>
              <div className="ait-columns">
                <section className="ait-panel">
                  <div className="ait-panelhead">
                    <div>
                      <h2>Smart Price Alert</h2>
                      <p>Market price threshold monitoring</p>
                    </div>

                    <button
                      type="button"
                      className={
                        alertsEnabled ? "ait-bot-stop" : "ait-bot-start"
                      }
                      onClick={() => {
                        setAlertsEnabled((value) => !value);
                      }}
                    >
                      {alertsEnabled ? "ALERTS ON" : "ALERTS OFF"}
                    </button>
                  </div>

                  <label>Alert direction</label>

                  <select
                    value={priceAlertDirection}
                    onChange={(e) => setPriceAlertDirection(e.target.value)}
                    disabled={!alertsEnabled}
                  >
                    <option value="ABOVE">Price rises above</option>
                    <option value="BELOW">Price falls below</option>
                  </select>

                  <label>Target price for {sym}</label>

                  <input
                    type="number"
                    min="0"
                    value={priceAlertTarget}
                    onChange={(e) => setPriceAlertTarget(e.target.value)}
                    placeholder="Enter target price"
                    disabled={!alertsEnabled}
                  />

                  <div className="ait-row">
                    <span>Current price</span>
                    <b>{price > 0 ? fmt(price, 6) : "Unavailable"}</b>
                  </div>

                  <div className="ait-row">
                    <span>Alert condition</span>
                    <b>
                      {!alertsEnabled
                        ? "Alerts disabled"
                        : priceAlertTriggered
                          ? "TARGET REACHED"
                          : "Monitoring"}
                    </b>
                  </div>

                  <button
                    className="ait-primary"
                    onClick={() => {
                      setPriceAlertTarget("");
                      setNotice("Price alert cleared.");
                    }}
                  >
                    Clear Price Alert
                  </button>
                </section>

                <section className="ait-panel">
                  <h2>Position Monitoring</h2>

                  <div className="ait-row">
                    <span>Price alert target</span>
                    <b>
                      {Number(priceAlertTarget) > 0
                        ? fmt(priceAlertTarget, 6)
                        : "Not configured"}
                    </b>
                  </div>

                  {activePositionAlerts.length ? (
                    activePositionAlerts.map((p) => (
                      <div className="ait-position" key={p.id}>
                        <div>
                          <b>
                            {p.symbol} · {p.side === "BUY" ? "BUY / LONG" : "SELL / SHORT"}
                          </b>
                          <small>Current: {fmt(p.currentPrice, 6)}</small>
                          <small>Stop Loss: {fmt(p.stopPrice, 6)}</small>
                          <small>Take Profit: {fmt(p.targetPrice, 6)}</small>
                        </div>

                        <strong>{p.status}</strong>
                      </div>
                    ))
                  ) : (
                    <div className="ait-empty">
                      No open positions to monitor
                    </div>
                  )}
                </section>
              </div>
                 <div className="ait-columns">
                <section className="ait-panel">
                  <h2>Risk Alerts</h2>

                  <div className="ait-row">
                    <span>Daily P/L</span>
                    <b className={dailyNetPnl >= 0 ? "ait-up" : "ait-down"}>
                      {dailyNetPnl >= 0 ? "+" : ""}${fmt(dailyNetPnl)}
                    </b>
                  </div>

                  <div className="ait-row">
                    <span>Daily loss limit</span>
                    <b>${fmt(dailyLossLimit)}</b>
                  </div>

                  <div className="ait-row">
                    <span>Risk status</span>
                    <b>{dailyRiskWarning}</b>
                  </div>

                  <div className="ait-row">
                    <span>Market data</span>
                    <b>{marketDataQuality}</b>
                  </div>
                </section>
                <section className="ait-panel ait-alert-history">
                  <div className="ait-panelhead">
                    <div>
                      <h2>Alert Event History</h2>
                      <p>Recently triggered dashboard events</p>
                    </div>

                    <button
                      type="button"
                      className="ait-secondary"
                      onClick={() => setAlertHistory([])}
                    >
                      Clear History
                    </button>
                  </div>

                  <div className="ait-metrics ait-three">
                    <div className="ait-metric">
                      <span>Total Events</span>
                      <strong>{alertHistory.length}</strong>
                      <small>Saved alert records</small>
                    </div>

                    <div className="ait-metric">
                      <span>Price Alerts</span>
                      <strong>
                        {
                          alertHistory.filter((item) => item.type === "PRICE")
                            .length
                        }
                      </strong>
                      <small>Price threshold events</small>
                    </div>

                    <div className="ait-metric">
                      <span>Monitoring</span>
                      <strong>{alertsEnabled ? "ACTIVE" : "PAUSED"}</strong>
                      <small>Dashboard alert status</small>
                    </div>
                  </div>

                  <div className="ait-alert-history-list">
                    {alertHistory.length === 0 ? (
                      <div className="ait-empty">No alert</div>
                    ) : (
                      alertHistory.map((item) => (
                        <div className="ait-alert-history-item" key={item.id}>
                          <div className="ait-alert-history-icon">
                            <span>●</span>
                          </div>

                          <div className="ait-alert-history-content">
                            <strong>{item.message}</strong>
                            <small>
                              {item.symbol} · {item.type} · {item.status}
                            </small>
                            <small>
                              {new Date(item.time).toLocaleString()}
                            </small>
                          </div>

                          <b className="ait-paper">TRIGGERED</b>
                        </div>
                      ))
                    )}
                  </div>
                </section>
                 </div>
                   </>
                )}

             {tab === "Settings" && (
              <div className="ait-columns">
                <section className="ait-panel">
                  <div className="ait-panelhead">
                    <div>
                      <h2>AI Trading Settings</h2>
                      <p>Configure your trading environment</p>
                    </div>

                    <b className="ait-paper">AI LIVE TRADE</b>
                  </div>
                  <label>Maximum open positions</label>
                                    <div className="setting-value">
                    Unlimited Open Positions
                  </div>
                  <label>Daily realized loss limit (USD)</label>
                  <input
                    type="number"
                    min="1"
                    max="1000000"
                    step="1"
                    value={dailyLossLimit}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setDailyLossLimit(
                        e.target.value === ""
                          ? ""
                          : Math.min(1000000, Math.max(1, v)),
                      );
                    }}
                  />
                </section>

                <section className="ait-panel">
                  <h2>Estimated Cost Settings</h2>

                  <label>Fee per side (basis points)</label>
                  <input
                    type="number"
                    min="0"
                    max="1000"
                    step="1"
                    value={feeBps}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setFeeBps(
                        e.target.value === ""
                          ? ""
                          : Math.min(1000, Math.max(0, v)),
                      );
                    }}
                  />

                  <label>Estimated spread (basis points)</label>
                  <input
                    type="number"
                    min="0"
                    max="1000"
                    step="1"
                    value={spreadBps}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setSpreadBps(
                        e.target.value === ""
                          ? ""
                          : Math.min(1000, Math.max(0, v)),
                      );
                    }}
                  />

                  <div className="ait-row">
                    <span>Estimated round-trip cost rate</span>
                    <b>
                      {fmt((Number(feeBps) * 2 + Number(spreadBps)) / 100, 3)}%
                    </b>
                  </div>
                </section>

                <section className="ait-panel">
                  <h2>Alert Preferences</h2>

                  <label className="ait-setting-toggle">
                    <input
                      type="checkbox"
                      checked={alertsEnabled}
                      onChange={(e) => setAlertsEnabled(e.target.checked)}
                    />
                    Enable dashboard alerts
                  </label>

                  <div className="ait-row">
                    <span>Alert status</span>
                    <b>{alertsEnabled ? "Enabled" : "Disabled"}</b>
                  </div>

                  <div className="ait-row">
                    <span>Price alert target</span>
                    <b>
                      {Number(priceAlertTarget) > 0
                        ? fmt(priceAlertTarget, 6)
                        : "Not configured"}
                    </b>
                  </div>
                </section>

                <section className="ait-panel">
                  <h2>Current Configuration</h2>

                  <div className="ait-row">
  <span>AI LIVE open positions</span>
  <b className="ait-value-green">UNLIMITED</b>
</div>

                  <div className="ait-row">
                    <span>Daily loss limit</span>
                    <b>${fmt(dailyLossLimit)}</b>
                  </div>

                  <div className="ait-row">
                    <span>Fee per side</span>
                    <b>{fmt(Number(feeBps) / 100, 3)}%</b>
                  </div>

                  <div className="ait-row">
                    <span>Estimated spread</span>
                    <b>{fmt(Number(spreadBps) / 100, 3)}%</b>
                  </div>

                  <div className="ait-row">
                    <span>Dashboard alerts</span>
                    <b>{alertsEnabled ? "On" : "Off"}</b>
                  </div>

                  <button className="ait-smallbtn" onClick={resetSettings}>
                    Restore Default Settings
                                   </button>
               </section>
           </div>
            )}
            </div>
           );
          }