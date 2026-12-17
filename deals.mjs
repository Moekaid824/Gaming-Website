// Refresh known titles in bulk. Discover additional Steam games only while
// someone is on Deals. Reuse the catalog's rating and age checks for new IDs.
export function saleIds(html) {
  return [
    ...new Set(
      Array.from(html.matchAll(/data-ds-itemkey="App_(\d+)"/g), (m) =>
        Number(m[1]),
      ),
    ),
  ];
}
export function priceUpdate(p) {
  if (
    p?.currency !== "USD" ||
    !Number.isInteger(p.final) ||
    p.final < 0 ||
    !Number.isInteger(p.discount_percent) ||
    p.discount_percent < 0 ||
    p.discount_percent > 100
  )
    return null;
  return { price: p.final, discount: p.discount_percent };
}
export function saleScanner(records, request, check, persist, delayMs = 1700) {
  let offset = 0,
    seen = new Set(),
    queue = [],
    busy = false,
    last = 0,
    until = 0,
    paused = 0,
    ended = false,
    bulkAt = 0,
    checkingBulk = false;
  async function bulk() {
    checkingBulk = true;
    try {
      const ids = [...records.keys()].filter((id) => id > 0);
      let failures = 0;
      const batches = [];
      for (let i = 0; i < ids.length; i += 40) batches.push(i);
      await Promise.all(
        [0, 1].map(async () => {
          while (batches.length) {
            const i = batches.shift();
            try {
              const batch = ids.slice(i, i + 40);
              const url =
                "https://store.steampowered.com/api/appdetails?appids=" +
                batch.join(",") +
                "&filters=price_overview&cc=us";
              const data = await (await request(url)).json();
              for (const id of batch) {
                const g = records.get(id),
                  offer = priceUpdate(data[id]?.data?.price_overview);
                if (!g || !offer) continue;
                await persist(id, { ...g, ...offer, priceAt: Date.now() });
              }
            } catch {
              failures++;
            }
          }
        }),
      );
      bulkAt = Date.now() - (failures ? 25 * 60000 : 0);
    } catch {
      bulkAt = Date.now() - 25 * 60000;
    } finally {
      checkingBulk = false;
    }
  }
  async function scan() {
    busy = true;
    try {
      while (Date.now() < until) {
        if (!queue.length) {
          if (ended) break;
          const url =
            "https://store.steampowered.com/search/results/?start=" +
            offset +
            "&count=50&specials=1&category1=998&cc=us&l=english&infinite=1";
          const data = await (await request(url)).json();
          if (!data.success || typeof data.results_html !== "string")
            throw Error();
          const ids = saleIds(data.results_html);
          offset += 50;
          ended =
            offset >= Number(data.total_count) || !data.results_html.trim();
          queue = ids.filter((id) => !seen.has(id) && !records.has(id));
          ids.forEach((id) => seen.add(id));
        } else {
          const id = queue.shift();
          try {
            await check(id);
          } catch (err) {
            if (err.status === 429) queue.unshift(id);
            throw err;
          }
        }
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    } catch {
      paused = Date.now() + 60000;
    } finally {
      busy = false;
    }
  }
  return () => {
    const now = Date.now();
    until = now + 14000;
    if (!busy && (!last || (ended && !queue.length && now - last > 3600000))) {
      last = now;
      offset = 0;
      seen.clear();
      queue = [];
      ended = false;
    }
    if (!checkingBulk && now - bulkAt > 1800000) void bulk();
    if (!busy && now >= paused && (!ended || queue.length)) void scan();
    return {
      checking: checkingBulk || busy,
      paused: paused > now,
      checked: seen.size - queue.length,
    };
  };
}
