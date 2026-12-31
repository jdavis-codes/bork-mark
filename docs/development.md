# Development

There is no build step: the app is plain HTML, CSS and JavaScript modules.

```sh
python3 -m http.server 8765   # then open http://localhost:8765/
```

`CLAUDE.md` at the top of the repository has the working notes: conventions, what to watch for on iOS, and which tests to run when.

## Where things are

| Where | What it holds |
|---|---|
| `index.html` | Markup and styles |
| `app.js` | Starts the app: loads the modules below, then what runs at launch |
| `js/text/` | The book text, whatever file it came from: the word index used to find heard words (`book.js`), cutting quotes and sentences (`quote.js`), tidying tables and wrapped lines (`cleanup.js`) |
| `js/sources/` | Readers that turn a file into the book text and its contents, pages and figures: EPUB, Markdown, plain text, PDF page scans, and the extras PDF. `index.js` describes the shape they all return |
| `js/audio/` | Reading M4B and MP3 files and cutting clips (`container.js`), and decoding and transcribing a clip (`listen.js`) |
| `js/ui/` | Shared interface pieces: DOM helpers, sheets and the swipe-down gesture, scrolling titles |
| `js/*.js` | One module per part of the app: `library`, `add-book`, `player`, `screens` (moving between library and player), `marks`, `trim`, `queue` and `quotes` (finding quotes), `speech`, `figures`, `extras`, `viewer`, `info`, `book-files`, `drive` and `shared` (books in a Google Drive folder), `settings-sheet`, `updates`, `intro`, `wall` (the library's Quotes view), `follow` (the text beside the player on a wide screen, a trial), and so on. The phone and the wide screen each have their own interface files where they differ: `js/phone/` (the speed and sleep sheets) and `js/desk/` (the wide player's `layout`, the left strip and its sliding `panels`, and the speed and sleep `menus`), around the same core (`setSpeed` in `player`, `sleepOptions` and `chooseSleep` in `sleep`, and `openSheet` in `ui/sheets`, through which a layout shows a sheet its own way). Each starts with a line saying what it holds, `jumps` (the jump list and its Back button), `history` (where one has been, as a snake) |
| `js/version.js` | The version and build number, written by `stamp.sh` |
| `js/speech-worker.js` | The speech model, in a worker |
| `js/store-worker.js` | Saving files to the browser's private storage |
| `sw.js` | Service worker, so the app opens without signal. Its list of app files needs updating when a module is added |
| `shared.html` | The page a shared book's link points at: it carries the link preview and passes on to the app |
| `worker/` | The Cloudflare Worker that passes feedback on to GitHub (see [The worker](#the-worker)); not part of the published site |
| `buttons.html`, `tests.html`, `stream.html` | Test pages: media buttons; alignment and which audio formats the browser plays; playing straight from a Drive folder |

## Bookmark sounds on iOS

On an iPhone the book went silent after a bookmark even though its clock advanced, readyState stayed at 4 and the lock screen showed the book. Skipping the bookmark tone prevented the problem. The earlier fixes restored lock-screen metadata after a tone (80ce3d0) and muted tones during setup (bae8725). Both still started a second media player on a bookmark.

In dev.199, iOS interrupted a Web Audio cue 14 ms after it started while locked and rejected resume with InvalidStateError. The book's clock also froze on locking, before a bookmark. A suspended context in desktop WebKit did not reproduce that restriction.

Switching the book player's source to the cue and back also failed testing. WebKit on Linux rejected a previously playable 216 MiB M4B on reload, even with a fresh URL. Keep the audiobook loaded.

In dev.200, pausing narration for the duration of the bark failed too. iOS accepted play(), but the bark only became audible on unlock and the book clock froze. A resolved play() promise is insufficient evidence that the tone has played.

In dev.201 the native tone played alongside the book again. On iPhone two barks finished after about 1.37 seconds each, but the narration fell silent with the clock still moving and the audio session set to auto.

Dev.202 sought back to the mark after each completed tone. This replayed the speech heard during the cue and sounded like a stutter. Keep the playback session request when the session type is auto and leave the audiobook clock alone.

On iOS the bookmark is saved immediately, and the queue waits for the tone to end before starting the new quote's audio work. A 2.2 second timeout mutes and resets a stuck tone so it cannot start on unlock. The development log records elapsed time and the tone's playback position.

`tests/bookmark-playback.js` exercises a simulated hidden page. On hardware, listen through several locked bookmarks with the headset button, checking for a cue each time, audible narration from the marked position, working controls and no delayed sound on unlock. A moving clock alone cannot establish audible playback.

## Desktop reader

The text beside the player scrolls through the whole book. `js/desk/reader.js` splits it at paragraph boundaries. It keeps the visible blocks and a block on either side, with empty blocks holding the space of the rest. Heights are estimated until measured. `js/desk/passage.js` draws each block, using the original book offsets for sentences, pages, pictures and bookmarks. `js/follow.js` tracks the audio and highlights the current sentence. Scrolling by hand leaves playback alone until Back or a seek resumes following. The quote margin in `js/desk/layout.js` shares the text's scroll container.

Run `tests/run.sh reader` to check long books in Chromium and WebKit.

## The worker

The app has no server, with one exception: `worker/`, a small Cloudflare Worker. It exists to hold a secret that the app cannot, because everything in the app is public. So far it does one thing: **feedback**. Settings, Feedback sends a message to the worker, and the worker writes it as an issue on GitHub, so nobody needs a GitHub account to send one. Until the worker's address is set in the app, Settings only links to GitHub's own new-issue page.

Setting it up, once:

1. Make a GitHub token for the issues to be written with: Settings, Developer settings, Fine-grained tokens. Give it access to this repository only, with **Issues: Read and write** and nothing else. Issues are written in the name of whoever owns the token, so a separate account for the bot keeps them out of yours.
2. With a free Cloudflare account, from `worker/`:
   ```sh
   npx wrangler login
   npx wrangler secret put GITHUB_TOKEN   # paste the token
   npx wrangler deploy                    # prints the worker's address
   ```
3. Put that address (no trailing slash) in `WORKER` in `js/helper.js`.

`worker/wrangler.toml` names the repository the issues go to and the sites allowed to send them (`ORIGINS`), and limits each address to five messages a minute. `LABELS` there names the repository's labels a message may be given; the app lists them, drawn as GitHub draws them, under the Label button. The token is never in the repository. The deploy workflow does not publish `worker/`; a change to it goes out with `npx wrangler deploy`.

Without a terminal, Cloudflare can build it from the repository instead: Workers & Pages, Create, import the repository, with the root directory `worker` and the deploy command `npx wrangler deploy`; then add `GITHUB_TOKEN` as a secret under the worker's Settings, Runtime variables and secrets (not under Build, and as a Secret, not a variable: a variable's value is printed in build logs), and deploy. That is how the running worker is set up, so a push to the production branch chosen there (Settings, Build) publishes it.

Every other branch is built as a preview, a second copy of the worker with an address named after the branch. The one for `develop` is `https://develop-bork-mark.jdavis-codes.workers.dev`, and the development copy of the app sends its feedback there. A preview takes nothing from the worker's own settings: its variables and rate limit are the `previews` part of `wrangler.toml`, and its `GITHUB_TOKEN` is a second secret, under Previews Base. The preview command (Settings, Build, Previews Base) is `npx wrangler preview --cwd worker`, because preview builds start at the top of the repository whatever their root directory says.

### Keeping a Google sign-in

A sign-in to Google made in the browser alone lasts an hour, after which a shared book's reader has to tap to sign in again. The worker can keep it going. For that it needs the secret of the Google client the app signs in with (set the same public ID as the GitHub Actions variable `BORK_GOOGLE_CLIENT_ID` and the Worker secret `GOOGLE_CLIENT_ID` in production and preview):

1. In the Google Cloud console, under APIs & Services, Credentials, open that OAuth client (it must be of the type Web application) and copy its client secret, or add a new one.
2. In Cloudflare, add it to the worker as a secret named `GOOGLE_CLIENT_SECRET`: under Settings, Runtime variables and secrets, for Production, and again on each preview that should keep sign-ins (and under Previews Base, for previews made later).

Until the secret is there the worker answers `{ "keeps": false }` at `/google` and the app signs in as before, an hour at a time. With it, Google's window gives the app a code, which the worker exchanges for a sign-in and for what renews one (a refresh token). The worker stores nothing: it seals the refresh token with a key made from the client's secret and hands it to the app, which keeps it on the device and shows it to the worker whenever it needs another hour. Signing out has Google forget it. Changing the client's secret ends every kept sign-in.

While the Google project's consent screen is in Testing, Google ends a kept sign-in after seven days whatever the app does.

## Tests

```sh
tests/run.sh quick
```

`quick` checks the everyday paths in headless Chromium and WebKit in about a minute and a half. `tests/run.sh` with `lint`, `full`, `shared`, `speech` or `compare <git ref>` runs less or more; `CLAUDE.md` says which to run when.

The test media is built into `tests/fixtures/` on the first run, which needs ffmpeg and python3. The suites need Node with Playwright, and eslint for `lint`.

## Branches and deploying

Publishing is done by a GitHub Actions workflow, `.github/workflows/deploy.yml`. Pages must be set to deploy from Actions: Settings, Pages, Source: **GitHub Actions**.

| Branch | Goes to | Also |
|---|---|---|
| `main` | https://bork.fyi/ | a git tag and a GitHub release |
| `develop` | https://bork.fyi/dev/ | |

- Pages serves one site per repository, so every run publishes both copies together: the latest release at the top and the head of `develop` under `dev/`. A push to `develop` republishes the latest release unchanged.
- Changes reach `main` through a pull request, which runs `tests/run.sh full` on GitHub.
- The development copy keeps its own books and settings, separate from the released app, and installs as “BorkMark (dev)”.

## Versions

The `VERSION` file holds the first two numbers, such as `0.3`. Every push to `main` gets the next free third number (`v0.3.0`, `v0.3.1`, …) as its tag and release. To start a new series, change `VERSION`.

Development builds are named after the release they lead to, with a count of changes since the last release: after `v0.1.3`, the eighth change on `develop` is `0.1.4-dev.8`. **Settings → App** shows which version is running and the commit it was built from, linked to GitHub.

The workflow runs `./stamp.sh`, which writes the version, a build number and the commit into `js/version.js` and `version.json`. An installed copy compares build numbers to notice a newer version.

## Google keys

[Sharing](sharing.md) is hidden until the copy has its own Google keys, from one Google Cloud project with the Drive API enabled:

- an **API key**, restricted to the Drive API and to the site's address;
- an **OAuth client ID** for a web application, with the site's address as an authorized JavaScript origin.

The API key is in `js/drive.js`. The Pages workflow inserts the client ID from `BORK_GOOGLE_CLIENT_ID` at deploy time. Neither is a secret: they are sent to every browser that opens the app, and the restrictions are what protect them. The copy run from the source files uses stand-ins, and its tests answer Google's addresses themselves.

## Pictures

- The link previews and the README's banner are drawn by `icons/make-og-book.js`.
- The app's icons are drawn from Borky's drawing by `icons/make-icons.js`.
- README screenshots live in `docs/img/`; `CLAUDE.md` says how they are taken.
