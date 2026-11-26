
const BASE_URLS = [
  "https://api.binance.com",
  "https://data-api.binance.vision"
];

const ALLOWED_ACTIONS = {
  exchangeInfo: "/api/v3/exchangeInfo",
  ticker24hr: "/api/v3/ticker/24hr",
  klines: "/api/v3/klines"
};

const ALLOWED_INTERVALS = [
  "1m", "5m", "15m", "30m", "1h", "4h", "1d"
];

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  const {
    action,
    symbol,
    interval = "1m",
    limit = "500"
  } = req.query || {};

  if (!Object.prototype.hasOwnProperty.call(ALLOWED_ACTIONS, action)) {
    return res.status(400).json({
      error: "Unsupported Binance action"
    });
  }

  const params = new URLSearchParams();

  if (action === "klines") {
    if (
      !symbol ||
      !/^[A-Z0-9]{2,20}$/.test(symbol)
    ) {
      return res.status(400).json({
        error: "Invalid symbol"
      });
    }

    if (!ALLOWED_INTERVALS.includes(interval)) {
      return res.status(400).json({
        error: "Unsupported interval"
      });
    }

    const requestedLimit = Number(limit);
    const safeLimit = Number.isFinite(requestedLimit)
      ? Math.min(500, Math.max(1, Math.floor(requestedLimit)))
      : 500;

    params.set("symbol", symbol);
    params.set("interval", interval);
    params.set("limit", String(safeLimit));
  }

  if (
    action === "ticker24hr" &&
    symbol &&
    /^[A-Z0-9]{2,20}$/.test(symbol)
  ) {
    params.set("symbol", symbol);
  }

  let lastError = null;

  for (const baseUrl of BASE_URLS) {
    try {
      const query = params.toString();
      const endpoint = ALLOWED_ACTIONS[action];

      const url = `${baseUrl}${endpoint}${query ? `?${query}` : ""}`;

      const response = await fetch(url, {
        headers: {
          "Accept": "application/json"
        }
      });

      if (!response.ok) {
        lastError = `Binance HTTP ${response.status}`;
        continue;
      }

      const data = await response.json();

      res.setHeader(
        "Cache-Control",
        action === "exchangeInfo"
          ? "s-maxage=300, stale-while-revalidate=600"
          : "s-maxage=5, stale-while-revalidate=10"
      );

      return res.status(200).json(data);

    } catch (error) {
      lastError = error.message || "Binance request failed";
    }
  }

  console.error("Binance proxy failed:", lastError);

  return res.status(502).json({
    error: "Binance market data unavailable",
    details: lastError
  });
}
