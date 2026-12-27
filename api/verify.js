const crypto = require("crypto");
const { redis, K, redisMissing, getBody, getIp, rateLimited, cleanDevice, getTg, parseJson } = require("./_lib");

// POST: verify token uumi (Telegram bot deep link)   GET: ?t=TOKEN&deviceId=... mirkanaa'ee moo hin mirkanoofne
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (redisMissing().length) return res.status(500).json({ error: "env" });
    const tg = await getTg();
    if (!tg) return res.status(404).json({ error: "notg" });

    if (req.method === "GET") {
      const q = req.query || {};
      const deviceId = cleanDevice(q.deviceId);
      const ver = parseJson(await redis.get(K.ver(deviceId)));
      if (ver && ver.uid) return res.status(200).json({ verified: true });
      const rec = parseJson(await redis.get(K.vtok(String(q.t || "").replace(/[^a-zA-Z0-9]/g, ""))));
      if (!rec || rec.deviceId !== deviceId) return res.status(200).json({ verified: false, expired: true });
      return res.status(200).json({ verified: false });
    }

    if (req.method !== "POST") return res.status(405).json({ error: "method" });
    const body = getBody(req);
    const deviceId = cleanDevice(body.deviceId);
    if (deviceId.length < 8) return res.status(400).json({ error: "device" });

    const ver = parseJson(await redis.get(K.ver(deviceId)));
    if (ver && ver.uid) return res.status(200).json({ verified: true });

    if (await rateLimited("vstart-ip", getIp(req), 60, 3600) || await rateLimited("vstart-dev", deviceId, 20, 3600)) {
      return res.status(429).json({ error: "rate" });
    }
    const token = "v" + crypto.randomBytes(12).toString("hex");       // Telegram start payload (A-Za-z0-9)
    await redis.set(K.vtok(token), { deviceId }, { ex: 900 });
    return res.status(200).json({ verified: false, token, url: "https://t.me/" + tg.username + "?start=" + token });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "server" });
  }
};
