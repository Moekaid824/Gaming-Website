import { xbox, allowed, steamGame, nintendo } from "./providers.mjs";
import data from "./snapshot.json" with { type: "json" };
process.env.NODE_ENV = "test";
const sample = data.find((g) => g.store === "Steam" && g.platforms.length > 1);
const gameId = sample.id;
import test, { after } from "node:test";
import assert from "node:assert/strict";
process.env.PORT = "0";
process.env.DATA_DIR = "memory://";
delete process.env.DATABASE_URL;
process.env.HOST = "127.0.0.1";
const { server, stop } = await import("./server.mjs");
after(stop);
if (!server.listening)
  await new Promise((resolve) => server.once("listening", resolve));
const url = "http://127.0.0.1:" + server.address().port + "/api/";
const first = await fetch(url + "me");
const cookie = first.headers.get("set-cookie").split(";")[0];
const item = {
  status: "Playing",
  hours: 10,
  wish: true,
  rating: 4,
  review: "Fun",
};
const put = (data, id = gameId) =>
  fetch(url + "me/" + id, {
    method: "PUT",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(data),
  });
test("profile persists between requests", async () => {
  assert.equal((await put(item)).status, 200);
  assert.deepEqual(
    await (await fetch(url + "me", { headers: { cookie } })).json(),
    { [gameId]: item },
  );
});
test("different browser has independent data", async () =>
  assert.deepEqual(await (await fetch(url + "me")).json(), {}));
test("invalid review values rejected", async () => {
  for (const invalid of [
    { hours: -1 },
    { rating: 9 },
    { status: "bad" },
    { review: "x".repeat(601) },
  ])
    assert.equal((await put({ ...item, ...invalid })).status, 400);
});
test("unknown app rejected", async () =>
  assert.equal((await put(item, 1)).status, 404));
