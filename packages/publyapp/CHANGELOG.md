# publyapp

## 0.1.0

### Minor Changes

- **New** — Adding people to a role or organisations to a person (in the staff area), or importing accounts from Zernio, works the same way: search a simple list, choose, and confirm before anything is saved.
- **New** — Connect a Bluesky, Mastodon, Pixelfed or Discord account, or import a Facebook page through Zernio, a separate publishing service. This needs your own Zernio key, and the page accepts text posts only for now.
- **New** — Follow every post in the history, retry a failed one, and mark a post as published when PublyApp could not confirm the result.
- **Improved** — Lists scroll with the page and the search stays visible; on a larger screen, the column titles and page buttons do too. The rows stay on screen while the next ones load, and an empty list says why.
- **New** — Invite people to your organisation, give them roles, and see members and pending invitations in two tabs.
- **New** — Work in one or several organisations, edit their general settings, and switch from one to another without signing out. Each browser tab keeps its own organisation.
- **New** — Publish now or schedule for later, and find what is coming on the calendar and in the queue.
- **New** — Sign in with your e-mail address, verify it, reset your password, and review or close the sessions open on your account. Accounts are by invitation for now.
- **New** — A staff area to manage organisations, people, invitations and roles, with bulk actions, CSV exports, an audit log and a dashboard.
- **New** — Write a post with images, save it as a draft, and give each account its own text and images. You can also write a thread on Bluesky or Mastodon.
- **New** — For Facebook pages, PublyApp checks with Zernio whether a post is really online. When it cannot be sure, it asks you to look at the page first, to avoid posting twice.

### Patch Changes

- **Fixed** — E-mails about your account are sent again when the mail service is briefly down, and signing in does not wait for an e-mail to leave.
- **Improved** — The account menu shows the language and the light or dark theme directly.
- **Improved** — When PublyApp is in French, CSV exports open with the right columns and accents in a French spreadsheet. Member lists saved from that spreadsheet can be imported.
- **Improved** — PublyApp is easier to use with a keyboard or a screen reader: you can clearly see where you are on the page, fixed bars no longer hide it, and the list panels are announced by name.
- **Improved** — PublyApp's messages and page titles read in your language, English or French. Details sent by a social network may stay in that network's language.
- **Improved** — On a phone, lists are shown as cards, and the account, language and export menus open from the bottom of the screen. The Back button closes the panels used to invite or add people.
- **Improved** — Screens follow your rights: what you cannot do is not offered, or is greyed with a short reason.
- **Improved** — In the staff area, find a person by full name, with the first or last name first.
- **Fixed** — The audit log and the staff dashboard count days in your own time zone.
- **Improved** — Most forms ask before you lose what you typed, and only when something really changed.
