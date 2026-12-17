import { version } from "./package.json";
import {
  Controls,
  Alerts,
  Gallery,
  Milestones,
  Portrait,
  type Profile,
  type Info,
} from "./extras";
import { GitCompareArrows, Tags, Pause, Play } from "lucide-react";
import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Gamepad2,
  Compass,
  Library,
  Heart,
  ChartColumn,
  Search,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Plus,
  Check,
  X,
  Star,
  ExternalLink,
  Monitor,
  Sparkles,
  ArrowRight,
  Clock3,
} from "lucide-react";
import "./style.css";
type Game = {
  id: number;
  name: string;
  genre: string;
  year: number;
  release?: string;
  dates?: Record<string, string>;
  datePlatform?: string;
  upcoming?: boolean;
  platforms: string[];
  rating: string;
  descriptors: string;
  summary: string;
  store: string;
  url: string;
  source?: string;
  key?: string;
  discount?: number;
  price?: number;
  until?: number;
  at?: number;
  priceAt?: number;
};
// Compare store calendar days without shifting ISO dates across time zones.
const dayFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
function releaseDay(g: Game) {
  const raw = g.release?.trim() || "";
  if (
    !/^(?:\d{4}-\d{2}-\d{2}|[a-z]{3,9} \d{1,2}, \d{4}|\d{1,2} [a-z]{3,9},? \d{4})$/i.test(
      raw,
    )
  )
    return 0;
  return Date.parse(raw.includes("-") ? raw + "T00:00:00Z" : raw + " UTC") || 0;
}
function releaseLabel(g: Game) {
  const day = releaseDay(g);
  return day ? dayFormat.format(day) : "Date pending";
}
const ageLabels: Record<string, string> = {
  E: "Everyone",
  "E10+": "Everyone 10+",
  T: "Teen 13+",
  M: "Mature 17+",
};
function Age({ code }: { code: string }) {
  return (
    <span className="ageBadge" data-rating={code}>
      ESRB · {ageLabels[code]}
    </span>
  );
}
const blank = { status: "", wish: false, rating: 0, hours: 0, review: "" };
type Entry = typeof blank;
const tabs = ["Discover", "My library", "Wishlist", "Insights", "Deals"];
const icons = [Compass, Library, Heart, ChartColumn, Tags];
const statuses = ["Backlog", "Playing", "Completed", "Paused"];

const art = (g: Game, wide = false) =>
  "/artwork/" + g.id + (wide ? "/wide" : "/cover");
async function api(url: string, entry?: Entry) {
  const r = await fetch(
    "/api/" + url,
    entry
      ? {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(entry),
        }
      : {},
  );
  if (!r.ok) throw Object.assign(new Error(), { status: r.status });
  return r.json();
}
const stores: Record<
  string,
  { name: string; search: string; deals: string; browse: string }
