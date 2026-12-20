# Outage 365

Production-grade **Obsidian 3D Skeuomorphic** outage intelligence and reliability monitor tracking **247+ B2B tech service providers & 9,000+ sub-services** (MAANG, 32+ AI & LLM labs, Cloud Providers, Developer & Data APIs, Cybersecurity & IT, B2B SaaS, Payment Rails, Media Infra, and Google Search & SEO) with real-time incident timelines, live X (Twitter) + community signals, workarounds, and an integrated News & Engineering Blog.

## Highlights

- **Interactive 3D WebGL Telemetry Constellation** (`Three.js`): Orbitable 3D core with color-coded orbiting platform nodes (`260` live nodes), lazy-loaded cleanly and paused automatically when backgrounded.
- **MAANG Pinned & 247+ B2B Tech Providers**: Dedicated filters for `MAANG`, `Issues & Updates`, `Big Tech & Cloud`, `AI & LLMs`, `Developer & Data`, `Comms & SaaS`, `Cybersecurity & IT`, `Payments & Infra`, `Media & Streaming`, and `Search & SEO`.
- **Official Telemetry + SEO + Ongoing Outage Timelines**: Parses Statuspage v2, BetterStack JSON, Google Incidents JSON (Cloud, Workspace, Search/SEO), AWS UTF-16BE Health, Meta Orgs, Microsoft Azure RSS & DevOps, Xbox XML, Apple 78-service JSON, GitLab Status.io, Heroku, Stripe, Slack, and PlayStation Network — preserving step-by-step live incident update logs synced via Server-Sent Events (`/api/stream`).
- **Live X (Twitter), Social Pulse & News/Blog**: Automatically fetches live X (Twitter) outage signals, Hacker News, Mastodon, Cloudflare Blog, GitHub Changelog, AWS What’s New, and DEV Community engineering articles (with optional `X_BEARER_TOKEN` / Reddit OAuth support in `.env`).
- **Universal Live Company Search & Auto-Watch**: Deep search across names, keywords, domains, and sub-services plus SSRF-safe live discovery (`POST /api/discover` & `POST /api/probe`) for external companies and domains.

## Run Locally

```bash
npm install
npm run dev
```

## Production Build & Start

```bash
npm run build
npm start
```

## Static / GitHub Pages Build

```bash
npm run build:pages
```

## Tests

```bash
npm test
```
