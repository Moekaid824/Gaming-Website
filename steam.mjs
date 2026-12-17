import { supplement } from "./consoles.mjs";
import { saleScanner, saleIds } from "./deals.mjs";
import calendar from "./release-dates.json" with { type: "json" };
import snapshot from "./snapshot.json" with { type: "json" };
import {
  steamGame,
  xbox,
  nintendo,
  allowed,
  platforms,
  platformReleases,
  wikiTitle,
} from "./providers.mjs";
const hour = 3600000;
async function request(url, limit) {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(
      limit || (url.includes("wikipedia") ? 6500 : 15000),
    ),
  });
  if (!r.ok)
    throw Object.assign(Error("Store unavailable"), { status: r.status });
  return r;
}
async function enrich(g) {
  try {
    const url =
      "https://en.wikipedia.org/wiki/" + encodeURIComponent(wikiTitle(g.name));
    const html = await (await request(url)).text();
    g.platforms = platforms(html);
    g.dates = platformReleases(html);
    if (g.platforms.length > 1) g.source = url;
  } catch {}
  return g;
}
export async function steam(app, q) {
  await q(
    "create table if not exists screened_catalog (id int primary key, payload jsonb)",
  );
  const records = new Map(snapshot.filter(allowed).map((g) => [g.id, g]));
  for (const { id, payload } of await q(
    "select id,payload from screened_catalog",
  )) {
    if (allowed(payload)) records.set(id, payload);
    else if (Object.keys(payload).length || payload.blocked) records.delete(id);
  }
  for (const g of records.values()) {
    const saved = calendar[g.id];
    if (saved) {
      g.dates = { ...saved.dates, ...g.dates };
      g.source ||= saved.source;
    }
  }
  const pending = new Map();
  let checked = 0,
    job,
    cursor = 0;
  async function persist(id, g) {
    await q(
      "insert into screened_catalog values($1,$2) on conflict(id) do update set payload=excluded.payload",
      [id, JSON.stringify(g || { blocked: true })],
    );
    if (g) records.set(id, g);
    else records.delete(id);
  }
  async function steamCheck(id) {
    const data = await (
      await request(
        "https://store.steampowered.com/api/appdetails?appids=" + id + "&cc=us",
      )
    ).json();
    if (!data[id]) throw Error();
    const g = steamGame(data[id]?.data);
    if (!g || g.id !== id) {
      if (records.has(id)) await persist(id, null);
      return;
    }
    const previous = records.get(id);
    if (previous?.platforms.length > 1) {
      g.platforms = previous.platforms;
      g.source = previous.source;
      g.dates = previous.dates;
      if (!g.dates) {
        const fresh = await enrich({ ...g });
        if (fresh.dates) {
          g.dates = fresh.dates;
          g.source = fresh.source;
        }
      }
    } else await enrich(g);
    g.at = Date.now();
    await persist(id, g);
    return g;
  }
  async function check(id) {
    if (!Number.isInteger(id) || id <= 0 || id > 2147483647) return;
    if (Date.now() - records.get(id)?.at < hour) return records.get(id);
    if (!pending.has(id))
      pending.set(
        id,
        steamCheck(id).finally(() => pending.delete(id)),
      );
    return pending.get(id);
  }
  async function readXbox(path, onlySku) {
    const list = xbox(
      await (await request("https://www.xbox.com/en-US/" + path)).text(),
    );
    for (const g of list) {
      if (onlySku && g.sku !== onlySku) continue;
      const existing = records.get(g.id);
      if (existing && existing.sku !== g.sku) continue;
      await persist(g.id, { ...g, at: Date.now() });
    }
  }
  async function readNintendo(url) {
    const rows = nintendo(await (await request(url)).text());
    for (const g of rows) {
      if (records.get(g.id)?.store === "Xbox" || records.get(g.id)?.key)
        continue;
      g.at = Date.now();
      await persist(g.id, g);
    }
    return rows.length;
  }
  async function syncNintendo() {
    const html = await (
      await request("https://www.nintendo.com/us/store/games/")
    ).text();
    const keys = [
      ...new Set(
        [
          ...html.matchAll(/href="\/(?:us\/)?store\/products\/([a-z0-9-]+)\//g),
        ].map((m) => m[1]),
      ),
    ];
    if (!keys.length) return;
    for (let j = 0; j < Math.min(4, keys.length); j++)
      await readNintendo(
        "https://www.nintendo.com/us/store/products/" +
          keys[(cursor * 4 + j) % keys.length] +
          "/",
      );
  }
  async function cycle(ids) {
    const queue = [...ids];
    await Promise.all(
      [0, 1].map(async () => {
        while (queue.length) {
          try {
            await check(queue.shift());
          } catch {}
        }
      }),
    );
  }
  async function syncSteam() {
    const feed = await (
      await request(
        "https://store.steampowered.com/api/featuredcategories?cc=us&l=english",
      )
    ).json();
    const ids = [
      ...new Set(
        ["specials", "top_sellers", "new_releases"]
          .flatMap((k) => feed[k]?.items || [])
          .filter((g) => g.type === 0 && g.windows_available)
          .map((g) => g.id),
      ),
    ];
    if (!ids.length) return;
    const subset = Array.from(
      { length: Math.min(14, ids.length) },
      (_, i) => ids[(cursor * 14 + i) % ids.length],
    );
    const recent = (feed.new_releases?.items || [])
      .filter((g) => g.type === 0 && g.windows_available)
      .slice(0, 6)
      .map((g) => g.id);
    await cycle(new Set([...recent, ...subset]));
  }
  async function browseSteam() {
    const data = await (
      await request(
        "https://store.steampowered.com/search/results/?start=" +
          cursor * 25 +
          "&count=25&sort_by=Released_DESC&category1=998&cc=us&l=english&infinite=1",
      )
    ).json();
    if (data.success)
      await cycle(saleIds(data.results_html).filter((id) => !records.has(id)));
  }
  const scan = saleScanner(records, request, check, persist);
  function view() {
    return Array.from(records.values())
      .filter(allowed)
      .map(({ screens, video, ...g }) => ({
        ...g,
        discount:
          g.price != null &&
          (!g.until || g.until > Date.now()) &&
          Date.now() - Math.max(g.at || 0, g.priceAt || 0) < hour
            ? g.discount
            : 0,
      }));
  }
  app.get("/api/archive", (req, res) => res.json(view()));
  app.get("/api/steam", (req, res) => {
    if (
      !job &&
      Date.now() - checked > hour / 2 &&
      process.env.NODE_ENV !== "test"
    ) {
      job = Promise.allSettled([
        supplement(request, records, persist),
        syncSteam(),
        syncNintendo(),
        browseSteam(),
        readXbox("games/all-games?cat=newreleases"),
        readXbox("games/all-games?cat=onsale"),
      ]).finally(() => {
        cursor++;
        checked = Date.now();
        job = null;
      });
    }
    const deals = req.query.deals === "1" ? scan() : null;
    const items = view();
    res.json({
      items,
      deals,
      checking: !!job || !!deals?.checking,
      checked: Math.max(
        0,
        ...items.map((x) => Math.max(x.at || 0, x.priceAt || 0)),
      ),
      offline: !items.some(
        (x) => Date.now() - Math.max(x.at || 0, x.priceAt || 0) < hour,
      ),
    });
  });
  const searches = new Map();
  async function searchSteam(term) {
    const data = await (
      await request(
        "https://store.steampowered.com/api/storesearch/?term=" +
          encodeURIComponent(term) +
          "&l=english&cc=us",
      )
    ).json();
    if (!Array.isArray(data.items)) throw Error();
    await cycle(
      new Set(
        data.items.filter((x) => !x.type || x.type === "app").map((x) => x.id),
      ),
    );
  }
  app.get("/api/search", async (req, res) => {
    const term = String(req.query.q || "").trim();
    if (term.length < 2 || term.length > 80) return res.sendStatus(400);
    const platform = String(req.query.platform || "All");
    const key = platform + "|" + term.toLowerCase();
    const now = Date.now();
    for (const [k, v] of searches) if (v.expiry < now) searches.delete(k);
    if (!searches.has(key)) {
      if (searches.size >= 32) return res.sendStatus(429);
      const tasks = [];
      if (
        process.env.RAWG_API_KEY &&
        ["All", "Nintendo", "PlayStation"].includes(platform)
      )
        tasks.push(supplement(request, records, persist, term));
      if (platform !== "Xbox") tasks.push(searchSteam(term));
      if (platform === "All" || platform === "Xbox")
        tasks.push(readXbox("search?q=" + encodeURIComponent(term)));
      const promise = Promise.allSettled(tasks).then((results) =>
        results.some((x) => x.status === "fulfilled"),
      );
      searches.set(key, { promise, expiry: now + 60000 });
    }
    if (!(await searches.get(key).promise)) {
      searches.delete(key);
      return res.sendStatus(503);
    }
    res.json(view());
  });
  async function details(id) {
    const g = records.get(id);
    if (!g) return;
    if (g.key) return g;
    if (id > 0) return check(id);
    if (!(Date.now() - g.at < hour)) {
      if (g.store === "Xbox") await readXbox("games/store/-/" + g.sku, g.sku);
      else await readNintendo(g.url);
    }
    return records.get(id);
  }
  return { records, details };
}
