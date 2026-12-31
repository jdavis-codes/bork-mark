<img src="docs/img/banner.png" alt="Borky, BorkMark’s dog, barking at an open book whose page reads: BorkMark, a browser-based audiobook player that transcribes bookmarks into quotes, on the go" width="100%">

# BorkMark

**An audiobook player that turns bookmarks into quotes.**

Press a button while you listen and BorkMark saves the place. It then finds the words you just heard in the book's text, so each bookmark becomes a quote you can trim, cite and share. Playback and transcription run in your browser. Books stay on your device unless you choose to share them through Google Drive.

**[Open BorkMark](https://bork.fyi)** · built for Safari on iPhone, installed to the Home Screen

<table>
  <tr>
    <td width="25%"><img src="docs/img/player.png" alt="The player: cover, chapter, progress and one large Bookmark button"></td>
    <td width="25%"><img src="docs/img/bookmarks.png" alt="Bookmarks grouped by chapter, each showing the passage from the book"></td>
    <td width="25%"><img src="docs/img/trim.png" alt="Trimming a quote by dragging handles over the text"></td>
    <td width="25%"><img src="docs/img/extras.png" alt="Extras: the figures that came with the audiobook, listed by chapter"></td>
  </tr>
  <tr>
    <td><b>Listen.</b> One big button, or the one on your headphones.</td>
    <td><b>Get the words back.</b> Each bookmark becomes the passage, in the book’s own wording.</td>
    <td><b>Keep what matters.</b> Drag to the sentences you want, then copy or share with a citation.</td>
    <td><b>See what you’re hearing.</b> The figures that came with the audiobook, by chapter.</td>
  </tr>
</table>

## Features

**Bookmark without looking**

- The next and previous track buttons on headphones, watches and the lock screen can each bookmark, skip or change chapter.
- It works with the phone locked.

**Quotes in the book's own words**

- A small speech model (Whisper, running on the phone) listens to the seconds around a bookmark, and the app finds those words in the book's text. Without the text you get what the model heard.
- Trim a quote by tapping a sentence or dragging its ends, add a note of your own, then copy or share it.
- Every quote comes with a citation, in a simple style, MLA, APA or Chicago, with page numbers when the EPUB or a PDF of the print edition has them. See [Citations](docs/citations.md).
- Bookmarks export as a Markdown file that reads well on its own and can be imported on another device.

**Find your way around the book**

- Search the text and play from any result, or search your bookmarks, including by meaning: “boat” finds a quote about a canoe.
- Pictures and tables from the book, and the PDF of extras that comes with many audiobooks, are listed by chapter.
- Chapters, speed, a sleep timer, skip buttons, a mini player and confirmation sounds.

**Read along with others** (beta)

- Share a book through a Google Drive folder. Anyone with the link gets the book and sees each reader's bookmarks and notes beside their own. See [Sharing](docs/sharing.md).

## Getting started

1. Open **[bork.fyi](https://bork.fyi)** in Safari on your iPhone. Tap **•••**, then **Share**, then **Add to Home Screen** (it may be under View More).
2. Tap **Add a book** and pick the audio file (M4B, M4A or MP3). Add the EPUB too if you have it, a PDF of the print edition for printed page numbers, and the extras PDF if the audiobook came with one.
3. Press play. To bookmark, double- or triple-press your headphone button, press next track on a watch, or tap **Bookmark**.
4. Open **Bookmarks** to read, trim, copy or share your quotes.

> [!IMPORTANT]
> Add it to the Home Screen. Safari clears a website's saved files after about a week without a visit, and only a Home Screen app is exempt. Without it, your books and bookmarks can disappear.

Files must be free of copy protection, such as the downloads from Libro.fm. A short guide covers the same steps the first time you open the app, and Settings can show it again.

## Your data

- Books, bookmarks and settings are stored in the browser on your device. There is no account and no server.
- The speech model runs on the device too. It is about 40 MB and is downloaded once, the first time you add a book.
- Nothing is uploaded unless you choose to share a book, which puts it in a folder in your own Google Drive.
- Removing the app from the Home Screen removes its books and bookmarks. Export your bookmarks first if you want to keep them.

## Compatibility

| | |
|---|---|
| **iPhone and iPad** | Safari, installed to the Home Screen. This is what the app is built and tested for. |
| **Desktop** | Chrome and Safari. |
| **Finding quotes** | Happens while the app is on screen. Finding them with the phone locked is an experimental setting. |

## Documentation

- **[Sharing](docs/sharing.md)**: how shared books work, what goes into the Drive folder, and the current limits.
- **[Citations](docs/citations.md)**: the four styles, with examples.
- **[Development](docs/development.md)**: running it locally, the file layout, tests, versions and deploying.

## Feedback

**Settings → Send feedback** in the app opens a new [issue](https://github.com/jdavis-codes/bork-mark/issues) with the app's version and your browser filled in. Issues are public, so leave out anything private.

## Development

There is no build step: the app is plain HTML, CSS and JavaScript modules.

```sh
python3 -m http.server 8765   # then open http://localhost:8765/
```

Everything else is in [docs/development.md](docs/development.md).
