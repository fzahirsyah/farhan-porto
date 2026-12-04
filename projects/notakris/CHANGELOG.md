# NotaKris changelog

## v1.2 (4 Dec 2026)

Office app (`notaris/index.html`) usability update. No database schema changes, so v1.1 databases and `.sqlite` backups open as before. The client portal is unchanged.

### New
- **Quick search (Ctrl/⌘ K or `/`)**: one search box for clients (name, NIK, email), jobs, companies, invoices, quotations, POs, deeds and menu items. Use the arrow keys and Enter to open a result. Results only show what the user's role is allowed to see. There is also a search button in the top bar.
- **Drag and drop on the job board**: drag a job card to another stage column. Dropping a card on *Selesai* asks for confirmation first, because it also completes the steps and notifies the client. The ‹ › buttons still work.
- **Screen lock**: *Kunci layar* in the user menu, plus an automatic lock after a period with no activity (15 minutes by default; set to 5/15/30/60 minutes or off in Pengaturan → Database → Keamanan & cadangan). After a lock, the same user's PIN pad opens straight away. The lock waits while a form has unsaved input, so typed data isn't lost.
- **Backup reminder**: for real office data (not the demo), users with database rights see a banner when the last `.sqlite` backup is more than 7 days old, with a one-click download and a "Nanti" option that hides it for a day. The last backup time is shown in Pengaturan → Database.

### Improved
- **Phones and tablets (≤ 900 px)**: the sidebar now slides in from a ☰ button and closes after you pick a menu item. Before, the full menu filled the screen above every page. Stat tiles show two per row on phones.
- **Motion**: pages fade in when you open them (but not on live-sync refreshes), the search panel animates in, and job cards and drop targets give feedback while dragging. All motion is turned off when the OS asks for reduced motion.
- **Accessibility**: clear focus outlines when using the keyboard, and the menu button has ARIA labels.

### Files changed
- `notaris/js/extras.js` (new): quick search, mobile nav, backup reminder, auto-lock, page transitions
- `notaris/js/app.js`: top-bar menu and search buttons, *Kunci layar* menu item, resume to PIN after a lock, hooks for the new features
- `notaris/js/pekerjaan.js`: drag and drop on the job board
- `notaris/js/pengaturan.js`: *Keamanan & cadangan* card, records the time of each backup download
- `notaris/index.html`: loads `extras.js`
- `shared/css/office.css`: v1.2 styles (search, mobile drawer, drag states, motion, focus)
- `BACA-SAYA.html`: version 1.2 and a "Baru di versi 1.2" section

### Tested
Tested in headless Chrome with the demo database: every office page renders with no console errors. Search, keyboard selection, drag and drop (the stage changes in the database), the auto-lock setting, manual lock and unlock, idle auto-lock, the backup banner and the mobile menu all work.
