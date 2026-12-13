# Audio Score for Obsidian

Turn audio in your vault into playable sheet music. Basic Pitch runs on your device with its model bundled, so you can transcribe offline. Audio Score also opens MIDI files and exports scores as MIDI, text or PDF.

[日本語](README_ja.md)

![A grand staff with chord names and the current measure highlighted, alongside the score panel in the right sidebar](docs/images/obsidian-score.png)

## Installation

Requires Obsidian 1.8.7 or later on desktop or mobile. Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/takeshy/obsidian-audio-score/releases/latest), or build `main.js` locally with the commands below. Place the three files in `<vault>/.obsidian/plugins/audio-score/`, reload Obsidian and enable **Audio Score** in **Settings → Community plugins**.

## Using Audio Score

Select **User guide** in the score panel or run **Audio Score: Open user guide** from the command palette. The illustrated guide works offline. Select a screenshot to enlarge it.

### 1. Open a file

On desktop, select the music icon in the left ribbon or run **Audio Score: Open score panel** to open the right sidebar.

- **Open from vault** lets you search for audio, scores and MIDI. You can also right-click an audio file and choose **Open in Audio Score**.
- **Open from device** lets you choose a local file. You can also drop a file inside the dashed border.
- **Saved scores and MIDI** — Open an `.audioscore`, `.mid` or `.midi` file in the vault and skip to step 3.

The panel follows the selected score tab. Opening a note leaves the last score selected. Click the filename in the sidebar to return to that tab.

![Vault and device buttons and drop area in the right sidebar](docs/images/guide/en-open.png)

### 2. Transcribe audio on desktop

Leave **BPM Override** blank, select **Basic Pitch** and choose **Analyze**. If the tempo sounds wrong, enter the BPM and analyze again. Analysis continues when you switch tabs or close the sidebar. Select **Cancel** or close the score tab to stop processing.

![Tempo, source separation, model and Analyze controls for Morning.wav](docs/images/guide/en-analyze.png)

For piano recordings, try **Piano Transcription**. For a mixed recording, run **Source Separation** to isolate piano, vocals, bass, drums, guitar or other instruments. Choose a stem and use **Play** to listen, **Save to vault** to keep a WAV file or **Analyze** to transcribe it.

Under **Keep tracks**, select all six tracks or one instrument. Keeping one track reduces memory and temporary storage for the results. Demucs still computes all six tracks. Enable **Analyze after separation** to transcribe the selected instrument, or piano if you kept all six. Select **Original** to listen to or transcribe the full recording again.

### 3. Play and export

Choose **Play** to start at the beginning or select a measure on the staff to start there. The current measure is highlighted. On desktop, choose **PDF** in the main tab or **Save MIDI to vault** and **Text** in the right sidebar.

Scores spanning low and high registers use a grand staff split at middle C (C4). Dense measures get more space, with bar numbers and chord names above the staff. Use **− / +** to zoom and select the percentage to reset to 100%. Turn **Follow** off to read ahead while listening.

**Simplify** is on by default. It shortens overlapping notes at the next attack on the same staff to reduce ties. Turn it off to see the original written durations and ties. This setting also applies to the PDF. Playback, saved scores and MIDI exports stay unchanged.

![Highlighted measure during playback and MIDI, text and PDF controls](docs/images/guide/en-playing.png)

| Action | Saved file |
| --- | --- |
| Automatic after transcription | An `.audioscore` file you can reopen |
| Save MIDI to vault | Performance data, including the original pedal and program changes for imported MIDI |
| Text | Note names and durations grouped by measure |
| PDF | A printable score split into pages as needed |

Files appear beside the source file or in the vault root for device imports. Existing filenames get a numbered suffix.

Imported MIDI files retain tempo and meter changes. Sustained notes display ties across bars. Audio Score identifies common triads and seventh chords offline, preserves existing annotations and leaves unaccompanied melodies unlabeled.

