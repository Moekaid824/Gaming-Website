# GamingDen

[![Check GamingDen](https://github.com/Moekaid824/Gaming-Website/actions/workflows/check.yml/badge.svg)](https://github.com/Moekaid824/Gaming-Website/actions/workflows/check.yml)

GamingDen helps players choose their next game across PC, Xbox, PlayStation and Nintendo. Compare titles, keep track of what you play and follow discounts from the store that actually lists the offer.

![GamingDen discovery view with platform, release and genre filters](docs/discover.png)

## Run locally

Use Node.js 24 or newer with npm. Windows users can also double-click **Start-GamingDen.cmd** after installing dependencies.

```sh
npm ci
npm start
```

Open [localhost:3000](http://localhost:3000). The start command builds the client before launching Express. In Windows PowerShell, use `npm.cmd` if script execution is restricted. No API key or external database is needed for the core app.

## Try it

1. Choose a platform in **Discover**. The newest confirmed releases appear first. Search by title to include games without a confirmed launch date.
2. Select **Compare** on two or three cards. Compare release dates, platforms, US prices when available, age ratings and your play history.
3. Open a game, set its play status, add hours and a rating, and save. Open **Insights** to see your library breakdown.
4. Heart a game, then switch Discover to **Recommended**. Suggestions use genre, release year, playtime, wishlist activity and personal ratings. Positive matches name the game behind the suggestion.
5. Check **Deals** for US offers. A game available on several platforms can have a different price on each. PlayStation links open official store searches for manual verification.

![Comparing three games in GamingDen](docs/compare.png)

<details>
<summary>Mobile view</summary>

<img src="docs/mobile.png" alt="GamingDen mobile discovery view" width="320" />
</details>

## How it works

The React and TypeScript client talks to an Express API. PGlite stores profiles, sessions, game entries, screened listings and price history in `data/`. Set `DATABASE_URL` to use external PostgreSQL instead. Guest entries belong to a browser cookie. Registering transfers those entries to the new account. Passwords use salted scrypt hashes and the server stores session token hashes.

The catalog starts with a screened snapshot, saved release dates and cached cover art. It refreshes in the background using Steam, Xbox and Nintendo listings. Additional platform dates come from Wikipedia. Store pages and their formats can change, so results are incomplete. A release date can apply to a specific port. Platform listings may be separate entries. An expired or missing offer should be checked at the store.

The app accepts ESRB Everyone through Mature and screens for explicit adult entertainment using available metadata. These checks can miss or exclude titles. External stores control their own results.

## Optional services

Copy `.env.example` to `.env`, fill in the settings you need and run `npm run start:env`. Keep the file private. For a hosted instance, set the variables in the host's environment instead.

- **Console catalog** — Set `RAWG_API_KEY` for extra PlayStation and Nintendo results via [RAWG](https://rawg.io/apidocs). These entries link to store searches and carry no verified prices.
- **Email** — Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and `MAIL_FROM`. Use port 465 for implicit TLS or 587 with STARTTLS. Sign in, open **Wishlist → Wishlist price alerts**, and verify your address. The first successful hourly check sets a baseline. Later checks email a digest when a supported store price falls. The server must stay running. Disable alerts in the same panel to remove the subscription.
- **Data** — Keep a private backup of your database. Stop the local server before copying its data directory. Changing databases starts a separate collection.

## Deployment

Run `docker compose up --build -d` to start a local container with a persistent volume on port 3000. Use `docker compose down` to stop it. The volume is separate from a local Node installation.

For hosted Docker, use the Dockerfile, route traffic to `PORT` (default 3000), and configure the health check at `/healthz`. Mount persistent storage writable by the node user at `/app/data` or supply PostgreSQL. Use one instance for the alert scheduler. Configure HTTPS, set `SECURE_COOKIE=true` and limit incoming traffic at the reverse proxy. Set `TRUST_ONE_PROXY=true` only for a single trusted proxy that overwrites forwarded headers and blocks direct access. Check store permissions, email quotas and data retention before public use. A static host alone cannot run the API.

## Verification

Run `npm test` for integration and provider tests, `npm run build` for TypeScript and Vite, and `npm audit` to review dependencies. GitHub Actions runs tests on Windows and Linux and checks the container on Linux. Provider and email tests use fixtures and a simulated mailbox.

## Sources

Game data and artwork come from [Steam](https://store.steampowered.com/), [Xbox](https://www.xbox.com/), [Nintendo](https://www.nintendo.com/), [Wikipedia](https://en.wikipedia.org/) and optionally [RAWG](https://rawg.io/). [PlayStation Store](https://store.playstation.com/) supplies outbound search and sale destinations. Artwork and trademarks belong to their respective owners. GamingDen is an independent portfolio project.
