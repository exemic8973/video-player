# 🎬 Vidaur — Universal Video Player

A browser-based video player that handles any video file or URL. Drop a file, paste a link, or pick from examples — no install needed.

**Open `index.html` in any modern browser and go.**

---

## ✨ Features

| Capability | Details |
|---|---|
| **Local files** | Pick via file dialog or drag & drop onto the page |
| **Direct URLs** | MP4, WebM, OGG, and any browser-supported format |
| **HLS streams** | `.m3u8` via [hls.js](https://github.com/video-dev/hls.js/) (loaded on demand) |
| **DASH streams** | `.mpd` via [dash.js](https://github.com/Dash-Industry-Forum/dash.js) (loaded on demand) |
| **YouTube links** | Embed player via YouTube IFrame API |
| **Custom controls** | Glassmorphism overlay — progress bar, volume, speed, PiP, fullscreen |
| **Keyboard shortcuts** | See below |
| **Responsive** | Works on desktop and mobile |

## 📋 Supported Formats

- **Video containers:** MP4, WebM, OGG, MKV, MOV, AVI, WMV, FLV, M4V, 3GP
- **Streaming protocols:** HLS (`.m3u8`), DASH (`.mpd`)
- **Web sources:** YouTube URLs

> **Note:** Browser codec support varies by OS/browser. H.264 (MP4) is universally supported. MKV/AVI files may need a codec the browser doesn't have — the player will show a clear error.

## ⌨️ Keyboard Shortcuts

| Key | Action |
|---|---|
| `Space` / `K` | Play / Pause |
| `F` | Toggle fullscreen |
| `M` | Toggle mute |
| `P` | Picture-in-Picture |
| `←` / `→` | Skip backward / forward 10s |
| `↑` / `↓` | Volume up / down |
| `Esc` | Close player / exit fullscreen / close info modal |

## 🚀 Example URLs to try

```
https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/720/Big_Buck_Bunny_720_10s_1MB.mp4
https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8
https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4
```

These are pre-loaded as example buttons on the start screen.

## 🧱 Project Structure

```
video-player/
├── index.html    # HTML shell + CDN libs
├── styles.css    # Dark glassmorphism theme
├── app.js        # Player engine (~450 lines)
└── README.md     # This file
```

Zero dependencies at rest — hls.js and dash.js are loaded from CDN only when needed (no blocking on page load).

## 🛠️ Development

No build step. Edit the files directly and refresh the browser.

```bash
# Serve locally if you want (otherwise just open index.html)
npx serve video-player/
# or
python3 -m http.server 8000 -d video-player/
```

## 📜 License

MIT — free to use, modify, share.