test("1.0 guest migration, account edits, logout, re-login and isolation", async () => {
  const credentials = { username: "Tester", password: "only-a-fixture" };
  const request = (endpoint, data, cookieValue = cookie, method = "POST") =>
    fetch(url + endpoint, {
      method,
      headers: { cookie: cookieValue, "content-type": "application/json" },
      body: JSON.stringify(data),
    });
  const read = async (session) =>
    (await fetch(url + "me", { headers: { cookie: session } })).json();
  const register = await request("auth/register", credentials);
  assert.equal(register.status, 200);
  const session =
    cookie + "; " + register.headers.get("set-cookie").split(";")[0];
  assert.deepEqual(await read(session), { [gameId]: item });
  assert.deepEqual(await read(cookie), {});
  assert.equal((await request("auth/register", credentials)).status, 409);
  assert.equal(
    (await request("profile", { nickname: "Alex", avatar: 2 }, session, "PUT"))
      .status,
    200,
  );
  for (const [avatar, status] of [
    [11, 200],
    [12, 400],
    [-1, 400],
    [1.5, 400],
  ])
    assert.equal(
      (await request("profile", { nickname: "Alex", avatar }, session, "PUT"))
        .status,
      status,
    );
  assert.equal((await request("auth/logout", {}, session)).status, 200);
  assert.deepEqual(await read(session), {});
  assert.equal(
    (await request("auth/login", { ...credentials, password: "differentpass" }))
      .status,
    401,
  );
  const login = await request("auth/login", credentials, "");
  assert.equal(login.status, 200);
  const sid = login.headers
    .getSetCookie()
    .find((s) => s.startsWith("sid="))
    .split(";")[0];
  assert.deepEqual(await read(sid), { [gameId]: item });
  assert.equal(
    (await (await fetch(url + "profile", { headers: { cookie: sid } })).json())
      .avatar,
    11,
  );
  assert.equal(
    (await (await fetch(url + "profile", { headers: { cookie: sid } })).json())
      .nickname,
    "Alex",
  );
});
const fixture = {
  type: "game",
  name: "Test",
  platforms: { windows: true },
  content_descriptors: { ids: [] },
  ratings: { esrb: { rating: "e", descriptors: "Comic Mischief" } },
  header_image: "https://cdn.akamai.steamstatic.com/example.jpg",
  steam_appid: gameId,
  price_overview: { currency: "USD", final: 1200, discount_percent: 20 },
};
test("unrated, adult-only and explicit games are excluded", () => {
  assert.ok(steamGame(fixture));
  for (const r of [
    { rating: "m" },
    { rating: "ao" },
    { rating: "rp" },
    { rating: "t" },
    { rating: "e10+", descriptors: "Pornographic" },
    { rating: "t", descriptors: "Sexually Explicit" },
    { rating: "t", descriptors: "Erotic" },
  ])
    assert.equal(steamGame({ ...fixture, ratings: { esrb: r } }), undefined);
  for (const change of [
    { ratings: {} },
    { required_age: 18 },
    { content_descriptors: { ids: [1, 5] } },
    { ratings: { ...fixture.ratings, pegi: { rating: "ao" } } },
    { type: "dlc" },
  ])
    assert.equal(steamGame({ ...fixture, ...change }), undefined);
  assert.ok(data.every(allowed));
});
test("Nintendo descriptors must resolve and pass the same filter", () => {
  const mock = (label) =>
    '<script id="__NEXT_DATA__">' +
    JSON.stringify({
      props: {
        pageProps: {
          initialApolloState: {
            r: { system: "ESRB", code: "e10" },
            d: { label },
            x: {
              __typename: "Product",
              name: "Test",
              nsuid: "999",
              platform: { label: "Nintendo Switch" },
              urlKey: "test",
              contentRating: { __ref: "r" },
              contentDescriptors: [{ __ref: "d" }],
              productImage: { publicId: "test" },
            },
          },
        },
      },
    }) +
    "</script>";
  assert.equal(nintendo(mock("Fantasy Violence")).length, 1);
  assert.equal(nintendo(mock("Hentai")).length, 0);
  assert.equal(nintendo(mock(null)).length, 0);
});
test("no legacy artwork or ratings bypass via API", async () => {
  for (const path of [
    "prices/2000000001",
    "../artwork/2000000001/cover",
    "../art/2000000001.jpg",
    "../art/2000000001-wide.jpg",
  ])
    assert.equal((await fetch(url + path)).status, 404);
  assert.equal((await put(item, 2000000001)).status, 404);
});
test("live search only admits screened games, caches price history", async (t) => {
  const client = fetch;
  t.mock.method(globalThis, "fetch", async (u) => {
    if (u.includes("storesearch"))
      return Response.json({ items: [{ id: gameId }, { id: 2000000001 }] });
    if (u.includes("2000000001"))
      return Response.json({
        2000000001: {
          data: { ...fixture, steam_appid: 2000000001, name: "Hentai Game" },
        },
      });
    return Response.json({ [gameId]: { data: fixture } });
  });
  const list = await (await client(url + "search?q=fixture")).json();
  assert.ok(!list.some((g) => g.id === 2000000001));
  assert.equal(list.find((g) => g.id === gameId).discount, 20);
  for (let i = 0; i < 2; i++)
    assert.equal(
      (await (await client(url + "prices/" + gameId)).json()).rows[0].cents,
      1200,
    );
});

