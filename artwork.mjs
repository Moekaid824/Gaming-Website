import { existsSync } from "node:fs";
import { resolve } from "node:path";
// Only serve known storefront artwork. Never accept a URL from the client.
export function artwork(app, known) {
  const queue = new Map();
  async function download(id, kind) {
    const g = known.get(id);
    if (!g) return;
    const sources = /^[0-4]$/.test(kind) ? [g.screens?.[+kind]] : [g.cover];
    for (const src of sources) {
      if (
        !src ||
        !/^https:\/\/(?:[a-z.]+\.steamstatic\.com|store-images\.s-microsoft\.com|media\.rawg\.io|assets\.nintendo\.com)\//.test(
          src,
        )
      )
        continue;
      try {
        const r = await fetch(src, {
          signal: AbortSignal.timeout(9000),
          redirect: "error",
        });
        const mime = r.headers.get("content-type")?.split(";")[0];
        if (
          !r.ok ||
          !["image/jpeg", "image/webp", "image/png"].includes(mime) ||
          +r.headers.get("content-length") > 5000000
        )
          continue;
        const bytes = Buffer.from(await r.arrayBuffer());
        if (bytes.length <= 5000000) return { bytes, mime };
      } catch {}
    }
  }
  app.get("/artwork/:game/:kind", async (req, res) => {
    const id = +req.params.game;
    if (!known.has(id)) return res.sendStatus(404);
    const wide = resolve("cachewide", id + ".jpg");
    if (req.params.kind === "wide" && existsSync(wide))
      return res.sendFile(wide);
    const path = resolve("cache", id + ".jpg");
    if (
      ["header", "cover", "wide"].includes(req.params.kind) &&
      existsSync(path)
    )
      return res.sendFile(path);
    const key = req.path;
    if (!queue.has(key))
      queue.set(
        key,
        download(+req.params.game, req.params.kind).finally(() =>
          queue.delete(key),
        ),
      );
    const image = await queue.get(key);
    if (!image || !known.has(id)) return res.sendStatus(404);
    res
      .type(image.mime)
      .set("Cache-Control", "public, max-age=86400")
      .send(image.bytes);
  });
}
