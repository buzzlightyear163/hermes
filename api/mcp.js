/* Hermes MCP server · Montra (Elysium) and Hyperliquid for any AI agent.
   Transport: MCP streamable HTTP, stateless JSON-RPC 2.0 over POST, JSON responses.
   Read-only: no keys, no wallet, nothing is signed or stored. Data comes from Montra's public API
   (https://api.montramarkets.xyz) and Hyperliquid's public info endpoint. */

const MONTRA = "https://api.montramarkets.xyz";
const HL = "https://api.hyperliquid.xyz/info";
const VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER = { name: "hermes", title: "Hermes · Montra for agents", version: "1.0.0" };
const INSTRUCTIONS = [
  "Hermes reads Montra live. Montra is the token launchpad on Elysium, Hyperliquid's L2. Every Montra token trades in its own Uniswap v4 pool from the first block, priced in HYPE.",
  "Use montra_trending or montra_new for the market, montra_search to find a token by name, montra_coin for one token (add include: holders, trades or candles), montra_wallet for a wallet's holdings, trades, fees earned or past launches, and montra_stats for totals.",
  "Before you call a token safe or unsafe, check montra_coin with include holders and montra_wallet on its creator with part launches: a dev with many dead launches is a warning.",
  "USD values are converted from HYPE at Montra's live HYPE price. Graduation is a milestone at 16.8x the opening price, not a migration. Anyone can launch a token with the same name, so always identify tokens by contract address.",
  "All data is live at the time of the call. Say so, and never invent numbers that a tool did not return."
].join(" ");

/* ---------- helpers ---------- */
async function get(url, opt = {}, ms = 9000, retry = 1) {
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, Object.assign({ headers: { accept: "application/json", "user-agent": "hermes-mcp/1.0" } }, opt, { signal: ctl.signal }));
    if (r.status === 404) { const e = new Error("Not found on Montra"); e.notFound = true; throw e; }
    if (r.status >= 500 && retry > 0) { clearTimeout(tm); await new Promise(res => setTimeout(res, 400)); return get(url, opt, ms, retry - 1); }
    if (!r.ok) throw new Error(`Upstream answered ${r.status}`);
    return await r.json();
  } catch (e) {
    if (e.name === "AbortError") throw new Error("Upstream timed out, try again");
    throw e;
  } finally { clearTimeout(tm); }
}
const montra = path => get(MONTRA + path);
const hl = body => get(HL, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body) });
const ADDR = /^0x[a-fA-F0-9]{40}$/;
const addr = (v, what) => { const s = String(v || "").trim(); if (!ADDR.test(s)) throw new Error(`${what} must be a 0x address (40 hex characters)`); return s.toLowerCase(); };
const n = v => (v == null || v === "" || !isFinite(Number(v)) ? null : Number(v));
const r2 = v => (v == null ? null : Math.round(v * 100) / 100);
const wei = v => (v == null ? null : Number(v) / 1e18);
const iso = ms => (ms ? new Date(ms).toISOString() : null);
const clamp = (v, lo, hi, d) => { const x = parseInt(v, 10); return isFinite(x) ? Math.max(lo, Math.min(hi, x)) : d; };
const ROUTE = { creator: "creator", holders: "holders (paid in HYPE, streamed over an hour)", wallet: "a set wallet", splitter: "split between 2-4 addresses" };

// keep what an agent needs, drop pool internals
function slim(t) {
  if (!t) return null;
  const hype = t.quote && t.quote.usd;
  const o = {
    address: t.address, name: t.name, symbol: t.symbol, creator: t.creator,
    priceUsd: n(t.priceUsd), marketCapUsd: r2(n(t.marketCapUsd)), volume24hUsd: r2(n(t.volume24hUsd)), change24hPct: r2(n(t.change24hPct)),
    volume1hUsd: r2(n(t.volume1hUsd)), traders1h: n(t.traders1h), holders: n(t.holders), swaps: n(t.swaps),
    feePct: t.totalFeePips != null ? t.totalFeePips / 10000 : null, feeGoesTo: ROUTE[t.recipientKind] || t.recipientKind || null, feeRecipient: t.recipient || null,
    graduation: t.graduation ? { stage: t.graduation.stage, progressPct: (t.graduation.progressBps || 0) / 100, graduatedAt: iso(t.graduation.graduatedAt) } : null,
    launchedAt: iso(t.launchedAt), lastTradeAt: iso(t.lastTradeAt),
    montraUrl: t.address ? `https://montramarkets.xyz/token/${String(t.address).toLowerCase()}` : null
  };
  if (hype) o.hypeUsd = hype;
  const md = t.metadata || {};
  if (md.website) o.website = md.website;
  if (md.twitter) o.x = md.twitter;
  if (t.description) o.description = String(t.description).slice(0, 400);
  return o;
}
const list = (j, key = "tokens") => ({ total: j.total != null ? j.total : (j[key] || []).length, tokens: (j[key] || []).map(slim) });