test("mainstream Mature games pass even with violence or incidental sexual themes", () => {
  const mature = {
    ...fixture,
    required_age: 17,
    ratings: {
      esrb: {
        rating: "m",
        descriptors: "Blood and Gore, Strong Language, Sexual Themes",
      },
      pegi: { rating: "18" },
    },
    content_descriptors: { ids: [1, 2, 5] },
  };
  assert.equal(steamGame(mature).rating, "M");
  for (const name of [
    "Hentai Puzzle",
    "Adult Only Simulator",
    "Porn Game",
    "Erotic Adventure",
  ])
    assert.equal(steamGame({ ...mature, name }), undefined);
  for (const flag of [3, 4])
    assert.equal(
      steamGame({ ...mature, content_descriptors: { ids: [flag, 5] } }),
      undefined,
    );
  assert.ok(data.some((x) => x.rating === "M"));
});
import { platforms } from "./providers.mjs";
test("extract text and decode entities in Steam summaries", () => {
  assert.equal(
    steamGame({ ...fixture, short_description: "Run &amp; <b>jump</b>!" })
      .summary,
    "Run & jump!",
  );
});
test("extract platforms only from the infobox platform row", () => {
  assert.deepEqual(
    platforms(
      '<p>Nintendo</p><table class="infobox game"><tr><th>Studio</th><td>Nintendo</td></tr><tr><th><a>Platform(s)</a></th><td>Xbox Series X<br>PlayStation 5</td></tr></table>',
    ),
    ["PC", "Xbox", "PlayStation"],
  );
});
import { platformReleases } from "./providers.mjs";
function releaseTable(text) {
  return (
    '<table class="infobox"><tr><th>Platforms</th><td>Windows, Xbox Series X/S, PlayStation 5, Nintendo Switch</td></tr><tr><th>Release</th><td>' +
    text +
    "</td></tr></table>"
  );
}
test("platform launches use their own calendar day, including staggered ports", () => {
  assert.deepEqual(
    platformReleases(
      releaseTable(
        "<b>PlayStation 5, Windows</b>August 20, 2024<br><b>Xbox Series X/S</b>20 August 2025",
      ),
    ),
    { PC: "2024-08-20", PlayStation: "2024-08-20", Xbox: "2025-08-20" },
  );
});
test("a console with an unconfirmed date cannot inherit the common date", () => {
  const dates = platformReleases(
    releaseTable("October 15, 2026<br>Xbox Series X/S<br>Early 2027"),
  );
  assert.equal(dates.Xbox, undefined);
  assert.equal(dates.PlayStation, "2026-10-15");
});
import { saleScanner, priceUpdate } from "./deals.mjs";
test("deal discovery pages through specials, screens new titles once, checks all batches", async () => {
  const records = new Map(
    Array.from({ length: 123 }, (_, i) => [i + 1, { id: i + 1 }]),
  );
  const seen = [],
    offsets = [];
  const request = async (url) => {
    const p = new URL(url).searchParams;
    if (p.has("appids"))
      return Response.json(
        Object.fromEntries(
          p
            .get("appids")
            .split(",")
            .map((id) => [
              id,
              {
                data: {
                  price_overview: {
                    currency: "USD",
                    discount_percent: 50,
                    final: 999,
                  },
                },
              },
            ]),
        ),
      );
    const start = +p.get("start");
    offsets.push(start);
    const ids = start ? [200, 201] : [1, 200];
    return Response.json({
      success: 1,
      total_count: 52,
      results_html: ids
        .map((id) => 'data-ds-itemkey="App_' + id + '"')
        .join(" "),
    });
  };
  const scan = saleScanner(
    records,
    request,
    async (id) => seen.push(id),
    async (id, g) => records.set(id, g),
    0,
  );
  scan();
  for (let i = 0; i < 100 && scan().checking; i++)
    await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(offsets, [0, 50]);
  assert.deepEqual(seen, [200, 201]);
  assert.equal(
    [...records.values()].filter((g) => g.discount === 50).length,
    123,
  );
  assert.equal(
    priceUpdate({ currency: "EUR", discount_percent: 90, final: 99 }),
    null,
  );
});

test("Xbox imports console games, excludes restricted listings and keeps native pricing", async (t) => {
  const sample = {
    productId: "9AAA12345678",
    title: "Test Adventure",
    productKind: "Game",
    availableOn: ["XboxSeriesX"],
    contentRating: {
      boardName: "ESRB",
      rating: "TEEN",
      descriptors: ["Fantasy Violence"],
    },
    images: {
      boxArt: { url: "https://store-images.s-microsoft.com/image/example" },
    },
    specificPrices: {
      purchaseable: [
        {
          listPrice: 15,
          msrp: 20,
          currency: "USD",
          eligibilityInfo: { eligibility: "None" },
          availabilityActions: ["Purchase"],
          endDateUtc: "01/01/2099 00:00:00",
        },
      ],
    },
  };
  const payload = (g) =>
    "<script>window.__PRELOADED_STATE__ = " +
    JSON.stringify({
      core2: { products: { productSummaries: { example: g } } },
    }) +
    ";</script>";
  for (const change of [
    { productKind: "AddOn" },
    { title: "Hentai Game" },
    { availableOn: ["Windows"] },
    { contentRating: null },
    { productId: "wrong/url" },
  ])
    assert.deepEqual(xbox(payload({ ...sample, ...change })), []);
  const client = fetch;
  t.mock.method(globalThis, "fetch", async (u) => {
    assert.ok(u.startsWith("https://www.xbox.com/en-US/search?q="));
    return new Response(payload(sample));
  });
  const games = await (
    await client(url + "search?q=Test%20Adventure&platform=Xbox")
  ).json();
  const g = games.find((x) => x.sku === sample.productId);
  assert.deepEqual(g.platforms, ["Xbox"]);
  assert.equal(g.price, 1500);
  assert.equal(g.discount, 25);
  assert.equal(
    g.url,
    "https://www.xbox.com/en-US/games/store/-/" + sample.productId,
  );
  const prices = await (await client(url + "prices/" + g.id)).json();
  assert.equal(prices.rows[0].cents, 1500);
});

