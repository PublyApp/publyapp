# publyapp

## 0.1.0

### Minor Changes

- **New** — Sign in with your e-mail address, verify it, reset your password, and review or close the sessions open on your account.
- **New** — Choose the workspace you belong to, and edit its general settings.
- **New** — Connect a Bluesky, Mastodon, Pixelfed or Discord account, and import a Facebook page. The Facebook page needs a Zernio account key and accepts text posts only.
- **New** — Write a post with images, and publish it to the accounts you connected.
- **New** — Give each account its own text and images, so the same post can say something different on each.
- **New** — Schedule a post for later, and find it on the calendar and in the queue.
- **New** — Write a thread on Bluesky or Mastodon.
- **New** — Publish now, follow every post in the history, retry a failed one, and mark a post as published when PublyApp could not confirm the result.
- **Improved** — Changing the page, sort, search or filter of a list keeps the current rows on screen until the new ones arrive, instead of flashing the loading placeholder.
- **New** — Settings > Members shows the members and the pending invitations in two tabs.
- **Improved** — A staff member can no longer suspend or delete their own account, as in organisations, and a bulk action now says who was refused and why.
- **New** — PublyApp learns from Zernio whether a post is really online, and a retry after a clear refusal sends the post again.
- **New** — When Zernio reports a failure but the post may still be online, PublyApp asks you to check the page, then to mark it as published or send it again.
- **New** — When Zernio switches the reporting of results off, PublyApp switches it on again by itself. If it cannot, the Integrations page says why and what to do, without pressing "Test key".

### Patch Changes

- **Fixed** — On a phone, the active filter chips stay visible when the list is taller than the screen.
- **Fixed** — While a page loads, the side panel, the menu and the top bar are already in place, so the page no longer jumps when it arrives.
- **Fixed** — Links to Bluesky posts and accounts open the right page again, and links already saved are repaired. A page named like a web address on Facebook or Instagram no longer gets a Bluesky account link.
- **Improved** — CSV exports now open in separate columns in French spreadsheets: a French interface writes semicolons, every other language keeps commas.
- **Fixed** — The staff dashboard says why a figure has no comparison instead of leaving an empty band, and shows its curve.
- **Fixed** — E-mails about your account, such as a changed password, are sent again when the mail service is briefly down.
- **Fixed** — The action bar of forms fits a phone: its buttons share the width with a short save label, and the last field stays above the bar when reached with the keyboard.
- **Fixed** — The browser only asks before a reload or close when a form holds values that differ from the saved ones. Every e-mail address field accepts up to 254 characters when it is written, and sign in, reset and verify accept every address the import accepts, accents and other alphabets included, and their fields no longer let the browser block or rewrite such an address.
- **Fixed** — A refusal from the server now reads in the user's language on every screen that shows one: a cause with its own message is translated, any other cause shows the screen's own sentence instead of English.
- **Fixed** — Refusals on the staff invitation drawer, role drawer, change e-mail dialog, staff user edit and new post screens now read in the user's language.
- **Improved** — The Integrations page now shows only what works: Publishing services first, then your connected accounts.
- **Fixed** — Every kind of invitation goes through the same checks, and says plainly why an address is refused.
- **Fixed** — On the lists, moving through the column titles with the keyboard now moves the rows too, the Sort, Filters and Columns panels have a name for screen readers, and a search stops at 200 characters instead of ending in an error.
- **Fixed** — The new organisation form suggests a code only when it is valid, reads CSV files as a French Excel saves them (semicolons, accents), says why an owner or member row is wrong, and says when a file row has a role it does not know. CSV exports open with correct accents, and their status words follow your language.
- **Fixed** — In the permission list of a role, ticking the box of a group during a search now only changes the permissions you can see.
- **Fixed** — Linking a person to an organisation while they accept its invitation now says that they are already a member, instead of failing with an error.
- **Fixed** — The staff "New role" form lists permissions by group with plain names, a search and a counter, and warns before you leave unsaved changes.
- **Fixed** — The side panel now shows from 768 px wide, so a tablet can reach every link of a section, and a closed panel stays closed after a reload. On a phone the whole page now scrolls under a fixed top bar: pinned search rows and tabs stay just under that bar, and a field reached with Tab or Shift+Tab is never hidden behind the top bar or a form's action bar. The loading view has the same boxes as the real page. The role page and the audit log adapt to the room left beside the panel.
- **Fixed** — A new page opens at its top, and Back and Forward return to the place you left.
- **Fixed** — Signing in no longer waits while a password reset, verification or staff welcome e-mail is being sent.
- **Fixed** — Table pagers show the row range at the same size as the page number, the last date of the audit events chart is no longer cut, and the action bar of forms stays inside the form on a phone.
- **Fixed** — On a phone, the Back button now closes the invite, assign-members and new-role drawers of the staff area and keeps the list behind them.
- **Fixed** — The audit log (events today, last 30 days, date filters and export) and the staff dashboard's daily charts now count days in your own time zone instead of UTC days. The expiry day of pending invitations on the dashboard follows it too.

**Fixed** — On the audit log, « last 30 days » now counts 30 days with today included, and the « Impersonations » and « Refused sign-ins » cards count the last 30 days, or the period you choose, instead of the whole history.

- **Fixed** — The owners of a large organisation now show on its staff page, and the access filter of its Users tab covers every member.
- **Fixed** — Sorting the organisations list now works and keeps your filters when you search or change the page size. A sort or filter picked right after typing in a list search is no longer lost. The staff lists go back a page when the page you were on is empty. While rows are ticked, the pager (also on the members of a staff role) and the sort are locked on the staff lists, like in the other tables.
- **Fixed** — On a phone, the staff activity feed and audit log show the whole sentence and open on a tap anywhere on the row, the audit « Filters » button stays on screen, and a role's name has its own line. A role's permissions now show their plain name first, the technical key second.
- **Fixed** — The « Signed in today » card of the staff members list now counts the day in your own time zone instead of the UTC day.
- **Fixed** — Each browser tab now keeps its own organisation: choosing another one in a second tab no longer changes, or saves into, the page open in the first. If you lose access to an organisation, the page you had open restarts on the one that is left, so nothing typed for the first is saved into the other. Signing out forgets the choice in every tab, including a tab that was asleep or away at the time, and accepting an invitation takes you to the organisation you joined.
- **Improved** — Every column header of the data tables now shows an icon, the same one for the same kind of column on every screen.
- **Fixed** — When Zernio refuses a post for its content or its quota after trying it more than once, PublyApp now asks you to check your profile first, because an earlier try may be online. A failure without a message from Zernio is explained in your language.
