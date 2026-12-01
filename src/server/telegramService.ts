import type { TelegramLogEntry, TradeSignal } from "../shared/types.js";

const DEFAULT_CHAT_ID = "5388419495";
const BOT_USERNAME = "AtlasGold_Trade_bot";

class TelegramService {
  private logs: TelegramLogEntry[] = [];

  public getBotToken(): string {
    return (process.env.TELEGRAM_BOT_TOKEN || "").trim();
  }

  public getChatId(): string {
    return (process.env.TELEGRAM_CHAT_ID || DEFAULT_CHAT_ID).trim();
  }

  public isConfigured(): boolean {
    return this.getBotToken().length > 10 && this.getChatId().length > 0;
  }

  public getStatus() {
    return {
      configured: this.isConfigured(),
      botUsername: BOT_USERNAME,
      chatId: this.getChatId(),
      logs: this.logs.slice(0, 40),
    };
  }

  private pushLog(entry: TelegramLogEntry) {
    this.logs.unshift(entry);
    if (this.logs.length > 50) {
      this.logs.pop();
    }
  }

  private formatPrice(p: number, symbol: string): string {
    if (symbol.includes("EUR")) return p.toFixed(4);
    if (symbol.includes("XAG")) return p.toFixed(3);
    if (p >= 100) return p.toFixed(2);
    return p.toFixed(4);
  }

  public formatSignalMessage(signal: TradeSignal): string {
    const isBuy = signal.direction === "BUY";
    const header = isBuy
      ? "🟢 <b>إشارة شراء (BUY / LONG)</b>"
      : "🔴 <b>إشارة بيع (SELL / SHORT)</b>";

    const fmt = (v: number) => this.formatPrice(v, signal.symbol);
    const confList =
      signal.confirmationLabelsAr.length > 0
        ? signal.confirmationLabelsAr.map((c) => `  • ${c}`).join("\n")
        : "  • تفاعل مباشر عند المنطقة (اللمسة الأولى)";

    const ubLine = signal.ubWarningAr
      ? `\n⚠️ <b>ملاحظة المزاد غير المكتمل:</b> ${signal.ubWarningAr}`
      : "\n✅ <b>فحص العمل غير المكتمل (UB):</b> المسار آمن";

    return [
      `${header} — <b>${signal.symbol}</b>`,
      `━━━━━━━━━━━━━━━━━━`,
      `📐 <b>الإعداد الرئيسي (Book Setup):</b>`,
      `  • ${signal.setupLabelAr}`,
      `🔎 <b>تأكيدات تدفق الطلبات:</b>`,
      confList,
      `━━━━━━━━━━━━━━━━━━`,
      `🎯 <b>نقطة الدخول (Entry):</b> <code>${fmt(signal.entryPrice)}</code>`,
      `✅ <b>الهدف (TP):</b> <code>${fmt(signal.takeProfit)}</code>`,
      `   <i>↳ ${signal.tpReasonAr}</i>`,
      `🛑 <b>وقف الخسارة (SL):</b> <code>${fmt(signal.stopLoss)}</code>`,
      `   <i>↳ ${signal.slReasonAr} (${signal.slAtrPercent.toFixed(1)}% من ATR اليومي)</i>`,
      `⚖️ <b>نسبة المخاطرة للعائد (RRR):</b> <code>1 : ${signal.rrr.toFixed(2)}</code>`,
      `📊 <b>قوة التوافق:</b> <b>${signal.confidence}%</b>`,
      ubLine,
      `━━━━━━━━━━━━━━━━━━`,
      `🤖 <i>@AtlasGold_Trade_bot • استراتيجية Trader Dale</i>`,
    ].join("\n");
  }

