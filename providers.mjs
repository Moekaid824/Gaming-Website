import { parse, parseFragment } from "parse5";
function* walk(root) {
  const stack = [root];
  while (stack.length) {
    const n = stack.pop();
    yield n;
    if (n.childNodes)
      for (let i = n.childNodes.length - 1; i >= 0; i--)
        stack.push(n.childNodes[i]);
  }
}
function textOf(root) {
  let result = "";
  for (const node of walk(root))
    if (node.nodeName === "#text") result += node.value;
  return result;
}
function platformCell(html) {
  for (const table of walk(parse(html))) {
    if (
      table.tagName !== "table" ||
      !table.attrs.some(
        (a) => a.name === "class" && a.value.split(/\s+/).includes("infobox"),
      )
    )
      continue;
    for (const row of walk(table)) {
      if (row.tagName !== "tr") continue;
      const title = row.childNodes.find((n) => n.tagName === "th");
      if (title && /^platform(s|\(s\))?$/i.test(textOf(title).trim()))
        return row.childNodes
          .filter((n) => n.tagName === "td")
          .map(textOf)
          .join(" ");
    }
  }
  return "";
}
import { createHash } from "node:crypto";
// Screen for adult entertainment separately from ordinary ESRB content descriptors.
const blocked =
  /h[\W_]*entai|p[\W_]*orn|erotica?|adult[s]?[- ]only|adult entertainment|explicit sex|sex(?:ual)? (?:simulator|game|adventure|fantasy|fantasies|roleplay)|sexually explicit|explicit sexual content|gratuitous nudity|fetish|nsfw|ecchi|lewd|uncensored (?:sex|nude)|strip (?:poker|game)|\beroge\b|\bxxx\b|18\s*\+/i;
export function allowed(g) {
  return (
    !!g &&
    ["E", "E10+", "T", "M"].includes(g.rating) &&
    typeof g.descriptors === "string" &&
    !!g.descriptors.trim() &&
    (g.rating === "M" || !g.age || Number(g.age) < 17) &&
    !blocked.test(
      [g.name, g.descriptors, g.summary, g.studio, g.genre].join(" "),
    ) &&
    Array.isArray(g.platforms) &&
    g.platforms.length > 0
  );
}
export const clean = (s) =>
  String(s || "")
    .replace(/[™®]/g, "")
    .replaceAll("’", "'")
    .trim();
export function steamGame(d) {
  const r = d?.ratings?.esrb;
  if (
    blocked.test(
      [
        d?.content_descriptors?.notes,
        d?.ratings?.pegi?.descriptors,
        d?.genres?.map((x) => x.description).join(" "),
      ].join(" "),
    )
  )
    return;
  if (
    !r ||
    d.type !== "game" ||
    !d.platforms?.windows ||
    !Array.isArray(d.content_descriptors?.ids) ||
    (d.content_descriptors.ids.includes(1) && r.rating !== "m") ||
    d.content_descriptors.ids.some((id) => ![1, 2, 5].includes(id)) ||
    !d.name ||
    !d.header_image
  )
    return;
  if (
    Object.values(d.ratings).some((v) =>
      /^(ao|rc|adults only)$/i.test(v?.rating),
    )
  )
    return;
  const price = d.price_overview?.currency === "USD" ? d.price_overview : null;
  const g = {
    id: d.steam_appid,
    name: clean(d.name),
    genre:
      d.genres?.find(
        (x) => !["Indie", "Casual", "Free To Play"].includes(x.description),
      )?.description ||
      d.genres?.[0]?.description ||
      "Other",
    year: Number(d.release_date?.date?.match(/\d{4}/)?.[0]) || 0,
    rating: r.rating?.toUpperCase(),
    descriptors:
      r.descriptors ||
      (["e", "e10+"].includes(r.rating) ? "No descriptors listed" : ""),
    age: Math.max(+d.required_age || 0, +r.required_age || 0),
    platforms: ["PC"],
    summary: textOf(parseFragment(d.short_description || "")),
    cover: d.header_image,
    studio: d.developers?.join(", "),
    release: d.release_date?.date,
    upcoming: !!d.release_date?.coming_soon,
    store: "Steam",
    url: "https://store.steampowered.com/app/" + d.steam_appid + "/",
    price: d.is_free ? 0 : (price?.final ?? null),
    discount: price?.discount_percent || 0,
    screens: d.screenshots?.slice(0, 5).map((s) => s.path_full) || [],
    video:
      d.movies?.find((m) => m.highlight)?.hls_h264 || d.movies?.[0]?.hls_h264,
  };
  if (allowed(g)) return g;
}
export const wikiTitle = (name) =>
  clean(name)
    .replace(/[: ]*(?:[0-9]{4} |Complete |Definitive )Edition$/i, "")
    .trim()
    .replaceAll(" ", "_");
