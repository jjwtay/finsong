# Finsong

Endless radio stations from your own [Jellyfin](https://jellyfin.org/) music. Type a theme or pick a song, and it keeps playing. Thumbs and skips steer what comes next.

It is a website without a server of its own: the AI models run in your browser, and your data stays on your devices.

**Status:** a trial, to hear if the matches are good. See [PLAN.md](PLAN.md).

## The trial

With Node.js 24 or newer, on a computer in the same network as your Jellyfin:

```sh
npm ci
npm run trial
```

Open <http://localhost:5180/> in Chrome and sign in. The page listens to 1,000 songs of your library, and then you try themes and songs, and say what fits. Everything stays in your browser, except what you save as a file.

## The phone test

<https://jjwtay.github.io/finsong/test/> plays 10 songs from your Jellyfin, to hear if the music goes on while the phone is locked. Open it in Chrome on Android, in the same network as your Jellyfin. Your login is only sent to your Jellyfin, and is not kept.