  public async sendRawMessage(
    text: string,
    type: TelegramLogEntry["type"],
    signalId?: string
  ): Promise<{ ok: boolean; messageId?: number; error?: string }> {
    const token = this.getBotToken();
    const chatId = this.getChatId();

    if (!token) {
      const errMsg = "TELEGRAM_BOT_TOKEN غير مضاف في أسرار السيرفر (Environment Secrets)";
      this.pushLog({
        id: `tg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        signalId,
        type,
        chatId,
        ok: false,
        messagePreview: text.replace(/<[^>]+>/g, "").slice(0, 140),
        error: errMsg,
        timestamp: Date.now(),
      });
      return { ok: false, error: errMsg };
    }

    try {
      const resp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          parse_mode: "HTML",
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(8000),
      });

      const data = (await resp.json()) as {
        ok: boolean;
        result?: { message_id?: number };
        description?: string;
      };

      if (!resp.ok || !data.ok) {
        const err = data.description || `HTTP ${resp.status}`;
        this.pushLog({
          id: `tg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          signalId,
          type,
          chatId,
          ok: false,
          messagePreview: text.replace(/<[^>]+>/g, "").slice(0, 140),
          error: err,
          timestamp: Date.now(),
        });
        return { ok: false, error: err };
      }

      const messageId = data.result?.message_id;
      this.pushLog({
        id: `tg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        signalId,
        type,
        chatId,
        ok: true,
        messagePreview: text.replace(/<[^>]+>/g, "").slice(0, 140),
        timestamp: Date.now(),
      });
      return { ok: true, messageId };
    } catch (error) {
      const err = error instanceof Error ? error.message : "Network error";
      this.pushLog({
        id: `tg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        signalId,
        type,
        chatId,
        ok: false,
        messagePreview: text.replace(/<[^>]+>/g, "").slice(0, 140),
        error: err,
        timestamp: Date.now(),
      });
      return { ok: false, error: err };
    }
  }

  public async sendSignalAlert(signal: TradeSignal) {
    const text = this.formatSignalMessage(signal);
    return this.sendRawMessage(text, "SIGNAL", signal.id);
  }

  public async sendOutcomeAlert(
    signal: TradeSignal,
    outcome: "TP_HIT" | "SL_HIT" | "WARNING",
    detail?: string
  ) {
    const fmt = (v: number) => this.formatPrice(v, signal.symbol);
    let text = "";
    if (outcome === "TP_HIT") {
      text = [
        `✅ <b>تحقق الهدف (Take Profit Hit)</b> — <b>${signal.symbol}</b>`,
        `الاتجاه: ${signal.direction === "BUY" ? "شراء ▲" : "بيع ▼"}`,
        `الدخول: <code>${fmt(signal.entryPrice)}</code> ← الهدف: <code>${fmt(signal.takeProfit)}</code>`,
        `النتيجة: <b>+${signal.rrr.toFixed(2)}R</b>`,
      ].join("\n");
    } else if (outcome === "SL_HIT") {
      text = [
        `🛑 <b>ضرب وقف الخسارة (Stop Loss Hit)</b> — <b>${signal.symbol}</b>`,
        `الاتجاه: ${signal.direction === "BUY" ? "شراء ▲" : "بيع ▼"}`,
        `الدخول: <code>${fmt(signal.entryPrice)}</code> ← الستوب: <code>${fmt(signal.stopLoss)}</code>`,
      ].join("\n");
    } else {
      text = [
        `⚠️ <b>إشارة تحذير إدارة الصفقة (Warning Signal)</b> — <b>${signal.symbol}</b>`,
        `الصفقة الحالية: ${signal.direction === "BUY" ? "شراء ▲" : "بيع ▼"} عند <code>${fmt(signal.entryPrice)}</code>`,
        `التنبيه: ${detail || "ظهور زخم معاكس على تدفق الطلبات — راجع تأمين الصفقة أو الإغلاق"}`,
      ].join("\n");
    }
    return this.sendRawMessage(text, outcome, signal.id);
  }

  public async sendTestMessage() {
    const text = [
      `✅ <b>تم ربط بوت AtlasGold Order Flow بنجاح</b>`,
      `━━━━━━━━━━━━━━━━━━`,
      `🤖 البوت: @${BOT_USERNAME}`,
      `🆔 معرف المحادثة: <code>${this.getChatId()}</code>`,
      `📘 الاستراتيجية: <b>Order Flow & Volume Profile (Trader Dale)</b>`,
      `سيتم إرسال إشارات الشراء والبيع مع الهدف (TP) ووقف الخسارة (SL) تلقائياً فور اكتمال الشروط.`,
    ].join("\n");
    return this.sendRawMessage(text, "TEST");
  }
}

export const telegramService = new TelegramService();
