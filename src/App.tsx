import React, { useCallback, useEffect, useMemo, useState } from "react";
import { BookOpen, Radar, RefreshCw } from "lucide-react";
import { FootprintChart } from "./components/FootprintChart";
import { SignalFeed } from "./components/SignalFeed";
import { StrategyGuideModal } from "./components/StrategyGuideModal";
import { ZonesPanel } from "./components/ZonesPanel";
import type {
  ApiStateResponse,
  EngineSettings,
  SymbolId,
  TimeframeId,
} from "./shared/types";

export const App: React.FC = () => {
  const [selectedSymbol, setSelectedSymbol] = useState<SymbolId>("XAUUSDT");
  const [timeframe, setTimeframe] = useState<TimeframeId>("30m");
  const [state, setState] = useState<ApiStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const fetchState = useCallback(async (sym: SymbolId) => {
    try {
      const res = await fetch(`/api/state?symbol=${encodeURIComponent(sym)}`);
      if (!res.ok) return;
      const data = (await res.json()) as ApiStateResponse;
      setState(data);
    } catch {
      // Keep previous state during brief reconnects
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchState(selectedSymbol);
    const id = setInterval(() => {
      void fetchState(selectedSymbol);
    }, 2500);
    return () => clearInterval(id);
  }, [selectedSymbol, fetchState]);

  const handleScanNow = async (forceDispatch: boolean) => {
    setScanning(true);
    setNotice(null);
    try {
      const res = await fetch("/api/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ symbol: selectedSymbol, forceDispatch }),
      });
      const data = (await res.json()) as {
        signal?: { direction: string; entryPrice: number; telegramSent?: boolean } | null;
        state?: ApiStateResponse;
      };
      if (data.state) setState(data.state);
      if (data.signal) {
        setNotice(
          `تم رصد إشارة ${data.signal.direction === "BUY" ? "شراء" : "بيع"} عند ${data.signal.entryPrice}`
        );
      } else {
        setNotice("لا توجد منطقة غير مختبرة متطابقة الآن — المراقبة التلقائية مستمرة");
      }
    } finally {
      setScanning(false);
    }
  };

  const handleTestTelegram = async () => {
    const res = await fetch("/api/telegram/test", { method: "POST" });
    const data = (await res.json()) as { ok: boolean; error?: string };
    setNotice(
      data.ok
        ? "تم إرسال رسالة الاختبار بنجاح إلى البوت @AtlasGold_Trade_bot"
        : `تعذر الإرسال: ${data.error || "تحقق من TELEGRAM_BOT_TOKEN"}`
    );
    await fetchState(selectedSymbol);
  };

  const handleSendSignal = async (signalId: string) => {
    const res = await fetch("/api/telegram/send-signal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ signalId }),
    });
    const data = (await res.json()) as { ok: boolean; error?: string };
    setNotice(
      data.ok
        ? "تم إرسال الإشارة إلى تيليجرام بنجاح"
        : `تعذر الإرسال: ${data.error || "خطأ غير معروف"}`
    );
    await fetchState(selectedSymbol);
  };

  const handleUpdateSettings = async (patch: Partial<EngineSettings>) => {
    await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    await fetchState(selectedSymbol);
  };

  const decimalsBySymbol = useMemo(() => {
    const map: Record<string, number> = {
      XAUUSDT: 2,
      PAXGUSDT: 2,
      XAGUSDT: 3,
      BTCUSDT: 2,
      ETHUSDT: 2,
      EURUSDT: 4,
    };
    return map;
  }, []);

  if (loading || !state) {
    return (
      <div className="min-h-screen bg-[#0B0F17] text-slate-200 flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <RefreshCw className="w-6 h-6 text-amber-400 animate-spin mx-auto" />
          <div className="text-sm font-medium">
            جاري الاتصال بتدفق الطلبات المباشر وتحليل البروفايل...
          </div>
        </div>
      </div>
    );
  }

  const snap = state.snapshot;
  const activeSignalForSymbol =
    state.signals.find(
      (s) => s.symbol === snap.symbol && (s.status === "ACTIVE" || s.status === "WARNED")
    ) || null;
  const latestBar30 = snap.bars30m[snap.bars30m.length - 1];
  const fmt = (p: number) => p.toFixed(snap.decimals);

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col">
      {/* Clean 3-Zone Top Bar */}
      <header className="border-b border-slate-800/80 bg-[#111827] px-4 lg:px-6 py-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <h1 className="text-base font-bold tracking-tight text-slate-100">
            AtlasGold <span className="text-amber-400">Order Flow</span>
          </h1>
          <span className="text-slate-600 hidden sm:inline">/</span>
          <span className="text-xs text-slate-400 hidden sm:inline">
            استراتيجية Trader Dale · تيليجرام{" "}
            <span className="font-mono text-slate-200">
              @{state.telegram.botUsername}
            </span>{" "}
            ({state.telegram.configured ? "متصل" : "بانتظار التوكن"})
          </span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setGuideOpen(true)}
            className="px-3 py-1.5 rounded border border-slate-700 hover:border-slate-500 text-xs text-slate-200 flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition"
          >
            <BookOpen className="w-3.5 h-3.5 text-amber-400" />
            قواعد الكتاب
          </button>
          <button
            type="button"
            disabled={scanning}
            onClick={() => void handleScanNow(true)}
            className="px-3.5 py-1.5 rounded bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition disabled:opacity-60"
          >
            <Radar className="w-3.5 h-3.5" />
            {scanning ? "جاري الفحص..." : "فحص وإرسال إشارة"}
          </button>
        </div>
      </header>

      {/* Instrument Selector & Core Telemetry Strip */}
      <div className="border-b border-slate-800/80 bg-[#0F1623] px-4 lg:px-6 py-2.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {state.allSummaries.map((item) => {
            const active = item.symbol === selectedSymbol;
            return (
              <button
                key={item.symbol}
                type="button"
                onClick={() => setSelectedSymbol(item.symbol)}
                className={`px-3 py-1.5 rounded text-xs transition cursor-pointer flex items-center gap-2 ${
                  active
                    ? "bg-slate-800 text-amber-300 border border-amber-500/40 font-semibold"
                    : "text-slate-400 hover:text-slate-200 border border-transparent"
                }`}
              >
                <span className="font-mono">{item.symbol}</span>
                <span className="font-mono text-[11px] text-slate-300">
                  {item.livePrice > 0
                    ? item.livePrice.toFixed(decimalsBySymbol[item.symbol] ?? 2)
                    : "—"}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-5 text-xs font-mono">
          <div>
            <span className="text-slate-500 ml-1.5 font-sans">السعر الحالي:</span>
            <strong className="text-amber-300 text-sm">
              {fmt(snap.livePrice)}
            </strong>
            {snap.symbol === "XAUUSDT" && Math.abs(snap.spotOffset) > 0.1 && (
              <span className="text-slate-400 mr-1.5">
                (Spot {fmt(snap.spotCalibratedPrice)})
              </span>
            )}
          </div>
          <div>
            <span className="text-slate-500 ml-1.5 font-sans">Daily ATR:</span>
            <strong className="text-slate-200">{fmt(snap.dailyAtr)}</strong>
          </div>
          <div>
            <span className="text-slate-500 ml-1.5 font-sans">ستوب الكتاب (10–20%):</span>
            <strong className="text-sky-300">
              {fmt(snap.dailyAtr * 0.1)} – {fmt(snap.dailyAtr * 0.2)}
            </strong>
          </div>
          {latestBar30 && (
            <div>
              <span className="text-slate-500 ml-1.5 font-sans">دلتا 30m:</span>
              <strong
                className={
                  latestBar30.delta >= 0 ? "text-emerald-400" : "text-rose-400"
                }
              >
                {latestBar30.delta >= 0 ? "+" : ""}
                {Math.round(latestBar30.delta)}
              </strong>
            </div>
          )}
        </div>
      </div>

      {notice && (
        <div className="bg-slate-900 border-b border-slate-800 px-6 py-2 text-xs text-amber-200 flex items-center justify-between">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-slate-400 hover:text-slate-200 cursor-pointer"
          >
            إخفاء
          </button>
        </div>
      )}

      {/* Main Workspace Grid */}
      <main className="flex-1 p-3 lg:p-4 grid grid-cols-1 lg:grid-cols-12 gap-3.5 min-h-0">
        {/* Left/Right Zones & Confirmations */}
        <section className="lg:col-span-3 order-2 lg:order-1 overflow-y-auto">
          <ZonesPanel snapshot={snap} />
        </section>

        {/* Center Footprint & Volume Profile Chart */}
        <section className="lg:col-span-6 order-1 lg:order-2 min-h-[520px]">
          <FootprintChart
            snapshot={snap}
            activeSignal={activeSignalForSymbol}
            timeframe={timeframe}
            onTimeframeChange={setTimeframe}
          />
        </section>

        {/* Signals & Telegram Bot Feed */}
        <section className="lg:col-span-3 order-3 min-h-[420px] lg:max-h-[calc(100vh-140px)]">
          <SignalFeed
            signals={state.signals}
            telegram={state.telegram}
            settings={state.settings}
            decimalsBySymbol={decimalsBySymbol}
            onTestTelegram={handleTestTelegram}
            onSendSignal={handleSendSignal}
            onUpdateSettings={handleUpdateSettings}
          />
        </section>
      </main>

      <StrategyGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
    </div>
  );
};

export default App;
