# Sorty: the plan

Sorty is a free, open-source Windows app (MIT license) that tidies any folder by moving files into category folders like Images, PDFs, Documents, Videos and Audio. It will be published on GitHub and as an installer on Sorty's own website. The app is 100% English for now.

## What we agreed

| Topic | Decision |
|---|---|
| Name | Sorty |
| Tech | Tauri 2 (Rust engine + React/TypeScript UI) |
| Folder | The user picks **any** folder (Downloads is just the starting suggestion) |
| Categories | Fully customizable: add, rename, delete, recolor, choose extensions |
| Unknown file types | Customizable: move to "Other" (default) or leave them |
| Turned-off categories | Setting: their files go to "Other" (default) or stay put |
| Default categories | Images, PDFs, Documents (incl. spreadsheets and presentations), Videos, Audio, Archives, Installers, Code |
| Window | Custom Sorty title bar (no Windows title bar or Tauri logo), Sorty blob app icon |
| Folders inside the folder | Default: move them as they are into "Existing Folders". Options: sort the files inside them, or leave them |
| Name clashes, manual clean | Ask the user: Rename (keeps both, `photo (1).jpg`) or Skip |
| Name clashes, scheduled clean | Auto-rename |
| Preview | Optional setting for manual cleans (never for scheduled ones) |
| Undo | Only the newest clean of each folder can be undone, manual or scheduled (a folder inside another counts as the same folder). Home: Undo right after your own clean, while it's still the newest of that folder. History: Undo on the newest clean of each folder. Before undoing, Sorty checks every item: deleted/moved/renamed or edited/replaced items stay where they are; a new file in the old spot or a file open in another app can be fixed and tried again ("Try the rest again"); a missing folder blocks Undo. Never overwrites, never deletes; category folders with new things in them are kept |
| Schedules | e.g. "every day at 10 PM clean folder X". Must run even when the window is closed (system tray is fine) |
| Theme | Light, Dark, System |
| Mascots | Every category has its own soft 3D blob character with a face that reacts when files land |
| Design | Premium, Apple-like, based on the reference: light gray background, soft gradient blobs, bold black pill buttons |
| Publishing | Free. Installer on a website + source and downloads on GitHub |

### Design principles to apply

Animation: squash & stretch, anticipation wind-up, staging, pose to pose, follow through, slow in & slow out, arcs, secondary action, snappy timing, exaggerated feedback, solid 3D drawing, appeal.

UX laws: Fitts's law (big hit areas), Hick's law (one main action per screen), Miller's law (chunked lists), Doherty threshold (feedback under 400 ms), Postel's law, Jakob's law (familiar layout), frequency of use (most used things first).

## Safety rules (built into the engine)

- Sorty only **moves** files. It never deletes anything.
- It refuses to clean system folders: whole drives (like `C:\`), the user profile folder itself, Windows, Program Files, ProgramData and AppData.
- Skips hidden/system files (like `desktop.ini`) by default.
- Skips downloads that are still in progress (`.crdownload`, `.part`, `.tmp` and similar).
- Never follows shortcuts/junctions into other places.
- Sorty's own folders (Images, PDFs, Other, Existing Folders…) are never moved into "Existing Folders".
- Every clean is recorded so it can be undone. Undo only removes category folders that are empty again.

## Build steps

1. **Engine + Home screen** (this step): sorting engine with tests, home screen with mascots, preview, name clash dialog, undo, basic Settings (theme, preview, subfolders, unknown files, hidden files).
2. **Categories screen**: add / rename / delete / recolor categories, edit extensions, pick a mascot.
3. **Schedules** (done): system tray, start with Windows (hidden in the tray, on by default), daily / some weekdays / hourly cleans with auto-rename, catch-up after the PC was off, notification when done.
4. **History** (done): the last 30 cleans grouped by day, manual/scheduled filter, file search ("where did my file go?"), every file with its destination and a Show in folder button, what stayed put and why, Undo on the newest clean of each folder, Clear history.
5. **Polish & ship**: app icon, installer (MSI/NSIS), auto-update, GitHub release, README with screenshots.

## Open questions

None right now. New ones are asked in the project thread and answers get added here.
