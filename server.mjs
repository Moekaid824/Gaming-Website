import { alerts, transport } from "./alerts.mjs";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { randomBytes } from "node:crypto";

import { accounts } from "./accounts.mjs";
import { steam } from "./steam.mjs";
const db = process.env.DATABASE_URL
  ? new pg.Pool({ connectionString: process.env.DATABASE_URL })
  : new PGlite(process.env.DATA_DIR || "./data");
const query = async (sql, args = []) => (await db.query(sql, args)).rows;
await query(
  "create table if not exists entries (owner text, id int, entry jsonb not null, primary key(owner,id))",
);
await query(
  "create table if not exists prices (id int, day date default current_date, cents int, checked bigint, primary key(id,day))",
);
const app = express();
app.disable("x-powered-by");
if (process.env.TRUST_ONE_PROXY === "true") app.set("trust proxy", 1);
app.use((req, res, next) => {
  res.set({
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy":
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; media-src 'self' https: blob:; connect-src 'self' https:; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
  });
  next();
});
app.get("/healthz", async (req, res) => {
  await query("select 1");
  res.json({ ok: true });
});

app.use("/art", (req, res) => res.sendStatus(404));
app.use(express.static("dist"));
app.use("/api", express.json({ limit: "8kb" }), (req, res, next) => {
  res.set("Cache-Control", "no-store");
  const cookie = req.headers.cookie?.match(
    /(?:^|; *)den=([a-f0-9]{64})(?:;|$)/,
  )?.[1];
  req.owner = cookie || randomBytes(32).toString("hex");
  if (!cookie)
    res.cookie("den", req.owner, {
      httpOnly: true,
      sameSite: "strict",
      secure: process.env.SECURE_COOKIE === "true",
      maxAge: 31536000000,
    });
  if (req.method === "PUT" && !req.is("application/json"))
    return res.sendStatus(415);
  next();
});
await accounts(app, query);
const { records: known, details } = await steam(app, query);
const send = process.env.NODE_ENV === "test" ? null : transport(process.env);
const checkAlerts = await alerts(app, query, details, send);
const runAlerts = () =>
  checkAlerts().catch(() => console.warn("Alert check failed"));
const timer = send ? setInterval(runAlerts, 3600000).unref() : null;
if (send) runAlerts();
app.get("/api/me", async (req, res) => {
  const rows = await query("select id,entry from entries where owner=$1", [
    req.owner,
  ]);
  res.json(
    Object.fromEntries(
      rows.filter((r) => known.has(r.id)).map((r) => [r.id, r.entry]),
    ),
  );
});
app.param("id", (req, res, next, id) => {
  req.game = Number(id);
  if (!known.has(req.game)) return res.sendStatus(404);
  next();
});
app.put("/api/me/:id", async (req, res) => {
  const { status, wish, rating, hours, review } = req.body || {};
  if (
    !["", "Backlog", "Playing", "Completed", "Paused"].includes(status) ||
    typeof wish !== "boolean" ||
    !Number.isInteger(rating) ||
    rating < 0 ||
    rating > 5 ||
    !Number.isFinite(hours) ||
    hours < 0 ||
    hours > 100000 ||
    typeof review !== "string" ||
    review.length > 600
  )
    return res.sendStatus(400);
  const entry = { status, wish, rating, hours, review };
  await query(
    "insert into entries values($1,$2,$3) on conflict(owner,id) do update set entry=excluded.entry",
    [req.owner, req.game, JSON.stringify(entry)],
  );
  res.json(entry);
});

import { artwork } from "./artwork.mjs";
artwork(app, known);
const pending = new Map();
async function prices(id) {
  const history = () =>
    query(
      "select day::text as day,cents,checked::text as checked from prices where id=$1 order by day",
      [id],
    );
  const rows = await history();
  let g;
  try {
    g = await details(id);
  } catch {
    g = known.get(id);
  }
  if (!g) return null;
  const checked = Math.max(g.priceAt || 0, g.at || 0);
  const fresh = Date.now() - checked < 3600000 && Number.isInteger(g.price);
  if (fresh)
    await query(
      "insert into prices(id,cents,checked) values($1,$2,$3) on conflict(id,day) do update set cents=excluded.cents,checked=excluded.checked",
      [id, g.price, checked],
    );
  return { rows: await history(), details: g, offline: !fresh };
}
app.get("/api/prices/:id", async (req, res) => {
  const id = req.game;
  if (!pending.has(id))
    pending.set(
      id,
      prices(id).finally(() => pending.delete(id)),
    );
  const body = await pending.get(id);
  if (!body) return res.sendStatus(404);
  res.json(body);
});
app.use((err, req, res, next) => {
  console.error(err.message);
  res.sendStatus(err.status || 500);
});
export const server = app.listen(
  Number(process.env.PORT || 3000),
  process.env.HOST || "127.0.0.1",
  () =>
    console.log("GamingDen ready at http://localhost:" + server.address().port),
);
export async function stop() {
  clearInterval(timer);
  await new Promise((resolve) => server.close(resolve));
  await (db.close?.() || db.end());
}
