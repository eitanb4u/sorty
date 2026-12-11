# Sorty

Tidy any folder in one click. Sorty moves every file into a neat folder for its kind (Images, PDFs, Documents, Videos, Audio and more), with friendly blob mascots cheering each file home.

Free and open source (MIT). Windows 10 and 11.

## Download

**[Download Sorty for Windows](https://github.com/eitanb4u/sorty/releases/latest/download/Sorty-Setup.exe)**

Run `Sorty-Setup.exe`. It installs for your user only, so no admin rights are needed. Sorty updates itself after that.

Windows may show "Windows protected your PC" the first time, because Sorty isn't signed with a paid certificate yet. Click **More info**, then **Run anyway**.

## Features

- Pick **any** folder, not just Downloads.
- Files go into category folders. Unknown types go to **Other** (or stay put, your choice).
- Folders already inside go to **Existing Folders**, or Sorty can sort the files inside them.
- **Preview** every move before it happens (optional).
- **Name clashes**: choose Rename (keeps both) or Skip.
- **Custom categories**: add your own, pick the file types, turn any off.
- **Schedules**: clean a folder every day, on some days, or every hour, even with the window closed (Sorty waits in the tray and starts with Windows).
- **History**: see where every file went and search by name.
- **Undo** the latest clean of each folder. If you changed things since, Sorty tells you exactly what can't go back and never overwrites anything.
- **Updates itself**, safely: every update is signed and checked.
- Light, Dark and System themes.
- Safe by design: Sorty only moves files, never deletes. It refuses system folders, skips hidden files and unfinished downloads.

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

Build the installer and publish a new version: see [docs/RELEASING.md](docs/RELEASING.md).

## Project layout

- `src-tauri/src/engine.rs`: the sorting engine (plan, execute, undo) with tests
- `src-tauri/src/store.rs`: settings and history files
- `src-tauri/src/scheduler.rs`: when schedules are due
- `src-tauri/src/updates.rs`: checking for, downloading and installing updates
- `src-tauri/src/lib.rs`: commands the UI calls, tray, start-up
- `src/screens/`: Home, Categories, Schedules, History and Settings
- `src/components/Blob.tsx`: the blob mascots
- `docs/PLAN.md`: the agreed product plan
