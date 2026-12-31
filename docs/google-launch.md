# Publishing BorkMark’s Google Drive integration

Use this checklist for a public, external app. Publishing opens access beyond the test list. Brand verification is a separate review. The only requested permission, `drive.file`, is non-sensitive. If Google lists sensitive or restricted scopes, check the selected project and all its clients before proceeding.

## 1. Review on develop and release

1. After GitHub Actions → Deploy succeeds, open [About](https://bork.fyi/dev/about.html), [Privacy](https://bork.fyi/dev/privacy.html) and [Terms](https://bork.fyi/dev/terms.html) in a private window. Check contact details, the disclosures in Sharing and the links in Settings. Confirm that james@jdavis.dog receives mail.
2. Test with two Google accounts on the test list. Use a recording and text you created. Share a book, open its link signed out, then sign in as the second reader and grant edit access to Notes as needed. Check exactly what a link holder sees, including the JSON files. Test sync, sign-out, leaving and stopping sharing. Check Drive for leftovers.
3. After review, merge develop into main using the usual release process. The deploy workflow creates the next patch release automatically. Check all three production URLs below while signed out, with no installed app. They must show the actual documents without login, download, or a redirect to the player. Use production URLs in Google.

## 2. Select the correct Google project

1. Open [Google Cloud Console](https://console.cloud.google.com/) and use the top project selector. Confirm the web client ID in Google Auth Platform → Clients matches the deployed player’s `js/drive.js`. Configure the same ID as the GitHub Actions repository variable `BORK_GOOGLE_CLIENT_ID` and the Cloudflare Worker secret `GOOGLE_CLIENT_ID` for both production and preview. The client ID is public in the deployed browser app. Keep the client secret only on the Worker. Keep the existing working client.
2. In IAM & Admin → IAM, check that the account doing verification has Owner or Editor permissions. Use that same account for Search Console.
3. Both versions currently use the same Google credentials. Google recommends separate testing and production projects. Plan a separate project for continued development, with its own Drive key, web client and matching preview Worker credentials. The path /dev/ cannot isolate OAuth origins. Keep production secrets out of the repo.

## 3. Verify the domain

1. In [Search Console](https://search.google.com/search-console), open the property selector → Add property → Domain. Enter `bork.fyi` without https or a path. If already verified, check Settings → Ownership verification for the account above.
2. Copy the TXT record Google gives you. At the DNS provider for bork.fyi, add a TXT record at the domain root (often @). Preserve existing records. Save, return to Search Console and click Verify.
3. If the record hasn’t propagated, retry later. Leave it in place after verification. Verify any other domains actually used for branding or OAuth origins and redirects. Review unused origins before removing them.

## 4. Check credentials and scopes

1. In APIs & Services → Enabled APIs & services, confirm Google Drive API is enabled. If missing, use Library → Google Drive API → Enable.
2. In APIs & Services → Credentials, open the API key matching `API_KEY` in `js/drive.js`. Under Application restrictions select Websites and allow `https://bork.fyi/*`. Under API restrictions select Restrict key → Google Drive API. Check for other legitimate uses before changing existing restrictions. Save and retest signed-out link access.
3. In [Google Auth Platform](https://console.cloud.google.com/auth/overview) → Clients, open the matching Web application. Authorized JavaScript origins should include `https://bork.fyi` without a slash or path. The popup flow needs no new /dev/ or Worker callback URL. Leave working redirects used by other flows intact.
4. Under Data Access → Add or remove scopes, filter for `https://www.googleapis.com/auth/drive.file`. Select that scope and save. Confirm it’s under non-sensitive scopes. BorkMark gets the reader profile through Drive’s About endpoint. It doesn’t need full Drive, Gmail or Contacts permissions.
5. Check [the production Worker](https://bork-mark.jdavis-codes.workers.dev/google). A response with keeps set to true means persistent sign-in is configured. False means short sessions only. If unexpected, check the production Cloudflare Worker’s GOOGLE_CLIENT_SECRET against the web client using the project’s secure deployment process. Never paste a secret into a public issue or the browser app. See [Worker setup](development.md#the-worker).

## 5. Fill in Branding

In Google Auth Platform → Branding, edit the application and save these values.

| Field | Production value |
| --- | --- |
| App name | BorkMark |
| User support email | A monitored address available in the dropdown. Use james@jdavis.dog if available, or a monitored Google account or eligible Google Group. |
| App logo | The BorkMark icon, e.g. icons/icon-192.png, if accepted by the upload control |
| Application home page | https://bork.fyi/about.html |
| Privacy policy | https://bork.fyi/privacy.html |
| Terms of service | https://bork.fyi/terms.html |
| Authorized domain | bork.fyi |
| Developer contact | A monitored mailbox for Google’s review and policy notices |

Check the preview and spelling. Finish edits before submitting branding for review.

## 6. Publish and verify

1. Under Audience confirm External and check the test users while still in Testing. Complete the two-account test on the production release.
2. When ready for users outside the test list, choose Publish app and confirm. Check that Audience says In production. This is a real access change. It doesn’t publish the website or guarantee that the brand has been approved.
3. Open Verification Center. Follow the displayed branding steps, resolve flagged domain or link issues and submit for verification if offered. If it says no verification required, check Branding separately for pending changes. Don’t add broader permissions to trigger review.
4. If asked to explain access, use the following description.

> BorkMark is a free audiobook player. Playback and transcription run in the browser. Readers can optionally create a shared book folder in their own Google Drive, upload the book and accompanying text, and sync notes and reading progress. The drive.file scope lets BorkMark manage those files and folders. It uses the reader’s Google name, email and picture to identify shared notes and match them across devices. Anyone with the shared link can read the shared contents. Readers can leave, stop sharing or disconnect Google access.

5. If requested, record a walkthrough with sample content and test accounts. Show the public homepage, policy links, sign-in and consent screen, sharing disclosure, created Drive files, sync and removal. Keep credentials and personal books out of the recording.
6. Monitor developer email and Verification Center. Respond in the review thread. After approval, select Publish branding if shown and check the published consent screen.

## 7. Confirm launch

- With an account never on the test list, sign in, sync, close and reopen the app, then test Google Account → [Connections](https://myaccount.google.com/connections) → BorkMark → remove access. Verify that reconnecting requires authorization and existing Drive files remain.
- Testing grants for this scope can expire after seven days. Reconnect old testers if needed. Check renewal after an hour and again after a week. Production grants can still be revoked.
- Once public access works, remove the beta-only message in `index.html` (#shareBeta) and its visibility logic in `js/shared.js`, update any beta instructions and release that change. Check Drive API errors and quota under APIs & Services.

## Google references

[Audience and testing](https://support.google.com/cloud/answer/15549945) · [Domain ownership](https://support.google.com/webmasters/answer/9008080) · [Brand verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification) · [Drive scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) · [Google API user data policy](https://developers.google.com/terms/api-services-user-data-policy)
