<p align="center">
  <img src="docs/readme/banner.png" alt="Sorty: tidy any folder in one click" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/eitanb4u/sorty/releases/latest/download/Sorty-Setup.exe"><b>⬇ Download Sorty for Windows</b></a>
  &nbsp;·&nbsp; Free and open source (MIT) &nbsp;·&nbsp; Windows 10 and 11 &nbsp;·&nbsp; English and עברית
</p>

Sorty tidies any folder in one click. Every file moves into a neat folder for its kind (Images, PDFs, Documents, Videos, Audio and more), with friendly blob mascots cheering each one home.

<p align="center">
  <img src="docs/readme/sorty-ad.gif" alt="A messy Downloads folder, one click on Clean up, and the mascots catch every file" width="800" />
</p>

## Download

**[Download Sorty for Windows](https://github.com/eitanb4u/sorty/releases/latest/download/Sorty-Setup.exe)**

Run `Sorty-Setup.exe`. It installs for your user only, so no admin rights are needed. Sorty updates itself after that.

Windows may show "Windows protected your PC" the first time, because Sorty isn't signed with a paid certificate yet. Click **More info**, then **Run anyway**.

## What it does

<p align="center">
  <img src="docs/readme/en-home.jpg" alt="Sorty's home screen: 18 items to sort in Downloads, and where each kind of file will go" width="800" />
</p>

- Pick **any** folder, not just Downloads.
- Files go into category folders. Unknown types go to **Other** (or stay put, your choice).
- Folders already inside go to **Existing Folders**, or Sorty can sort the files inside them.
- **Preview** every move before it happens (optional).
- **Name clashes**: choose Rename (keeps both) or Skip.
- **Safe by design**: Sorty only moves files, never deletes. It refuses system folders and skips hidden files and unfinished downloads.

## Your categories, your way

Add your own categories, pick which file types go where, give each one a mascot, drag them into order or turn any off.

<p align="center">
  <img src="docs/readme/en-categories.jpg" alt="The Categories screen with a mascot for every kind of file" width="800" />
</p>

## Schedules that just run

Clean a folder every day, on some days, or every hour. Schedules run even with the window closed: Sorty waits quietly in the tray and starts with Windows.

<p align="center">
  <img src="docs/readme/en-schedules.jpg" alt="The Schedules screen with a daily clean of Downloads" width="800" />
</p>

## History and Undo

See where every file went and search by name. **Undo** the latest clean of each folder. If you changed things since, Sorty tells you exactly what can't go back, and never overwrites anything.

<p align="center">
  <img src="docs/readme/en-history.jpg" alt="The History screen listing recent cleans with an Undo button" width="800" />
</p>

## Settings

Light, Dark or System theme, the app's language, start with Windows, and updates that install themselves. Every update is signed and checked before it installs.

<p align="center">
  <img src="docs/readme/en-settings.jpg" alt="The Settings screen" width="800" />
</p>

## Sorty speaks Hebrew

Sorty is fully translated into Hebrew, with a right-to-left layout and the Rubik font. The app, the tray menu, the notifications and the installer are all in Hebrew.

- By default Sorty uses the language Windows is in. You can also pick **English** or **עברית** in **Settings › Look › Language**.
- Sorty's own folders get Hebrew names too (תמונות, מסמכים, סרטונים…). Sorty asks once before renaming them, only renames folders that still have their original name, and Undo in History keeps working.
- Switch back to English and the folders go back to their English names.

<p align="center">
  <img src="docs/readme/he-home.jpg" alt="Sorty's home screen in Hebrew, right to left" width="49%" />
  <img src="docs/readme/he-history.jpg" alt="The History screen in Hebrew" width="49%" />
</p>
<p align="center">
  <img src="docs/readme/he-categories.jpg" alt="The Categories screen in Hebrew" width="49%" />
  <img src="docs/readme/he-schedules.jpg" alt="The Schedules screen in Hebrew" width="49%" />
</p>

## Develop

Needs [Node.js](https://nodejs.org), [Rust](https://rustup.rs) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for Windows.

```powershell
npm install
npm run tauri dev
```

Run the engine tests:

```powershell
cd src-tauri
cargo test
```

To work on the screens without the Rust side, run `npm run dev` and open `http://localhost:1420`. A mock backend fills in sample files. Add `?lang=he` to see Hebrew.

## Project layout

- `src-tauri/src/engine.rs`: the sorting engine (plan, execute, undo) with tests
- `src-tauri/src/relang.rs`: renames Sorty's folders when the language changes, keeping Undo working
- `src-tauri/src/i18n.rs`: which language Sorty speaks
- `src-tauri/src/store.rs`: settings and history files
- `src-tauri/src/scheduler.rs`: when schedules are due
- `src-tauri/src/updates.rs`: checking for, downloading and installing updates
- `src-tauri/src/lib.rs`: commands the UI calls, tray, start-up
- `src/screens/`: Home, Categories, Schedules, History and Settings
- `src/lib/i18n.ts`: English and Hebrew text helpers
- `src/components/Blob.tsx`: the blob mascots
- `docs/readme/source/`: the banner and the animated ad, made in HTML (`render.cjs` records them)
- `docs/PLAN.md`: the agreed product plan
