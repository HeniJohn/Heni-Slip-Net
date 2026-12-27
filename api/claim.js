const crypto = require("crypto");
const { redis, K, redisMissing, resolveId, getCfg, getBody, getIp, rateLimited, cleanDevice } = require("./_lib");

// Link kennamu: user "Import" tuqe qofa, slot jiraate, device kun duraan import hin godhin.
// Slot asitti HIN xiqqaatu. App banamee booda (confirm-import) qofa.
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "method" });

  try {
    const miss = redisMissing();
    if (miss.length) return res.status(500).json({ error: "env", missing: miss });

    const body = getBody(req);
    const deviceId = cleanDevice(body.deviceId);
    if (deviceId.length < 8) return res.status(400).json({ error: "device" });

    const id = await resolveId(body.c);
    const cfg = await getCfg(id);
    if (!cfg || (cfg.type && cfg.type !== "slipnet")) return res.status(404).json({ error: "nocfg" });
    if (Date.now() > cfg.expiresAt) return res.status(410).json({ error: "expired" });

    // Daangaa: IP tokkoon sa'aatii 1 keessatti 40 (network hedduun IP tokko qooddatu), device tokkoon 15
    const ip = getIp(req);
    if (await rateLimited("claim-ip:" + id, ip, 40, 3600) || await rateLimited("claim-dev:" + id, deviceId, 15, 3600)) {
      return res.status(429).json({ error: "rate" });
    }

    if ((await redis.sismember(K.dev(id), deviceId)) === 1) return res.status(409).json({ error: "already" });
    const used = Number((await redis.get(K.used(id))) || 0);
    if (cfg.total - used <= 0) return res.status(409).json({ error: "full" });

    // Nonce: confirm-import kana malee hin hojjetu. Yeroo 10 jiraata, deebi'ee claim gochuun nonce haaraa kenna.
    const nonce = "n" + crypto.randomBytes(16).toString("hex");
    await redis.set(K.claim(id, deviceId), nonce, { ex: 600 });

    return res.status(200).json({ link: cfg.link, nonce });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "server", message: String(e && e.message) });
  }
};
