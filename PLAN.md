# Finsong: plan

Written January 1, 2027. **Status: the first version of stations is built (milestone 1),** and waits for a week of use at home.

Endless radio stations from your own Jellyfin music, and later karaoke. The name is "fin", as in Jellyfin, and "song".

## Problem

Jellyfin plays what you choose: albums, songs and playlists. Its Instant Mix makes a list that ends. There is no "play something like this, and keep going".

## The idea

Type a theme or pick a song, and a station starts that never ends. Thumbs up, thumbs down and skips steer it. Later, the app suggests new artists for Lidarr, and has a karaoke mode.

## Scope

- **A static website,** hosted on GitHub Pages, that anyone can use with their own Jellyfin, or download and host.
- **No new server.** Jellyfin is the only one that is needed. Lidarr is optional.
- **Free AI models that run in the browser.** No paid service, and no key for one.
- **A progressive web app:** it can be installed on a phone. Android has to work. iPhones are welcome, but never hold up a milestone.
- **The whole UI is made with `cuttle-ui`.** What is missing is built here from its parts, and can move to Cuttle later.
- **Made for libraries of about 30,000 songs.**
- **At home only, for now.** It does not have to work outside the home network, so Jellyfin needs no HTTPS address for Chrome.
- **Not planned:** managing the library, video, other music servers, and downloading music.
- **No ads for now.** See [Later](#later).

## What was checked

On January 1, 2027, from documentation, source code and one live request. **Nothing was tried on a phone or with a real library.**

| Question                                          | Answer                                                                                                                                                                                          |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Can a website call Jellyfin and Lidarr?           | Yes, both allow other websites by default (CORS). In Jellyfin it is a setting                                                                                                                   |
| From an HTTPS page to `http://` at home?          | Chrome 142 and newer: [yes, after the user allows it](https://developer.chrome.com/blog/local-network-access). Safari: [no](https://bugs.webkit.org/show_bug.cgi?id=171934). Firefox: not known |
| Can one device add songs to the queue of another? | Jellyfin 12.4 has `PlayNext` and `PlayLast` for other sessions. The request has no place for the name of a singer                                                                               |
| Lyrics?                                           | Jellyfin has lyrics with times, and can search for missing ones                                                                                                                                 |
| A model that matches text with sound?             | CLAP, from LAION, Apache 2.0, [converted for the browser](https://huggingface.co/Xenova/larger_clap_music_and_speech). Small versions: 78 MB for sound, and 127 MB for text                     |
| Suggestions for artists?                          | ListenBrainz gives similar artists without a key, also to a website. It is their "labs" API, which can change                                                                                   |
| Removing vocals in the browser?                   | Demucs, [about 170 MB](https://github.com/timcsy/demucs-web). One developer reports [3 times real time](https://github.com/bakkot/demucs-js) with a graphics card, and much slower without      |
| May we use the weights of Demucs?                 | **Not clear.** The code has the MIT License, but one port says the weights are for [personal and research use only](https://github.com/bakkot/demucs-js/blob/main/LICENSE.md)                   |

**What this means for Android:** use the address with numbers, such as `http://192.168.1.50:8096`. Chrome then knows that it is at home, also for the sound. With a name such as `jellyfin.lan` it may not.

**What this means for iPhones:** the hosted site only works there when Jellyfin has an HTTPS address. Hosting the files at home without HTTPS does not help, since browsers then allow neither installing the app nor the graphics card (WebGPU).

### What there is already

- **[AudioMuse-AI](https://github.com/NeptuneHub/AudioMuse-AI)** analyzes a Jellyfin library, also with CLAP, and makes playlists from similar songs or a text. It needs a container of its own. Trying it is a cheap way to hear if this kind of matching is good. It has the AGPL, so none of its code can be used here.
- **[Karaoke For Jellyfin](https://github.com/johnpc/karaoke-for-jellyfin)** has phones that add songs, a screen for the TV and lyrics, under the MIT License. It needs a server too, and its README says nothing about removing vocals.

What is different here: no server, stations that learn while they play, and karaoke from ordinary songs.

## How it works

### The index

CLAP turns a sound or a text into 512 numbers, so that a song and words that describe it end up close together.

- **Made once, on a computer.** It goes through the library in the background, listens to a few short parts of each song, and saves one result per song. It can stop and continue, and later only does new songs.
- **Usable before it is finished.** It takes songs from all over the library first, and stations play from what is there. New results can join a station that is already playing.
- **What is wanted now goes first.** A song that someone starts from is done at once, when it is not in the index yet. A theme with a genre moves the songs with that genre in Jellyfin to the front.
- **It keeps up with the library.** When the app opens, and about once an hour while it is open, it asks Jellyfin what is new, changed or gone. New and changed songs are listened to, and songs that are gone leave the index.
- **It only listens while the app is open,** also in a minimized window or a tab in the background. With everything closed, only an app for desktop could do it (milestone 6).
- **The service worker does not listen to songs.** It makes the app install and open quickly. Chrome stops it after a short time, and it cannot decode music the usual way. What it may do is look for new songs now and then, so that the app can say "12 new songs to listen to" when it opens. Only Chrome and browsers like it can do that, for installed apps, and they decide when.
- **Small:** about 15 MB for 30,000 songs, with one byte for each number. Comparing a station with all of them is simple math, without a database for it.
- **Copied to phones,** which are too slow to make all of it. First as a file, later maybe directly between the devices. A few new songs at a time may be fine on a phone, which has to be tried.

### A station

1. **It starts from a song or a theme.** A song needs no model on the phone, only the index. A theme needs the text half of CLAP, which is downloaded once.
2. **What words name is looked up, and not guessed from the sound.** CLAP knows how music sounds, such as "calm piano". It does not know names, years or lyrics.
   - **An artist,** also misspelled: a few songs of the artist are listened to at once, when they are not in the index yet, and the station starts from how they sound.
   - **A genre:** songs with that genre in Jellyfin are preferred, and a rare word such as "punk" counts for more than "rock".
   - **Years:** songs from them are preferred. The year of a remaster is often wrong.
   - The app says what it understood, and the listener can choose the sound alone.
3. **Each song gets a score:** closer to the start and to what was liked is better, and closer to what was disliked is worse. Songs and artists that just played have to wait.
4. **The next one is drawn by chance from the best,** so that a station is not the same every day.
5. **A few songs are queued ahead.** A thumb changes them at once. When good matches run out, the station slowly widens, and then repeats.

| The listener     | What it does                                                          |
| ---------------- | --------------------------------------------------------------------- |
| Thumbs up        | Pulls this station closer to the song                                 |
| Thumbs down      | Skips, pushes this station away, and never plays the song in it again |
| Skip             | A mild no. Late in a song it counts less                              |
| Plays to the end | A very mild yes                                                       |

Each station learns by itself. Together, they are the taste that suggestions for artists start from.

### The player

Two `<audio>` elements that take turns, with the buttons on the lock screen.

- **It is never silent between songs.** In a silence, Android seems to put a page to sleep when the phone is locked: with one element that only loaded the next song after the last one, the music stopped there.
- **The next two songs are in memory** before they are needed, and the next one starts half a second before the end.
- **The first song of a station plays directly from Jellyfin,** so that it starts at once.
- **When Jellyfin cannot be reached,** it plays what is in memory, and then says so. "Play" tries the same song again.

Jellyfin is told what plays, so that its play counts stay right.

### What is stored, and backups

Everything is in IndexedDB: the login, the index, stations, thumbs and settings.

- **Where the browser can write files,** the app saves a backup to a chosen folder by itself.
- **Elsewhere, such as on iPhones, it reminds:** "It may be time for a backup", after about 50 new thumbs. A tap opens the share sheet.
- **A backup is one file with the stations, the thumbs and the index,** and never the login or keys. Opening it only adds what is missing, so devices can swap files in any order.
- **Sync, later:** thumbs are small enough for the display preferences of a Jellyfin user. They are saved as single events, so two devices can be merged.

### Safety

The page holds a Jellyfin login and maybe a Lidarr key, which gives full control of Lidarr. So:

- **No scripts from other sites,** also no analytics or ads. All code is part of the app.
- **Only these servers are asked:** Jellyfin, Lidarr, Hugging Face for the models, and ListenBrainz, which gets the ids of artists when suggestions are on.

### Suggestions for artists

ListenBrainz gives artists that are similar to the liked ones. Those in the library are left out. Each suggestion says why it is there, and nothing goes to Lidarr without a tap on "Add".

### Karaoke

- **The main device is a computer** with a graphics card, connected to the TV or speakers. It removes the vocals, shows the lyrics and plays.
- **Songs are prepared ahead.** The queue shows each one as waiting, preparing, ready or failed. A song that is not ready does not hold up the others.
- **Vocals can be turned down instead of off,** since both parts are kept.
- **Prepared songs stay on the device,** up to a limit that the user sets. The oldest go first.
- **Phones add songs** through Jellyfin, which passes them to the main device. Guests without a login could scan a QR code for a direct connection (WebRTC). That needs a free public service, only to bring the two together.

## Structure

One app in one repository. Stations and karaoke share the login, library, queue and player.

```text
src/
├── core/         # Jellyfin, queue, player, storage
├── stations/     # Index, scores, thumbs
├── suggestions/  # ListenBrainz and Lidarr
├── karaoke/      # Removing vocals, lyrics, songs from phones
└── app/          # Pages and navigation, with Cuttle
```

- **The features use `core`, and never each other.**
- **What differs between a browser and an app is behind a small interface in `core`:** playing sound, asking servers, and saving files. The website has one version of each, and an app can bring its own.
- **Karaoke is only loaded when it is opened,** and so is each model.
- **The queue is made for both from the start:** an entry says who added it (a station or a person, with a name) and if it is ready.
- **Proposed tools:** TypeScript, Vite, Lit, Transformers.js, and oxlint, oxfmt, Vitest and Playwright.

## Milestones

### 0. Trial

Throwaway code that answers what could stop the project. The limits are proposals.

| Question                                        | Continue when                                                                                                 |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Does music go on with a locked screen?          | 10 songs in a row on Android, as an installed app                                                             |
| Does the hosted page reach Jellyfin and Lidarr? | It logs in, plays a song and reads the artists of Lidarr, on a computer and on Android                        |
| Are the matches good?                           | With about 1,000 songs of all genres, 20 themes and 10 songs to start from: on average, 7 of the first 10 fit |
| How long does the index take?                   | At most 3 seconds for each song on a computer, which is about 25 hours for 30,000 songs                       |

**Results so far,** on January 1, 2027, with 1,000 songs of a real library:

| Round                             | Searches | Fit, out of 10                                   |
| --------------------------------- | -------- | ------------------------------------------------ |
| 1, only the sound of the words    | 7        | 3.7: genres 6.3, and names of artists 1.8        |
| 2, with artists, genres and years | 3        | 7.7: an artist 10, and a genre with a decade 6.5 |

- **People type names of artists first.** The sound of a name says nothing, so looking it up is needed and not an extra.
- **Comparing songs with songs looks best.** For the artist, all five songs of others fit too. That is one search, so it is a good sign and not proof.
- **A genre with a decade is just below the limit.** There were only 1,000 songs to choose from, and some years in the library are not those of the song.
- **The index takes 1.8 seconds for each song,** so about 15 hours for 30,000. Whole files were a bit faster than parts that Jellyfin converts. All 1,000 songs could be read.
- **Not tried yet:** themes about a mood or an instrument, and starting from a song.

**With a locked Android phone,** the first version of the test page stopped after one song. With songs loaded ahead it went on, and the lock screen shows the song and its buttons. Still to do: whole songs for a longer time.

Only Android decides here. iPhones are tried too, and what fails there is written down as a known limit. If the matches are poor, compare the other CLAP models, then add tags and lyrics with EmbeddingGemma, before giving up.

### 1. Stations

Login, index, stations from a song, an artist or a theme, the endless player, thumbs and skips. Also the index as a file, so that it is only made once. **Done when** it is used at home for a week instead of Jellyfin's own player.

**Built, and tested with a pretend Jellyfin** of 30,000 songs. How much genres, years, thumbs and skips count (`src/stations/station.ts`) is a first guess, to change after that week.

### 2. Phones

Installing, backups and the reminder, and opening a computer's backup on a phone. **Done when** a phone plays stations without a computer that is on.

### 3. New artists

Suggestions, and adding them to Lidarr.

### 4. Karaoke on one device

Removing vocals, the queue with its states, and lyrics. **Before it starts,** the license of the weights has to be clear.

### 5. Karaoke with phones

Adding songs from other devices, with the name of the singer.

### 6. Apps, with Tauri

The same pages as an app for desktop, Android and iOS. Tauri adds one folder, `src-tauri/`, and uses the build of the website.

- **What it adds:** the app stores, backups without asking, and probably iPhones without HTTPS at home, since the app and not the page can ask Jellyfin.
- **Sound needs its own version.** Android only keeps playing for sure from a [media service](https://developer.android.com/media/media3/session/background-playback). Chrome has one, and a page inside an app does not. There are plugins from others, such as [native-audio](https://docs.rs/crate/tauri-plugin-native-audio/1.0.5), which were not tried.
- **Stations move over with a backup file,** since an app does not see what the website stored.
- **iOS needs a Mac** and a paid Apple account.

It can come sooner: if Chrome does not pass the test with the locked screen, this is the way out.

## Open questions

1. **How does the main device learn who sings?** Either each singer has a Jellyfin user, or phones connect directly.

## Decisions

On January 1, 2027:

- **Android is required, and iPhones are optional.**
- **At home is enough for now.** Away from home comes later.
- **One app for stations and karaoke,** not two. They share most of the code.
- **CLAP from LAION,** and not the one from Microsoft, which would have to be converted for the browser first.
- **CLAP instead of a language model that picks songs.** It knows the sound, is small, and the choice of each song is then only math.
- **ListenBrainz instead of Last.fm.** It needs no key, and the API of Last.fm is [only for non-commercial use](https://www.last.fm/api/tos).
- **No container, even if it would be easier,** since "just a website" is what lets others use it.

- **The look is that of `draft/`:** Material 3 in dark, with the color of the current cover. It opens on the page with the search box and a button to continue the last station. What comes next is tucked away, and can be changed.
- **One package, and not a monorepo.** Tauri does not need one. It changes when a part is published by itself, such as removing vocals.

## Later

- **Away from home:** Jellyfin then needs an HTTPS address, which also makes iPhones possible.
- **Income, on the website:** plain links, such as "buy this album", or a donation button. Never the scripts of an ad network, because of the login on the page.
- **Income, in the apps:** a small price in the stores while the website stays free, or ads. Ads can be shown by the app outside of the page, but the plugins for it are from others, and ads bring questions about consent and privacy. Desktop has few choices.
- **Before any income,** check the licenses of the models, above all the weights of Demucs, and the terms of ListenBrainz, GitHub Pages and the stores.
- **A package for removing vocals,** if that part turns out well.
