import avatars from "./avatars.json" with { type: "json" };
import { resolve } from "node:path";
import { randomBytes, scrypt, createHash, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
const key = promisify(scrypt);
const token = () => randomBytes(32).toString("hex");
const digest = (t) => createHash("sha256").update(t).digest("hex");
const flags = {
  httpOnly: true,
  secure: process.env.SECURE_COOKIE === "true",
  sameSite: "strict",
};
export async function accounts(app, q) {
  await q(
    "create table if not exists players (username text primary key, salt text, secret text, nickname text, avatar int)",
  );
  await q(
    "create table if not exists sessions (hash text primary key, username text references players(username), expires timestamptz)",
  );
  for (const { id } of avatars)
    app.get("/portraits/" + id + ".jpg", (req, res) =>
      res.sendFile(resolve("cache", id + ".jpg"), { maxAge: "1d" }),
    );
  const attempts = new Map();
  app.use("/api", async (req, res, next) => {
    if (
      !["GET", "HEAD"].includes(req.method) &&
      (!req.is("application/json") ||
        req.headers["sec-fetch-site"] === "cross-site")
    )
      return res.sendStatus(403);
    const sid = req.headers.cookie?.match(
      /(?:^|; *)sid=([a-f0-9]{64})(?:;|$)/,
    )?.[1];
    req.sid = sid && digest(sid);
    req.guest = req.owner;
    if (sid) {
      req.user = (
        await q(
          "select username,nickname,avatar from players join sessions using(username) where hash=$1 and expires>now()",
          [req.sid],
        )
      )[0];
      if (req.user) req.owner = "account:" + req.user.username;
      else if (req.method === "PUT") return res.sendStatus(401);
    }
    next();
  });
  app.get("/api/profile", (req, res) => res.json(req.user || null));
  app.post("/api/auth/:action", async (req, res) => {
    const action = req.params.action;
    if (action === "logout") {
      if (req.sid) await q("delete from sessions where hash=$1", [req.sid]);
      res.clearCookie("sid", flags);
      return res.json({});
    }
    if (!["login", "register"].includes(action) || req.user)
      return res.sendStatus(400);
    const { username, password } = req.body || {};
    if (
      typeof username !== "string" ||
      !/^[a-zA-Z0-9_]{3,24}$/.test(username) ||
      typeof password !== "string" ||
      password.length < 10 ||
      password.length > 128
    )
      return res
        .status(400)
        .send(
          "Use 3–24 letters, numbers or underscores and a 10–128 character password.",
        );
    const name = username.toLowerCase();
    const now = Date.now();
    for (const [ip, a] of attempts) if (a.until <= now) attempts.delete(ip);
    const attempt = attempts.get(req.ip) || { until: now + 60000, count: 0 };
    attempts.set(req.ip, attempt);
    if (++attempt.count > 12)
      return res.status(429).send("Wait a minute before trying again.");
    const existing = (
      await q("select salt,secret from players where username=$1", [name])
    )[0];
    const salt = existing?.salt || token();
    const hash = await key(password, salt, 64, { N: 32768, maxmem: 67108864 });
    if (action === "register") {
      const added = await q(
        "with added as (insert into players values($1,$2,$3,$4,0) on conflict do nothing returning username), moved as (update entries set owner='account:'||$1 where owner=$5 and exists(select 1 from added) returning id) select username from added",
        [name, salt, hash.toString("hex"), username, req.guest],
      );
      if (!added.length)
        return res.status(409).send("Username already in use.");
    } else if (
      !existing ||
      !timingSafeEqual(hash, Buffer.from(existing.secret, "hex"))
    )
      return res.status(401).send("Incorrect username or password.");
    const sid = token();
    await q("delete from sessions where expires<=now()");
    await q("insert into sessions values($1,$2,now()+interval '30 days')", [
      digest(sid),
      name,
    ]);
    res.cookie("sid", sid, { ...flags, maxAge: 2592000000 });
    res.json({});
  });
  app.put("/api/profile", async (req, res) => {
    if (!req.user) return res.sendStatus(401);
    const { nickname, avatar } = req.body || {};
    if (
      typeof nickname !== "string" ||
      !nickname.trim() ||
      nickname.length > 25 ||
      !Number.isInteger(avatar) ||
      avatar < 0 ||
      avatar >= avatars.length
    )
      return res.sendStatus(400);
    res.json(
      (
        await q(
          "update players set nickname=$1,avatar=$2 where username=$3 returning nickname,avatar,username",
          [nickname.trim(), avatar, req.user.username],
        )
      )[0],
    );
  });
}
