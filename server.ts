import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";
import { orderFlowEngine } from "./src/server/orderFlowEngine.js";
import { telegramService } from "./src/server/telegramService.js";
import type { EngineSettings, SymbolId } from "./src/shared/types.js";

const VALID_SYMBOLS: SymbolId[] = [
  "XAUUSDT",
  "PAXGUSDT",
  "XAGUSDT",
  "BTCUSDT",
  "ETHUSDT",
  "EURUSDT",
];

function parseSymbol(raw: unknown): SymbolId {
  if (typeof raw === "string" && VALID_SYMBOLS.includes(raw as SymbolId)) {
    return raw as SymbolId;
  }
  return "XAUUSDT";
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === "production";

  app.use(express.json({ limit: "256kb" }));

  // Start Order Flow live market data & signal engine asynchronously so port 3000 binds immediately
  void orderFlowEngine.start().catch((err) => {
    console.error("OrderFlowEngine start error:", err);
  });

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, time: Date.now() });
  });

  app.get("/api/state", (req, res) => {
    const symbol = parseSymbol(req.query.symbol);
    res.json(orderFlowEngine.getApiState(symbol));
  });

  app.post("/api/scan", async (req, res) => {
    const body = (req.body || {}) as {
      symbol?: unknown;
      forceDispatch?: unknown;
    };
    const symbol = parseSymbol(body.symbol);
    const forceDispatch = Boolean(body.forceDispatch);
    const signal = await orderFlowEngine.forceScanAndSignal(
      symbol,
      forceDispatch
    );
    res.json({
      ok: true,
      signal,
      state: orderFlowEngine.getApiState(symbol),
    });
  });

  app.post("/api/telegram/test", async (_req, res) => {
    const result = await telegramService.sendTestMessage();
    res.status(result.ok ? 200 : 400).json({
      ...result,
      telegram: telegramService.getStatus(),
    });
  });

  app.post("/api/telegram/send-signal", async (req, res) => {
    const body = (req.body || {}) as { signalId?: unknown };
    if (typeof body.signalId !== "string" || body.signalId.length > 80) {
      res.status(400).json({ ok: false, error: "Invalid signalId" });
      return;
    }
    const result = await orderFlowEngine.sendExistingSignalToTelegram(
      body.signalId
    );
    res.status(result.ok ? 200 : 400).json({
      ...result,
      telegram: telegramService.getStatus(),
    });
  });

  app.post("/api/settings", (req, res) => {
    const patch = (req.body || {}) as Partial<EngineSettings>;
    const updated = orderFlowEngine.updateSettings(patch);
    res.json({ ok: true, settings: updated });
  });

  if (isProd) {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("/{*path}", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(port, "0.0.0.0", () => {
    console.log(`AtlasGold Order Flow Server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
