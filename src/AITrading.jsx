
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./AITrading.css";

const TF = ["1m", "5m", "15m", "30m", "1h", "4h", "1D"];

const NAV_GROUPS = [
  {
    title: "WORKSPACE",
    items: [
      { id: "Overview", label: "Overview", icon: "◫" },
      { id: "Market AI Intelligence", label: "Market AI Intelligence", icon: "◈" },
      { id: "AI Scanner", label: "AI Scanner", icon: "⌕" },
      { id: "Pro Terminal", label: "PRO TERMINAL", icon: "◉" },
      { id: "Market AI Analysis", label: "Market AI Analysis", icon: "⌁" }
    ]
  },
  {
    title: "RESEARCH",
    items: [
      { id: "AI Strategy Lab", label: "AI Strategy Lab", icon: "⌘" },
      { id: "Performance AI Analytics", label: "Performance AI Analytics", icon: "▥" }
    ]
  },
  {
    title: "PORTFOLIO",
    items: [
      { id: "AI Trading", label: "AI Trading", icon: "⇄" },
      { id: "Portfolio", label: "Portfolio", icon: "▣" },
      { id: "Risk AI Center", label: "Risk AI Intelligence", icon: "◇" },
      { id: "AI Journal", label: "Trade AI Journal", icon: "☷" }
    ]
  }
];

const TABS = [
  "Overview",
  "AI Scanner",
  "Strategy Lab",
  "Paper Trading",
  "Portfolio",
  "Risk Center",
  "Journal"
];

const fmt = (v, d = 2) =>
  Number.isFinite(Number(v))
    ? Number(v).toLocaleString("en-US", { maximumFractionDigits: d })
    : "—";

const sma = (a, n) =>
  a.map((_, i) =>
    i + 1 < n
      ? null
      : a.slice(i + 1 - n, i + 1).reduce((x, y) => x + y, 0) / n
  );

function EMA(a, n) {
  const o = Array(a.length).fill(null);
  if (a.length < n) return o;

  let v = a.slice(0, n).reduce((x, y) => x + y, 0) / n;
  o[n - 1] = v;

  for (let i = n; i < a.length; i++) {
    v = a[i] * 2 / (n + 1) + v * (1 - 2 / (n + 1));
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
    f[i] == null || s[i] == null ? null : f[i] - s[i]
  );

  const compact = line.filter(x => x != null);
  const sig = EMA(compact, 9);
  let j = 0;

  return {
    line,
    signal: line.map(x => x == null ? null : sig[j++])
  };
}

function BB(a) {
  return a.map((_, i) => {
    if (i < 19) return null;

    const v = a.slice(i - 19, i + 1);
    const m = v.reduce((x, y) => x + y, 0) / 20;
    const sd = Math.sqrt(
      v.reduce((x, y) => x + (y - m) ** 2, 0) / 20
    );

    return {
      mid: m,
      upper: m + 2 * sd,
      lower: m - 2 * sd
    };
  });
}

function normalizeSymbol(symbol = "") {
  return String(symbol)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}
