/* Shared market engine: used by the dashboard (browser) and the 24/7 trader (server). */
(function (root) {
  const HOST = 'https://data-api.binance.vision';
  const SKIP = /(UP|DOWN|BULL|BEAR)USDT$|^(USDC|FDUSD|TUSD|USDP|BUSD|DAI|AEUR|EUR|USDE)USDT$/;
  const sum = a => a.reduce((x, y) => x + y, 0);

  async function getJSON(url, f) {
    const r = await f(url);
    if (!r.ok) throw new Error('Market data error ' + r.status);
    return r.json();
  }

  // Reads 30 one-minute candles for one asset and labels trend, risk and the 30-minute call.
  function analyse(t, k) {
    const close = k.map(x => +x[4]), first = +k[0][1], last = close[close.length - 1];
    const back5 = close[Math.max(0, close.length - 6)];
    const rets = close.slice(1).map((v, i) => (v - close[i]) / close[i] * 100);
    const mean = sum(rets) / rets.length;
    const volat = Math.sqrt(sum(rets.map(v => (v - mean) ** 2)) / rets.length);
    const range = (Math.max(...k.map(x => +x[2])) - Math.min(...k.map(x => +x[3]))) / first * 100;
    const q = k.map(x => +x[7]), tb = k.map(x => +x[10]);
    const buyShare = sum(q) ? sum(tb) / sum(q) : 0.5;
    const surge = (sum(q.slice(-5)) / 5) / ((sum(q.slice(0, -5)) / Math.max(1, q.length - 5)) || 1);
    const r30 = (last - first) / first * 100, r5 = (last - back5) / back5 * 100;
    const risk = volat >= 0.25 || range >= 3 ? 'High' : volat >= 0.12 || range >= 1.5 ? 'Medium' : 'Low';
    const trend = r30 >= 0.8 && buyShare >= 0.55 ? 'High rise' : r30 <= -0.8 && buyShare <= 0.45 ? 'High fall' : 'Neutral';
    const score = (buyShare - 0.5) * 60 + r5 * 10 + r30 * 5 + (Math.min(surge, 3) - 1) * 5 - (risk === 'High' ? 12 : 0);
    const action = trend === 'High rise' && risk !== 'High' && r5 >= 0 && surge >= 1 ? 'Trade'
      : trend === 'High rise' ? 'Watch' : trend === 'High fall' ? 'Avoid' : 'Wait';
    return {symbol: t.symbol, name: t.symbol.replace(/USDT$/, ''), price: last, chg24: +t.priceChangePercent,
      vol24: +t.quoteVolume, r5, r30, buyShare, surge, volat, range, risk, trend, score, action,
      buyQuote: sum(tb), totalQuote: sum(q)};
  }

  async function scan(opts) {
    opts = opts || {};
    const f = opts.fetch || fetch;
    const all = await getJSON(HOST + '/api/v3/ticker/24hr', f);
    const top = all.filter(t => t.symbol.endsWith('USDT') && !SKIP.test(t.symbol))
      .sort((a, b) => b.quoteVolume - a.quoteVolume).slice(0, opts.top || 30);
    const rows = await Promise.all(top.map(t =>
      getJSON(HOST + '/api/v3/klines?symbol=' + t.symbol + '&interval=1m&limit=30', f).then(k => analyse(t, k)).catch(() => null)));
    return rows.filter(Boolean).sort((a, b) => b.score - a.score);
  }

  const api = {scan, analyse};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Engine = api;
})(typeof self !== 'undefined' ? self : this);
