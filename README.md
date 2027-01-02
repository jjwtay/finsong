# Finsong

Endless radio stations from your own [Jellyfin](https://jellyfin.org/) music. Type a theme or pick a song, and it keeps playing. Thumbs and skips steer what comes next.

It is a website without a server of its own: the AI models run in your browser, and your data stays on your devices.

**Status:** a first version, for use at home. See [PLAN.md](PLAN.md).

## Use it

Open <https://jjwtay.github.io/finsong/> in Chrome, on Android or a computer in the same network as your Jellyfin. Allow it to reach devices in your network when Chrome asks, and sign in with the address of your Jellyfin.

- **Type an artist, a genre, a decade or a mood,** or pick a song. Small mistakes in the name of an artist are fine.
- **It gets to know your music while the page is open,** at about 2 seconds for each song. Artists and genres work from the start, and moods get better with every song.
- **Everything stays in your browser.** Only your Jellyfin is asked, and Hugging Face for the AI models.

**On your own computer,** with Node.js 24 or newer, it is then at <http://localhost:5183/>:

```sh
npm ci
npm run dev
```

## The trial

```sh
npm run trial
```

It tests how good the matches are. Open <http://localhost:5180/> in Chrome and sign in. The page listens to 1,000 songs of your library, and then you try themes and songs, and say what fits. Everything stays in your browser, except what you save as a file.

## The phone test

<https://jjwtay.github.io/finsong/test/> plays 10 songs from your Jellyfin, to hear if the music goes on while the phone is locked. Open it in Chrome on Android, in the same network as your Jellyfin. Your login is only sent to your Jellyfin, and is not kept.
