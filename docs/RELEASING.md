# Releasing a new version of Sorty

## How updates reach people

1. A new version is tagged (for example `v1.0.1`) and pushed to GitHub.
2. GitHub Actions builds the installer on a Windows machine, signs the update
   with the private key, and creates a **draft** release with:
   - `Sorty-Setup.exe`: the file people download (always the same name)
   - `Sorty_1.0.1_x64-setup.exe` and its `.sig`: the signed update
   - `latest.json`: tells installed copies which version is newest
3. You open the draft on GitHub, check it, and press **Publish**.
4. Installed copies of Sorty check
   `https://github.com/eitanb4u/sorty/releases/latest/download/latest.json`
   about 20 seconds after they start and every 6 hours. When they find a newer
   version they download it, check its signature, and show
   **Restart to update**. With "Install updates automatically" on, a copy that
   Windows started in the tray installs it right away and comes back in the
   tray.

Drafts are invisible to installed copies, so nothing reaches users until you
press Publish.

## Steps for a new version

1. Write what's new in `RELEASE_NOTES.md`, one `- ` line per change. These
   notes go on the release page and show in Sorty's Settings before people
   update. (Editing the notes on GitHub later changes only the page, not what
   Sorty shows.)
2. Change the version in three places (they must match):
   - `package.json` → `"version"`
   - `src-tauri/tauri.conf.json` → `"version"`
   - `src-tauri/Cargo.toml` → `version`
3. Commit and push, then tag and push the tag:

   ```powershell
   git tag v1.0.1
   git push origin main --tags
   ```

4. Wait for the **Release** workflow on the repository's Actions tab
   (about 10 to 15 minutes).
5. Open the draft release (pencil icon), check the four files, leave
   **Release label** on **None** (not Pre-release), and press
   **Publish release**. GitHub marks it as the latest release by itself.

## The update signing key

- The private key is in `C:\Users\user\.tauri\sorty.key`, and its password
  is in `sorty.key.password.txt` in the same folder. They are **not** in this
  repository and must never be.
- GitHub has copies as repository secrets: `TAURI_SIGNING_PRIVATE_KEY` (the
  contents of `sorty.key`) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
- **Back up both files somewhere safe** (a password manager or a USB stick).
  If the key is lost, installed copies can never be updated again: people
  would have to download Sorty by hand once.
- The public half is in `src-tauri/tauri.conf.json` (`plugins.updater.pubkey`).
  It's safe to share.

## Building the installer on this PC

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content "$env:USERPROFILE\.tauri\sorty.key" -Raw
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = Get-Content "$env:USERPROFILE\.tauri\sorty.key.password.txt" -Raw
npm run tauri build
```

The installer lands in `src-tauri\target\release\bundle\nsis\`.

## Download link for the website

This link always downloads the newest published version:

```
https://github.com/eitanb4u/sorty/releases/latest/download/Sorty-Setup.exe
```