/* ---------- tools ---------- */
const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const TOOLS = [
  {
    name: "montra_trending", title: "Trending on Montra",
    description: "Tokens trending on Montra right now, with market cap, 24h volume and change, holders, fee and graduation progress.",
    inputSchema: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 30, default: 10 } } },
    run: async a => list(await montra(`/api/tokens?sort=trending&limit=${clamp(a.limit, 1, 30, 10)}`))
  },
  {
    name: "montra_new", title: "New launches on Montra",
    description: "The newest token launches on Montra, newest first.",
    inputSchema: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 30, default: 10 } } },
    run: async a => list(await montra(`/api/tokens?sort=new&limit=${clamp(a.limit, 1, 30, 10)}`))
  },
  {
    name: "montra_search", title: "Search Montra",
    description: "Find Montra tokens by name or ticker. Many tokens share names, so compare addresses, holders and market cap.",
    inputSchema: { type: "object", properties: { query: { type: "string", description: "Name or ticker" }, limit: { type: "integer", minimum: 1, maximum: 30, default: 10 } }, required: ["query"] },
    run: async a => { const q = String(a.query || "").trim().slice(0, 60); if (!q) throw new Error("query is required"); return list(await montra(`/api/tokens?search=${encodeURIComponent(q)}&limit=${clamp(a.limit, 1, 30, 10)}`)); }
  },
  {
    name: "montra_coin", title: "One Montra token",
    description: "Everything about one Montra token by contract address: price, market cap, holders, volume, fee and where it goes, graduation, buys vs sells, creator fees. include adds holder concentration, the latest trades or price candles.",
    inputSchema: { type: "object", properties: { ca: { type: "string", description: "Token contract address (0x…)" }, include: { type: "array", items: { type: "string", enum: ["holders", "trades", "candles"] } }, limit: { type: "integer", minimum: 1, maximum: 50, default: 15, description: "Rows for trades and holders" } }, required: ["ca"] },
    run: async a => {
      const ca = addr(a.ca, "ca"), inc = Array.isArray(a.include) ? a.include : [], lim = clamp(a.limit, 1, 50, 15);
      const t = await montra(`/api/tokens/${ca}`), hype = (t.quote && t.quote.usd) || null, s = t.stats || {};
      const out = { token: slim(t), activity: { buys: n(s.buys), sells: n(s.sells), creatorFeesHype: r2(wei(s.creatorFees)), creatorFeesUsd: hype && s.creatorFees ? r2(wei(s.creatorFees) * hype) : null, creatorClaimedHype: r2(wei(s.creatorClaimed)) } };
      const jobs = [];
      if (inc.includes("holders")) jobs.push(montra(`/api/tokens/${ca}/holders`).then(h => { out.holders = { count: n(h.count), top10Pct: r2(n(h.top10Pct)), creatorPct: r2(n(h.creatorPct)), inPoolPct: r2(n(h.inPoolPct)), top: (h.holders || []).slice(0, lim).map(x => ({ address: x.address, pct: r2(n(x.pct)), isCreator: !!x.isCreator })) }; }).catch(e => { out.holders = { error: e.message }; }));
      if (inc.includes("trades")) jobs.push(montra(`/api/tokens/${ca}/trades?limit=${lim}`).then(j => { out.trades = (j.trades || []).map(x => ({ side: x.isBuy ? "buy" : "sell", hype: r2(wei(x.quoteAmount)), usd: hype ? r2(wei(x.quoteAmount) * hype) : null, wallet: x.sender, at: iso(x.t), tx: x.txHash })); }).catch(e => { out.trades = { error: e.message }; }));
      if (inc.includes("candles")) jobs.push(montra(`/api/tokens/${ca}/candles`).then(j => { const c = Array.isArray(j) ? j : (j.candles || j.data || []); out.candles = c.slice(-48); }).catch(e => { out.candles = { error: e.message }; }));
      await Promise.all(jobs);
      return out;
    }
  },
  {
    name: "montra_wallet", title: "A wallet on Montra",
    description: "A wallet on Montra. part = holdings (tokens held and USD value), trades (recent trades), earned (creator fees earned) or launches (every token this wallet launched, with how each one did: use it to check a dev's history).",
    inputSchema: { type: "object", properties: { wallet: { type: "string", description: "Wallet address (0x…)" }, part: { type: "string", enum: ["holdings", "trades", "earned", "launches"], default: "holdings" } }, required: ["wallet"] },
    run: async a => {
      const w = addr(a.wallet, "wallet"), part = ["holdings", "trades", "earned", "launches"].includes(a.part) ? a.part : "holdings";
      const j = await montra(`/api/wallets/${w}/${part}`);
      if (part === "holdings") { const h = (j.holdings || []).map(x => Object.assign(slim(x), { balance: wei(x.balance), valueHype: r2(n(x.value)), valueUsd: r2(n(x.valueUsd)) })); return { wallet: w, total: j.total != null ? j.total : h.length, totalValueUsd: r2(h.reduce((s, x) => s + (x.valueUsd || 0), 0)), holdings: h }; }
      if (part === "launches") {
        const t = (j.tokens || []).map(slim);
        return { wallet: w, launched: j.total != null ? j.total : t.length, graduated: t.filter(x => x.graduation && x.graduation.stage === "graduated").length, underThreeHolders: t.filter(x => (x.holders || 0) <= 3).length, launches: t };
      }
      if (part === "trades") { const tr = j.trades || j.items || []; return { wallet: w, trades: tr.slice(0, 40).map(x => ({ token: x.token || x.address || null, side: x.isBuy == null ? x.side : x.isBuy ? "buy" : "sell", hype: r2(wei(x.quoteAmount)), at: iso(x.t), tx: x.txHash })) }; }
      return Object.assign({ wallet: w }, j);
    }
  },
  {
    name: "montra_stats", title: "Montra totals",
    description: "Montra in totals: tokens launched (all time and 24h), holders, volume, swaps and fees.",
    inputSchema: { type: "object", properties: {} },
    run: async () => { const s = await montra("/api/stats"); return { tokensLaunched: n(s.tokensLaunched), launched24h: n(s.launched24h), holders: n(s.holders), volumeUsd: r2(n(s.volumeUsd)), volume24hUsd: r2(n(s.volume24hUsd)), swaps: n(s.swaps), swaps24h: n(s.swaps24h), feesUsd: r2(n(s.feesUsd)), fees24hUsd: r2(n(s.fees24hUsd)), quotes: s.quotes || [] }; }
  },
  {
    name: "hl_mids", title: "Hyperliquid prices",
    description: "Mid prices on Hyperliquid. Pass coins to get only those (for example HYPE, BTC, ETH, SOL); leave empty for every market.",
    inputSchema: { type: "object", properties: { coins: { type: "array", items: { type: "string" } } } },
    run: async a => { const m = await hl({ type: "allMids" }), want = (a.coins || []).map(c => String(c).toUpperCase()); if (!want.length) return { markets: Object.keys(m).length, mids: m }; const o = {}; want.forEach(c => { if (m[c] != null) o[c] = Number(m[c]); }); return { mids: o, missing: want.filter(c => m[c] == null) }; }
  },
  {
    name: "hl_positions", title: "Hyperliquid positions",
    description: "A wallet's open perp positions on Hyperliquid: size, entry, leverage, unrealized PnL and liquidation price, plus account value.",
    inputSchema: { type: "object", properties: { user: { type: "string", description: "Wallet address (0x…)" } }, required: ["user"] },
    run: async a => { const u = addr(a.user, "user"), d = await hl({ type: "clearinghouseState", user: u }), m = d.marginSummary || {}; return { user: u, accountValueUsd: r2(n(m.accountValue)), marginUsedUsd: r2(n(m.totalMarginUsed)), withdrawableUsd: r2(n(d.withdrawable)), positions: (d.assetPositions || []).map(p => p.position).map(p => ({ coin: p.coin, side: Number(p.szi) < 0 ? "short" : "long", size: Math.abs(Number(p.szi)), entryPx: n(p.entryPx), leverage: p.leverage ? `${p.leverage.value}x ${p.leverage.type}` : null, unrealizedPnlUsd: r2(n(p.unrealizedPnl)), liquidationPx: n(p.liquidationPx), positionValueUsd: r2(n(p.positionValue)) })) }; }
  },
  {
    name: "hl_book", title: "Hyperliquid order book",
    description: "The live order book for one Hyperliquid market: best bid and ask, spread and the top levels.",
    inputSchema: { type: "object", properties: { coin: { type: "string", description: "Market, for example HYPE" }, depth: { type: "integer", minimum: 1, maximum: 20, default: 5 } }, required: ["coin"] },
    run: async a => { const c = String(a.coin || "").trim().toUpperCase(); if (!c) throw new Error("coin is required"); const d = await hl({ type: "l2Book", coin: c }), k = clamp(a.depth, 1, 20, 5), [b, s] = d.levels || [[], []]; if (!b.length && !s.length) throw new Error(`No order book for ${c}`); const bid = b[0] ? Number(b[0].px) : null, ask = s[0] ? Number(s[0].px) : null; const lv = x => ({ px: Number(x.px), size: Number(x.sz), orders: x.n }); return { coin: c, bestBid: bid, bestAsk: ask, spreadBps: bid && ask ? r2((ask - bid) / bid * 1e4) : null, bids: b.slice(0, k).map(lv), asks: s.slice(0, k).map(lv), at: iso(d.time) }; }
  }
];
const BY = Object.fromEntries(TOOLS.map(t => [t.name, t]));
const PUBLIC = TOOLS.map(({ run, ...t }) => Object.assign(t, { annotations: Object.assign({ title: t.title }, RO) }));