export function platforms(html) {
  const t = platformCell(html);
  return [
    "PC",
    ...(/Xbox/i.test(t) ? ["Xbox"] : []),
    ...(/PlayStation/i.test(t) ? ["PlayStation"] : []),
    ...(/Nintendo|Wii|GameCube/i.test(t) ? ["Nintendo"] : []),
  ];
}
export function nintendo(html) {
  const text = html.match(
    /<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s,
  )?.[1];
  if (!text) return [];
  const db = JSON.parse(text).props?.pageProps?.initialApolloState || {};
  const items = [];
  for (const p of Object.values(db)) {
    if (
      p?.__typename !== "Product" ||
      !p.nsuid ||
      !p.platform?.label?.includes("Nintendo Switch") ||
      !p.urlKey ||
      !p.productImage?.publicId ||
      p.dlcType ||
      !Array.isArray(p.contentDescriptors)
    )
      continue;
    const rating = db[p.contentRating?.__ref];
    if (
      !rating ||
      rating.system !== "ESRB" ||
      (rating.requiresAgeGate && rating.code !== "m")
    )
      continue;
    const tags = p.contentDescriptors.map((t) => db[t.__ref]?.label);
    if (tags.some((x) => !x)) continue;
    const prices = p['prices({"personalized":false})'];
    const id = -(
      1 +
      (createHash("sha256").update(String(p.nsuid)).digest().readUInt32BE(0) %
        2147483646)
    );
    const image = (path) =>
      "https://assets.nintendo.com/image/upload/c_fill,w_960/q_auto/f_jpg/" +
      path.replace(/^\//, "");
    const g = {
      id,
      name: clean(p.name),
      rating: { e: "E", e10: "E10+", t: "T", m: "M" }[rating.code],
      descriptors:
        tags.join(", ") ||
        (["e", "e10"].includes(rating.code) ? "No descriptors listed" : ""),
      genre: p.tags?.genres?.[0]?.label || "Other",
      platforms: ["Nintendo"],
      year: parseInt(p.releaseDate) || 0,
      store: "Nintendo",
      studio: p.softwareDeveloper || p.softwarePublisher,
      release: p.releaseDate?.slice(0, 10),
      cover: image(p.productImage.publicId),
      screens: (p.productGallery || [])
        .filter((x) => x.resourceType === "image" && x.publicId)
        .slice(0, 5)
        .map((x) => image(x.publicId)),
      url: "https://www.nintendo.com/us/store/products/" + p.urlKey + "/",
      price:
        prices?.currency === "USD" && Number.isFinite(prices.finalPrice)
          ? Math.round(prices.finalPrice * 100)
          : null,
      discount: prices?.percentOff || 0,
      summary: [
        p.platform.label,
        p.tags?.features?.map((x) => x.label).join(", "),
        p.tags?.waysToPlay?.map((x) => x.label).join(", "),
      ]
        .filter(Boolean)
        .join(" • "),
    };
    if (allowed(g)) items.push(g);
  }
  return items;
}

// Keep boundaries between console numbers and dates, ignoring citations and styles.
function releaseText(cell) {
  const words = [],
    stack = [cell];
  while (stack.length) {
    const n = stack.pop();
    if (["style", "script", "sup"].includes(n.tagName)) continue;
    if (n.nodeName === "#text") words.push(n.value);
    if (n.childNodes)
      for (let i = n.childNodes.length - 1; i >= 0; i--)
        stack.push(n.childNodes[i]);
  }
  return words.join(" ").replace(/\s+/g, " ").trim();
}
const families = {
  PC: /\b(?:windows|win|pc)\b/i,
  Xbox: /\b(?:xbox|x360|xone|xsxs|xboxone)\b/i,
  PlayStation: /\b(?:playstation|ps[1-5]|psp|vita)\b/i,
  Nintendo: /\b(?:nintendo|wii|switch|gamecube|ns|3ds)\b/i,
};
export function platformReleases(html) {
  const result = {};
  for (const table of walk(parse(html))) {
    if (
      table.tagName !== "table" ||
      !table.attrs.some(
        (a) => a.name === "class" && a.value.split(/\s+/).includes("infobox"),
      )
    )
      continue;
    let raw = "",
      supported = "";
    for (const row of walk(table)) {
      if (row.tagName !== "tr") continue;
      const header = row.childNodes.find((n) => n.tagName === "th"),
        cell = row.childNodes.find((n) => n.tagName === "td");
      if (!header || !cell) continue;
      const label = textOf(header).trim();
      if (/^platform(s|\(s\))?$/i.test(label)) supported = releaseText(cell);
      if (/^release(?: date)?s?$/i.test(label) && !raw) raw = releaseText(cell);
    }
    if (!supported || !raw) continue;
    const all = Object.keys(families).filter((k) =>
      families[k].test(supported),
    );
    const date =
      /\b(?:[A-Z][a-z]{2,8} \d{1,2}, \d{4}|\d{1,2} [A-Z][a-z]{2,8} \d{4})\b/g;
    let offset = 0,
      common = "",
      missing = new Set(all);
    for (const m of raw.matchAll(date)) {
      const stamp = Date.parse(m[0] + " UTC");
      if (!Number.isFinite(stamp)) continue;
      const iso = new Date(stamp).toISOString().slice(0, 10);
      const heading = raw.slice(offset, m.index);
      const group = all.filter((k) => families[k].test(heading));
      if (
        !offset &&
        !group.length &&
        !/stadia|android|arcade|macos|ios/i.test(heading)
      )
        common = iso;
      for (const k of group) {
        if (!result[k]) result[k] = iso;
        missing.delete(k);
      }
      offset = m.index + m[0].length;
    }
    const tail = raw.slice(offset);
    for (const k of missing)
      if (common && !families[k].test(tail)) result[k] = common;
    return result;
  }
  return result;
}

// Read only the JSON payload, never execute scripts from a storefront.
export function xbox(html) {
  const json = html.match(
    /window\.__PRELOADED_STATE__\s*=\s*(\{[^\n]*?\});\s*(?:window\.|<\/script>)/,
  )?.[1];
  if (!json) return [];
  const db = JSON.parse(json).core2?.products?.productSummaries || {};
  const items = [];
  for (const p of Object.values(db)) {
    const r = p?.contentRating,
      sku = p?.productId;
    const rating = {
      EVERYONE: "E",
      "EVERYONE 10+": "E10+",
      TEEN: "T",
      "MATURE 17+": "M",
    }[r?.rating];
    const cover = p?.images?.superHeroArt?.url || p?.images?.boxArt?.url;
    if (
      !rating ||
      r.boardName !== "ESRB" ||
      !Array.isArray(r.descriptors) ||
      !/^[A-Z0-9]{12}$/.test(sku || "") ||
      p.productKind !== "Game" ||
      !p.title ||
      !p.availableOn?.some((x) => /^Xbox/.test(x)) ||
      !/^https:\/\/store-images\.s-microsoft\.com\//.test(cover || "") ||
      blocked.test(p.description || "")
    )
      continue;
    const price = p.specificPrices?.purchaseable?.find(
      (o) =>
        o.currency === "USD" &&
        o.eligibilityInfo?.eligibility === "None" &&
        o.availabilityActions?.includes("Purchase") &&
        Number.isFinite(o.listPrice) &&
        o.listPrice >= 0,
    );
    const until = price?.endDateUtc && Date.parse(price.endDateUtc + " UTC");
    const sale = price && price.msrp > price.listPrice && until > Date.now();
    const release = p.releaseDate?.slice(0, 10);
    const game = {
      id: -(
        1 +
        (createHash("sha256")
          .update("xbox:" + sku)
          .digest()
          .readUInt32BE(0) %
          2147483646)
      ),
      sku,
      name: clean(p.title),
      store: "Xbox",
      platforms: ["Xbox"],
      rating,
      descriptors:
        r.descriptors.join(", ") ||
        (rating.startsWith("E") ? "No descriptors listed" : ""),
      summary: clean(p.shortDescription || p.description).slice(0, 750),
      studio: p.publisherName,
      genre: p.categories?.[0] || "Other",
      year: parseInt(release) || 0,
      release,
      cover,
      screens: [],
      url: "https://www.xbox.com/en-US/games/store/-/" + sku,
      price:
        price && (!until || until > Date.now())
          ? Math.round(price.listPrice * 100)
          : null,
      discount: sale ? Math.round(100 * (1 - price.listPrice / price.msrp)) : 0,
      until: sale ? until : undefined,
    };
    if (allowed(game)) items.push(game);
  }
  return items;
}
