# LAN Social Queue — Project Overview

**LAN Social Queue** is a local-network (LAN) Social Media Content Queue & Media Sharing Desktop Application built with **Electron**, **Node.js (Express, Multer, Socket.io)**, and a dark-mode **HTML/CSS/JS** frontend.

It allows a team on the same Wi-Fi / LAN router to upload, schedule, preview, download (with zero compression), and track social media posts across **Facebook, YouTube, LinkedIn, and Discord** in real time—without needing cloud storage or internet upload/download bandwidth.

---

## 1. Architecture & Tech Stack
- **Desktop Shell:** Electron (`main.js`, `preload.js`) with System Tray background support.
- **Backend Server:** Node.js + Express + Multer + Socket.io (`server.js`) listening on `0.0.0.0:3000`.
- **Real-time Sync:** Socket.io broadcasts post additions, platform updates, and deletions instantly to all connected PCs and phones.
- **LAN Auto-Discovery:** Built-in UDP Broadcast (`port 41234`) lets Client PCs automatically find the Host PC on any network without typing IP addresses.
- **Storage:** Local JSON database (`posts.json`, `server-settings.json`) and `./uploads` folder inside Electron's `userData` directory.

---

## 2. Project Structure
| File | Purpose |
| :--- | :--- |
| `package.json` | Dependencies, npm scripts (`start`, `server`, `build`), and `electron-builder` Windows `.exe` config |
| `main.js` | Electron entry point: manages Host/Client mode, persistent config, System Tray, and UDP Host discovery |
| `preload.js` | Securely exposes `window.electronAPI` (`getConfig`, `saveConfig`, `reconnect`, `discoverHost`) to the UI |
| `server.js` | Express API, Multer zero-compression file uploads, clean filename generator, Socket.io, Discord Webhook, and UDP responder |
| `public/index.html` | Dark-mode responsive frontend (New Post, Pending Queue, Published History, Detail Modal, QR Code, Settings) |
| `public/icon.png` | 512×512 custom app icon for Windows `.exe` and System Tray |

---

## 3. Key Features
1. **Host & Client Modes:**
   - **Host Mode:** Runs the local Express/Socket.io server and desktop UI. Closing the window minimizes it to the System Tray so the server stays running.
   - **Client Mode:** Connects to the Host PC using **Auto-Find** (UDP discovery) or a saved Host URL.
   - **Mobile / Browser Access:** Click **QR Code** in the top bar and scan with any phone on the same Wi-Fi.
2. **New Post Workflow:**
   - Drag & drop photos/videos with zero compression and a live upload progress bar (`%`).
   - Auto-generates clean filenames: `YYYY-MM-DD_PLATFORMS_slug.ext`.
   - Includes Title, Caption, Hashtags, Per-Platform Note, Scheduled Date/Time picker, and Target Platforms.
3. **Pending Queue & Notifications:**
   - Automatically sorts posts by scheduled upload time.
   - Fires a **Desktop Notification + Sound Alert** 15 minutes before (or at) the scheduled time.
   - Search by title/caption and filter by platform.
   - Click any card to open the **Detail Modal**: download original media, click text fields to copy Caption/Tags/Notes, tick uploaded platforms, and click **Update** (or **Delete** with confirmation).
   - Automatically moves a post to **Published History** once all target platforms are ticked.

---

## 4. Commands
```powershell
# Run Electron app locally
npm start

# Run standalone server only
npm run server

# Build Windows .exe installer (output in dist/)
npx electron-builder --win
```
