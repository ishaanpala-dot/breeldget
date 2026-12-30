# Breeldget

A free, local-first video editor for Instagram Reels and other short vertical videos.

The goal: add your raw footage, describe the video you want, get an AI-made first cut on a real timeline, refine it, and export. Everything happens in one app on your own computer, using free and open-source tools.

**Status: early development.** Importing, editing, AI and export are not built yet.

## Run it

You need [Node.js](https://nodejs.org) 22.12 or newer.

```sh
npm install
npm run build
npm start
```

Then open <http://127.0.0.1:3000>.

## Develop

| Command             | What it does                         |
| ------------------- | ------------------------------------ |
| `npm run dev`       | Start with live reload               |
| `npm run lint`      | Check code style and common mistakes |
| `npm run typecheck` | Check types                          |
| `npm test`          | Run unit and component tests         |
| `npm run format`    | Format the code                      |

## Settings

Every setting is optional. Copy `.env.example` to `.env.local` to change where data is kept or the import limits.

## Privacy

- Breeldget only accepts connections from your own computer, and refuses requests made by other websites.
- The app makes no requests to outside services. Your footage stays in the `data` folder.
- Next.js, the framework Breeldget is built with, collects anonymous usage data from its command-line tool. Turn that off with `npx next telemetry disable`.
