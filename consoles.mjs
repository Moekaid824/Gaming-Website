import { createHash } from "node:crypto";
import { allowed, clean } from "./providers.mjs";
const systems = {
  PlayStation: {
    pattern: /^PlayStation [45]$/,
    search: "https://store.playstation.com/en-us/search/",
  },
  Nintendo: {
    pattern: /^Nintendo Switch( 2)?$/,
    search: "https://www.nintendo.com/us/search/#q=",
  },
};
export function consoleGames(results) {
  const games = [];
  for (const item of results) {
    const rating = {
      everyone: "E",
      "everyone-10-plus": "E10+",
      teen: "T",
      mature: "M",
    }[item?.esrb_rating?.slug];
    if (
      !rating ||
      !Number.isSafeInteger(item.id) ||
      !item.name ||
      !Array.isArray(item.tags) ||
      !Array.isArray(item.platforms) ||
      !/^https:\/\/media\.rawg\.io\//.test(item.background_image || "")
    )
      continue;
    const tags = item.tags.map((t) => t.name).join(", ");
    if (
      /nudity|sexual content|adult content|sex game|hentai|erotic|porn/i.test(
        tags,
      )
    )
      continue;
    for (const [store, system] of Object.entries(systems)) {
      const matches = item.platforms.filter((p) =>
        system.pattern.test(p.platform?.name),
      );
      if (!matches.length) continue;
      const release = matches
        .map((p) => p.released_at)
        .filter((d) => /^\d{4}-\d\d-\d\d$/.test(d))
        .sort()[0];
      const key = "rawg:" + store + ":" + item.id;
      const game = {
        id: -(
          1 +
          (createHash("sha256").update(key).digest().readUInt32BE(0) %
            2147483646)
        ),
        key,
        name: clean(item.name),
        rating,
        descriptors: "ESRB via RAWG · Content descriptors unavailable",
        store,
        platforms: [store],
        release,
        year: parseInt(release) || 0,
        summary: matches.map((p) => p.platform.name).join(" · "),
        genre: item.genres?.[0]?.name || "Other",
        cover: item.background_image,
        screens: [],
        source:
          "https://rawg.io/games/" + encodeURIComponent(item.slug || item.id),
        url: system.search + encodeURIComponent(clean(item.name)),
        price: null,
        discount: 0,
      };
      if (allowed({ ...game, summary: tags })) games.push(game);
    }
  }
  return games;
}
export async function supplement(request, records, persist, term = "") {
  const key = process.env.RAWG_API_KEY;
  if (!key) return;
  const p = new URLSearchParams({
    key,
    platforms: "18,187,7",
    page_size: "40",
  });
  if (term) p.set("search", term);
  else {
    p.set("ordering", "-released");
    p.set(
      "dates",
      [Date.now() - 90 * 86400000, Date.now()]
        .map((n) => new Date(n).toISOString().slice(0, 10))
        .join(","),
    );
  }
  const data = await (
    await request("https://api.rawg.io/api/games?" + p)
  ).json();
  if (!Array.isArray(data.results)) throw Error("Console data unavailable");
  for (const g of consoleGames(data.results)) {
    if (records.has(g.id) && records.get(g.id).key !== g.key) continue;
    if (
      [...records.values()].some(
        (x) =>
          !x.key &&
          x.store === g.store &&
          x.name.toLowerCase() === g.name.toLowerCase(),
      )
    )
      continue;
    await persist(g.id, g);
  }
}
