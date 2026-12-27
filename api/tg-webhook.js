const { redis, K, getBody, getTg, tgCall, isMember, parseJson, safeEqSecret } = (() => {
  const lib = require("./_lib");
  const crypto = require("crypto");
  lib.safeEqSecret = (a, b) => {
    const A = crypto.createHash("sha256").update(String(a)).digest();
    const B = crypto.createHash("sha256").update(String(b)).digest();
    return crypto.timingSafeEqual(A, B);
  };
  return lib;
})();

const MSG = {
  welcome: ch => "Welcome! Open the website and tap Verify.\n\nKaabaa! Website bani, Verify tuqi.\n\n" + ch,
  ok: "✅ Verified! Go back to the browser and tap Import.\n\n✅ Mirkanaa'eera! Gara browser deebi'ii Import tuqi.",
  notMember: ch => "❌ Please join " + ch + " first, then tap the button below.\n\n❌ Dura " + ch + " join godhi, itti aansuun button armaan gadii tuqi.",
  expired: "⌛ This link has expired. Go back to the website and tap Verify again.\n\n⌛ Linkiin kun darbeera. Website deebi'ii Verify irra deebi'ii tuqi."
};

async function verifyUser(tg, token, uid, chatId) {
  const rec = parseJson(await redis.get(K.vtok(token)));
  if (!rec || !rec.deviceId) { await tgCall(tg.token, "sendMessage", { chat_id: chatId, text: MSG.expired }); return "expired"; }

  if (await isMember(tg, uid)) {
    await redis.set(K.ver(rec.deviceId), { uid: String(uid), ts: Date.now() }, { ex: 90 * 24 * 3600 });
    await tgCall(tg.token, "sendMessage", { chat_id: chatId, text: MSG.ok });
    return "ok";
  }
  await tgCall(tg.token, "sendMessage", {
    chat_id: chatId, text: MSG.notMember(tg.channel),
    reply_markup: { inline_keyboard: [
      [{ text: "Join " + tg.channel, url: "https://t.me/" + tg.channel.replace(/^@/, "") }],
      [{ text: "🔄 I joined / Join godheera", callback_data: "v:" + token }]
    ] }
  });
  return "notmember";
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(200).end("ok");
  try {
    const tg = await getTg();
    if (!tg) return res.status(200).end("ok");
    if (!safeEqSecret(String((req.headers || {})["x-telegram-bot-api-secret-token"] || ""), tg.secret)) {
      return res.status(401).end("no");
    }

    const upd = getBody(req);
    if (upd.message && upd.message.text && upd.message.from) {
      const m = String(upd.message.text).match(/^\/start(?:@\w+)?(?:\s+(v[a-f0-9]{24}))?$/i);
      if (m && m[1]) await verifyUser(tg, m[1], upd.message.from.id, upd.message.chat.id);
      else if (m) await tgCall(tg.token, "sendMessage", { chat_id: upd.message.chat.id, text: MSG.welcome(tg.channel) });
    } else if (upd.callback_query && upd.callback_query.data) {
      const cq = upd.callback_query;
      const m = String(cq.data).match(/^v:(v[a-f0-9]{24})$/);
      if (m && cq.message) {
        const r = await verifyUser(tg, m[1], cq.from.id, cq.message.chat.id);
        await tgCall(tg.token, "answerCallbackQuery", { callback_query_id: cq.id, text: r === "ok" ? "✅" : r === "expired" ? "⌛" : "❌" });
      } else {
        await tgCall(tg.token, "answerCallbackQuery", { callback_query_id: cq.id });
      }
    }
    res.status(200).end("ok");
  } catch (e) {
    console.error(e);
    res.status(200).end("ok");       // Telegram irra deebi'ee hin ergin
  }
};
