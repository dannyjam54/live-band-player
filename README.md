# Live Band Player

A standalone, responsive backing-track player for laptop, iPad and iPhone.

## Features
- Load multiple MP3/audio files into a setlist.
- Track list, song selection, BPM editing and reordering.
- One track plays at a time.
- Configurable count-in of 1, 2, 4 or 8 bars (or no count-in).
- 4/4, 3/4 and 6/8 count-in settings.
- Audible count-in click with accented first beat of each bar.
- Visual beat/countdown display.
- Master volume and stop control.
- Tracks and BPM settings saved locally in the browser using IndexedDB.
- Responsive layout and installable PWA shell.
- App shell cached for offline reopening after first visit.

## Run locally
For a quick test, serve this folder with a local web server. For example, with Python installed:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000`.

## Publish with GitHub Pages
1. Create a new GitHub repository, e.g. `live-band-player`.
2. Upload all files in this folder to the repository root.
3. Open **Settings → Pages**.
4. Under Build and deployment, choose **Deploy from a branch**.
5. Choose branch `main` and folder `/ (root)`, then Save.
6. Wait for GitHub Pages to publish and open the URL it provides.

## iPhone / iPad
1. Open the published HTTPS URL in Safari.
2. Tap Share → Add to Home Screen.
3. Launch from the new home-screen icon.

## Important live-use notes
- Audio files are stored in the browser's local IndexedDB on that device. They are not uploaded to GitHub or shared between laptop/iPad/iPhone. Add the tracks separately on each device.
- The first visit requires an internet connection to load the page. After the app shell is cached, it can reopen offline, provided the browser has retained its cache and local audio data.
- Browsers and iOS may evict website data to free storage. Keep a separate backup of all original MP3s and test the device before a performance.
- iOS Safari may suspend audio when the app is backgrounded or the device locks. Keep the page in the foreground and use an appropriate screen-awake setting during a show.
- Browser timing is not a substitute for dedicated hardware playback. Test count-in timing, audio routing, levels and track transitions with the actual gig setup.
- For 6/8, BPM is treated as dotted-quarter pulse and the count-in clicks two subdivisions per pulse.
- No continuous click is sent during the backing track; the metronome is used for the count-in only.