import { consoleGames } from "./consoles.mjs";
import { alerts } from "./alerts.mjs";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
test("console search keeps platform dates separate and rejects adult or missing ratings", () => {
  const row = {
    id: 777,
    name: "Adventure",
    tags: [],
    esrb_rating: { slug: "teen" },
    background_image: "https://media.rawg.io/image.jpg",
    platforms: [
      { platform: { name: "PlayStation 5" }, released_at: "2024-01-01" },
      { platform: { name: "Nintendo Switch" }, released_at: "2025-01-01" },
    ],
  };
  const [ps, n] = consoleGames([row]);
  assert.notEqual(n.id, ps.id);
  assert.equal(ps.release, "2024-01-01");
  assert.equal(n.release, "2025-01-01");
  assert.equal(ps.price, null);
  assert.equal(
    consoleGames([
      { ...row, tags: [{ name: "Hentai" }] },
      { ...row, esrb_rating: null },
    ]).length,
    0,
  );
});
test("readiness, frame protection and guest access", async () => {
  const r = await fetch(url.replace("/api/", "/healthz"));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("x-frame-options"), "DENY");
  assert.equal((await fetch(url + "alerts")).status, 401);
});
test("verified opt-in, first price, drop, duplicate prevention and opt-out", async (t) => {
  const db = new PGlite("memory://");
  const q = async (sql, args = []) => (await db.query(sql, args)).rows;
  await q("create table entries (owner text,id int,entry jsonb)");
  await q("insert into entries values ('test',1,$1)", [
    JSON.stringify({ wish: true }),
  ]);
  const app = express(),
    out = [];
  app.use(express.json(), (req, res, next) => {
    req.owner = "test";
    req.user = {};
    next();
  });
  let price = 1000;
  const run = await alerts(
    app,
    q,
    async () => ({
      price,
      at: Date.now(),
      name: "Example",
      store: "Xbox",
      url: "https://www.xbox.com/",
    }),
    async (to, subject, text) => out.push(text),
  );
  const instance = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => instance.once("listening", resolve));
  t.after(async () => {
    instance.close();
    await db.close();
  });
  const post = (body, method = "POST") =>
    fetch("http://127.0.0.1:" + instance.address().port + "/api/alerts", {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  assert.equal((await post({ email: "person@example.com" })).status, 200);
  assert.equal((await post({ code: "no" })).status, 400);
  assert.equal((await post({ code: out[0].match(/\d{6}/)[0] })).status, 200);
  await run();
  assert.equal(out.length, 1);
  price = 900;
  await run();
  await run();
  assert.equal(out.length, 2);
  assert.match(out[1], /10\.00 to \$9\.00/);
  await post({}, "DELETE");
  price = 800;
  await run();
  assert.equal(out.length, 2);
});
import portraits from "./avatars.json" with { type: "json" };
test("all profile portraits are available locally", async () => {
  assert.equal(new Set(portraits.map((p) => p.id)).size, 12);
  for (const { id } of portraits) {
    const r = await fetch(new URL("/portraits/" + id + ".jpg", url));
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("content-type"), "image/jpeg");
    await r.arrayBuffer();
  }
});
