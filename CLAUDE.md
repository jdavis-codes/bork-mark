# Bork Mark

An audiobook player that turns bookmarks into quotes. It runs entirely in the browser and is used mostly as a Home Screen app on an iPhone. The README describes the features, the file layout and deploying.

## Working on it

- No build step: plain HTML, CSS and ES modules. `app.js` starts the app, and each part lives in a module under `js/` (see the README's table). Each module opens with a line saying what it holds.
- The book text model (`js/text/`) doesn't care which file the text came from. File readers live in `js/sources/` and all return the shape described in `js/sources/index.js`. Text search is `js/text/search.js` (matching) and `js/search.js` (the sheet). Planned: a PDF as the book text (a new reader there).
- Search is a way back into the audio, not a reader: a result opens only to its own paragraph. Keep it that way.
- When adding a module, add it to the `SHELL` list in `sw.js`, or the app won't open offline.
- Only the module that owns a variable assigns to it. Others call a small function exported by the owner (for example `endTrim`, `setChapStatus`). eslint's `no-import-assign` enforces this.
- `stamp.sh` writes the version into `js/version.js` at deploy time. Leave its stamped `export const` lines (VERSION, CHANNEL, BUILD, COMMIT) as they are.
- The on-screen keyboard: `fitSheet` in `js/ui/sheets.js` fits an open sheet to the visible area while the keyboard is up. Sheets with text fields rely on it.
- Rendering: the player redraws on every `timeupdate`. Write to the DOM only when a value changes (`setText`, `setAttr`, `setFill` in `js/ui/dom.js`), and animate with `transform` and `opacity`.
- Memory: iOS ends the app without warning when it uses too much memory, and the speech model is most of it (about 340 MB at rest, 600–770 MB while loading and transcribing, measured in Chromium). A small sentence model (MiniLM, in `js/meaning.js`) shares Whisper's worker for related-bookmark search; it loads only when bookmarks are searched and adds about 140 MB from then on. The speech worker is ended whenever the app is hidden with nothing to do (`letGo` in `js/speech.js`), because iOS ends the background apps that hold the most memory first; the model is read again from the device shortly after the app is back on screen. Every iPhone crash seen so far was a transcription started within 10 s of the model loading (none that started 26 s or more after), so for a while the first transcription after a load waited 30 s. That wait was removed on 2026-11-29, once the cause looked found: the library's default build of the model runtime (`.asyncify`, 27 MB) took 8–23 GB within a minute of loading in Safari 18.3 on a Mac, even idle, and kept growing after the worker was ended (Safari ends a page at 8 GB; see WebKit bug 304810), while the plain build took 0.6 GB. `js/speech-worker.js` now always loads the plain build, and each load logs the build used (`speech model: …`). If crashes soon after a load come back on an iPhone, the wait is the first thing to restore (see the note above `transcribe` in `js/speech.js`). To see what Safari on a Mac did to a page: `log show --predicate 'process == "com.apple.WebKit.WebContent" AND eventMessage CONTAINS "memory footprint"'`. A longer clip costs more (about 150 MB more at 195 s than at 15 s), and cutting it into pieces or changing the runtime's memory options did not lower that. So with the book's text, a long capture is placed from its ends (`placeFromEnds` in `js/queue.js`): 30 s pieces at the start and around the bookmark, and the quote is the text between. Without text the whole capture is still heard. Heavy steps call `crumb(stage)` so the next launch can say what happened and avoid repeating it. Keep heavy steps from overlapping.
- The Figures sheet is run by `js/extras.js` (the Book | Extras switch, the grid, where it opens); `js/figures.js` fills the book's own list and grid. Chapter names from the audio, the EPUB and the extras are compared with `sameChapter` in `js/sources/extras.js`.
- Bookmarks leave and arrive as Markdown in `js/exchange.js`. Each bookmark's data rides in an HTML comment (`<!-- bork {…} -->`) under its quote; places in the text are not exported, they are found again on the importing device. `sameBook` decides whether a file is for the open book.
- A shared folder's layout: files made by the app go at the top or in Notes, Figures or “Bork Mark data” (`dirFor` and `placeFor` in `js/shared.js`); `drive.folder` lists one level down and everything is found by name, so where a file sits never matters to reading it. `tidy` moves an older flat folder's files (sharer's copy only). The link sent is to `shared.html`, which exists for its link preview and redirects to the app; the preview pictures are drawn by `icons/make-og.js`, and `stamp.sh` points the dev copy's previews at its own pictures. Add a book has no link field: a link is opened, or copied and taken from the clipboard by its button (`#addPaste`).
- Shared books: a Google Drive folder holds a book's files and each reader's bookmarks as two files: `<reader>.bork.json` for the app and `<reader>.bork.md` for reading in Drive, with nothing in it for the app (Drive shows front matter and HTML comments as clutter). A `.bork.md` with no `.bork.json` beside it is read as an export in the format of `js/exchange.js`. The Sharing sheet (`#shareDlg`, the people button beside ⓘ) explains it and holds the buttons. `js/drive.js` makes the Drive calls and holds the two keys (empty means the feature is hidden; the local copy has stand-ins for the tests); `js/shared.js` is everything about a shared book. The book is still copied onto the device (`download` in `js/storage.js` writes the audio as it arrives, never holding it in memory), and the book's `drive` field says which folder it came from. Other readers' bookmarks live in `cur.shared`, never in `book.marks`; `markCard` draws them with `theirCard`. Google's sign-in window opens only straight from a tap, so `signIn` is the first thing a tap's handler awaits. One's own bookmarks are sent after every change while the sign-in lasts (`onSave` in `js/state.js` tells `sync` in `js/shared.js`); once it has lapsed, `#marksSync` in the Bookmarks heading is the tap that signs in again. A folder made by the app has `bork.json`, which also carries what the sharer's copy worked out by listening (chapter names, how far naming got, the audio-to-text anchors): `infoOf` writes it, `applyInfo` takes it in when the book is added and whenever the file has changed, and only the sharer's copy (`drive.owner`) writes it. Not yet tried against real Google or on an iPhone: sign-in from the Home Screen app, a large download by key, and a reader publishing into a folder someone else made.
- Borky, the logo, is animated in CSS only: his drawing in parts is `js/borky.js`, the animations are `borky.css`, and `js/logo.js` picks the state for the header's logo and for the player's cover when a book has none (sketch-in on load, idle, playing, asleep after the sleep timer, two barks at a tap) and shows the welcome screen ahead of the intro guide. Library thumbnails and the mini player keep the still placeholder (`--nocover`). `borky.html` shows every animation, with a filmstrip (`?idea=sketch&t=500,1500`) for checking single frames. The keyframes between GEN, FB and PG markers in `borky.css` are printed by `icons/borky-keyframes.py`; change the numbers there, not in the CSS. Safari cannot animate path points, so folds have a second route (`@supports not (d: …)`): check both.
- Background work shows the notice in `js/ui/busy.js`: wrap a promise in `busyWhile(label, promise)`.
- Logging: `log()` always records, while `detail()` records only in the dev and local copies. Users copy the log from Settings → Diagnostics.

## Branches and deploying

- `develop` publishes to `/bork-mark/dev/` and `main` to the released site. Both are published by `.github/workflows/deploy.yml`.
- The dev copy keeps its own books and settings (names prefixed `dev.`), so books added in one copy don't appear in the other.
- Push to `develop` when asked to deploy for testing. Changes reach `main` through a pull request. Each pull request to `main` runs `tests/run.sh full` on GitHub (`.github/workflows/test.yml`); the `speech` level is still run by hand.
- Several people push to `develop` at once. Before starting work, pull it in (`git fetch origin develop && git merge origin/develop`), and again just before pushing. No need to re-run the tests after merging.

## Tests

`tests/run.sh <level>` builds the test media once (ffmpeg, python3), serves the app and runs headless Chromium and WebKit suites. Each check prints `ok` or `FAIL`.

| Level | What | Time |
|---|---|---|
| `lint` | eslint over `app.js` and `js/`: undefined names, writes to imports, unused code | ~5 s |
| `quick` | lint + `smoke` (add a book, play, library, bookmarks and their search, trim, every sheet) and `gestures` (swipes) in Chromium, then `smoke` and `keyboard` in WebKit | ~1.5 min |
| `full` | quick + `features` (EPUB, search, figures, info sheet, settings, citations, reopening, removing) in both browsers + `crash` (crash guard) | ~2 min |
| `webkit` | only the WebKit suites | ~2 min |
| `shared` | shared books, in both browsers, with Google Drive and sign-in answered by the test: a book from a link, others' bookmarks, notes, publishing, sharing a book. Part of `full` | ~1 min |
| `speech` | the real speech model, in both browsers: quote found, model let go in the background, bookmark and play from search, chapters named by themselves, resuming, related bookmarks, a long capture from its ends. Needs the network | ~6 min |
| `compare <ref>` | `features` on another version and on this one, and the differences | ~1 min |

WebKit (Safari's engine) runs as an iPhone. `run.sh` downloads it into `tests/.browsers` the first time, along with the system libraries it needs (apt, as root), which takes a minute or two. Its tests use a real profile folder, because WebKit has no on-device file storage in a throwaway one. No test browser shows an iPhone keyboard, so `keyboard.js` simulates the way iOS reports one (a shorter visible area, scrolled down).

When to run what:
- Nothing for changes outside the app itself (test pages such as `tests.html`, the README, docs, scripts): just deploy.
- Always for the app: `lint`. It's fast and catches most mistakes after moving code.
- Any change to the interface: test it in WebKit too, not only Chromium (`quick` does both). iOS Safari is where the app is used, and the two differ.
- A new sheet or text field: add it to `keyboard.js`. On iOS the keyboard covers the bottom of the page and slides it up, rather than shrinking it.
- Small, local changes (copy, styles, one function): `lint`, plus `quick` if the change touches something on screen.
- Big changes only (moving or splitting modules, the player, sheets, gestures, storage, launch): `full`, and `compare <last commit>` for refactors that should change no behaviour.
- `speech` only when touching transcription, matching, quotes, chapter naming, the speech worker or the queue.
- None of these is an iPhone. For anything about playback, the lock screen, memory or touch feel, also ask for a check on the dev copy.

## Screenshots

- Playwright's `devices['iPhone 13']` page is 390 × 664: Safari with its bars. The Home Screen app, which is how the app is used, is 390 × 844. Screenshots come out at the page's size times the scale factor (780 × 1328, or 780 × 1688), not at one fixed size.
- Never resize a screenshot to a width and height written into the script. That is what stretched every contact sheet and the README pictures: 390 × 664 shots were forced into 390 × 844. Scale by one factor for both sides (`im.resize((round(w * k), round(h * k)))`, or `Image.thumbnail`), and lay a contact sheet out from each picture's own size.
- README pictures (`docs/img/`): viewport 390 × 844 at `deviceScaleFactor: 2`, saved at 0.75 of that (585 × 1266). Keep them to the few that explain the app; the README shows four in one row, each with a caption. Use public-domain sample material, not a user's own files.
