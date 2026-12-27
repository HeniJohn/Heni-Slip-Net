const { redis, K, redisMissing, parseJson, tcpCheck } = require("./_lib");

// Fuula user irratti "Server: Online/Offline". Host/port hin agarsiisu. Bu'aa 30s cache godha.
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (redisMissing().length) return res.status(200).json({ configured: false });
    const cfg = parseJson(await redis.get(K.hcfg));
    if (!cfg || !cfg.host) return res.status(200).json({ configured: false });

    const cached = parseJson(await redis.get(K.health));
    if (cached && Date.now() - cached.ts < 30000) return res.status(200).json({ configured: true, ok: cached.ok, ms: cached.ms, ts: cached.ts });

    const r = await tcpCheck(cfg.host, cfg.port, 3000);
    const out = { ok: r.ok, ms: r.ms, ts: Date.now() };
    await redis.set(K.health, out, { ex: 300 });
    res.status(200).json({ configured: true, ok: out.ok, ms: out.ms, ts: out.ts });
  } catch (e) {
    res.status(200).json({ configured: false });
  }
};
