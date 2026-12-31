# Breeldget

A free, local-first video editor for Instagram Reels and other short vertical videos.

The goal: add your raw footage, describe the video you want, get an AI-made first cut on a real timeline, refine it, and export. Everything happens in one app on your own computer, using free and open-source tools.

**Status: early development.** You can create, rename, archive and delete projects, choose their platform, canvas and frame rate, and open them in the editor. You can import video, images, audio and reference videos, then arrange, trim, split and play your footage on a timeline. You can add music with fades, and captions, either typed or made from the speech in your footage. You can have an AI make the first cut from a short description, and export the result as an MP4 ready to post.

## Run it

You need [Node.js](https://nodejs.org) 22.12 or newer, and [FFmpeg](https://ffmpeg.org/download.html), which is free. Install FFmpeg with one of these, then open a new terminal:

```sh
winget install Gyan.FFmpeg   # Windows
brew install ffmpeg          # macOS
sudo apt install ffmpeg      # Debian or Ubuntu
```

```sh
npm install
npm run build
npm start
```

Then open <http://127.0.0.1:3000>.

### Captions and AI edits

These are optional. They use free models that run on your own computer. For AI edits, first install [Ollama](https://ollama.com/download), which is free and open source, and open it once:

```sh
winget install Ollama.Ollama   # Windows
```

Then download the models: two from [Whisper](https://github.com/ggml-org/whisper.cpp) for speech, about 640 MB, and [Qwen 3.5 4B](https://ollama.com/library/qwen3.5) for AI edits, 3.4 GB:

```sh
npm run models
```

Speech needs a copy of FFmpeg that includes Whisper. The Windows one above does. Others may not, and the Settings page tells you whether yours does. AI edits need about 6 GB of free memory while they run.

## Develop

| Command               | What it does                                            |
| --------------------- | ------------------------------------------------------- |
| `npm run dev`         | Start with live reload                                  |
| `npm run lint`        | Check code style and common mistakes                    |
| `npm run typecheck`   | Check types                                             |
| `npm test`            | Run unit and component tests                            |
| `npm run test:e2e`    | Run browser tests. Needs Chrome and an up-to-date build |
| `npm run db:generate` | Create a migration after changing the database tables   |
| `npm run check`       | Run every check, in order                               |
| `npm run models`      | Download the speech and AI models                       |
| `npm run format`      | Format the code                                         |

### How the code is organised

- `src/features`: data formats and rules, with no interface or database code
- `src/server`: the services and database access behind `src/app/api`
- `src/server/jobs`: the queue that converts media in the background
- `src/lib`: FFmpeg commands, speech recognition, the AI model, rendering, database connection, managed files, settings and time conversion
- `src/stores`: the open editor's state, including undo history
- `src/components`: the dashboard and editor
- `drizzle`: database migrations, applied automatically at start

Time is stored as whole milliseconds, and ranges include their start but not their end.

## Settings

Every setting is optional. Copy `.env.example` to `.env.local` to change where data and speech models are kept, the import limits, or the AI model.

## Importing media

- Breeldget copies each file into the project and never changes the original. It checks what a file really is, whatever its name says.
- It also makes a smaller copy for smooth playback. Exports use the original.
- HEIC and AVIF photos aren't supported yet. Save them as JPEG first.

## Editing

Add footage to the timeline with its + button, or drag it there. Clips always sit end to end: trimming or deleting one closes the gap, and dragging one changes the order. Every change can be undone, and edits save on their own. Shortcuts are listed on the Help page.

Captions can go anywhere on the edit, and each one moves with the clip it starts on. To caption speech, open the Captions panel and choose “Make captions from speech”. Check the result, because speech recognition makes mistakes, especially with noise, names or music. Lines that two models disagree about are left out unless you ask for them. Captions can appear up to about half a second early or late.

Music stays where you put it and stops when the video ends, fading out by then if you gave it a fade.

## AI edits

Press Generate edit, describe the video, and choose a rough length, the footage and any music. Breeldget listens to the footage, looks at a picture from each part where nobody speaks, and the AI chooses which moments to use and in what order. Ordinary code then makes the cuts in the pauses between words, so the AI can't make up footage, words or times.

The result is saved as a new edit, and your own is never changed. Switch between them with the menu beside the project's name. Select a clip to see why it was chosen, and read “Worth checking” before you post. It works best when people talk in the footage.

An edit from a minute or two of footage takes about one to two minutes on a laptop without a graphics card. Longer footage takes longer. To use another Ollama model, set `AI_MODEL`. Models that run on somebody else's computers are refused.

## Exporting

Press Export to make an MP4 (H.264 video, AAC sound) at the project's canvas size and frame rate. You can keep editing while it runs, but it uses the edit as it was when you started. Finished videos are kept in the project, where you can play, download or delete them. A new export never replaces an old one.

Use Chrome, Edge or Firefox if your edit has captions. The browser draws them, so they look the same as in the preview.

## Privacy

- Breeldget only accepts connections from your own computer, and refuses requests made by other websites.
- Speech recognition and AI edits run on your computer. Breeldget runs its own copy of Ollama with cloud features switched off.
- The only download is `npm run models`, which fetches the models from Hugging Face and Ollama, and sends nothing about your footage. The separate Ollama app checks for its own updates. Breeldget doesn't need it to stay open.
- The app makes no requests to outside services. Everything it stores stays in the `data` folder.
- Deleting a project permanently removes its folder, including any media and exports inside it. Archiving removes nothing.
- Next.js, the framework Breeldget is built with, collects anonymous usage data from its command-line tool. Turn that off with `npx next telemetry disable`.