> = {
  PC: {
    browse: "https://store.steampowered.com/search/?category1=998",
    name: "Steam",
    search: "https://store.steampowered.com/search/?term=",
    deals: "https://store.steampowered.com/search/?specials=1",
  },
  Xbox: {
    browse: "https://www.xbox.com/en-US/games/all-games?cat=newreleases",
    name: "Xbox Store",
    search: "https://www.xbox.com/en-US/search?q=",
    deals: "https://www.xbox.com/en-US/games/all-games?cat=onsale",
  },
  PlayStation: {
    browse: "https://store.playstation.com/en-us/pages/browse",
    name: "PlayStation Store",
    search: "https://store.playstation.com/en-us/search/",
    deals: "https://store.playstation.com/en-us/pages/deals",
  },
  Nintendo: {
    browse: "https://www.nintendo.com/us/store/games/",
    name: "Nintendo eShop",
    search: "https://www.nintendo.com/us/search/#q=",
    deals: "https://www.nintendo.com/us/store/sales-and-deals/",
  },
};
function originPlatform(g: Game) {
  return g.store === "Steam" ? "PC" : g.store;
}
function storeSearch(p: string, term: string) {
  return (
    stores[p].search + encodeURIComponent(term.trim()).replaceAll(".", "%2E")
  );
}
function titleKey(s: string) {
  return s
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}
type Price = { day: string; cents: number; checked: string };
function Prices({
  platform,
  game,
  receive,
  hide,
}: {
  platform: string;
  hide: () => void;
  game: Game;
  receive: (d?: Info) => void;
}) {
  const id = game.id;
  const [info, set] = useState<{ rows: Price[]; offline?: boolean }>();
  useEffect(() => {
    let active = true;
    api("prices/" + id)
      .then((result) => {
        if (active) {
          set(result);
          receive(result.details);
        }
      })
      .catch((e) => {
        if (active) {
          if (e.status === 404) hide();
          else set({ rows: [], offline: true });
        }
      });
    return () => {
      active = false;
    };
  }, [id]);
  if (platform !== "All" && originPlatform(game) !== platform)
    return (
      <section className="price">
        <a
          href={storeSearch(platform, game.name)}
          target="_blank"
          rel="noreferrer"
        >
          Search {stores[platform].name} <ExternalLink size={14} />
        </a>
        <small>Check the store for availability and current pricing.</small>
      </section>
    );
  if (game.key)
    return (
      <section className="price">
        <a target="_blank" rel="noreferrer" href={game.url}>
          Search {stores[game.store].name} ↗
        </a>
      </section>
    );
  const rows = info?.rows || [],
    last = rows.at(-1),
    max = Math.max(...rows.map((p) => p.cents), 1);
  const cost = (p: Price) =>
    p.cents ? "$" + (p.cents / 100).toFixed(2) : "Free";
  return (
    <section className="price">
      <a href={game.url} target="_blank" rel="noreferrer">
        {stores[originPlatform(game)]?.name || game.store} US{" "}
        <ExternalLink size={14} />
      </a>{" "}
      <b>{last ? cost(last) : info ? "Unavailable" : "Checking…"}</b>
      {last && (
        <small>Checked {new Date(Number(last.checked)).toLocaleString()}</small>
      )}
      {info?.offline && <small>Couldn’t refresh the store price.</small>}
      {rows.length === 1 && (
        <small>Open again another day to compare prices.</small>
      )}
      {rows.length > 1 && (
        <div className="history">
          {rows.slice(-10).map((p) => (
            <span key={p.day}>
              {cost(p)}
              <i style={{ height: Math.max(2, (50 * p.cents) / max) }} />
              {p.day.slice(5)}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
function App() {
  useEffect(() => {
    const listener = () => location.reload();
    window.addEventListener("storage", listenerForAuth);
    function listenerForAuth(e: StorageEvent) {
      if (e.key === "denAuth") listener();
    }
    return () => window.removeEventListener("storage", listenerForAuth);
  }, []);
  const [user, profile] = useState<Profile | null>(null),
    [extra, update] = useState<Game[]>([]),
    [feed, report] = useState("Checking stores…"),
    [sort, order] = useState("Newest"),
    [era, year] = useState(""),
    [paused, pause] = useState(
      matchMedia("(prefers-reduced-motion: reduce)").matches,
    ),
    [hover, over] = useState(false),
    [metric, measure] = useState("Games"),
    [details, receive] = useState<Info>();

  const [entries, set] = useState<Record<number, Entry>>({}),
    [ready, loaded] = useState(false),
    [error, fail] = useState(""),
    [busy, lock] = useState(false);
  const [age, setAge] = useState("");
  const [platform, choosePlatform] = useState("All"),
    [looking, look] = useState(false),
    [notice, tell] = useState("");
  const searchGeneration = useRef(0);
  const lookupTimer = useRef(0);
  async function lookup() {
    clearTimeout(lookupTimer.current);
    const token = ++searchGeneration.current;
    look(true);
    tell("");
    // Show screened matches as each store finishes, even if another is slow.
    let refreshing = false;
    const ticker = window.setInterval(async () => {
      if (token !== searchGeneration.current) {
        window.clearInterval(ticker);
        return;
      }
      if (refreshing) return;
      refreshing = true;
      try {
        const partial = await api("archive");
        if (token === searchGeneration.current && refreshing) update(partial);
      } catch {
      } finally {
        refreshing = false;
      }
    }, 4000);
    try {
      const result: Game[] = await api(
        "search?q=" +
          encodeURIComponent(search.trim()) +
          "&platform=" +
          platform,
      );
      if (token !== searchGeneration.current) return;
      update(result);
      tell("Catalog updated. Only games with screened ratings appear here.");
    } catch {
      if (token === searchGeneration.current)
        tell("Live search unavailable. Try the store links.");
    } finally {
      window.clearInterval(ticker);
      refreshing = false;
      if (token === searchGeneration.current) look(false);
    }
  }
  const [page, go] = useState(0),
    [search, find] = useState(""),
    [genre, filter] = useState(""),
    [status, segment] = useState(""),
    [slide, show] = useState(0);
  useEffect(() => {
    searchGeneration.current++;
    look(false);
    tell("");
    if (!page && search.trim().length >= 2)
      lookupTimer.current = window.setTimeout(lookup, 750);
    return () => {
      clearTimeout(lookupTimer.current);
      searchGeneration.current++;
    };
  }, [search, platform, page]);
  const [game, select] = useState<Game>(),
    [draft, edit] = useState(blank);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    Promise.all([api("me"), api("profile"), api("archive")])
      .then(([e, u, a]) => {
        set(e);
        profile(u);
        update(a);
        loaded(true);
      })
      .catch(() =>
        fail("Could not load your library. Restart the server and refresh."),
      );
  }, []);
  useEffect(() => {
    if (!ready) return;
    let cancelled = false,
      timer: number;
    async function sync() {
      try {
        const r = await api(page === 4 ? "steam?deals=1" : "steam");
        if (cancelled) return;
        update(r.items);
        report(
          r.deals?.paused
            ? "Store checks paused. Retrying automatically…"
            : r.checking
              ? "Checking US store deals… New discounts appear automatically."
              : r.offline
                ? "Stores unavailable. Showing saved games."
                : "US store prices • Last checked " +
                  new Date(r.checked).toLocaleTimeString(),
        );
        timer = window.setTimeout(
          sync,
          page === 4
            ? r.checking
              ? 5000
              : 30000
            : r.checking
              ? 7000
              : 1800000,
        );
      } catch {
        if (!cancelled) {
          report("Stores unavailable.");
          timer = window.setTimeout(sync, 60000);
        }
      }
    }
    sync();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [ready, page]);
  const today = new Date();
  const cutoff = Date.UTC(
    today.getFullYear(),
    today.getMonth(),
    today.getDate(),
  );
  // Resolve one calendar date per title, shared by display, filters, banner and sort.
  const games = extra.map((g) => {
    const storePlatform = originPlatform(g);
    const options = (platform === "All" ? g.platforms : [platform]).map(
      (key) => {
        const release = key === storePlatform ? g.release : g.dates?.[key];
        const day = releaseDay({ ...g, release });
        return {
          key,
          release,
          day,
          upcoming: day > cutoff || !!(key === storePlatform && g.upcoming),
        };
      },
    );
    const known = options.filter((o) => o.day > 0);
    const chosen =
      known.filter((o) => !o.upcoming).sort((a, b) => b.day - a.day)[0] ||
      known.sort((a, b) => a.day - b.day)[0];
    return {
      ...g,
      release: chosen?.release,
      datePlatform: chosen?.key,
      upcoming: chosen?.upcoming,
      year: chosen ? new Date(chosen.day).getUTCFullYear() : 0,
    };
  });

  useEffect(() => {
    if (game && !games.some((g) => g.id === game.id)) dialog.current?.close();
  }, [games, game]);
  const [selected, pick] = useState<number[]>([]);
  const platformsPicked = useRef<Record<number, string>>({});
  const comparison = useRef<HTMLDialogElement>(null);
  const chosen = selected
    .map((id) => extra.find((g) => g.id === id))
    .filter((g): g is Game => !!g);
  useEffect(() => {
    if (chosen.length !== selected.length) {
      pick(chosen.map((g) => g.id));
      comparison.current?.close();
    }
  }, [chosen.length, selected.length]);
  const genres = [...new Set(games.map((g) => g.genre))].sort();
  function nav(i: number) {
    go(i);
    choosePlatform("All");
    setAge("");
    tell("");
    order(i === 0 ? "Newest" : i === 4 ? "Discount" : "Recommended");
    show(0);
    year("");
    find("");
    filter("");
    segment("");
    window.scrollTo(0, 0);
  }
  const entry = (g: Game) => entries[g.id] || blank;
  function open(g: Game) {
    receive(undefined);
    select(g);
    edit(entry(g));
    dialog.current?.showModal();
  }
  async function save(g: Game, e: Entry, close = false) {
    if (!ready || busy) return;
    lock(true);
    fail("");
    try {
      const result = await api("me/" + g.id, e);
      set((old) => ({ ...old, [g.id]: result }));
      if (close) dialog.current?.close();
    } catch {
      fail("Save failed. Check your connection and try again.");
    } finally {
      lock(false);
    }
  }
  const library = games.filter((g) => entry(g).status),
    wishlist = games.filter((g) => entry(g).wish);
  const weight = (g: Game) => (metric === "Games" ? 1 : entry(g).hours);
  const total = library.reduce((n, g) => n + weight(g), 0);
  const totals = genres
    .map((name) => ({
      name,
      count: Number(
        library
          .filter((g) => g.genre === name)
          .reduce((n, g) => n + weight(g), 0)
          .toFixed(1),
      ),
    }))
    .sort((a, b) => b.count - a.count);
  const signals = games.filter(
    (g) => entry(g).status || entry(g).rating || entry(g).wish,
  );
  function match(g: Game) {
    let best = 0,
      why = "",
      points = 0;
    for (const x of signals) {
      if (x.id === g.id || x.genre !== g.genre || x.genre === "Steam") continue;
      const e = entry(x);
      const affinity =
        (e.rating ? (e.rating - 3) * 3 : 0) +
        (e.wish ? 1 : 0) +
        (e.status ? 1 : 0) +
        (e.status === "Completed" ? 1 : 0) +
        Math.min(2, Math.log2(1 + e.hours) / 3);
      const n = affinity * (1 + 1 / (1 + Math.abs(x.year - g.year)));
      if (n > best) {
        best = n;
        why =
          g.genre +
          " · " +
          (e.rating >= 4
            ? "You rated " + x.name + " " + e.rating + "/5"
            : e.status === "Completed"
              ? "You finished " + x.name
              : e.wish
                ? "On your wishlist · " + x.name
                : "Based on " + x.name);
      }
      points += n;
    }
    return { points, why };
  }
  const ranked = new Map(games.map((g) => [g.id, match(g)]));
  const personalized = games.some((g) => ranked.get(g.id)!.points > 0);
  const newestHome = page === 0 && sort === "Newest";
  const directTitles = new Set(
    games.filter((g) => !g.key).map((g) => g.store + "|" + titleKey(g.name)),
  );
  const nativeTitles = new Set(
    games
      .filter((g) => originPlatform(g) === platform)
      .map((g) => titleKey(g.name)),
  );
  const psChecks = page === 4 && platform === "PlayStation";
  const list = (
    page === 1
      ? library
      : page === 2
        ? wishlist
        : page === 4
          ? games.filter(
              (g) =>
                psChecks ||
                ((platform === "All" || originPlatform(g) === platform) &&
                  g.discount &&
                  (!g.until || g.until > Date.now())),
            )
          : games
  ).filter(
    (g) =>
      (page !== 0 ||
        !g.key ||
        !directTitles.has(g.store + "|" + titleKey(g.name))) &&
      (page !== 0 ||
        originPlatform(g) === platform ||
        !nativeTitles.has(titleKey(g.name))) &&
      (!newestHome ||
        !!search.trim() ||
        (!g.upcoming && releaseDay(g) > 0 && releaseDay(g) <= cutoff)) &&
      (!age || g.rating === age) &&
      (platform === "All" || g.platforms.includes(platform)) &&
      (!genre || g.genre === genre) &&
      (!status || entry(g).status === status) &&
      (!era ||
        (era === "older" ? g.year > 0 && g.year < 2020 : g.year >= +era)) &&
      search
        .trim()
        .split(/\s+/)
        .every((w) =>
          titleKey(
            [g.name, ...g.platforms, g.genre, g.year || ""].join(" "),
          ).includes(titleKey(w)),
        ),
  );
  list.sort((a, b) =>
    sort === "Title"
      ? a.name.localeCompare(b.name)
      : sort === "Newest"
        ? releaseDay(b) - releaseDay(a) ||
          a.name.localeCompare(b.name) ||
          a.id - b.id
        : sort === "Hours"
          ? entry(b).hours - entry(a).hours
          : sort === "My rating"
            ? entry(b).rating - entry(a).rating
            : (sort === "Discount" || (page === 4 && sort === "Recommended")) &&
                !psChecks
              ? (platform === "All" || platform === originPlatform(b)
                  ? b.discount || 0
                  : 0) -
                (platform === "All" || platform === originPlatform(a)
                  ? a.discount || 0
                  : 0)
              : !page && personalized
                ? Number(!!entry(a).status) - Number(!!entry(b).status) ||
                  ranked.get(b.id)!.points - ranked.get(a.id)!.points
                : 0,
  );
  const highlights = list.slice(0, 3);
  const count = highlights.length;
  const hero = highlights[slide % count];
  const highlightIds = highlights.map((g) => g.id).join(",");
  useEffect(() => {
    show(0);
  }, [highlightIds]);
  const h = hero ? entry(hero) : blank;
  const featured = !!hero && !page && !search && !genre && !era;
  useEffect(() => {
    if (!featured || paused || game || hover) return;
    const timer = setInterval(() => {
      if (!document.hidden && !document.querySelector("dialog[open]"))
        show((s) => (s + 1) % count);
    }, 9000);
    return () => clearInterval(timer);
  }, [featured, paused, game, hover, count, highlightIds]);
  return (
    <>
      <aside>
        <strong>
          <Gamepad2 size={33} />
          Gaming<span>Den</span>
        </strong>
        <small>MENU</small>
        {tabs.map((t, i) => {
          const Icon = icons[i];
          return (
            <button
              key={t}
              className={page === i ? "active" : ""}
              onClick={() => nav(i)}
            >
              <Icon />
              {t}
              {(i === 1 || i === 2) && (
                <em>{i === 1 ? library.length : wishlist.length}</em>
              )}
            </button>
          );
        })}
        <footer>
          {user ? <Portrait index={user.avatar} /> : <b>GD</b>}
          <div>
            {user?.nickname || "Player One"}
            <small>{user ? "@" + user.username : "Local profile"}</small>
            <small>GamingDen v{version}</small>
          </div>
        </footer>
      </aside>
      <main>
        {extra.some((g) => g.key) && (
          <a
            className="reference"
            href="https://rawg.io/"
            target="_blank"
            rel="noreferrer"
          >
            Additional game data from RAWG ↗
          </a>
        )}
        <header>
          <h2>{tabs[page]}</h2>
          {page !== 3 && (
            <label className="search">
              <Search />
              <input
                type="search"
                maxLength={80}
                placeholder="Search games..."
                aria-label="Search games"
                value={search}
                onChange={(e) => {
                  find(e.target.value);
                  tell("");
                }}
                onKeyDown={(e) => {
                  if (
                    !page &&
                    e.key === "Enter" &&
                    !looking &&
                    search.trim().length >= 2
                  )
                    lookup();
                }}
              />
            </label>
          )}
          <Controls user={user} ready={ready && !busy} />
        </header>
        {error && <p role="alert">{error}</p>}
        {page !== 3 && (
          <nav className="systems" aria-label="Platforms">
            {["All", "PC", "Xbox", "PlayStation", "Nintendo"].map((p) => (
              <button
                key={p}
                aria-pressed={platform === p}
                onClick={() => {
                  choosePlatform(p);
                  if (!page) order("Newest");
                  else if (page === 4)
                    order(p === "PlayStation" ? "Newest" : "Discount");
                  show(0);
                }}
              >
                {p === "All" ? "All platforms" : p}
              </button>
            ))}
            {!page && platform !== "All" && !search.trim() && (
              <a
                className="browseStore"
                href={stores[platform].browse}
                target="_blank"
                rel="noreferrer"
              >
                Browse {stores[platform].name} <ExternalLink size={13} />
              </a>
            )}
            <select
              className="ageSelect"
              aria-label="ESRB age rating"
              value={age}
              onChange={(e) => {
                setAge(e.target.value);
                show(0);
              }}
            >
              <option value="">All age ratings</option>
              {Object.entries(ageLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </nav>
        )}
        {(!page || page === 4) && search.trim().length >= 1 && (
          <div className="lookup">
            {!page && search.trim().length >= 2 && (
              <button disabled={looking} onClick={lookup}>
                {looking ? "Checking ratings…" : "Refresh results"}
              </button>
            )}
            {(platform === "All" ? Object.keys(stores) : [platform]).map(
              (p) => (
                <a
                  key={p}
                  href={storeSearch(p, search)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Search {stores[p].name} <ExternalLink size={13} />
                </a>
              ),
            )}
            <small role="status">{notice}</small>
          </div>
        )}
        {featured && (
          <article
            onMouseEnter={() => over(true)}
            onMouseLeave={() => over(false)}
            style={{
              backgroundImage:
                "linear-gradient(90deg, #070b10f7, #070b10aa 33%, transparent 70%),url(" +
                art(hero, true) +
                ")",
            }}
          >
            <div className="feature">
              <Sparkles size={15} /> FEATURED GAME
            </div>
            <h1 key={hero.id}>{hero.name}</h1>
            <div className="meta">
              <Monitor size={16} />
              {hero.platforms.join(" · ")} • {hero.genre} •{" "}
              {platform === "All" ? hero.datePlatform + " · " : ""}
              {releaseLabel(hero)} <Age code={hero.rating} />
            </div>
            <p>{hero.summary || hero.descriptors}</p>
            <div className="row">
              <button className="primary" onClick={() => open(hero)}>
                View details <ArrowRight />
              </button>
              <button
                disabled={!ready || busy}
                onClick={() =>
                  h.status
                    ? open(hero)
                    : save(hero, { ...h, status: "Backlog" })
                }
              >
                {h.status ? <Check /> : <Plus />}
                {h.status ? "In library" : "Add to library"}
              </button>
            </div>
            <div className="dots">
              {highlights.map((g, i) => (
                <button
                  key={i}
                  aria-label={g.name}
                  className={i === slide % count ? "on" : ""}
                  onClick={() => show(i)}
                />
              ))}
            </div>
            <div className="arrows">
              <button
                aria-label={paused ? "Resume rotation" : "Pause rotation"}
                onClick={() => pause(!paused)}
              >
                {paused ? <Play /> : <Pause />}
              </button>
              <button
                aria-label="Previous"
                onClick={() => show((slide + count - 1) % count)}
              >
                <ChevronLeft />
              </button>
              <button
                aria-label="Next"
                onClick={() => show((slide + 1) % count)}
              >
                <ChevronRight />
              </button>
            </div>
          </article>
        )}
        {page === 3 ? (
          <>
            <section className="stats">
              {[
                ["Library games", library.length],
                [
                  "Hours logged",
                  library.reduce((n, g) => n + entry(g).hours, 0).toFixed(1),
                ],
                [
                  "Completed",
                  library.filter((g) => entry(g).status === "Completed").length,
                ],
              ].map(([label, n]) => (
                <div key={label}>
                  <small>{label}</small>
                  <h2>{n}</h2>
                </div>
              ))}
            </section>
            <Milestones
              values={[
                library.length,
                library.filter((g) => entry(g).status === "Completed").length,
                library.reduce((n, g) => n + entry(g).hours, 0),
                games.filter((g) => entry(g).rating).length,
                totals.filter((t) => library.some((g) => g.genre === t.name))
                  .length,
              ]}
            />
            <section className="tools">
              <h2>Library by genre</h2>
              <select
                aria-label="Chart metric"
                value={metric}
                onChange={(e) => measure(e.target.value)}
              >
                <option>Games</option>
                <option>Hours</option>
              </select>
            </section>
            {!total && !!library.length && (
              <p>Log playtime to see hours by genre.</p>
            )}
            {totals
              .filter((t) => t.count)
              .map((t) => (
                <button
                  className="bar"
                  key={t.name}
                  onClick={() => {
                    nav(1);
                    filter(t.name);
                  }}
                >
                  {t.name}
                  <i style={{ width: (60 * t.count) / total + "%" }} />
                  {t.count}
                </button>
              ))}
            {!library.length && (
              <p>Add a game to start tracking your progress.</p>
            )}
            <h2>Most played</h2>
            {[...library]
              .sort((a, b) => entry(b).hours - entry(a).hours)
              .slice(0, 5)
              .map((g) => (
                <button className="bar" key={g.id} onClick={() => open(g)}>
                  {g.name}
                  <Clock3 />
                  {entry(g).hours} h
                </button>
              ))}
          </>
        ) : (
          <>
            {page === 2 && <Alerts signedIn={!!user} />}
            {page === 4 && (
              <p className="feed" style={{ maxWidth: "100%" }}>
                {platform !== "All" && (
                  <a
                    target="_blank"
                    rel="noreferrer"
                    href={stores[platform].deals}
                  >
                    Browse {stores[platform].name} deals{" "}
                    <ExternalLink size={14} />
                  </a>
                )}{" "}
                {psChecks
                  ? "Check each title on PlayStation Store for current offers. Discounts are unverified."
                  : feed}
              </p>
            )}
            <section className="tools">
              <h2>
                {psChecks
                  ? "Check PlayStation prices"
                  : search
                    ? "Search results"
                    : page
                      ? list.length + " games"
                      : newestHome
                        ? platform === "All"
                          ? "Latest releases"
                          : "Latest on " + platform
                        : personalized && sort === "Recommended"
                          ? "Picks for you"
                          : "Explore games"}
              </h2>
              <select
                aria-label="Release period"
                value={era}
                onChange={(e) => year(e.target.value)}
              >
                <option value="">All years</option>
                <option value="2020">Since 2020</option>
                <option value="2023">Since 2023</option>
                <option value="older">Before 2020</option>
              </select>
              <select
                aria-label="Sort"
                value={psChecks && sort === "Discount" ? "Newest" : sort}
                onChange={(e) => {
                  order(e.target.value);
                  show(0);
                }}
              >
                {[
                  "Newest",
                  "Recommended",
                  "Title",
                  "Hours",
                  "My rating",
                  ...(psChecks ? [] : ["Discount"]),
                ].map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
              {page === 1 && (
                <select
                  aria-label="Status"
                  value={status}
                  onChange={(e) => segment(e.target.value)}
                >
                  <option value="">All statuses</option>
                  {statuses.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              )}
              <label className="select">
                <select
                  aria-label="Genre"
                  value={genre}
                  onChange={(e) => filter(e.target.value)}
                >
                  <option value="">All genres</option>
                  {genres.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                <ChevronDown />
              </label>
            </section>
            <div className={page === 4 ? "grid offers" : "grid"}>
              {list.map((g) => {
                const e = entry(g);
                return (
                  <section key={g.id} className="card">
                    <button className="cover" onClick={() => open(g)}>
                      <img
                        loading="lazy"
                        className="storeCover"
                        src={art(g)}
                        alt=""
                        onError={(e) => {
                          if (!e.currentTarget.src.endsWith("fallback.svg"))
                            e.currentTarget.src = "/fallback.svg";
                        }}
                      />
                      {(platform === "All" || platform === originPlatform(g)) &&
                        !!g.discount && (
                          <span className="sale">
                            {g.store} −{g.discount}% · $
                            {((g.price || 0) / 100).toFixed(2)}
                          </span>
                        )}
                      <b>{g.name}</b>
                      <small>
                        {page === 1
                          ? e.status + " • " + e.hours + " h"
                          : g.year
                            ? g.genre +
                              " • " +
                              (platform === "All"
                                ? g.datePlatform + " · "
                                : "") +
                              releaseLabel(g)
                            : g.genre + " • Date pending"}
                      </small>
                      <small className="families">
                        {g.platforms.join(" · ")}
                      </small>
                      <Age code={g.rating} />
                      {!page &&
                        sort === "Recommended" &&
                        !e.status &&
                        ranked.get(g.id)?.why && (
                          <small className="why">{ranked.get(g.id)?.why}</small>
                        )}
                    </button>
                    <button
                      aria-label={"Wishlist " + g.name}
                      aria-pressed={e.wish}
                      disabled={!ready || busy}
                      className="heart"
                      onClick={() => save(g, { ...e, wish: !e.wish })}
                    >
                      <Heart fill={e.wish ? "currentColor" : "none"} />
                    </button>
                    <button
                      className="comparePick"
                      disabled={
                        selected.length === 3 && !selected.includes(g.id)
                      }
                      aria-pressed={selected.includes(g.id)}
                      aria-label={"Compare " + g.name}
                      onClick={() => {
                        platformsPicked.current[g.id] = platform;
                        pick(
                          selected.includes(g.id)
                            ? selected.filter((id) => id !== g.id)
                            : [...selected, g.id],
                        );
                      }}
                    >
                      {selected.includes(g.id) ? (
                        <Check size={16} />
                      ) : (
                        <GitCompareArrows size={16} />
                      )}{" "}
                      {selected.includes(g.id) ? "Selected" : "Compare"}
                    </button>
                  </section>
                );
              })}
            </div>
            {!list.length && (
              <>
                <p>
                  {search || genre || status || era || platform !== "All" || age
                    ? "No games match these filters."
                    : page === 4
                      ? feed.includes("Checking")
                        ? "Looking for matching discounts…"
                        : "No current offers to display."
                      : page === 2
                        ? "Tap the heart on a cover to save it here."
                        : "Open a game and choose a play status to add it here."}
                </p>
                <button onClick={() => nav(0)}>Explore games</button>
              </>
            )}
          </>
        )}
        {chosen.length > 0 && (
          <div className="selection">
            <span aria-live="polite">
              {chosen.length === 1
                ? "Pick another game"
                : chosen.length + " selected"}
            </span>
            <button
              className="primary"
              disabled={chosen.length < 2}
              onClick={() => comparison.current?.showModal()}
            >
              Compare
            </button>
            <button aria-label="Clear comparison" onClick={() => pick([])}>
              <X size={16} />
            </button>
          </div>
        )}
        <dialog
          ref={comparison}
          className="comparison"
          aria-label="Compare games"
        >
          <button
            className="exit"
            aria-label="Close comparison"
            onClick={() => comparison.current?.close()}
          >
            <X />
          </button>
          <h2>Compare games</h2>
          <div
            className="compareGrid"
            style={{
              gridTemplateColumns:
                "repeat(" + chosen.length + ",minmax(0,1fr))",
            }}
          >
            {chosen.map((original) => {
              const target = platformsPicked.current[original.id];
              const g =
                target === "All" || originPlatform(original) === target
                  ? original
                  : {
                      ...original,
                      store: target,
                      release: original.dates?.[target],
                      price: undefined,
                      url: storeSearch(target, original.name),
                    };
              return (
                <div key={g.id}>
                  <img
                    src={art(g)}
                    alt=""
                    onError={(e) => {
                      e.currentTarget.src = "/fallback.svg";
                    }}
                  />
                  <h3>{g.name}</h3>
                  <small>{g.genre}</small>
                  <Age code={g.rating} />
                  <small>Available on</small>
                  {g.platforms.join(" · ")}
                  <small>{originPlatform(g)} release</small>
                  {releaseLabel(g)}
                  <small>{g.store} US</small>
                  {Number.isInteger(g.price) &&
                  Date.now() - Math.max(g.at || 0, g.priceAt || 0) < 3600000 &&
                  (!g.until || g.until > Date.now())
                    ? g.price
                      ? "$" + (g.price / 100).toFixed(2)
                      : "Free"
                    : "Check store"}
                  <small>My rating</small>
                  {entry(g).rating ? entry(g).rating + " / 5" : "Unrated"}
                  <small>My playtime</small>
                  {entry(g).hours} h
                  <a target="_blank" rel="noreferrer" href={g.url}>
                    {g.store} ↗
                  </a>
                </div>
              );
            })}
          </div>
        </dialog>
      </main>
      <dialog ref={dialog} onClose={() => select(undefined)}>
        {game && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save(game, draft, true);
            }}
          >
            <button
              type="button"
              className="exit"
              aria-label="Close"
              onClick={() => dialog.current?.close()}
            >
              <X />
            </button>
            <div className="intro">
              <img
                src={art(game)}
                alt=""
                onError={(e) => {
                  if (!e.currentTarget.src.endsWith("fallback.svg"))
                    e.currentTarget.src = "/fallback.svg";
                }}
              />
              <div>
                <h2>{game.name}</h2>
                <small>
                  {game.genre} • {game.datePlatform} {releaseLabel(game)}{" "}
                  <Age code={game.rating} />
                </small>
                <small>{game.platforms.join(" · ")}</small>
                <small>{game.descriptors}</small>
                <Prices
                  platform={platform}
                  game={game}
                  hide={() =>
                    update((games) => games.filter((g) => g.id !== game.id))
                  }
                  receive={receive}
                />
              </div>
            </div>
            {game.source && (
              <a
                className="reference"
                target="_blank"
                rel="noreferrer"
                href={game.source}
              >
                {game.key ? "Game data from RAWG ↗" : "Platform information ↗"}
              </a>
            )}
            {details && <Gallery info={details} id={game.id} />}
            <div className="row">
              <label>
                Library status
                <select
                  value={draft.status}
                  onChange={(e) => edit({ ...draft, status: e.target.value })}
                >
                  <option value="">Outside library</option>
                  {statuses.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
              <label>
                Hours played
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="100000"
                  value={draft.hours || ""}
                  placeholder="0"
                  onChange={(e) =>
                    edit({
                      ...draft,
                      hours: +e.target.value,
                      status: draft.status || "Playing",
                    })
                  }
                />
              </label>
            </div>
            <div className="row stars">
              {[1, 2, 3, 4, 5].map((i) => (
                <button
                  type="button"
                  aria-label={i + " stars"}
                  key={i}
                  onClick={() =>
                    edit({ ...draft, rating: draft.rating === i ? 0 : i })
                  }
                >
                  <Star fill={i <= draft.rating ? "currentColor" : "none"} />
                </button>
              ))}
              <button
                type="button"
                aria-pressed={draft.wish}
                onClick={() => edit({ ...draft, wish: !draft.wish })}
              >
                <Heart fill={draft.wish ? "currentColor" : "none"} />
                Wishlist
              </button>
            </div>
            <label>
              Private review
              <textarea
                maxLength={600}
                value={draft.review}
                placeholder="What did you think?"
                onChange={(e) => edit({ ...draft, review: e.target.value })}
              />
            </label>
            {error && <p>{error}</p>}
            <button className="primary" disabled={!ready || busy}>
              Save changes
            </button>
          </form>
        )}
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
