# download-and-watch

Self-hosted web UI for downloading videos with `yt-dlp`, browsing completed files, and playing them back with subtitle support.

## Features

- Bulk URL downloads through the browser
- Background queue support
- Local video library with delete actions
- Subtitle track discovery for WebVTT files
- Persistent download history with success and failure details
- Simple file-based storage with no database

## Requirements

- Node.js 18 or newer
- `yt-dlp` installed and available in `PATH`, or configured explicitly in `config.json`

## Quick Start

```bash
cp config.example.json config.json
mkdir -p videos captions data
npm start
```

Then open `http://localhost:3000`.

Use `PORT=8080 npm start` to override the configured port for a single run.

If you prefer the launcher script:

```bash
cp config.example.json config.json
./run-video-app.sh
```

## Configuration

Start from `config.example.json` and adjust these fields:

- `port`: listen port
- `videosDir`: download destination for video files
- `captionsDir`: destination for `.vtt` subtitle files
- `ytDlpPath`: executable name or full path
- `subtitleDownloadEnabled`: enable subtitle fetching
- `writeAutoSubtitles`: include auto-generated subtitles when available
- `subtitleLanguages`: language priority list for `yt-dlp --sub-langs`
- `historyFile`: persistent JSON history file
- `accessLogFile`: JSON-line access log
- `activityLogFile`: JSON-line activity log

Relative paths are resolved from the directory containing the active config file. You can point the app at a different config file for one run with `CONFIG_PATH=/path/to/config.json`.

## Development Checks

```bash
npm test
npm run check
```

## API

- `GET /api/videos`: list available video files and subtitle tracks
- `DELETE /api/videos/{encodedFileName}`: delete a video from disk
- `GET /api/history`: list download history
- `DELETE /api/history/{id}`: remove one history entry
- `DELETE /api/history`: clear all history entries
- `POST /api/download`: download one or more URLs immediately
- `POST /api/download/background`: queue one or more URLs for background processing
- `GET /api/download/queue`: inspect queue state

## Runtime Data

The app recreates these on startup as needed:

- `videos/`: downloaded video files
- `captions/`: WebVTT subtitle files
- `data/download-history.json`: persisted download history
- `data/access.log`: access log
- `data/activity.log`: activity log

These are intentionally treated as runtime artifacts rather than source files.

## systemd

The Linux service template lives at `systemd/download-and-watch.service`.

Typical deployment flow:

```bash
sudo mkdir -p /opt/download-and-watch
sudo cp -r . /opt/download-and-watch
sudo cp /opt/download-and-watch/systemd/download-and-watch.service /etc/systemd/system/download-and-watch.service
```

Then adjust `User`, `Group`, `WorkingDirectory`, and `ExecStart` to match the target machine, reload systemd, and enable the service.