/* ---------- JSON-RPC ---------- */
const ok = (id, result) => ({ jsonrpc: "2.0", id, result });
const fail = (id, code, message) => ({ jsonrpc: "2.0", id: id == null ? null : id, error: { code, message } });

async function handle(msg) {
  if (!msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return fail(msg && msg.id, -32600, "Invalid request");
  const { id, method, params = {} } = msg, note = id === undefined || id === null;
  if (note) return null; // notifications (initialized, cancelled …) need no answer
  switch (method) {
    case "initialize": {
      const v = VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0];
      return ok(id, { protocolVersion: v, capabilities: { tools: { listChanged: false } }, serverInfo: SERVER, instructions: INSTRUCTIONS });
    }
    case "ping": return ok(id, {});
    case "tools/list": return ok(id, { tools: PUBLIC });
    case "resources/list": return ok(id, { resources: [] });
    case "resources/templates/list": return ok(id, { resourceTemplates: [] });
    case "prompts/list": return ok(id, { prompts: [] });
    case "tools/call": {
      const t = BY[params.name];
      if (!t) return fail(id, -32602, `Unknown tool: ${params.name}`);
      try {
        const data = await t.run(params.arguments || {});
        return ok(id, { content: [{ type: "text", text: JSON.stringify({ source: t.name.startsWith("hl_") ? "Hyperliquid, live" : "Montra, live", at: new Date().toISOString(), data }) }] });
      } catch (e) {
        return ok(id, { isError: true, content: [{ type: "text", text: e.notFound ? `${t.name}: nothing on Montra at that address.` : `${t.name} failed: ${e.message}` }] });
      }
    }
    default: return fail(id, -32601, `Method not found: ${method}`);
  }
}

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type, accept, authorization, mcp-session-id, mcp-protocol-version, last-event-id");
  res.setHeader("Access-Control-Expose-Headers", "mcp-session-id, mcp-protocol-version");
}
function send(res, status, body) {
  res.statusCode = status;
  if (body === undefined) return res.end();
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}
async function readBody(req) {
  if (req.body !== undefined && req.body !== null && req.body !== "") return typeof req.body === "string" ? JSON.parse(req.body) : Buffer.isBuffer(req.body) ? JSON.parse(req.body.toString("utf8")) : req.body;
  const chunks = []; for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : null;
}

