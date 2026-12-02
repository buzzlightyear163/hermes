# Hermes

Kategori: verktyg för agenter (MCP-server)
Tagline: Plug in your agent. Read the trenches.
Plattform: Montra (Elysium)
CA: (vid launch)   Domän: hermes-three-red.vercel.app (tills egen domän är vald)   X: (väljs i X-kitet)
Stil: montrakit · console · petrol · inter · window   Grafik: grafikkit C (petrol · geist · glossy pfp · aurora-banner · wordmark-launch)
Montra: tier 2 % · creator · anti-snipe 30 s

## Vad som är riktigt / larp
- Riktigt: MCP-servern (`api/mcp.js`, Vercel-funktion, streamable HTTP) med nio läsverktyg: montra_trending, montra_new, montra_search, montra_coin, montra_wallet, montra_stats, hl_mids, hl_positions, hl_book. Ingen nyckel, inget sparas.
- Riktigt: demo-konsolen på första skärmen kör samma Montra-anrop live, utan AI. Svaren fylls i av en mall och är märkta Templated.
- Riktigt: Test-fliken i Connect skickar riktiga anrop till servern. Larm i webbläsaren (holders, market cap, graduation) medan fliken är öppen.
- Larp (märkt Planned): larm som går via agenten, och att agenten handlar inom beloppsgränser.

## Fyll i vid launch   (CONFIG överst i index.html: ca, x)
- `ca`: Montra-CA:n. `x`: https://x.com/<handle>.
- `addrFallback` i CONFIG och adressen i docs.html används bara när sidan öppnas som fil. På riktiga sajten tar MCP-adressen domänen automatiskt (`<domän>/api/mcp`).

## Kolla efter deploy  (lampan, Montra-flödet, typsnitt, og-bild på X)
- Lampan säger Preview före launch och Live när CA:n är ifylld.
- Konsolen svarar live (tagg "Live", inte "Snapshot").
- Connect → Test → tools/list svarar med nio verktyg.
- og-bilden syns när länken klistras in på X.