**On mobile**, open scores and MIDI files from the vault or choose **Open score or MIDI** to browse your device. You can view the staff, play from any measure and export MIDI, text or PDF.

### 4. Fine-tune transcription on desktop

Open **Transcription options** to adjust key, meter, pitch range, minimum note duration and amplitude. Keep the original onset times or snap them to sixteenth or thirty-second notes (default). While the audio stays open, choosing **Analyze** again after these edits or a BPM change reuses the detected notes. Changing the model or its sensitivity runs detection again. Basic Pitch and Piano Transcription have separate thresholds.

**Piano Transcription** uses the detected sustain pedal and the sound of each note to estimate how long it rings. Striking the same key again starts a new note. To update a saved score, analyze the original recording again.

Tempo is fixed by default. With automatic BPM, enable **Follow tempo** to estimate tempo per measure and save changes in both the score and MIDI. Enter a BPM to lock the tempo.

In **Settings → Audio Score**, lower Onset Threshold slightly for missing notes or raise Min Note Duration to filter short notes. For 6/8 time, set Beats per Measure to 6 and Beat Unit to 8. Choose **Cut Bass** under Pitch Range to exclude low notes. Select **Save** and analyze the original audio again.

![Note detection thresholds, meter, pitch range and model settings](docs/images/guide/en-settings.png)

## Network use and attribution

No account or payment is required. Basic Pitch, score viewing and all exports work offline. The file picker and drag and drop can read files you select outside your vault. Audio stays on your device.

The first time you play a score or select a measure, Audio Score downloads about 2 MB of piano samples from `tonejs.github.io` and stores them in IndexedDB on that device. Other scores can then play offline. Clearing the cache triggers a new download. If the piano is unavailable, playback uses a synthesized tone. On iPhone and iPad, turn off Silent Mode if the highlight moves without sound.

The recordings are [Salamander Grand Piano by Alexander Holm](https://github.com/Tonejs/audio/blob/master/salamander/README) ([CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)). Playback adjusts pitch, level and release. Your score and recordings stay on your device.

All JavaScript is bundled with the plugin. The optional piano model (about 134 MB), Demucs model (about 63 MB) and Demucs WebAssembly runtime download from Google Cloud Storage. Piano Transcription downloads the ONNX Runtime WebAssembly binary from jsDelivr. The plugin caches these files in IndexedDB and checks the SHA-256 digest of both WebAssembly binaries before use. Long recordings and parallel workers require more memory.

The plugin source is MIT licensed. The interface uses [Preact](https://preactjs.com/) and PDF export uses [pdf-lib](https://pdf-lib.js.org/), both MIT licensed. [Basic Pitch](https://github.com/spotify/basic-pitch) is by Spotify (Apache 2.0). The piano model is based on [ByteDance Piano Transcription](https://github.com/bytedance/piano_transcription) (code MIT, model CC BY 4.0). Source separation uses [Demucs](https://github.com/adefossez/demucs) by Meta (MIT code). The htdemucs_6s weights are intended for research. Inference uses [TensorFlow.js](https://github.com/tensorflow/tfjs) (Apache 2.0) and [ONNX Runtime](https://github.com/microsoft/onnxruntime) (MIT).

## Development

```sh
npm ci
npm run lint
npm test
npm run build
```

The build writes `main.js` to the repository root. Use `npm run dev` to watch source changes.

### Prepare a release

Update the version in `package.json`, `package-lock.json` and `manifest.json`. Add the matching minimum Obsidian version to `versions.json`. Commit and push to `main` without creating a tag.

GitHub Actions checks the versions, runs lint and tests, then builds the plugin and creates a draft release with `main.js`, `manifest.json` and `styles.css`. If a tag or release (including a draft) already exists for that version, the workflow skips it. Review the draft on GitHub and publish it manually.

The KiokuFlow edition lives in [hub-audio-score](https://github.com/takeshy/hub-audio-score).
