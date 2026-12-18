// TradeLens data proxy — Yahoo Finance chart/spark APIs have no CORS headers,
// so this Worker fetches server-side and re-serves JSON with CORS + edge cache.
// Endpoints:
//   GET /quote?symbols=AAPL,NVDA,BBCA.JK   -> batch quotes + 1mo spark closes
//   GET /chart?symbol=AAPL&range=6mo&interval=1d -> OHLCV candles + meta
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

function json(body, status = 200, cacheSec = 120) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Cache-Control": `public, max-age=${cacheSec}` },
  });
}

async function yahoo(path) {
  const r = await fetch(`https://query1.finance.yahoo.com${path}`, {
    headers: { "User-Agent": UA, Accept: "application/json" },
    cf: { cacheTtl: 120, cacheEverything: true },
  });
  if (!r.ok) throw new Error(`yahoo ${r.status}`);
  return r.json();
}

const SYM_RE = /^[A-Za-z0-9^.\-=]{1,15}$/;

async function quote(symbols) {
  const list = symbols.split(",").map(s => s.trim()).filter(s => SYM_RE.test(s)).slice(0, 60);
  if (!list.length) return json({ error: "no valid symbols" }, 400, 0);
  // Spark endpoint: 1mo daily closes. Yahoo rejects >~20 symbols per call,
  // so chunk into groups of 20 and fetch in parallel.
  const chunks = [];
  for (let i = 0; i < list.length; i += 20) chunks.push(list.slice(i, i + 20));
  const parts = await Promise.all(chunks.map(c =>
    yahoo(`/v8/finance/spark?symbols=${encodeURIComponent(c.join(","))}&range=1mo&interval=1d`)
      .catch(() => ({}))));
  const d = Object.assign({}, ...parts);
  const out = [];
  for (const sym of list) {
    const s = d[sym];
    if (!s || !Array.isArray(s.close) || !s.close.length) continue;
    const closes = s.close.filter(v => v != null);
    if (!closes.length) continue;
    const price = closes[closes.length - 1];
    // spark previousClose = close BEFORE the range starts, not yesterday. Use prior close.
    const prev = closes.length > 1 ? closes[closes.length - 2] : price;
    const weekAgo = closes[Math.max(0, closes.length - 6)];
    const monthAgo = closes[0];
    out.push({
      symbol: sym,
      price,
      prevClose: prev,
      changePct: prev ? (price / prev - 1) * 100 : null,
      change5dPct: weekAgo ? (price / weekAgo - 1) * 100 : null,
      change1moPct: monthAgo ? (price / monthAgo - 1) * 100 : null,
      spark: closes,
    });
  }
  return json({ quotes: out, asOf: new Date().toISOString() }, 200, 180);
}

async function chart(symbol, range, interval) {
  if (!SYM_RE.test(symbol)) return json({ error: "bad symbol" }, 400, 0);
  const R = ["1d","5d","1mo","3mo","6mo","1y","2y","5y","max"].includes(range) ? range : "6mo";
  const I = ["1m","5m","15m","30m","60m","1d","1wk","1mo"].includes(interval) ? interval : "1d";
  const d = await yahoo(`/v8/finance/chart/${encodeURIComponent(symbol)}?range=${R}&interval=${I}&includePrePost=false`);
  const res = d?.chart?.result?.[0];
  if (!res) return json({ error: "no data", detail: d?.chart?.error || null }, 404, 30);
  const q = res.indicators?.quote?.[0] || {};
  const ts = res.timestamp || [];
  const candles = [];
  for (let i = 0; i < ts.length; i++) {
    if (q.open?.[i] == null || q.close?.[i] == null) continue;
    candles.push({
      time: ts[i], open: q.open[i], high: q.high[i], low: q.low[i],
      close: q.close[i], volume: q.volume?.[i] || 0,
    });
  }
  // lightweight-charts needs strictly ascending unique times
  candles.sort((a, b) => a.time - b.time);
  const m = res.meta || {};
  return json({
    symbol,
    meta: {
      name: m.longName || m.shortName || symbol,
      exchange: m.fullExchangeName || m.exchangeName || "",
      currency: m.currency || "USD",
      price: m.regularMarketPrice ?? (candles.length ? candles[candles.length - 1].close : null),
      prevClose: m.chartPreviousClose ?? m.previousClose ?? null,
      dayHigh: m.regularMarketDayHigh ?? null,
      dayLow: m.regularMarketDayLow ?? null,
      volume: m.regularMarketVolume ?? null,
      fiftyTwoWeekHigh: m.fiftyTwoWeekHigh ?? null,
      fiftyTwoWeekLow: m.fiftyTwoWeekLow ?? null,
    },
    candles,
  }, 200, I === "1d" || I === "1wk" ? 900 : 180);
}

export default {
  async fetch(req) {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    try {
      if (url.pathname === "/quote") return await quote(url.searchParams.get("symbols") || "");
      if (url.pathname === "/chart")
        return await chart(url.searchParams.get("symbol") || "",
          url.searchParams.get("range") || "6mo", url.searchParams.get("interval") || "1d");
      if (url.pathname === "/")
        return json({ service: "tradelens-data", endpoints: ["/quote?symbols=AAPL,NVDA", "/chart?symbol=AAPL&range=6mo&interval=1d"] });
      return json({ error: "not found" }, 404, 0);
    } catch (e) {
      return json({ error: String(e && e.message || e) }, 502, 0);
    }
  },
};