module.exports = async function handler(req, res) {
  cors(res);
  if (req.method === "OPTIONS") return send(res, 204);
  if (req.method === "GET") {
    // MCP clients may try to open an SSE stream with GET; this server is stateless and answers on POST only.
    if (String(req.headers.accept || "").includes("text/event-stream")) { res.setHeader("Allow", "POST, OPTIONS"); return send(res, 405, fail(null, -32000, "This server answers on POST only")); }
    return send(res, 200, { name: SERVER.name, title: SERVER.title, version: SERVER.version, transport: "streamable-http", endpoint: "POST this URL with JSON-RPC 2.0", readOnly: true, tools: PUBLIC.map(t => ({ name: t.name, description: t.description })) });
  }
  if (req.method !== "POST") { res.setHeader("Allow", "GET, POST, OPTIONS"); return send(res, 405, fail(null, -32000, "Method not allowed")); }
  let body;
  try { body = await readBody(req); } catch (e) { return send(res, 400, fail(null, -32700, "Parse error")); }
  if (body == null) return send(res, 400, fail(null, -32600, "Empty request"));
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map(handle))).filter(Boolean);
    return out.length ? send(res, 200, out) : send(res, 202);
  }
  const out = await handle(body);
  return out ? send(res, 200, out) : send(res, 202);
};
module.exports.TOOLS = TOOLS;
