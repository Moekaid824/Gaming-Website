import { randomInt, createHash } from "node:crypto";
import nodemailer from "nodemailer";

const hash = (s) => createHash("sha256").update(s).digest("hex");
export function transport(env) {
  if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS || !env.MAIL_FROM)
    return null;
  const port = Number(env.SMTP_PORT || 465);
  const smtp = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port,
    secure: port === 465,
    requireTLS: true,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    connectionTimeout: 10000,
    socketTimeout: 20000,
  });
  return (to, subject, text) =>
    smtp.sendMail({ from: env.MAIL_FROM, to, subject, text });
}
export async function alerts(app, q, details, send) {
  await q(
    "create table if not exists alerts(owner text primary key,email text not null,baseline jsonb not null)",
  );
  const pending = new Map(),
    rate = new Map();
  app.use("/api/alerts", (req, res, next) =>
    req.user ? next() : res.sendStatus(401),
  );
  app.get("/api/alerts", async (req, res) =>
    res.json({
      available: !!send,
      enabled: !!(
        await q("select owner from alerts where owner=$1", [req.owner])
      ).length,
    }),
  );
  app.delete("/api/alerts", async (req, res) => {
    pending.delete(req.owner);
    await q("delete from alerts where owner=$1", [req.owner]);
    res.json({});
  });
  app.post("/api/alerts", async (req, res) => {
    if (!send) return res.sendStatus(503);
    const { email, code } = req.body || {},
      owner = req.owner,
      now = Date.now();
    if (code !== undefined) {
      const item = pending.get(owner);
      if (
        !item ||
        item.until < now ||
        ++item.tries > 5 ||
        typeof code !== "string" ||
        hash(code) !== item.hash
      )
        return res.status(400).send("Invalid or expired code.");
      pending.delete(owner);
      await q(
        "insert into alerts values($1,$2,'{}') on conflict(owner) do update set email=$2, baseline='{}'",
        [owner, item.email],
      );
      return res.json({ enabled: true });
    }
    if (
      typeof email !== "string" ||
      email.length > 254 ||
      !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)
    )
      return res.status(400).send("Enter a valid email address.");
    for (const [k, v] of rate) if (v <= now) rate.delete(k);
    for (const [k, v] of pending) if (v.until <= now) pending.delete(k);
    const keys = [owner, hash(email.toLowerCase()), req.ip];
    if (rate.size >= 90 || keys.some((k) => rate.has(k)))
      return res
        .status(429)
        .send("Wait a minute before requesting a new code.");
    keys.forEach((k) => rate.set(k, now + 60000));
    const pin = String(randomInt(100000, 1000000));
    pending.set(owner, {
      email,
      hash: hash(pin),
      tries: 0,
      until: now + 600000,
    });
    try {
      await send(
        email,
        "Confirm GamingDen alerts",
        "Your GamingDen code is " +
          pin +
          ". It expires in 10 minutes. Ignore this email if you did not request it.",
      );
      res.json({ sent: true });
    } catch {
      pending.delete(owner);
      res.status(503).send("Could not send a code. Try later.");
    }
  });
  let running = false;
  async function check() {
    if (!send || running) return;
    running = true;
    try {
      for (const { owner, email, baseline } of await q(
        "select * from alerts",
      )) {
        const prices = {},
          drops = [];
        for (const { id } of await q(
          "select id from entries where owner=$1 and entry->>'wish'='true'",
          [owner],
        )) {
          if (Number.isInteger(baseline[id])) prices[id] = baseline[id];
          const g = await details(id).catch(() => null);
          if (
            !g ||
            !Number.isInteger(g.price) ||
            Date.now() - Math.max(g.at || 0, g.priceAt || 0) > 3600000 ||
            (g.until && g.until < Date.now())
          )
            continue;
          if (g.price < baseline[id])
            drops.push(
              g.name +
                " on " +
                g.store +
                " fell from $" +
                (baseline[id] / 100).toFixed(2) +
                " to $" +
                (g.price / 100).toFixed(2) +
                "\n" +
                g.url,
            );
          prices[id] = g.price;
        }
        if (drops.length) {
          if (
            !(
              await q("select owner from alerts where owner=$1 and email=$2", [
                owner,
                email,
              ])
            ).length
          )
            continue;
          try {
            await send(
              email,
              "GamingDen wishlist price drop",
              drops.join("\n\n") +
                "\n\nManage alerts in your GamingDen wishlist.",
            );
          } catch {
            continue;
          }
        }
        await q("update alerts set baseline=$1 where owner=$2 and email=$3", [
          JSON.stringify(prices),
          owner,
          email,
        ]);
      }
    } finally {
      running = false;
    }
  }
  return check;
}