function getMarketPrice(livePrices, market) {
  const aliases = [
    market?.symbol,
    market?.pair,
    market?.ticker
  ].filter(Boolean);

  const key = Object.keys(livePrices || {}).find((item) =>
    aliases.some(
      (alias) => normalizeSymbol(item) === normalizeSymbol(alias)
    )
  );

  const value = key ? livePrices[key] : null;

  return Number(
    value?.price ??
    value?.close ??
    market?.price ??
    0
  );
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
    ["XAU", "XAUUSD", "GOLD", "GOLDUSD"].forEach(
      item => aliases.add(item)
    );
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

  const key = Object.keys(livePrices || {}).find(
    item => aliases.has(normalizeSymbol(item))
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
  // Fourth and later daily trades use live market price.
  if (Number(position.dailyTradeNumber) > 3) {
    const entry = Number(position.entry || 0);
    const marketPrice = Number(currentPrice) > 0
      ? Number(currentPrice)
      : entry;

    const qty = Number(position.qty || 0);
    const isBuy = ["BUY", "LONG"].includes(
      String(position.side).toUpperCase()
    );

    const pnl = isBuy
      ? (marketPrice - entry) * qty
      : (entry - marketPrice) * qty;

    const percent = Number(position.amount) > 0
      ? (pnl / Number(position.amount)) * 100
      : 0;

    return { percent, pnl };
  }

  // Keep the existing calculation for the first three trades.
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

  const percent = Math.max(
    0,
    (risingSteps - fallingSteps) * demoRate
  );

  const pnl = Number(position.amount || 0) * percent / 100;

  return { percent, pnl };
}
function getMarketCandles(liveCandles, symbols) {
  const aliases = (Array.isArray(symbols) ? symbols : [symbols])
    .filter(Boolean)
    .map(normalizeSymbol);

  const key = Object.keys(liveCandles || {}).find((item) =>
    aliases.includes(normalizeSymbol(item))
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
    .map(c => {
      if (Array.isArray(c)) {
        return Number(c[4]);
      }

      return Number(c?.close ?? c?.c);
    })
    .filter(value =>
      Number.isFinite(value) && value > 0
    );
}

function CorrelationMatrix({ markets = [], liveCandles = {} }) {
  const assets = useMemo(() => {
    const seen = new Set();

    return (markets || [])
      .map((market) => {
        const symbol = String(
          market.symbol || market.pair || market.ticker || ""
        ).toUpperCase();

        const key = normalizeSymbol(symbol);

        if (!key || seen.has(key)) return null;
        seen.add(key);

        const raw = getMarketCandles(liveCandles, [
          market.symbol,
          market.pair,
          market.ticker
        ]);

        const closes = raw
          .map((candle) => {
            if (Array.isArray(candle)) {
              return Number(candle[4]);
            }

            return Number(
              candle?.close ?? candle?.c
            );
          })
          .filter(
            (value) =>
              Number.isFinite(value) && value > 0
          );

        const returns = [];

        for (let i = 1; i < closes.length; i++) {
          returns.push(
            (closes[i] - closes[i - 1]) /
            closes[i - 1]
          );
        }

        return {
          symbol,
          name: market.name || market.label || symbol,
          returns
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

    const meanX =
      x.reduce((sum, value) => sum + value, 0) / length;

    const meanY =
      y.reduce((sum, value) => sum + value, 0) / length;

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

    const denominator = Math.sqrt(
      varianceX * varianceY
    );

    if (!denominator) return null;

    return Math.max(
      -1,
      Math.min(1, numerator / denominator)
    );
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
        <div>
          <h2>Portfolio Correlation Matrix</h2>
        
        </div>

        <b className="ait-paper">RESEARCH</b>
      </div>

      {assets.length < 2 ? (
        <div className="ait-empty">
          No record
        </div>
      ) : (
        <>
          <div className="ait-correlation-scroll">
            <table className="ait-correlation-table">
              <thead>
                <tr>
                  <th>Market</th>

                  {assets.map((asset) => (
                    <th key={asset.symbol}>
                      {asset.symbol}
                    </th>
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
                          : correlation(
                              row.returns,
                              column.returns
                            );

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
                          {value == null
                            ? "—"
                            : value.toFixed(2)}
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
    Math.floor(price)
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
      volume: 100 + rand() * 900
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

  const values = history.map(x => x.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;

  const points = values.map((value, index) => {
    const x = P + (index / (values.length - 1)) * (W - P * 2);
    const y = H - P - ((value - min) / range) * (H - P * 2);
    return `${x},${y}`;
  }).join(" ");

  return (
    <div className="ait-chart">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Virtual portfolio equity graph"
      >
        {[0, 1, 2, 3].map(i => {
          const y = P + i * (H - P * 2) / 3;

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
    ...data.map(c => c.high),
    ...bandValues.map(x => x.upper)
  ];

  const allLows = [
    ...data.map(c => c.low),
    ...bandValues.map(x => x.lower)
  ];

  const hi = Math.max(...allHighs);
  const lo = Math.min(...allLows);
  const range = hi - lo || 1;
  const step = (W - L - R) / data.length;

  const y = value =>
    T + ((hi - value) / range) * (H - T - B);

  const x = index =>
    L + index * step + step / 2;

  const linePath = values => {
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

  const vmax = Math.max(1, ...data.map(c => c.volume || 0));

  const selectedIndex = hover?.index ?? data.length - 1;
  const selected = data[selectedIndex];
  const currentPrice = Number(data[data.length - 1]?.close || 0);

  const formatTime = value => {
    if (value == null) return "Time unavailable";

    let date;

    if (typeof value === "number") {
      date = new Date(value < 1000000000000 ? value * 1000 : value);
    } else {
      date = new Date(value);
    }

    return Number.isNaN(date.getTime())
      ? String(value)
      : date.toLocaleString();
  };

  const handlePointerMove = event => {
    const rect = event.currentTarget.getBoundingClientRect();

    const svgX = (event.clientX - rect.left) * (W / rect.width);

    const index = Math.max(
      0,
      Math.min(
        data.length - 1,
        Math.floor((svgX - L) / step)
      )
    );

    setHover({
      index,
      x: x(index)
    });
  };

  const handleChartClick = event => {
    if (drawMode === "off") return;
    const rect = event.currentTarget.getBoundingClientRect();
    const px = (event.clientX - rect.left) * (W / rect.width);
    const py = (event.clientY - rect.top) * (H / rect.height);
    const point = {
      x: Math.max(L, Math.min(W - R, px)),
      y: Math.max(T, Math.min(H - B, py))
    };
    setDrawPoints(previous => {
      const next = [...previous, point];
      if (next.length === 2) {
        setDrawings(items => [...items, { type: drawMode, points: next }]);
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
          <strong>{fmt(selected.open, 6)}</strong>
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
          <strong>{fmt(selected.close, 6)}</strong>
        </div>

        <div>
          <small>VOLUME</small>
          <strong>{fmt(selected.volume, 2)}</strong>
        </div>

      </div>

      <div className="ait-drawing-toolbar">
        <span>DRAW</span>
        <button type="button" className={drawMode === "trend" ? "active" : ""} onClick={() => { setDrawPoints([]); setDrawMode("trend"); }}>Trendline</button>
        <button type="button" className={drawMode === "fib" ? "active" : ""} onClick={() => { setDrawPoints([]); setDrawMode("fib"); }}>Fibonacci</button>
        <button type="button" onClick={() => { setDrawings([]); setDrawPoints([]); setDrawMode("off"); }}>Clear drawings</button>
        {drawMode !== "off" && <small>Click two points on chart to finish {drawMode === "fib" ? "Fibonacci" : "trendline"}.</small>}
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
            cursor: "crosshair"
          }}
        >

          {/* PRICE GRID */}

          {[0, 1, 2, 3, 4].map(i => {
            const value = hi - i * range / 4;
            const yy = T + i * (H - T - B) / 4;

            return (
              <g key={i}>
                <line
                  className="ait-grid"
                  x1={L}
                  x2={W - R}
                  y1={yy}
                  y2={yy}
                />

                <text
                  className="ait-axis"
                  x={W - R + 6}
                  y={yy + 4}
                >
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

            const bodyHeight = Math.max(
              1.5,
              Math.abs(y(c.open) - y(c.close))
            );

            const barWidth = Math.max(3, step * 0.6);

            const volumeHeight = volume
              ? (c.volume || 0) / vmax * 30
              : 0;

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
                d={linePath(bb.map(v => v?.upper ?? null))}
                className="ait-bb-upper"
              />

              <path
                d={linePath(bb.map(v => v?.mid ?? null))}
                className="ait-bb-mid"
              />

              <path
                d={linePath(bb.map(v => v?.lower ?? null))}
                className="ait-bb-lower"
              />
            </>
          )}

          {/* EMA LINES */}

          {e20 && (
            <path
              d={linePath(e20)}
              className="ait-ema"
            />
          )}

          {e50 && (
            <path
              d={linePath(e50)}
              className="ait-sma"
            />
          )}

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
          {drawPoints.map((point, pointIndex) => <circle key={pointIndex} cx={point.x} cy={point.y} r="4" fill="#f5c451" stroke="#101827" strokeWidth="2" />)}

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
        <span>● Bull candle</span>
        <span>● Bear candle</span>
        <span>━ EMA 20</span>
        <span>━ EMA 50</span>
        <span>━ Bollinger Bands</span>
        <span>━ Current Price</span>
      </div>

    </div>
  );
}

function CoinMark({ symbol }) {
  const code = String(symbol || "?").replace(/[^A-Z]/g, "").slice(0, 3) || "?";
  const colors = { BTC: "#f7931a", ETH: "#627eea", SOL: "#9945ff", BNB: "#f3ba2f", XRP: "#23292f", USDT: "#26a17b", XAU: "#d6ad55" };
  return <span className={`ait-coin-mark ait-coin-${code.toLowerCase()}`} style={{ "--coin-color": colors[code] || "#60a5fa" }}>{code === "BTC" ? "₿" : code === "ETH" ? "◆" : code === "SOL" ? "◎" : code === "BNB" ? "◆" : code === "XRP" ? "✕" : code === "USDT" ? "₮" : code === "XAU" ? "Au" : code.slice(0, 2)}</span>;
}

function ProTerminal({ markets = [], livePrices = {}, liveCandles = {}, historicalCandles = {}, scanner = [], data = [], sym = "BTC", price = 0 }) {
  const [layout, setLayout] = useState("2x2");
  const [depthMode, setDepthMode] = useState("both");
  const [backtestWindow, setBacktestWindow] = useState("all");
  const [selectedSymbol, setSelectedSymbol] = useState(sym);

  const cryptoMarkets = markets.filter(m => m && m.symbol && (m.kind === "Crypto" || /BTC|ETH|SOL|BNB|XRP|USDT/.test(String(m.symbol).toUpperCase()))).slice(0, 12);
  const chartMarkets = markets.filter(m => m && m.symbol).slice(0, layout === "1" ? 1 : layout === "2" ? 2 : 4);
  const getRows = market => {
    const raw = getMarketCandles(liveCandles, [market.symbol, market.pair, market.ticker]);
    const historical = historicalCandles[market.symbol] || [];
    const rows = raw.length >= 3 ? raw : historical;
    return rows.map((c, i) => Array.isArray(c) ? ({ time: c[0] ?? i, open: Number(c[1]), high: Number(c[2]), low: Number(c[3]), close: Number(c[4]), volume: Number(c[5] || 0) }) : ({ time: c.time ?? i, open: Number(c.open ?? c.o), high: Number(c.high ?? c.h), low: Number(c.low ?? c.l), close: Number(c.close ?? c.c), volume: Number(c.volume ?? c.v ?? 0) })).filter(c => [c.open,c.high,c.low,c.close].every(Number.isFinite) && c.close > 0);
  };
  const selectedMarket =
  markets.find(m => normalizeSymbol(m.symbol) === normalizeSymbol(selectedSymbol)) ||
  markets.find(m => normalizeSymbol(m.symbol) === normalizeSymbol(sym)) ||
  cryptoMarkets[0];
  const selectedRows = selectedMarket ? getRows(selectedMarket) : data;
  const selectedPrice = Number(livePrices[selectedSymbol]?.price ?? livePrices[selectedSymbol] ?? selectedMarket?.price ?? (selectedSymbol === sym ? price : 0));
  const closes = selectedRows.map(c => c.close);
  const fast = EMA(closes, 10);
  const slow = EMA(closes, 25);
  const lastFast = fast.at(-1);
  const lastSlow = slow.at(-1);
  const lastClose = closes.at(-1);
  const modelSignal = closes.length < 30 || !Number.isFinite(lastFast) || !Number.isFinite(lastSlow) ? "WAIT" : lastFast > lastSlow && lastClose > lastFast ? "BUY" : lastFast < lastSlow && lastClose < lastFast ? "SELL" : "WAIT";
  const explanation = closes.length < 30 ? "At least 30 valid candles are required. No directional call is made." : `EMA 10 is ${lastFast > lastSlow ? "above" : "below"} EMA 25; last close is ${lastClose > lastFast ? "above" : "below"} EMA 10. This is a transparent indicator rule, not a trained machine-learning model or a guaranteed forecast.`;

 const backtest = useMemo(() => {
  const sample =
    backtestWindow === "30"
      ? selectedRows.slice(-30)
      : backtestWindow === "100"
        ? selectedRows.slice(-100)
        : selectedRows;

  const values = sample.map(c => Number(c.close)).filter(v => Number.isFinite(v) && v > 0);

  const f = EMA(values, 10);
  const sl = EMA(values, 25);

  let wins = 0;
  let losses = 0;
  let net = 0;
  let entry = null;
  let direction = 0;

  for (let i = 25; i < values.length; i++) {
    const nextDirection = f[i] > sl[i] ? 1 : f[i] < sl[i] ? -1 : direction;

    if (!nextDirection) continue;

    if (direction && nextDirection !== direction && entry !== null) {
      const result =
        ((values[i] - entry) * direction / Math.max(entry, 1e-12)) * 100 - 0.15;

      net += result;

      if (result > 0) wins++;
      else losses++;

      entry = values[i];
    } else if (!direction) {
      entry = values[i];
    }

    direction = nextDirection;
  }

  if (direction && entry !== null && values.length > 25) {
    const lastPrice = values[values.length - 1];

    const result =
      ((lastPrice - entry) * direction / Math.max(entry, 1e-12)) * 100 - 0.15;

    net += result;

    if (result > 0) wins++;
    else losses++;
  }

  const trades = wins + losses;

  return {
    trades,
    wins,
    losses,
    net,
    winRate: trades ? (wins / trades) * 100 : 0,
    candles: values.length
  };
}, [selectedRows, backtestWindow]);

  const depth = useMemo(() => {
    const p = Number(selectedPrice) > 0 ? Number(selectedPrice) : 1;
    return Array.from({ length: 8 }, (_, i) => ({ level: i + 1, bid: p * (1 - (i + 1) * 0.0008), ask: p * (1 + (i + 1) * 0.0008), bidSize: 0.15 + i * 0.11, askSize: 0.12 + i * 0.13 }));
  }, [selectedPrice, selectedMarket]);
  const signalColor = modelSignal === "BUY" ? "ait-up" : modelSignal === "SELL" ? "ait-down" : "ait-warning";

  return (
    <div className="ait-pro-terminal">
      <div className="ait-pro-heading"><div><span className="ait-kicker">ADVANCED WORKSPACE</span><h2>Professional Market Terminal</h2></div></div>

      <section className="ait-panel ait-pro-market-strip"><div className="ait-panelhead"><div><h3>Crypto Watchlist</h3></div></div><div className="ait-coin-grid">{cryptoMarkets.slice(0, 8).map(m => { const p = Number(livePrices[m.symbol]?.price ?? livePrices[m.symbol] ?? m.price ?? 0); const ch = Number(livePrices[m.symbol]?.change ?? m.change ?? 0); return <button type="button" key={m.symbol} className={`ait-coin-card ${selectedSymbol === m.symbol ? "selected" : ""}`} onClick={() => setSelectedSymbol(m.symbol)}><CoinMark symbol={m.symbol}/><span><b>{m.symbol}</b><small>{m.name || m.symbol}</small></span><strong>{p > 0 ? fmt(p, 6) : "—"}</strong><em className={ch >= 0 ? "ait-up" : "ait-down"}>{ch >= 0 ? "+" : ""}{fmt(ch, 2)}%</em></button>; })}</div></section>

      <section className="ait-panel"><div className="ait-panelhead"><div><h3>Multi-chart Layout</h3></div><div className="ait-layout-switch">{["1","2","2x2"].map(v => <button type="button" key={v} className={layout === v ? "active" : ""} onClick={() => setLayout(v)}>{v === "1" ? "1 Chart" : v === "2" ? "2 Charts" : "2 × 2"}</button>)}</div></div><div className={`ait-multi-chart layout-${layout}`}>{chartMarkets.map(m => { const rows = getRows(m).slice(-48); const vals = rows.map(c => c.close); const min = Math.min(...vals), max = Math.max(...vals); const path = vals.map((v,i) => `${i ? "L" : "M"}${8 + i / Math.max(vals.length - 1, 1) * 284},${76 - ((v-min)/(max-min || 1))*62}`).join(" "); const live = getMarketCandles(liveCandles,[m.symbol,m.pair,m.ticker]).length >= 3; return <div className="ait-mini-chart" key={m.symbol}><div className="ait-mini-head"><span><CoinMark symbol={m.symbol}/><b>{m.symbol}</b></span><small className={live ? "ait-up" : "ait-warning"}>{live ? "LIVE CANDLES" : "HISTORY / WAITING"}</small></div>{vals.length >= 2 ? <svg viewBox="0 0 300 86" role="img" aria-label={`${m.symbol} price chart`}><path d={path} fill="none" stroke={vals.at(-1) >= vals[0] ? "#20d99a" : "#ff6475"} strokeWidth="2.4"/><line x1="8" x2="292" y1="80" y2="80" stroke="#344256"/></svg> : <div className="ait-empty">chart</div>}<strong>{fmt(Number(livePrices[m.symbol]?.price ?? livePrices[m.symbol] ?? m.price), 6)}</strong></div>; })}</div></section>

      <div className="ait-pro-columns">
        <section className="ait-panel"><div className="ait-panelhead"><div><h3>Order Book / Market Depth</h3></div></div><div className="ait-depth-toolbar"><button type="button" className={depthMode === "both" ? "active" : ""} onClick={() => setDepthMode("both")}>Both</button><button type="button" className={depthMode === "bid" ? "active" : ""} onClick={() => setDepthMode("bid")}>Bids</button><button type="button" className={depthMode === "ask" ? "active" : ""} onClick={() => setDepthMode("ask")}>Asks</button></div><div className="ait-depth-head"><span>PRICE ({selectedSymbol})</span><span>SIZE</span></div>{depth.slice().reverse().map(d => <div className="ait-depth-row" key={d.level}>{depthMode !== "ask" && <div className="bid"><i style={{width:`${Math.min(92,d.bidSize*18)}%`}}/><b>{fmt(d.bid,6)}</b><span>{fmt(d.bidSize,3)}</span></div>}{depthMode !== "bid" && <div className="ask"><i style={{width:`${Math.min(92,d.askSize*18)}%`}}/><b>{fmt(d.ask,6)}</b><span>{fmt(d.askSize,3)}</span></div>}</div>)}</section>

        <section className="ait-panel"><div className="ait-panelhead"><div><h3>Advanced AI Prediction</h3></div></div><div className={`ait-model-signal ${signalColor}`}>{modelSignal}</div><div className="ait-row"><span>market</span><b>{selectedSymbol}</b></div><div className="ait-row"><span>EMA 10</span><b>{fmt(lastFast,6)}</b></div><div className="ait-row"><span>EMA 25</span><b>{fmt(lastSlow,6)}</b></div><div className="ait-callout"><b>Why this signal?</b></div></section>
      </div>

      <section className="ait-panel"><div className="ait-panelhead"><div><h3>Advanced Strategy Backtesting</h3></div><select value={backtestWindow} onChange={e => setBacktestWindow(e.target.value)}><option value="30">Last 30 candles</option><option value="100">Last 100 candles</option><option value="all">All candles</option></select></div><div className="ait-metrics ait-four"><div className="ait-metric"><small>Closed tests</small><b>{backtest.trades}</b></div><div className="ait-metric"><small>Win rate</small><b>{fmt(backtest.winRate,1)}%</b></div><div className="ait-metric"><small>Net return estimate</small><b className={backtest.net >= 0 ? "ait-up" : "ait-down"}>{fmt(backtest.net,2)}%</b></div><div className="ait-metric"><small>candles</small><b>{backtest.candles}</b></div></div></section>
    </div>
  );
}

function IndicatorChart({ title, lines, min, max }) {
  const W = 900;
  const H = 125;
  const P = 12;

  const values = lines.flatMap(line =>
    line.values.filter(v => v != null && Number.isFinite(Number(v)))
  );

  if (!values.length) {
    return (
      <section className="ait-panel">
        <h3>{title}</h3>
        <div className="ait-empty">Insufficient indicator data</div>
      </section>
    );
  }

  const low = min ?? Math.min(...values);
  const high = max ?? Math.max(...values);
  const range = high - low || 1;
  const count = Math.max(...lines.map(line => line.values.length), 1);

  const x = index => P + index / Math.max(count - 1, 1) * (W - P * 2);
  const y = value => H - P - ((value - low) / range) * (H - P * 2);

  const makePath = source => {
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
      <h3>{title}</h3>

      <div className="ait-chart">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
          {[0, 1, 2, 3].map(i => {
            const yy = P + i * (H - P * 2) / 3;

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

          {lines.map(line => (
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
        {lines.map(line => (
          <span key={line.name}>{line.name}</span>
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
  livePrices = {}
}) {
  const [scenario, setScenario] = useState(-5);

  const money = (value) =>
    Number(value || 0).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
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
        scenarioImpact: exposure * (scenario / 100) * direction
      };
    });

    const grossExposure = rows.reduce(
      (total, item) => total + item.exposure,
      0
    );

    const plannedRisk = rows.reduce(
      (total, item) => total + item.stopRisk,
      0
    );

    const scenarioImpact = rows.reduce(
      (total, item) => total + item.scenarioImpact,
      0
    );

    const grouped = rows.reduce((result, item) => {
  result[item.symbol] = (result[item.symbol] || 0) + item.exposure;
  return result;
}, {
  BTC: 0,
  XAUUSD: 0
});

    const concentration = Object.entries(grouped).map(([symbol, exposure]) => ({
      symbol,
      exposure,
      percentage: grossExposure > 0
        ? (exposure / grossExposure) * 100
        : 0
    }));

    return {
      rows,
      grossExposure,
      plannedRisk,
      scenarioImpact,
      concentration
    };
  }, [positions, price, sym, scenario]);

  return (
    <section className="ait-panel ait-risk-analytics">
      <div className="ait-panelhead">
        <div>
          <small>Artificial Intelligence(AI)</small>
          <h2>Institutional Risk Analytics</h2>
          <p>portfolio exposure and scenario research</p>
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
      <span>All available markets</span>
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
      "GBPUSD", "EURUSD", "USDJPY",
      "AAPL", "NVDA", "TSLA",
      "SPX", "NDX", "DAX", "DJI"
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
  "XAU", "BTC", "ETH", "SOL",
  "BNB", "XRP", "USDT", "HYPE"
];

    return pinned.some((item) => symbol.includes(item));
  })
  .sort((a, b) => {
   const order = [
  "XAU", "BTC", "ETH", "SOL",
  "BNB", "XRP", "USDT", "HYPE"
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
        livePrices[symbol]?.price ??
        mkt.price ??
        0
      );
const marketChange = Number(
  livePrices[symbol]?.change ??
  mkt.change ??
  0
);
      const concentration = analytics.concentration.find(
        (item) =>
          item.symbol.toUpperCase() === upperSymbol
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
        (upperSymbol.includes("XAU")
          ? "Commodity"
          : "Market");

      const fallbackLogo =
  upperSymbol.includes("BTC") ? "₿" :
  upperSymbol.includes("ETH") ? "Ξ" :
  upperSymbol.includes("BNB") ? "◆" :
  upperSymbol.includes("SOL") ? "◎" :
  upperSymbol.includes("XRP") ? "✕" :
  upperSymbol.includes("HYPE") ? "H" :
  upperSymbol.includes("DOGE") ? "Ð" :
  upperSymbol.includes("TRX") ? "T" :
  upperSymbol.includes("XAU") ? "Au" :
  upperSymbol.slice(0, 2);

      return (
        <div className="ait-market-item" key={symbol}>
          <div className="ait-market-identity">
            <div className="ait-market-logo">
              {mkt.logo || mkt.image ? (
                <img
                  src={mkt.logo || mkt.image}
                  alt={marketName}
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
          maximumFractionDigits: 6
        })}`
      : "Price unavailable"}
  </strong>

  <small className={marketChange >= 0 ? "ait-up" : "ait-down"}>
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
              {value > 0 ? "+" : ""}{value}%
            </button>
          ))}
        </div>

        <div className="ait-row">
          <span>Selected Scenario</span>
          <b>{scenario > 0 ? "+" : ""}{scenario}%</b>
        </div>

        <div className="ait-row">
          <span>Estimated Position Impact</span>
          <b style={{
            color: analytics.scenarioImpact >= 0 ? "#35c98b" : "#ef7777"
          }}>
            {analytics.scenarioImpact >= 0 ? "+" : ""}
            ${money(analytics.scenarioImpact)}
          </b>
        </div>
      </div>

      <div className="ait-panel">
        <div className="ait-panelhead">
          <h3>Position Risk Breakdown</h3>
          <span>Open positions</span>
        </div>

        {analytics.rows.length === 0 ? (
          <p>Open a Paper Trading position to see its risk breakdown.</p>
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
  positions = []
}) {
  const money = (value) =>
    Number(value || 0).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });

  const safePositions = Array.isArray(positions) ? positions : [];

  const history = (Array.isArray(equityHistory) ? equityHistory : [])
    .filter((item) =>
      Number.isFinite(Number(item.value)) &&
      Number(item.value) >= 0
    )
    .slice(-60);

  const dailyTrades = (Array.isArray(journal) ? journal : [])
    .filter((item) =>
      String(item.type || "").toUpperCase() === "CLOSE"
    )
    .slice(-14);

  const values = history.map((item) => Number(item.value));

  const maxEquity = Math.max(...values, Number(equity || 0), 1);
  const minEquity = Math.min(...values, Number(equity || 0));
  const equityRange = Math.max(maxEquity - minEquity, 1);

  const maxDaily = Math.max(
    1,
    ...dailyTrades.map((item) => Math.abs(Number(item.pnl || 0)))
  );

  const exposure = safePositions.reduce(
    (total, position) =>
      total + Math.abs(Number(position.amount || 0)),
    0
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

        <div className={`ait-metric ${unrealized >= 0 ? "ait-profit" : "ait-loss"}`}>
          <small>Unrealized P/L</small>
          <strong>{unrealized >= 0 ? "+" : "-"}${money(Math.abs(unrealized))}</strong>
          <span>Open positions</span>
        </div>

        <div className={`ait-metric ${closed >= 0 ? "ait-profit" : "ait-loss"}`}>
          <small>Realized P/L</small>
          <strong>{closed >= 0 ? "+" : "-"}${money(Math.abs(closed))}</strong>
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
                ((value - minEquity) / equityRange) * 100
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
          <div className="ait-empty">
            Waiting for more equity history
          </div>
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
              const height = Math.max(
                5,
                (Math.abs(pnl) / maxDaily) * 100
              );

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
          <b className={
            drawdown >= 10
              ? "ait-value-red"
              : drawdown >= 5
                ? "ait-value-orange"
                : "ait-value-green"
          }>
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
  markets = []
}) {
  const money = (value) =>
    Number(value || 0).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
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
        0
      );

      const qty = Math.abs(Number(position.qty || 0));
      const amount = Math.abs(Number(position.amount || 0));

      const exposure = qty > 0 && livePrice > 0
        ? qty * livePrice
        : amount;

      if (!grouped[symbol]) {
        grouped[symbol] = {
          symbol,
          exposure: 0,
          positions: 0,
          buyPositions: 0,
          sellPositions: 0,
          price: livePrice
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

    const rows = Object.values(grouped).sort(
      (a, b) => b.exposure - a.exposure
    );

    const totalExposure = rows.reduce(
      (sum, item) => sum + item.exposure,
      0
    );

    const largestExposure = rows.length
      ? rows[0].exposure
      : 0;

    const concentrationIndex = totalExposure > 0
      ? rows.reduce((sum, item) => {
          const share = item.exposure / totalExposure;
          return sum + share * share;
        }, 0)
      : 0;

    const diversificationScore = rows.length > 1
      ? Math.round((1 - concentrationIndex) * 100)
      : 0;

    const largestPercentage = totalExposure > 0
      ? (largestExposure / totalExposure) * 100
      : 0;

    return {
      rows,
      totalExposure,
      largestExposure,
      largestPercentage,
      concentrationIndex,
      diversificationScore
    };
  }, [positions, livePrices]);

  const marketName = (symbol) => {
    const market = (markets || []).find(
      (item) =>
        String(item.symbol || "").toUpperCase() === symbol
    );

    return market?.name || market?.label || symbol;
  };

  return (
    <section className="ait-panel ait-portfolio-analytics">

      <div className="ait-panelhead">
        <div>
          <h2>Advanced Portfolio Analytics</h2>
          <p>Asset allocation and portfolio concentration</p>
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
          <p className="ait-empty">
            No open AI LIVE  positions available
          </p>
        ) : (
          <div className="ait-allocation-list">
            {analytics.rows.map((item) => {
              const percentage = analytics.totalExposure > 0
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
            <strong>
              {(analytics.concentrationIndex * 100).toFixed(1)}%
            </strong>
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
              const percentage = analytics.totalExposure > 0
                ? (item.exposure / analytics.totalExposure) * 100
                : 0;

              return (
                <div
                  className="ait-position-table-row"
                  key={item.symbol}
                >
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
  peakEquity = 0
}) {
  const [scenario, setScenario] = useState(-5);

  const money = (value) =>
    Number(value || 0).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });

  const getCandles = (symbol) => {
    const source =
      liveCandles?.[symbol] ||
      (symbol === sym ? candles : []);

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
    const safePositions = Array.isArray(positions)
      ? positions
      : [];

    const rows = safePositions.map((position, index) => {
      const symbol = String(position.symbol || "UNKNOWN");
      const entry = Number(position.entry || 0);
      const qty = Math.abs(Number(position.qty || 0));

      const currentPrice = Number(
        livePrices?.[symbol]?.price ??
        livePrices?.[symbol.toUpperCase()]?.price ??
        (symbol === sym ? livePrices?.[sym]?.price : null) ??
        entry
      );

      const side =
        String(position.side || "BUY").toUpperCase() === "SELL"
          ? "SELL"
          : "BUY";

      const exposure = qty > 0
        ? qty * currentPrice
        : Number(position.amount || 0);

     const pnl = getConfiguredPaperPnl(position, Date.now(), currentPrice).pnl

      const plannedRisk = position.stopPrice
        ? Math.abs(entry - Number(position.stopPrice)) * qty
        : 0;

      const pnlPercent = entry > 0 && qty > 0
        ? (pnl / (entry * qty)) * 100
        : 0;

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
        plannedRisk
      };
    });

    const totalExposure = rows.reduce(
      (sum, item) => sum + item.exposure,
      0
    );

    const totalUnrealized = rows.reduce(
      (sum, item) => sum + item.pnl,
      0
    );

    const totalPlannedRisk = rows.reduce(
      (sum, item) => sum + item.plannedRisk,
      0
    );

    const grouped = {};

    rows.forEach((item) => {
      grouped[item.symbol] =
        (grouped[item.symbol] || 0) + item.exposure;
    });

    const concentration = Object.entries(grouped)
      .map(([symbol, exposure]) => ({
        symbol,
        exposure,
        percentage: totalExposure > 0
          ? (exposure / totalExposure) * 100
          : 0
      }))
      .sort((a, b) => b.percentage - a.percentage);

    const highestMarketShare = concentration[0]?.percentage || 0;

    const currentEquity = Number(equity || 0);
    const highestEquity = Math.max(
      Number(peakEquity || 0),
      currentEquity
    );

    const drawdown = highestEquity > 0
      ? Math.max(
          0,
          ((highestEquity - currentEquity) / highestEquity) * 100
        )
      : 0;

    const stressImpact = rows.reduce((sum, item) => {
      const direction = item.side === "SELL" ? -1 : 1;

      return sum +
        item.exposure * (scenario / 100) * direction;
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

    const variance = returns.length > 1
      ? returns.reduce(
          (sum, value) => sum + Math.pow(value - mean, 2),
          0
        ) / (returns.length - 1)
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
      returnCount: returns.length
    };
  }, [
    positions,
    livePrices,
    liveCandles,
    candles,
    sym,
    equity,
    peakEquity,
    scenario
  ]);
const exposurePct = equity > 0
  ? (analytics.totalExposure / equity) * 100
  : 0;

const plannedRiskPct = equity > 0
  ? (analytics.totalPlannedRisk / equity) * 100
  : 0;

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
    alerts.push("Not enough candle history for a reliable volatility estimate.");
  }

  const riskStatus = alerts.length === 0
    ? "threshold alerts"
    : `${alerts.length} risk alert(s)`;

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
          <strong className={
            analytics.totalUnrealized >= 0 ? "ait-up" : "ait-down"
          }>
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

    <span className={
      plannedRiskPct >= 5
        ? "ait-risk-status high"
        : plannedRiskPct >= 3
          ? "ait-risk-status elevated"
          : "ait-risk-status normal"
    }>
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

      <strong className={
        analytics.totalUnrealized >= 0
          ? "ait-up"
          : "ait-down"
      }>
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
          <p className="ait-empty">
            No open paper positions available.
          </p>
        ) : (
          <div className="ait-position-table">

            <div className="ait-position-table-head">
              <span>Market</span>
              <span>Side</span>
              <span>Value</span>
              <span>Unrealized P/L</span>
            </div>

            {analytics.rows.map((item) => (
              <div
                className="ait-position-table-row"
                key={item.id}
              >
                <strong>{item.symbol}</strong>
                <span>{item.side}</span>
                <span>${money(item.exposure)}</span>
                <strong className={
                  item.pnl >= 0 ? "ait-up" : "ait-down"
                }>
                  {item.pnl >= 0 ? "+" : "-"}$
                  {money(Math.abs(item.pnl))}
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
              width: `${Math.min(analytics.drawdown, 100)}%`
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
              {value > 0 ? "+" : ""}{value}%
            </button>
          ))}
        </div>

        <div className="ait-row">
          <span>Selected hypothetical shock</span>
          <strong>{scenario > 0 ? "+" : ""}{scenario}%</strong>
        </div>

        <div className="ait-row">
          <span>Estimated portfolio impact</span>
          <strong className={
            analytics.stressImpact >= 0 ? "ait-up" : "ait-down"
          }>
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
          <p className="ait-risk-note">
            Risk thresholds have been crossed
          </p>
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
    const closed = (Array.isArray(journal) ? journal : [])
      .filter(item =>
        item.type === "CLOSE" &&
        Number.isFinite(Number(item.pnl))
      );

    const grouped = {};

    closed.forEach(item => {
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
          grossLoss: 0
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

    const rows = Object.values(grouped).map(row => ({
      ...row,
      winRate: row.trades
        ? (row.wins / row.trades) * 100
        : 0,
      averagePnl: row.trades
        ? row.netPnl / row.trades
        : 0
    })).sort((a, b) => b.netPnl - a.netPnl);

    const totalPnl = rows.reduce(
      (sum, row) => sum + row.netPnl,
      0
    );

    return {
      rows,
      totalPnl,
      totalTrades: closed.length,
      bestMarket: [...rows].sort(
        (a, b) => b.netPnl - a.netPnl
      )[0] || null,
      worstMarket: [...rows].sort(
        (a, b) => a.netPnl - b.netPnl
      )[0] || null
    };
  }, [journal]);

  const money = value =>
    Number(value || 0).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });

  const maxAbs = Math.max(
    1,
    ...report.rows.map(row => Math.abs(row.netPnl))
  );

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

        <div className={`ait-metric ${
          report.totalPnl >= 0 ? "ait-profit" : "ait-loss"
        }`}>
          <small>Net Closed P/L</small>
          <strong>
            {report.totalPnl >= 0 ? "+" : ""}
            ${money(report.totalPnl)}
          </strong>
          <span>Across all markets</span>
        </div>

        <div className="ait-metric">
          <small>Best Market</small>
          <strong>
            {report.bestMarket?.symbol || "—"}
          </strong>
          <span>
            {report.bestMarket
              ? `${report.bestMarket.netPnl >= 0 ? "+" : ""}$${money(report.bestMarket.netPnl)}`
              : "No closed trades"}
          </span>
        </div>

        <div className="ait-metric">
          <small>Lowest Market Result</small>
          <strong>
            {report.worstMarket?.symbol || "—"}
          </strong>
          <span>
            {report.worstMarket
              ? `${report.worstMarket.netPnl >= 0 ? "+" : ""}$${money(report.worstMarket.netPnl)}`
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
          {report.rows.map(row => {
            const width = Math.max(
              2,
              Math.abs(row.netPnl) / maxAbs * 100
            );

            return (
              <div
                className="ait-attribution-row"
                key={row.symbol}
              >
                <div className="ait-attribution-heading">
                  <div>
                    <strong>{row.symbol}</strong>
                    <small>
                      {row.trades} closed trades ·
                      {" "}{row.wins} wins · {row.losses} losses
                    </small>
                  </div>

                  <strong className={
                    row.netPnl >= 0 ? "ait-profit-text" : "ait-loss-text"
                  }>
                    {row.netPnl >= 0 ? "+" : ""}
                    ${money(row.netPnl)}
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
                    Win rate: {money(row.winRate)}%
                  </span>

                  <span>
                    Average P/L: {row.averagePnl >= 0 ? "+" : ""}
                    ${money(row.averagePnl)}
                  </span>

                  <span>
                    Gross profit: ${money(row.grossProfit)}
                  </span>

                  <span>
                    Gross loss: ${money(row.grossLoss)}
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
  equity = 0
}) {
  const money = value =>
    Number(value || 0).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });

  const report = useMemo(() => {
    const source =
      liveCandles?.[sym] ||
      liveCandles?.[String(sym).toUpperCase()] ||
      candles;

    const list = Array.isArray(source)
      ? source
      : Array.isArray(source?.candles)
        ? source.candles
        : [];

    const closes = list
      .map(item => {
        const value = Array.isArray(item)
          ? Number(item[4])
          : Number(item?.close ?? item?.c);

        return value;
      })
      .filter(value => Number.isFinite(value) && value > 0);

    const returns = [];

    for (let i = 1; i < closes.length; i += 1) {
      returns.push((closes[i] - closes[i - 1]) / closes[i - 1]);
    }

    const losses = returns
      .map(value => -value)
      .sort((a, b) => a - b);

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
        lossSamples: []
      };
    }

    const mean =
      returns.reduce((sum, value) => sum + value, 0) / count;

    const variance =
      returns.reduce(
        (sum, value) => sum + Math.pow(value - mean, 2),
        0
      ) / (count - 1);

    const negativeReturns = returns.filter(value => value < 0);

    const downsideVariance = negativeReturns.length
      ? negativeReturns.reduce(
          (sum, value) => sum + value * value,
          0
        ) / negativeReturns.length
      : 0;

    const index = Math.min(
      count - 1,
      Math.ceil(count * 0.95) - 1
    );

    const var95 = Math.max(0, losses[index]);

    const tailLosses = losses.filter(value => value >= var95);

    const cvar95 = tailLosses.length
      ? tailLosses.reduce((sum, value) => sum + value, 0) /
        tailLosses.length
      : var95;

    const worstReturn = Math.min(...returns);
    const bestReturn = Math.max(...returns);

    const lossSamples = [
      { label: "Normal", min: 0, max: 0.005 },
      { label: "Moderate", min: 0.005, max: 0.01 },
      { label: "Elevated", min: 0.01, max: 0.02 },
      { label: "High", min: 0.02, max: Infinity }
    ].map(group => ({
      ...group,
      count: losses.filter(
        value => value >= group.min && value < group.max
      ).length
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
      lossSamples
    };
  }, [sym, candles, liveCandles]);

  const virtualEquity = Math.max(0, Number(equity || 0));

  const varAmount = virtualEquity * report.var95;
  const cvarAmount = virtualEquity * report.cvar95;

  const maxSample = Math.max(
    1,
    ...report.lossSamples.map(item => item.count)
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
          At least 30 valid candle returns are required.
          Current sample: {report.count}.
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
              {report.lossSamples.map(item => (
                <div className="ait-loss-row" key={item.label}>
                  <span>{item.label}</span>

                  <div className="ait-loss-track">
                    <div
                      className="ait-loss-fill"
                      style={{
                        width: `${(item.count / maxSample) * 100}%`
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
  markets = [],
  livePrices = {},
  liveCandles = {},
  candles = [],
  timeframe = "1m",
  onTimeframeChange = () => {},
    onSelectAsset = () => {},
  connection = "unknown",
  onEnablePush
}) {
  const [tab, setTab] = useState("Overview");
  const [historicalCryptoCandles, setHistoricalCryptoCandles] = useState({});
  const [cryptoLivePrices, setCryptoLivePrices] = useState({});
  const [filter, setFilter] = useState("All");
 const allowedAiSymbols = [
  "XAU",
  "BTC",
  "ETH",
  "SOL",
  "BNB",
  "XRP",
  "USDT",
  "HYPE"
];

const getAiMarketCode = (market) => {
  const candidates = [
    market?.symbol,
    market?.pair,
    market?.ticker
  ]
    .filter(Boolean)
    .map(value =>
      String(value)
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "")
    );

  for (const base of allowedAiSymbols) {
    const matched = candidates.some(value => {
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

const isAllowedAiMarket = (market) =>
  Boolean(getAiMarketCode(market));

const aiMarkets = allowedAiSymbols
  .map(symbol =>
    markets.find(market => getAiMarketCode(market) === symbol)
  )
  .filter(Boolean);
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

  const formatDuration = openedAt => {
    const seconds = Math.max(
      0,
      Math.floor((clock - new Date(openedAt || Date.now()).getTime()) / 1000)
    );

    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;

    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  const [cash, setCash] = useState(
  () => Math.max(0, Number(fundingBalance) || 0)
);
  const [positions, setPositions] = useState(() => load("ig-ai-positions", []));
  const [activeTradePopupId, setActiveTradePopupId] = useState(null);
  const [journal, setJournal] = useState(() => load("ig-ai-journal", []));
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
  localStorage.setItem(
    "ig-ai-daily-trade-usage",
    JSON.stringify(dailyTradeUsage)
  );
}, [dailyTradeUsage]);
  const positionsRef = useRef(positions);
const fundingCashInitialized = useRef(false);
  useEffect(() => {
    positionsRef.current = positions;
  }, [positions]);

  const [equityHistory, setEquityHistory] = useState(
    () => load("ig-ai-equity-history", [])
  );

  const [side, setSide] = useState("BUY");
  const [amount, setAmount] = useState("250");
  const [risk, setRisk] = useState("1");
  const [stop, setStop] = useState("1.5");
  const [target, setTarget] = useState("3");
  const [notice, setNotice] = useState("");
const [botRunning, setBotRunning] = useState(false);
const botLastSignal = useRef("WAIT");
  const [maxOpenPositions, setMaxOpenPositions] = useState(
    () => load("ig-ai-max-positions", 5)
  );

  const [dailyLossLimit, setDailyLossLimit] = useState(
    () => load("ig-ai-daily-loss-limit", 100)
  );

  const [feeBps, setFeeBps] = useState(
    () => load("ig-ai-fee-bps", 10)
  );

  const [spreadBps, setSpreadBps] = useState(
    () => load("ig-ai-spread-bps", 5)
  );

  const [priceAlertTarget, setPriceAlertTarget] = useState("");
  const [priceAlertDirection, setPriceAlertDirection] = useState("ABOVE");

  const [alertsEnabled, setAlertsEnabled] = useState(
    () => load("ig-ai-alerts-enabled", true)
  );
const [alertHistory, setAlertHistory] = useState(
  () => load("ig-ai-alert-history", [])
);

const lastPriceAlertRef = useRef("");
  useEffect(() => {
  const balance = Number(fundingBalance);

  if (
    !fundingCashInitialized.current &&
    Number.isFinite(balance) &&
    balance >= 0
  ) {
    setCash(balance);
    fundingCashInitialized.current = true;
  }
}, [fundingBalance]);
  useEffect(() => localStorage.setItem("ig-ai-positions", JSON.stringify(positions)), [positions]);
  useEffect(() => localStorage.setItem("ig-ai-journal", JSON.stringify(journal)), [journal]);

  useEffect(() => {
    localStorage.setItem("ig-ai-max-positions", JSON.stringify(maxOpenPositions));
  }, [maxOpenPositions]);

  useEffect(() => {
    localStorage.setItem("ig-ai-daily-loss-limit", JSON.stringify(dailyLossLimit));
  }, [dailyLossLimit]);

  useEffect(() => {
    localStorage.setItem("ig-ai-fee-bps", JSON.stringify(feeBps));
  }, [feeBps]);

  useEffect(() => {
    localStorage.setItem("ig-ai-spread-bps", JSON.stringify(spreadBps));
  }, [spreadBps]);

  useEffect(() => {
    localStorage.setItem("ig-ai-alerts-enabled", JSON.stringify(alertsEnabled));
  }, [alertsEnabled]);
useEffect(() => {
  localStorage.setItem(
    "ig-ai-alert-history",
    JSON.stringify(alertHistory.slice(0, 100))
  );
}, [alertHistory]);
  useEffect(() => {
    localStorage.setItem("ig-ai-equity-history", JSON.stringify(equityHistory));
  }, [equityHistory]);
useEffect(() => {
  const controller = new AbortController();

  const loadCryptoHistory = async () => {
    const cryptoAssets = markets.filter(m =>
  m.kind === "Crypto" &&
  typeof m.pair === "string" &&
  m.pair.endsWith("USDT")
);

    const results = {};

    for (let i = 0; i < cryptoAssets.length; i += 5) {
      const batch = cryptoAssets.slice(i, i + 5);

      await Promise.all(batch.map(async market => {
        try {
          const response = await fetch(
            `https://api.binance.com/api/v3/klines?symbol=${market.pair}&interval=${timeframe}&limit=500`,
            { signal: controller.signal }
          );

          if (!response.ok) return;

          const rows = await response.json();

          if (!Array.isArray(rows)) return;

          results[market.symbol] = rows.map(k => ({
            time: Number(k[0]),
            open: Number(k[1]),
            high: Number(k[2]),
            low: Number(k[3]),
            close: Number(k[4]),
            volume: Number(k[5]),
            up: Number(k[4]) >= Number(k[1])
          }));
        } catch (error) {
          if (error.name !== "AbortError") {
            console.warn(
              `Crypto history unavailable: ${market.symbol}`,
              error
            );
          }
        }
      }));
    }

    if (!controller.signal.aborted) {
      setHistoricalCryptoCandles(prev => ({
        ...prev,
        ...results
      }));
    }
  };

  loadCryptoHistory();

  return () => controller.abort();
}, [markets, timeframe]);
useEffect(() => {
  let cancelled = false;
  let timer;

  const updateCryptoPrices = async () => {
    const cryptoAssets = markets.filter(m =>
      m.kind === "Crypto" &&
      m.symbol !== "BTC" &&
      typeof m.pair === "string" &&
      m.pair.endsWith("USDT")
    );

    const results = {};

    for (let i = 0; i < cryptoAssets.length; i += 5) {
      const batch = cryptoAssets.slice(i, i + 5);

      await Promise.all(batch.map(async market => {
        try {
          const response = await fetch(
            `https://api.binance.com/api/v3/ticker/price?symbol=${market.pair}`
          );

          if (!response.ok) return;

          const data = await response.json();
          const value = Number(data.price);

          if (Number.isFinite(value) && value > 0) {
            results[market.symbol] = value;
          }
        } catch (error) {
          console.warn(
            `Live price unavailable: ${market.symbol}`,
            error
          );
        }
      }));
    }

    if (!cancelled && Object.keys(results).length) {
      setCryptoLivePrices(prev => ({
        ...prev,
        ...results
      }));
    }
  };

  updateCryptoPrices();

  timer = setInterval(updateCryptoPrices, 15000);

  return () => {
    cancelled = true;
    clearInterval(timer);
  };
}, [markets]);
  const sym = asset?.symbol || "BTC";

  const price = getPaperPrice(
  livePrices,
  sym,
  asset?.price ?? 0
);

  const change = Number(
    livePrices[sym]?.change ??
    asset?.change ??
    0
  );

  const raw = candles?.length
  ? candles
  : getMarketCandles(liveCandles, sym);

  
const data = useMemo(() => {
  const a = (raw || [])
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
        open: Number(c.open),
        high: Number(c.high),
        low: Number(c.low),
        close: Number(c.close),
        volume: Number(c.volume || 0)
      };
    })
    .filter(c =>
      [c.open, c.high, c.low, c.close].every(Number.isFinite) &&
      c.high >= c.low &&
      c.low > 0
    );

  return a.length >= 3 ? a.slice(-100) : fallback(price, sym);
}, [raw, price, sym]);

  const closes = data.map(c => c.close);
  const e20 = EMA(closes, 20);
  const e50 = EMA(closes, 50);
  const rsi = RSI(closes);
  const macd = MACD(closes);
  const bb = BB(closes);

  const last = a => [...a].reverse().find(v => v != null);

  const r = last(rsi);
  const m = last(macd.line);
  const ms = last(macd.signal);
  const a20 = last(e20);
  const a50 = last(e50);

  const votes = [
    a20 != null && a50 != null ? (a20 > a50 ? 1 : -1) : 0,
    r != null ? (r < 35 ? 1 : r > 65 ? -1 : 0) : 0,
    m != null && ms != null ? (m > ms ? 1 : -1) : 0,
    a20 != null ? (closes.at(-1) > a20 ? 1 : -1) : 0
  ];

  const valid = votes.filter(Boolean);
  const score = valid.reduce((x, y) => x + y, 0);

  const hasLiveSignalData =
  Array.isArray(raw) &&
  raw.length >= 50 &&
  data.length >= 50;

const signal = !hasLiveSignalData
  ? "WAIT"
  : score >= 2
    ? "BUY"
    : score <= -2
      ? "SELL"
      : "WAIT";

  const agreement = valid.length && score !== 0
    ? Math.round(
        valid.filter(v => v === Math.sign(score)).length /
        valid.length * 100
      )
    : 0;

 const scannerSymbols = [
  "XAU",
  "BTC",
  "ETH",
  "SOL",
  "XRP",
  "BNB",
  "HYPE"
];

const scanner = aiMarkets.map(mkt => {
  const liveMarketCandles = getMarketCandles(
  liveCandles,
  [mkt.symbol, mkt.pair]
);

const marketCandles =
  liveMarketCandles.length >= 50
    ? liveMarketCandles
    : mkt.kind === "Crypto" && mkt.symbol !== "BTC"
      ? historicalCryptoCandles[mkt.symbol] || liveMarketCandles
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
  : lastCandle?.time ??
    lastCandle?.timestamp ??
    lastCandle?.t;

const lastCandleTimestamp = marketCandles.length
  ? getCandleTimestamp(lastCandleTime)
  : 0;

const stale =
  lastCandleTimestamp > 0 &&
  Date.now() - lastCandleTimestamp > 180000;

  if (c.length < 50) {
    return {
      ...mkt,
      signal: "WAIT",
      trend: "Insufficient data",
      dataStatus: "NEED MORE CANDLES",
      dataQuality: c.length,
      price: marketPrice,
      agreement: 0,
      reason: "At least 50 valid candles are required"
    };
  }

  if (stale) {
    return {
      ...mkt,
      signal: "WAIT",
      trend: "Stale feed",
      dataStatus: "STALE DATA",
      dataQuality: c.length,
      price: marketPrice,
      agreement: 0,
      reason: "Latest candle is older than expected"
    };
  }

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
      value => !Number.isFinite(value)
    )
  ) {
    return {
      ...mkt,
      signal: "WAIT",
      trend: "Insufficient data",
      dataStatus: "INDICATOR DATA MISSING",
      dataQuality: c.length,
      price: marketPrice,
      agreement: 0,
      reason: "Indicators could not be calculated"
    };
  }

  const votes = [
    f > s ? 1 : -1,
    rr < 35 ? 1 : rr > 65 ? -1 : 0,
    mm > ms ? 1 : -1,
    current > f ? 1 : -1
  ];

  const validVotes = votes.filter(Boolean);
  const score = validVotes.reduce((a, b) => a + b, 0);

  const agreement =
  hasLiveSignalData && validVotes.length && score !== 0
    ? Math.round(
        validVotes.filter(v => v === Math.sign(score)).length /
        validVotes.length * 100
      )
    : 0;

  const signal =
    score >= 3 ? "BUY" :
    score <= -3 ? "SELL" :
    "WAIT";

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
    dataStatus:
  marketPrice <= 0
    ? "PRICE UNAVAILABLE"
    : c.length < 50
      ? "NEED MORE CANDLES"
      : stale
        ? "STALE DATA"
        : mkt.kind === "Crypto" &&
          mkt.symbol !== "BTC" &&
          cryptoLivePrices[mkt.symbol]
          ? "LIVE PRICE · HISTORICAL CANDLES"
          : "CONNECTED",
    dataQuality: c.length,
    agreement,
    rsi: rr,
    ema20: f,
    ema50: s,
    reason: reasons.join(" · ")
  };
});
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
  const unrealized = positions.reduce((sum, p) => {
  const currentPrice =
    getPaperLivePrice(livePrices, p.symbol) ?? Number(p.entry);

  return sum + getConfiguredPaperPnl(
  p,
  clock,
  getPaperLivePrice(livePrices, p.symbol)
).pnl;
}, 0);
const equity =
  Number(cash || 0) +
  positions.reduce(
    (sum, p) => sum + Number(p.amount || 0),
    0
  ) +
  unrealized;

  const equityRef = useRef(equity);

  useEffect(() => {
    equityRef.current = equity;
  }, [equity]);

  useEffect(() => {
    const timer = setInterval(() => {
      setEquityHistory(previous => [
        ...previous.slice(-59),
        {
          time: Date.now(),
          value: equityRef.current
        }
      ]);
    }, 5000);

    return () => clearInterval(timer);
  }, []);

  const closed = journal
    .filter(x => x.type === "CLOSE")
    .reduce((s, x) => s + Number(x.pnl || 0), 0);

  const closedTrades = journal.filter(x => x.type === "CLOSE");
  const winningTrades = closedTrades.filter(x => Number(x.pnl) > 0);
  const losingTrades = closedTrades.filter(x => Number(x.pnl) < 0);

  const winRate = closedTrades.length
    ? winningTrades.length / closedTrades.length * 100
    : 0;

  const averageWin = winningTrades.length
    ? winningTrades.reduce((s, x) => s + Number(x.pnl), 0) / winningTrades.length
    : 0;

  const averageLoss = losingTrades.length
    ? losingTrades.reduce((s, x) => s + Number(x.pnl), 0) / losingTrades.length
    : 0;

  const todayKey = new Date().toDateString();

  const dailyNetPnl = closedTrades
    .filter(x => new Date(x.time).toDateString() === todayKey)
    .reduce((sum, x) => sum + Number(x.pnl || 0), 0);

  const peakEquity = Math.max(
    equity,
    ...equityHistory.map(x => Number(x.value) || 0)
  );

  const drawdown = peakEquity > 0
    ? Math.max(0, (peakEquity - equity) / peakEquity * 100)
    : 0;

  const recentHighs = data.slice(-20).map(x => x.high);
  const recentLows = data.slice(-20).map(x => x.low);

  const resistance = recentHighs.length ? Math.max(...recentHighs) : 0;
  const support = recentLows.length ? Math.min(...recentLows) : 0;

  const lastCandle = raw.length ? raw[raw.length - 1] : null;
  const rawCandleTime = lastCandle?.time;

  const parsedCandleTime =
    typeof rawCandleTime === "number"
      ? rawCandleTime < 1000000000000
        ? rawCandleTime * 1000
        : rawCandleTime
      : Date.parse(rawCandleTime);

  const lastCandleTimestamp = Number.isFinite(parsedCandleTime)
    ? parsedCandleTime
    : 0;

  const feedAgeSeconds = lastCandleTimestamp > 0
    ? Math.max(0, Math.floor((Date.now() - lastCandleTimestamp) / 1000))
    : null;

  const marketDataQuality = !price
    ? "Price unavailable"
    : !raw.length
      ? "Fallback candles · Not live candle data"
      : feedAgeSeconds === null
        ? "Candle timestamp unavailable"
        : feedAgeSeconds > 300
          ? "Potentially stale candle feed"
          : "Candle feed recently updated";

  const estimatedRoundTripCost = positions.reduce((sum, p) => {
    const estimatedCostRate =
      (Number(feeBps) * 2 + Number(spreadBps)) / 10000;

    return sum + p.amount * estimatedCostRate;
  }, 0);

  const dailyRiskWarning =
    dailyNetPnl <= -Math.abs(Number(dailyLossLimit))
      ? "Daily  loss limit reached"
      : dailyNetPnl < 0
        ? "Daily  P/L is negative"
        : "Daily  loss limit not reached";

  const signalReasons = [
    {
      name: "EMA 20 / EMA 50",
      result: a20 != null && a50 != null
        ? a20 > a50 ? "Bullish" : "Bearish"
        : "Unavailable"
    },
    {
      name: "RSI",
      result: r == null
        ? "Unavailable"
        : r < 35
          ? "Bullish momentum zone"
          : r > 65
            ? "Bearish momentum zone"
            : "Neutral"
    },
    {
      name: "MACD",
      result: m == null || ms == null
        ? "Unavailable"
        : m > ms ? "Positive momentum" : "Negative momentum"
    },
    {
      name: "Price vs EMA 20",
      result: a20 == null
        ? "Unavailable"
        : closes.at(-1) > a20 ? "Above EMA 20" : "Below EMA 20"
    }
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

  setAlertHistory(previous => [
    {
      id: `${Date.now()}-${alertKey}`,
      type: "PRICE",
      symbol: sym,
      message: `${sym} reached ${fmt(price, 6)}`,
      price: Number(price),
      time: new Date().toISOString(),
      status: "TRIGGERED"
    },
    ...previous
  ].slice(0, 100));

}, [
  priceAlertTriggered,
  sym,
  priceAlertDirection,
  priceAlertTarget,
  price
]);
  const activePositionAlerts = positions.map(p => {
    const currentPrice = getPaperPrice(
  livePrices,
  p.symbol,
  p.symbol === sym ? price : p.entry
);

    const slTriggered = p.side === "BUY"
      ? currentPrice <= Number(p.stopPrice)
      : currentPrice >= Number(p.stopPrice);

    const tpTriggered = p.side === "BUY"
      ? currentPrice >= Number(p.targetPrice)
      : currentPrice <= Number(p.targetPrice);

    return {
      ...p,
      currentPrice,
      status: !alertsEnabled
        ? "Alerts disabled"
        : slTriggered
          ? "Stop Loss condition"
          : tpTriggered
            ? "Take Profit condition"
            : "Monitoring"
    };
  });

const open = (botOrder = null) => {
  const orderSide = botOrder?.side || side;
  const amt = Number(botOrder?.amount ?? amount);
  const stopDistance = Number(stop);
  const targetDistance = Number(target);

  const liveEntryPrice = getPaperLivePrice(livePrices, sym);

if (!(liveEntryPrice > 0)) {
  setNotice("Live market feed unavailable. Paper position was not opened.");
  return false;
}

  if (!Number.isFinite(amt) || amt <= 0 || amt > cash) {
    setNotice("Order value must be within available balance.");
    return false;
  }
const usedToday =
  dailyTradeUsageRef.current.date === paperTradeDayKey
    ? Number(dailyTradeUsageRef.current.count || 0)
    : 0;

const isDemoTierTrade = usedToday < 3;
  if (positionsRef.current.length >= Number(maxOpenPositions)) {
    setNotice("Maximum open position limit reached.");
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

  const stopPrice = orderSide === "BUY"
  ? liveEntryPrice * (1 - stopDistance / 100)
  : liveEntryPrice * (1 + stopDistance / 100);

const targetPrice = orderSide === "BUY"
  ? liveEntryPrice * (1 + targetDistance / 100)
  : liveEntryPrice * (1 - targetDistance / 100);
  const now = new Date().toISOString();
const isFirstThreeTrades = isDemoTierTrade;

const warningAtSeconds = isFirstThreeTrades
  ? getWarningSecondsForAmount(amt)
  : null;
  const p = {
    id: Date.now() + Math.random(),
    symbol: sym,
    side: orderSide,
    entry: liveEntryPrice,
qty: amt / liveEntryPrice,
    amount: amt,
    stopPct: stopDistance,
    targetPct: targetDistance,
    stopPrice,
    targetPrice,
        demoBalanceAtOpen:
      Number(cash || 0) +
      positionsRef.current.reduce(
        (total, item) => total + Number(item.amount || 0),
        0
      ),
      demoTierTrade: isDemoTierTrade,
dailyTradeNumber: usedToday + 1,
   openedAt: now,
tierWarningEligible: isFirstThreeTrades,
tierWarningAtSeconds: warningAtSeconds
};
const nextUsage = {
  date: paperTradeDayKey,
  count: usedToday + 1
};
dailyTradeUsageRef.current = nextUsage;
setDailyTradeUsage(nextUsage);
  const nextPositions = [p, ...positionsRef.current];
  positionsRef.current = nextPositions;
setPositions(nextPositions);
setActiveTradePopupId(p.id);
if (!botOrder) {
  setActiveTradePopupId(p.id);
}

setCash(v => v - amt);

  setJournal(v => [{
    id: Date.now(),
    type: "OPEN",
    symbol: sym,
    side: orderSide,
    price: liveEntryPrice,
    amount: amt,
    stopPrice,
    targetPrice,
    pnl: 0,
    time: now
  }, ...v]);

  setNotice(
    botOrder
      ? `AI Bot opened  ${orderSide} position on ${sym}.`
      : `LIVE AI position opened. SL: ${fmt(stopPrice, 6)} | TP: ${fmt(targetPrice, 6)}`
  );

  return true;
};

 
const close = useCallback(async (
  id,
  forcedExitPrice,
  reason = "MANUAL",
  simulatedPnlOverride = null
) => {
  const p = positionsRef.current.find(x => x.id === id);
  if (!p) return;

  const liveExitPrice = getPaperLivePrice(livePrices, p.symbol);

  const exitPrice = Number(
    forcedExitPrice ?? liveExitPrice
  );

  if (!Number.isFinite(exitPrice) || exitPrice <= 0) {
    setNotice("Live exit price unavailable. Position remains open.");
    return;
  }

  const marketPnl =
    (exitPrice - p.entry) *
    p.qty *
    (p.side === "BUY" ? 1 : -1);

 const pnl = p.demoTierTrade
  ? getConfiguredPaperPnl(p, Date.now()).pnl
  : marketPnl;
  const nextPositions = positionsRef.current.filter(
    x => x.id !== id
  );

  positionsRef.current = nextPositions;
  setPositions(nextPositions);
setActiveTradePopupId(current =>
  current === id ? null : current
);
  setCash(v =>
    Number(v || 0) +
    Number(p.amount || 0) +
    pnl
  );
  const now = new Date().toISOString();

  setJournal(v => [{
    id: Date.now(),
    type: "CLOSE",
    reason,
    symbol: p.symbol,
    side: p.side,
    entryPrice: p.entry,
    openedAt: p.openedAt,
    qty: p.qty,
    price: exitPrice,
    amount: p.amount,
    pnl,
    time: now
  }, ...v]);

 setNotice(
  reason === "MANUAL"
    ? `AI P/L ${pnl >= 0 ? "+" : "-"}$${fmt(Math.abs(pnl))}`
    : `${reason.replace("_", " ")}: ${p.symbol} closed. P/L: ${pnl >= 0 ? "+" : ""}$${fmt(pnl)}`
);
}, [livePrices, onPaperPnl]);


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

const exportPaperHistory = () => {
  if (!journal.length) {
    setNotice("No paper trading history to export.");
    return;
  }

  const headers = [
    "Event",
    "Market",
    "Side",
    "Entry Price",
    "Exit Price",
    "Quantity",
    "Amount",
    "Simulated P/L",
    "Reason",
    "Time"
  ];

  const rows = journal.map(item => [
    item.type || "",
    item.symbol || "",
    item.side || "",
    item.entryPrice ?? item.price ?? "",
    item.type === "CLOSE" ? item.price ?? "" : "",
    item.qty ?? "",
    item.amount ?? "",
    item.type === "CLOSE" ? item.pnl ?? 0 : "",
    item.reason || "",
    item.time || ""
  ]);

  const escapeCSV = value =>
    `"${String(value ?? "").replace(/"/g, '""')}"`;

  const csv = [
    headers,
    ...rows
  ].map(row => row.map(escapeCSV).join(",")).join("\n");

  const blob = new Blob(
    ["\uFEFF" + csv],
    { type: "text/csv;charset=utf-8;" }
  );

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = `IGTRADE-Paper-History-${new Date().toISOString().slice(0, 10)}.csv`;

  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  URL.revokeObjectURL(url);
};
  const riskPct = Number(risk);

  useEffect(() => {
    if (!positions.length) return;

    positions.forEach(p => {
      const currentPrice = Number(
        livePrices[p.symbol]?.price ??
        (p.symbol === sym ? price : p.entry)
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

  const riskCash = validRiskInputs ? equity * riskPct / 100 : 0;

  const positionValue = validRiskInputs && stopPct > 0
    ? riskCash / (stopPct / 100)
    : 0;

  const potentialProfit = validRiskInputs
    ? positionValue * targetPct / 100
    : 0;

  const rr = validRiskInputs ? targetPct / stopPct : 0;

  const estimatedUnits = price > 0 ? positionValue / price : 0;

  const atrWindow = data.slice(-15);

  const trueRanges = atrWindow.slice(1).map((c, i) => {
    const previousClose = atrWindow[i].close;

    return Math.max(
      c.high - c.low,
      Math.abs(c.high - previousClose),
      Math.abs(c.low - previousClose)
    );
  });

  const atr = trueRanges.length
    ? trueRanges.reduce((sum, value) => sum + value, 0) / trueRanges.length
    : 0;

  const atrPercent = price > 0 ? atr / price * 100 : 0;

  const stopAtrRatio = atrPercent > 0 ? stopPct / atrPercent : 0;

  const riskAssessment = !validRiskInputs
    ? "Check your calculator inputs"
    : equity <= 0
      ? "Virtual equity is unavailable"
      : riskPct > 2.5 || rr < 1
        ? "Elevated risk conditions"
        : riskPct > 1.5 || rr < 1.5
          ? "Moderate risk conditions"
          : "Within configured risk limits";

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
        `Calculated position value $${fmt(positionValue)} exceeds available virtual cash $${fmt(cash)}.`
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
    if (
      raw.length < 50 ||
      !(price > 0) ||
      !validRiskInputs
    ) {
      return;
    }

    const botAmount = Number(amount);

    if (
      !Number.isFinite(botAmount) ||
      botAmount <= 0 ||
      botAmount > cash
    ) {
      return;
    }

    // One open position per selected market
    if (positionsRef.current.some(p => p.symbol === sym)) {
      return;
    }

    const opened = open({
      side: signal,
      amount: botAmount
    });

    if (opened) {
      botLastSignal.current = signal;
    }
  }, [
    botRunning,
    signal,
    raw.length,
    price,
    validRiskInputs,
    amount,
    cash,
    positions,
    sym
  ]);

  const backtest = useMemo(() => {
    if (data.length < 30) {
      return { trades: 0, wins: 0, pnl: 0, rate: 0 };
    }

    const c = data.map(x => x.close);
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
      rate: trades ? wins / trades * 100 : 0
    };
  }, [data]);

  const demoAssessment = {
    signal,
    trend: a20 != null && a50 != null
      ? a20 > a50 ? "Bullish" : "Bearish"
      : "Insufficient data",
    rsi: r == null
      ? "Unavailable"
      : r < 30
        ? "Oversold"
        : r > 70
          ? "Overbought"
          : "Neutral",
    momentum: m == null || ms == null
      ? "Insufficient data"
      : m > ms ? "Positive" : "Negative",
    agreement,
    explanation: signal === "BUY"
      ? "Available indicators lean bullish."
      : signal === "SELL"
        ? "bearish."
        : "Indicators do not show sufficient directional agreement."
  };
const researchRegime = useMemo(() => {
  const closes = data
    .map(item => Number(item.close))
    .filter(value => Number.isFinite(value) && value > 0);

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

  const rangePercent = recent.length >= 2
    ? (
        (Math.max(...recent) - Math.min(...recent)) /
        Math.max(recent[recent.length - 1], 0.0000001)
      ) * 100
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
    candleCount: closes.length
  };
}, [data, a20, a50, price, atrPercent, r, m, ms]);
const metric = (name, value, sub) => {
  const n = String(name).toLowerCase();
  const v = String(value).toLowerCase();

  let color = "neutral";

  if (n.includes("selected market")) color = "gold";
  else if (n.includes("price") || n.includes("atr") || n.includes("units")) color = "blue";
  else if (n.includes("trend") || n.includes("signal")) {
    color = v.includes("bullish") || v.includes("buy")
      ? "green"
      : v.includes("bearish") || v.includes("sell")
        ? "red"
        : "yellow";
  }
  else if (n.includes("agreement") || n.includes("reward / risk")) color = "purple";
  else if (n.includes("profit") || n.includes("win")) {
    color = /-\$|\$-/.test(v) ? "red" : "green";
  }
  else if (n.includes("loss") || n.includes("drawdown")) color = "red";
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
  const confirmed = window.confirm(
    "AI LIVE TRADING"
  );

  if (!confirmed) return;

  positionsRef.current = [];

  setCash(Math.max(0, Number(fundingBalance) || 0));
  setPositions([]);
  setJournal([]);
  setEquityHistory([]);
  setBotRunning(false);

  setNotice("Virtual paper account reset successfully.");
};
  const resetSettings = () => {
    setMaxOpenPositions(5);
    setDailyLossLimit(100);
    setFeeBps(10);
    setSpreadBps(5);
    setAlertsEnabled(true);
    setNotice("AI Trading settings restored to defaults.");
  };

  return (
    <div className="ait-root">
      <header className="ait-head">
        <div>
          <small>IG trade with Artificial Intelligence</small>
          <h1>AI Trading Terminal</h1>
        </div>
      </header>

      <div className="ait-navigation">

  {NAV_GROUPS.map(group => (
    <div className="ait-nav-group" key={group.title}>

      <div className="ait-nav-heading">
        {group.title}
      </div>

      <div className="ait-nav-items">

        {group.items.map(item => (
          <button
            key={item.id}
            type="button"
            className={`ait-nav-item ${
              tab === ({
                "Market AI Intelligence": "AI Insights",
                "AI Strategy Lab": "Strategy Lab",
                "Performance AI Analytics": "Portfolio",
                "AI Trading": "Paper Trading",
                "Risk AI Center": "Risk Center",
                "AI Journal": "Journal",
                "Market AI Analysis": "Overview"
              }[item.id] || item.id) ? "active" : ""
            }`}
            onClick={() => {
              const destination = {
                "Market AI Intelligence": "AI Insights",
                "AI Strategy Lab": "Strategy Lab",
                "Performance AI Analytics": "Portfolio",
                "AI Trading": "Paper Trading",
                "Risk AI Center": "Risk Center",
                "AI Journal": "Journal",
                "Market AI Analysis": "Overview"
              };

              setTab(destination[item.id] || item.id);
            }}
          >
            <span className="ait-nav-icon">
              {item.icon}
            </span>

            <span>{item.label}</span>

          </button>
        ))}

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

      {tab === "Pro Terminal" && (
        <ProTerminal
          markets={markets}
          livePrices={livePrices}
          liveCandles={liveCandles}
          historicalCandles={historicalCryptoCandles}
          scanner={scanner}
          data={data}
          sym={sym}
          price={price}
          setNotice={setNotice}
        />
      )}
      {tab === "Overview" && (
        <>
          <div className="ait-metrics">
            {metric("Selected market", `${asset?.name || sym} · ${sym}`, asset?.kind || "Market")}
            {metric("Last price", price ? fmt(price, 6) : "Unavailable", asset?.pair || sym)}
            {metric("Trend", a20 != null && a50 != null ? (a20 > a50 ? "Bullish" : "Bearish") : "Insufficient data", "EMA 20 / EMA 50")}
            {metric("Indicator agreement", `${agreement}%`, "Indicator votes, not profit probability")}
          </div>
<section className="ait-panel ait-feed-health">
  <div className="ait-panelhead">
    <div>
      <h3>Market Data Intelligence</h3>
    </div>
    <b className="ait-paper">LIVE TRADE</b>
  </div>

  <div className="ait-feed-grid">
  {aiMarkets.map(mkt => {
  const liveRows = getMarketCandles(
    liveCandles,
    [mkt.symbol, mkt.pair, mkt.ticker]
  );

  const historyRows =
    historicalCryptoCandles[mkt.symbol] || [];

  const rows = liveRows.length >= 50
    ? liveRows
    : historyRows.length >= 50
      ? historyRows
      : liveRows;

  const count = getCandleCloses(rows).length;

  const feedPrice =
    mkt.kind === "Crypto" &&
    getAiMarketCode(mkt) !== "BTC"
      ? Number(
          cryptoLivePrices[mkt.symbol] ??
          getMarketPrice(livePrices, mkt)
        )
      : getMarketPrice(livePrices, mkt);

  const healthy = count >= 50 && feedPrice > 0;

  const sourceStatus =
    feedPrice <= 0
      ? "PRICE UNAVAILABLE"
      : liveRows.length >= 50
        ? "LIVE CANDLES"
        : historyRows.length >= 50
          ? "LIVE PRICE · HISTORICAL CANDLES"
          : "NEED MORE CANDLES";

  return (
    <div className="ait-feed-item" key={mkt.symbol}>
      <div>
        <strong>{mkt.name || mkt.symbol}</strong>
        <small>{mkt.symbol}</small>
      </div>

      <div>
        <b className={healthy ? "ait-up" : "ait-down"}>
          {healthy ? "DATA READY" : "CHECK FEED"}
        </b>
        <small>{sourceStatus}</small>
        <small>{count} / 50 candles</small>
      </div>
    </div>
  );
})}
  </div>

</section>
          <section className="ait-panel">
            <div className="ait-panelhead">
              <div>
                <h2>{asset?.name || sym} <span>{sym}</span></h2>
                <b className={change >= 0 ? "ait-up" : "ait-down"}>
                  {price ? fmt(price, 6) : "Price unavailable"}
                  {price && ` ${change >= 0 ? "+" : ""}${fmt(change)}%`}
                </b>
              </div>

              <div className="ait-tf">
                {TF.map(t => (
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
      onChange={e => setShow20(e.target.checked)}
    />
    EMA 20
  </label>

  <label>
    <input
      type="checkbox"
      checked={show50}
      onChange={e => setShow50(e.target.checked)}
    />
    EMA 50
  </label>

  <label>
    <input
      type="checkbox"
      checked={showBB}
      onChange={e => setShowBB(e.target.checked)}
    />
    Bollinger Bands
  </label>

  <label>
    <input
      type="checkbox"
      checked={volume}
      onChange={e => setVolume(e.target.checked)}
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
  lines={[
    { name: "RSI 14", values: rsi, color: "#a78bfa" }
  ]}
  min={0}
  max={100}
/>

<IndicatorChart
  title="MACD · 12 / 26 / 9"
  lines={[
    { name: "MACD", values: macd.line, color: "#38bdf8" },
    { name: "Signal", values: macd.signal, color: "#f5c451" }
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
                <b className={`ait-signal ${signal.toLowerCase()}`}>{signal}</b>
              </div>

              <div className="ait-indicators">
                {[
  [
    "RSI (14)",
    fmt(r, 1),
    r == null ? "Insufficient candles" : r < 30 ? "Oversold zone" : r > 70 ? "Overbought zone" : "Neutral zone",
    r == null ? "ait-value-neutral" : r < 30 ? "ait-value-orange" : r > 70 ? "ait-value-red" : "ait-value-blue"
  ],
  [
    "MACD",
    fmt(m, 5),
    m > ms ? "Above signal line" : "Below signal line",
    m > ms ? "ait-value-green" : "ait-value-red"
  ],
  ["EMA 20", fmt(a20, 6), "Short-term reference", "ait-value-blue"],
  ["EMA 50", fmt(a50, 6), "Longer-term reference", "ait-value-purple"],
  ["Bollinger upper", fmt(last(bb)?.upper, 6), "20-period, 2 SD", "ait-value-orange"],
  ["Bollinger lower", fmt(last(bb)?.lower, 6), "20-period, 2 SD", "ait-value-cyan"]
].map(x => (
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
                <b className={
  a20 != null && a50 != null
    ? a20 > a50 ? "ait-value-green" : "ait-value-red"
    : "ait-value-neutral"
}>
  {a20 != null && a50 != null ? (a20 > a50 ? "Bullish" : "Bearish") : "Insufficient data"}
</b>
              </div>

              <div className="ait-row">
                <span>Agreement</span>
                <b className={
  agreement >= 60 ? "ait-value-green" :
  agreement >= 30 ? "ait-value-orange" :
  "ait-value-red"
}>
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
                 <b className={`ait-signal ${demoAssessment.signal.toLowerCase()}`}>
  {demoAssessment.signal}
</b>
                </div>

                <div className="ait-row">
                  <span>Trend</span>
                  <b className={
  demoAssessment.trend === "Bullish"
    ? "ait-value-green"
    : demoAssessment.trend === "Bearish"
      ? "ait-value-red"
      : "ait-value-neutral"
}>
  {demoAssessment.trend}
</b>
                </div>

                <div className="ait-row">
                  <span>RSI condition</span>
                 <b className="ait-value-orange">{demoAssessment.rsi}</b>
                </div>

                <div className="ait-row">
                  <span>Momentum</span>
                 <b className={
  demoAssessment.momentum === "Positive"
    ? "ait-value-green"
    : demoAssessment.momentum === "Negative"
      ? "ait-value-red"
      : "ait-value-neutral"
}>
  {demoAssessment.momentum}
</b>
                </div>

                <div className="ait-row">
                  <span>Indicator agreement</span>
                  <b className={
  demoAssessment.agreement >= 60
    ? "ait-value-green"
    : demoAssessment.agreement >= 30
      ? "ait-value-orange"
      : "ait-value-red"
}>
  {demoAssessment.agreement}%
</b>
                </div>
              </div>
            </section>
          </div>
        </>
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
                  <th>Feed Status</th>
<th>Candles</th>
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

<td>
  <span className={
    x.dataStatus === "CONNECTED"
      ? "ait-value-green"
      : "ait-value-orange"
  }>
    {x.dataStatus || "UNKNOWN"}
  </span>
</td>

<td>{x.dataQuality ?? 0} / 50</td>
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
            <h2>Strategy laboratory</h2>
            <p>
              Transparent EMA crossover historical data
            </p>

            <div className="ait-callout">
              <b>EMA 10 / EMA 25 crossover</b>
            
            </div>
          </section>

          <section className="ait-panel">
            <h2>Historical Data</h2>

            <div className="ait-metrics ait-two">
              {metric("Closed test trades", backtest.trades, "Loaded candle sample")}
              {metric("Win rate", `${fmt(backtest.rate, 1)}%`, "Historical sample")}
              {metric("Net price points", fmt(backtest.pnl, 5), "Before costs")}
              {metric("Winning trades", backtest.wins, "Past sample")}
            </div>
          </section>

          <div className="ait-callout">
            <b>Estimated Trading Cost Model</b>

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

<section className="ait-panel ait-trade-live-chart">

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

    <b className={raw?.length >= 3 ? "ait-up" : "ait-down"}>
      {raw?.length >= 3
        ? "LIVE CANDLES"
        : "WAITING FOR VOLATILE LIVE CANDLES"}
    </b>
  </div>

  <div className="ait-tf">
    {TF.map(t => (
      <button
        key={t}
        className={timeframe === t ? "active" : ""}
        onClick={() => onTimeframeChange(t)}
      >
        {t}
      </button>
    ))}
  </div>

  <CandleChart
    data={raw?.length >= 3 ? data : []}
    e20={raw?.length >= 3 ? e20 : null}
    e50={raw?.length >= 3 ? e50 : null}
    bb={raw?.length >= 3 ? bb : null}
    volume={true}
  />

</section>

    <div className="ait-columns">
          <section className="ait-panel">
            <div className="ait-panelhead">
  <h2>AI Trading</h2>
</div>

            <div className="ait-cash">
              <span>Account balance </span>
              <b>${fmt(cash)}</b>
            </div>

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

            <label>Order value (USD)</label>
            <input
              type="number"
              min="1"
              value={amount}
              onChange={e => setAmount(e.target.value)}
            />

            <label>Stop Loss Distance (%)</label>
            <input
              type="number"
              min="0.1"
              max="99.9"
              step="0.1"
              value={stop}
              onChange={e => setStop(e.target.value)}
            />

            <label>Take Profit Distance (%)</label>
            <input
              type="number"
              min="0.1"
              max="99.9"
              step="0.1"
              value={target}
              onChange={e => setTarget(e.target.value)}
            />

            <div className="ait-row">
              <span>Market / reference</span>
              <b>{sym} · {fmt(price, 6)}</b>
            </div>

            <div className="ait-row">
              <span>Estimated quantity</span>
              <b>{price ? fmt(Number(amount) / price, 8) : "—"}</b>
            </div>

            <button className="ait-primary" onClick={open}>
              Open position
            </button>

            <p className="ait-disclaimer">
              IG & Blackrock broker connection, deposits orders are involved
            </p>
          </section>
</div>
         {activeTradePopupId && (
  <div className="ait-trade-modal-backdrop">
    <section className="ait-panel ait-open-trade-popup">
  <h2>Open AI trade</h2>

          {positions.length ? positions
  .filter(p => !activeTradePopupId || p.id === activeTradePopupId)
  .map(p => {
             const livePositionPrice = getPaperLivePrice(
  livePrices,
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
        Manual Close
      </button>

    </div>

  </div>
);
            }) : (
              <div className="ait-empty">
                No open AI trade positions yet
              </div>
                         )}
    </section>
  </div>
)}
  </>
)}

      {tab === "Portfolio" && (
        <>
         
<div className="ait-metrics">
  {metric("Balance", `$${fmt(cash)}`, "Live account")}
  {metric("Open positions", positions.length, "")}

  <div className={`ait-metric ${unrealized >= 0 ? "ait-profit" : "ait-loss"}`}>
    <small>Unrealized P/L</small>
    <strong>{unrealized >= 0 ? "+" : ""}${fmt(unrealized)}</strong>
    <span>Available prices</span>
  </div>

  <div className={`ait-metric ${closed >= 0 ? "ait-profit" : "ait-loss"}`}>
    <small>Closed P/L</small>
    <strong>{closed >= 0 ? "+" : ""}${fmt(closed)}</strong>
    <span>Live journal</span>
  </div>
</div>


          <section className="ait-panel">
            <div className="ait-panelhead">
              <h2>Portfolio Equity Curve</h2>
              <b>${fmt(equity)}</b>
            </div>

            <EquityChart history={equityHistory} />
          </section>

          <section className="ait-panel">
            <h2>Portfolio allocation</h2>

            {positions.length ? positions.map(p => (
              <div className="ait-position" key={p.id}>
                <div>
                  <b>{p.symbol} · {p.side}</b>
                  <small>{fmt(p.qty, 8)} units · Entry ${fmt(p.entry, 6)}</small>
                </div>

                <strong>${fmt(p.amount)}</strong>
              </div>
            )) : (
              <div className="ait-empty">
                Your portfolio is empty
              </div>
            )}
          </section>

          <section className="ait-panel">
            <CorrelationMatrix
 markets={aiMarkets}
  liveCandles={liveCandles}
/>
            <h2>Performance Analytics</h2>

            <div className="ait-metrics ait-two">
              {metric("Closed trades", closedTrades.length, "Completed positions")}
              {metric("Win rate", `${fmt(winRate, 1)}%`, "Historical results")}
              {metric("Average win", `$${fmt(averageWin)}`, "Winning positions")}
              {metric("Average loss", `$${fmt(averageLoss)}`, "Losing positions")}
              {metric("Current drawdown", `${fmt(drawdown, 2)}%`, "From recorded equity peak")}
              {metric("Estimated open-position costs", `$${fmt(estimatedRoundTripCost)}`, "Illustrative fees and spread")}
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
  livePrices={livePrices}
  markets={aiMarkets}
/>

<AdvancedRiskEngine
  positions={positions}
  livePrices={livePrices}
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

                <td>{item.symbol}</td>

                <td>{item.side}</td>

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
    <strong className="ait-value-blue">{price ? fmt(price, 6) : "Unavailable"}</strong>
    <span>Current</span>
  </div>

  <div className="ait-metric">
    <small>RSI</small>
    <strong className={
      r == null ? "ait-value-neutral" :
      r < 30 ? "ait-value-orange" :
      r > 70 ? "ait-value-red" : "ait-value-blue"
    }>{fmt(r, 2)}</strong>
    <span>14-period RSI</span>
  </div>

  <div className="ait-metric">
    <small>MACD</small>
    <strong className={m >= 0 ? "ait-value-green" : "ait-value-red"}>{fmt(m, 6)}</strong>
    <span>MACD line</span>
  </div>

  <div className="ait-metric">
    <small>Support</small>
    <strong className="ait-value-green">{support ? fmt(support, 6) : "Unavailable"}</strong>
    <span>Recent 20-candle low</span>
  </div>

  <div className="ait-metric">
    <small>Resistance</small>
    <strong className="ait-value-orange">{resistance ? fmt(resistance, 6) : "Unavailable"}</strong>
    <span>Recent 20-candle high</span>
  </div>
</div>


            <h3>Indicator Explanation</h3>

            
{signalReasons.map(item => (
  <div className="ait-row" key={item.name}>
    <span>{item.name}</span>
    <b className={
      item.result === "Bullish" ||
      item.result === "Positive momentum" ||
      item.result === "Above EMA 20"
        ? "ait-value-green"
        : item.result === "Bearish" ||
          item.result === "Negative momentum" ||
          item.result === "Below EMA 20"
          ? "ait-value-red"
          : "ait-value-orange"
    }>
      {item.result}
    </b>
  </div>
))}

            <div className="ait-callout">
              <b>Signal Interpretation</b>

              <p>
                {signal === "BUY"
                  ? "The available rule-based indicators currently lean bullish"
                  : signal === "SELL"
                    ? "The available rule-based indicators currently lean bearish"
                    : "The available indicators agreement for a directional signal"}
              </p>

              <div className="ait-row">
                <span>Indicator agreement</span>
                <b className={
  agreement >= 60 ? "ait-value-green" :
  agreement >= 30 ? "ait-value-orange" :
  "ait-value-red"
}>
  {agreement}%
</b>
              </div>

              <div className="ait-row">
                <span>Trend</span>
               <b className={
  a20 != null && a50 != null
    ? a20 > a50 ? "ait-value-green" : "ait-value-red"
    : "ait-value-neutral"
}>
  {a20 != null && a50 != null
    ? a20 > a50 ? "Bullish" : "Bearish"
    : "Unavailable"}
</b>
              </div>

              <div className="ait-row">
                <span>Momentum</span>
                <b className={
  demoAssessment.momentum === "Positive"
    ? "ait-value-green"
    : demoAssessment.momentum === "Negative"
      ? "ait-value-red"
      : "ait-value-orange"
}>
  {demoAssessment.momentum}
</b>
              </div>
            </div>
          </section>

          <section className="ait-panel">
            <h2>Market Structure</h2>

            <div className="ait-row">
              <span>Recent support</span>
              <b>{fmt(support, 6)}</b>
            </div>

            <div className="ait-row">
              <span>Recent resistance</span>
              <b>{fmt(resistance, 6)}</b>
            </div>

            <div className="ait-row">
              <span>ATR</span>
              <b>{fmt(atr, 6)}</b>
            </div>

            <div className="ait-row">
              <span>ATR percentage</span>
              <b>{fmt(atrPercent, 3)}%</b>
            </div>

            <div className="ait-row">
              <span>Market</span>
              <b>{marketDataQuality}</b>
            </div>

            <div className="ait-row">
              <span>Candle count</span>
              <b>{data.length}</b>
            </div>

            <div className="ait-callout">
              <b>Research Note</b>
            </div>
          </section>
          <section className="ait-panel ait-regime-panel">
  <div className="ait-panelhead">
    <div>
      <small>IGTRADE with Artificial Intelligence(AI LIVE)</small>
      <h2>Market Regime Intelligence</h2>
      <p>Trend, volatility and momentum research</p>
    </div>
    <b className="ait-paper">AI RESEARCH</b>
  </div>

  <div className="ait-metrics ait-two">
    <div className="ait-metric">
      <small>Market Regime</small>
      <strong>{researchRegime.trendState}</strong>
      <span>EMA 20 / EMA 50 structure</span>
    </div>

    <div className="ait-metric">
      <small>Trend Strength Index</small>
      <strong>{fmt(researchRegime.trendStrength, 2)}</strong>
      <span>EMA separation display · 0–100</span>
    </div>

    <div className="ait-metric">
      <small>Volatility Regime</small>
      <strong>{researchRegime.volatilityState}</strong>
      <span>Based on ATR percentage</span>
    </div>

    <div className="ait-metric">
      <small>Momentum Regime</small>
      <strong>{researchRegime.momentumState}</strong>
      <span>RSI and MACD comparison</span>
    </div>
  </div>

  <div className="ait-risk-graph-panel">
    <div className="ait-panelhead">
      <div>
        <h3>Trend Strength Monitor</h3>
        <p>EMA separation relative to current price</p>
      </div>
      <strong>{fmt(researchRegime.trendStrength, 2)} / 100</strong>
    </div>

    <div className="ait-regime-track">
      <div
        className="ait-regime-fill"
        style={{
          width: `${researchRegime.trendStrength}%`
        }}
      />
    </div>

    <div className="ait-graph-footer">
      <span>Weak</span>
      <span>Moderate</span>
      <span>Strong</span>
    </div>
  </div>

  <div className="ait-risk-model-summary">
    <div className="ait-row">
      <span>Recent 20-candle range</span>
      <strong>
        {researchRegime.rangePercent == null
          ? "Unavailable"
          : `${fmt(researchRegime.rangePercent, 3)}%`}
      </strong>
    </div>

    <div className="ait-row">
      <span>ATR percentage</span>
      <strong>{fmt(researchRegime.volatility, 3)}%</strong>
    </div>

    <div className="ait-row">
      <span>Available candle history</span>
      <strong>{researchRegime.candleCount}</strong>
    </div>

    <div className="ait-row">
      <span>Research data status</span>
      <strong>{researchRegime.dataStatus}</strong>
    </div>
  </div>

  <div className="ait-callout">
    <b>Research Interpretation</b>
    <p>
      {researchRegime.trendState === "Unavailable"
        ? "Trend analysis is unavailable because the required price or EMA data is missing."
        : researchRegime.trendState === "Sideways"
          ? "The selected market currently shows limited separation between EMA 20 and EMA 50."
          : researchRegime.trendState === "Bullish Trend"
            ? "EMA structure currently shows a bullish directional bias. This is a historical indicator observation, not a prediction."
            : "EMA structure currently shows a bearish directional bias. This is a historical indicator observation, not a prediction."}
    </p>
  </div>
</section>
        </div>
      )}

      {tab === "Alerts" && (
        <div className="ait-columns">
          <section className="ait-panel">
            <div className="ait-panelhead">
  <div>
    <h2>Smart Price Alert</h2>
    <p>Market price threshold monitoring</p>
  </div>

  <button
    type="button"
    className={alertsEnabled ? "ait-bot-stop" : "ait-bot-start"}
    onClick={() => {
      setAlertsEnabled(value => !value);
    }}
  >
    {alertsEnabled ? "ALERTS ON" : "ALERTS OFF"}
  </button>
</div>

            <label>Alert direction</label>

            <select
              value={priceAlertDirection}
              onChange={e => setPriceAlertDirection(e.target.value)}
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
              onChange={e => setPriceAlertTarget(e.target.value)}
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

            {activePositionAlerts.length ? activePositionAlerts.map(p => (
              <div className="ait-position" key={p.id}>
                <div>
                  <b>{p.symbol} · {p.side}</b>
                  <small>Current: {fmt(p.currentPrice, 6)}</small>
                  <small>Stop Loss: {fmt(p.stopPrice, 6)}</small>
                  <small>Take Profit: {fmt(p.targetPrice, 6)}</small>
                </div>

                <strong>{p.status}</strong>
              </div>
            )) : (
              <div className="ait-empty">
                No open positions to monitor
              </div>
            )}
          </section>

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
        {alertHistory.filter(item => item.type === "PRICE").length}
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
      <div className="ait-empty">
        No alert events recorded yet
      </div>
    ) : (
      alertHistory.map(item => (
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
            <input
              type="number"
              min="1"
              max="50"
              step="1"
              value={maxOpenPositions}
              onChange={e => {
                const v = Number(e.target.value);
                setMaxOpenPositions(
                  e.target.value === "" ? "" : Math.min(50, Math.max(1, v))
                );
              }}
            />

            <label>Daily realized loss limit (USD)</label>
            <input
              type="number"
              min="1"
              max="1000000"
              step="1"
              value={dailyLossLimit}
              onChange={e => {
                const v = Number(e.target.value);
                setDailyLossLimit(
                  e.target.value === "" ? "" : Math.min(1000000, Math.max(1, v))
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
              onChange={e => {
                const v = Number(e.target.value);
                setFeeBps(
                  e.target.value === "" ? "" : Math.min(1000, Math.max(0, v))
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
              onChange={e => {
                const v = Number(e.target.value);
                setSpreadBps(
                  e.target.value === "" ? "" : Math.min(1000, Math.max(0, v))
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
                onChange={e => setAlertsEnabled(e.target.checked)}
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
              <span>Maximum open positions</span>
              <b>{fmt(maxOpenPositions, 0)}</b>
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
