const crypto = require("crypto");
const { redis, K, redisMissing, getCfg, parseJson, getIp, rateLimited, cleanId, cleanDevice } = require("./_lib");

// LinkLayer faayila kennuu. URL: /f/<nonce>/<maqaa>.link
// LinkLayer app ofii kana fudhata. Slot kan xiqqaatu faayilli dhugaan kennamu qofa.
// Device tokkoon al tokko. Retry daqiiqaa 1 keessatti, requester wal-fakkaatu (IP + app) qofaaf.
module.exports = async function handler(req, res) {
  const fail = (code, msg) => {
    res.statusCode = code;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(msg);
  };

  try {
    if (req.method !== "GET") return fail(405, "Method");
    if (redisMissing().length) return fail(500, "Server qophaa'aa miti.");

    const q = req.query || {};
    const nonce = String(q.t || "").replace(/[^a-zA-Z0-9]/g, "").slice(0, 64);
    if (!nonce) return fail(400, "Request sirrii miti.");

    const rec = parseJson(await redis.get(K.nonce(nonce)));
    if (!rec || !rec.id || !rec.deviceId) return fail(403, "Link kun hojjechuu dhiise. Fuula deebi'ii bani, irra deebi'ii tuqi.");
    const id = cleanId(rec.id), deviceId = cleanDevice(rec.deviceId);

    const cfg = await getCfg(id);
    if (!cfg || cfg.type !== "linklayer") return fail(404, "Config hin jiru.");
    if (Date.now() > cfg.expiresAt) return fail(410, "Yeroon config kanaa darbeera.");

    const ip = getIp(req);
    if (await rateLimited("dl:" + id, ip, 20, 3600)) return fail(429, "Yaalii baay'ee.");

    // Faayilli dura qophaa'uu mirkaneessi (slot osoo hin fayyadamin)
    const file = parseJson(await redis.get(K.file(id)));
    if (!file || !file.b64) return fail(404, "Faayilli hin jiru.");

    // Requester fingerprint (IP + app). Browser fi app adda ta'u.
    const ua = String((req.headers && req.headers["user-agent"]) || "");
    const fp = "f" + crypto.createHash("sha256").update(ip + "|" + ua).digest("hex").slice(0, 24);

    const isNew = (await redis.sadd(K.dev(id), deviceId)) === 1;
    if (isNew) {
      const used = await redis.incr(K.used(id));
      if (used > cfg.total) {
        await redis.decr(K.used(id));
        await redis.srem(K.dev(id), deviceId);
        return fail(409, "Slot hundi dhumeera.");
      }
      await redis.set(K.dl(id, deviceId), fp, { ex: 60 });
    } else {
      // Duraan fudhatameera: retry qofa, requester wal-fakkaatu yoo ta'e, daqiiqaa 1 keessatti
      const prev = await redis.get(K.dl(id, deviceId));
      if (!prev || String(prev) !== fp) return fail(409, "Faayila kana duraan fudhatteetta.");
    }

    const buf = Buffer.from(file.b64, "base64");
    const safe = String(file.name || "config.link").replace(/[^A-Za-z0-9._-]/g, "_");
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Disposition", `attachment; filename="${safe}"`);
    res.setHeader("Content-Length", String(buf.length));
    res.setHeader("Cache-Control", "no-store, max-age=0");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.end(buf);
  } catch (e) {
    console.error(e);
    fail(500, "Server dogoggora.");
  }
};
