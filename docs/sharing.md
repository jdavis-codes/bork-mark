# Sharing

A shared book is a Google Drive folder that anyone with the link can open. It holds the book's files and each reader's bookmarks, so a group can listen to the same book and read each other's quotes and notes.

Sharing is in beta. See [Current limits](#current-limits) before relying on it.

## At a glance

- **Reading needs no Google account.** Anyone with the link can add the book and see the bookmarks in it.
- **Sharing a book and sending bookmarks need a Google sign-in**, which for now is open only to beta testers. The Sharing sheet in the app says whom to email.
- **The book is still copied onto each device**, so it plays offline like any other.
- **Share only books you may share.** Anyone with the link can download the files.

## Sharing a book of yours

The people button beside ⓘ in the player opens the **Sharing** sheet. **Share this book…**, then **Upload to Google Drive**, then confirming the sharing disclosure uploads the book's files and your bookmarks to a folder of its own, named for the book, inside a “BorkMark” folder in your Drive. That outer folder stays private; only the book's own folder is opened by its link.

You can also make the folder by hand: put in the audio, and the EPUB and PDFs if you have them, and share it with “Anyone with the link”.

## What the folder holds

A folder made by the app is laid out to be read in Drive:

```
Book Title/
  book.m4b, book-text.txt, pages.pdf, extras-….pdf, cover.jpg
  Notes/              each reader's bookmarks, to read (<name>.bork.md)
  Figures/            the book's pictures
  BorkMark data/     files only the app reads (bork.json, <name>.bork.json, …)
```

- A folder from an earlier version, with everything at the top, is put in this order by the sharer's copy the next time it syncs.
- A folder made by hand can be laid out any way.

## Getting a shared book

Open the link. A sheet shows the book's cover, title and what the folder holds, with one button to download it. Someone new sees the intro guide first, which for them ends on what a book is made of (audio, text, page scan, extras).

On an iPhone a link opens in Safari, never in the Home Screen app, and the two keep their own books. To add the book to the Home Screen app, copy the link and tap **Add shared book from clipboard** at the foot of **Add a book**.

## Reading along

The other readers' bookmarks and notes show in the Bookmarks sheet, under their names and Google pictures. They are fetched when the book opens and when the app comes back on screen, and kept for when there is no connection. The order menu in Bookmarks can show or hide each reader.

## Sending your bookmarks

Your bookmarks go into the folder as two files of your own. Nobody writes to anyone else's files.

| File | For |
|---|---|
| `<name>.bork.md` | Reading. It opens cleanly in Google Drive. |
| `<name>.bork.json` | The app. It also holds your Google name, email address and picture, which anyone with the link can see. |

Before uploading, review the disclosure for this book and tick the box to opt in. Choosing **Not now** keeps your notes local. Existing shared books also need agreement before they resume uploads. This device remembers the choice for the book and Google account. In Sharing, **Pause sync on this device** stops new uploads here. It leaves existing files in Drive. **Review and enable sync** asks again.

With your permission, changes sync while signed in. Sign-in can renew automatically. Tap **Not synced** to reconnect if needed.

### Edit access

A reader's bookmarks go into the book's **Notes** folder, which accepts them only once the sharer has set it, in Google Drive, to “Anyone with the link: Editor”.

- **The sharer's** Sharing sheet says how to do this, links to the folder, and keeps reminding until it is done.
- **A reader** who is refused is told in the Sharing sheet, with the folder's Google Drive link to ask for permission there, and **Check edit access** to try again. Until then their bookmarks stay on their own device.

## Chapter names

A book shared from the app carries its chapter names, so nobody else's copy has to listen to each chapter to name it again. When the sharer renames a chapter, the others get the new name the next time the book opens. A chapter you named yourself is left alone.

## Leaving, and stopping

- **Leave this shared book** (a reader): the book and your own bookmarks stay on your device, the others' bookmarks go from it, and your two files are moved to your Drive's bin so the others stop seeing them.
- **Stop sharing** (whoever shared the book): the book's folder is moved to their Drive's bin, where it is kept for 30 days, so the link stops working.
- **If a folder disappears**, the Sharing sheet says so and nothing is thrown away.
- **Opening the link of a book you already have** connects it again without downloading it a second time.

## The link and its preview

The link to send is the app's address, then `shared.html#drive=` and the folder's ID. That page carries the preview shown in Messages and similar apps (“Listen and take notes together on BorkMark”) and passes whoever opens it on to the app.

The preview is the same for every book. It cannot name the book or the person, because the part of a link after the `#` is never seen by whoever draws previews, and the site has no server to answer each link differently.

## Where everyone is

The Sharing sheet has a small map of the book under its card: a line with a numbered mark for each chapter and a dot for each reader, where they last were. Slide a finger along it (or move a pointer over it) and a bubble names what is under it: the chapter, or on a dot, who it is, where they are and how long ago.

- **A reader's place goes up with their bookmarks**, and by itself after every five minutes or so of listening while they are signed in. A reader who has sent no bookmarks is not on the map.
- **The sharer can turn it off for everyone** with the box beside **Shared reading progress**, in their Sharing sheet (only the sharer has the box). Nobody's place is sent or shown after that. A place already in a reader's file stays there until that reader next sends bookmarks.

## Current limits

- **Sign-in is limited to beta testers** while the app's Google consent screen is unpublished.
- **One account on several devices** shares one set of bookmarks: a device takes in what the others sent once it has signed in (make a bookmark and tap **Not synced**, on a new device). This is new. Two devices sending at the same moment can undo each other's last change; a bookmark removed that way is in **Settings → Recently deleted**.
- **A share that is cut short** leaves a part-filled folder in your Drive. Sharing again makes a new one; delete the old one in Google Drive.
- **A copy of the app needs its own Google keys** for any of this to appear. See [Development](development.md#google-keys).
