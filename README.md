# Audio Score for Obsidian

Turn audio recordings in your vault into playable sheet music. **Basic Pitch** is bundled so you can transcribe completely offline, and you can also open MIDI files and export scores as **MIDI**, **text**, or **PDF**.

[日本語](README_ja.md)

![A grand staff with chord names and the current measure highlighted, alongside the score panel in the right sidebar](docs/images/obsidian-score.png)

## Features

- **Offline audio transcription (Desktop):** Convert audio to sheet music on your device using the bundled **Basic Pitch** model, or switch to the optional **Piano Transcription** model for piano recordings.
- **Source separation (Desktop):** Isolate piano, vocals, bass, drums, guitar, or other instruments with **Demucs**, then listen, save stems as WAV, or transcribe a single part.
- **Interactive sheet music & playback (Desktop & Mobile):** View treble, bass, or grand staff notation with chord names, simplified ties, zoom, and auto-scroll. Click any measure to play with sampled piano audio.
- **MIDI & multi-format export:** Open `.mid` / `.midi` files (preserving tempo, meter, pedal, and program changes) and export `.audioscore`, MIDI, plain text, or multi-page PDF.

| Capability | Desktop | Mobile |
| --- | :---: | :---: |
| View scores & MIDI, play from any measure | Yes | Yes |
| Export MIDI, text, and PDF | Yes | Yes |
| Transcribe audio (Basic Pitch / Piano) | Yes | — |
| Source separation (Demucs) | Yes | — |

## Installation

Requires **Obsidian 1.8.7** or later (desktop or mobile).

1. Open **Settings → Community plugins** and select **Browse**.
2. Search for **Audio Score**.
3. Select **Install**, then **Enable**.

> Need to install from release files or build from source? See [Manual installation](#manual-installation) near the end of this page.

## Quick start

> **In-app guide:** Select **User guide** in the score panel or run **Audio Score: Open user guide** from the command palette for an offline illustrated walkthrough (click any image to enlarge).

### 1. Open a file

On desktop, open the right sidebar by clicking the music icon in the left ribbon or running **Audio Score: Open score panel**.

- **From your vault:** Select **Open from vault** to search for audio, scores, or MIDI—or right-click an audio file and choose **Open in Audio Score**.
- **From your device:** Select **Open from device** or drop a file inside the dashed area.
- **Existing scores & MIDI:** Open any `.audioscore`, `.mid`, or `.midi` file in your vault to jump straight to [step 3](#3-play-view-and-export).

The sidebar follows the active score tab and stays linked to the last score when you switch to a note. Click the filename in the sidebar to jump back to that score tab.

![Vault and device buttons and drop area in the right sidebar](docs/images/guide/en-open.png)

### 2. Transcribe audio (Desktop)

1. Leave **BPM Override** blank for automatic tempo detection.
2. Select **Basic Pitch** and choose **Analyze**.
3. If the detected tempo feels off, enter the BPM in **BPM Override** and analyze again.

Analysis keeps running in the background if you switch tabs or close the sidebar. Select **Cancel** or close the score tab to stop it.

![Tempo, source separation, model and Analyze controls for Morning.wav](docs/images/guide/en-analyze.png)

#### Piano model & source separation

- **Piano recordings:** Switch the model to **Piano Transcription**. It uses the detected sustain pedal and each note's decay to estimate durations, and starts a new note whenever the same key is struck again. *(To apply changes to a previously saved score, re-analyze the original recording.)*
- **Multi-instrument mixes:** Run **Source Separation** (Demucs) to split audio into piano, vocals, bass, drums, guitar, and other. Pick a stem to **Play**, **Save to vault** (WAV), or **Analyze**.
  - **Keep tracks:** Choose all six tracks or a single instrument. Keeping one track reduces memory and temporary storage (Demucs still computes all six stems internally).
  - **Analyze after separation:** Automatically transcribes the selected track (or piano when keeping all six).
  - Select **Original** at any time to listen to or transcribe the full mix again.

### 3. Play, view, and export

#### Playback & display

- **Play:** Select **Play** to start from bar 1, or click any measure on the staff to play from there. The active measure is highlighted.
- **Staff layout:** Wide-range pieces use a grand staff split at middle C (C4). Dense measures expand automatically, with bar numbers and chord names above the staff.
- **Zoom & scroll:** Use **− / +** to zoom, click the percentage to reset to 100%, and turn off **Follow** to read ahead while listening.
- **Simplify (on by default):** Shortens overlapping notes at the next attack on the same staff to reduce ties. Turn it off to inspect original note durations and ties. Applies to the on-screen staff and PDF export only—playback, saved scores, and MIDI export stay unchanged.
- **MIDI & chords:** Imported MIDI files preserve tempo and meter changes and display ties across barlines. Common triads and seventh chords are detected offline; existing chord annotations are kept, and unaccompanied melodies remain unlabeled.

![Highlighted measure during playback and MIDI, text and PDF controls](docs/images/guide/en-playing.png)

#### Exporting files

On desktop, use **PDF** in the main score tab and **Save MIDI to vault** or **Text** in the right sidebar.

| Action | Output |
| --- | --- |
| Automatic after transcription | `.audioscore` file you can reopen anytime |
| **Save MIDI to vault** | MIDI file (retains original pedal and program changes for imported MIDI) |
| **Text** | Note names and durations grouped by measure |
| **PDF** | Printable sheet music split across pages as needed |

Saved files are placed next to the source file, or in the vault root for device imports. Duplicate filenames automatically receive a numbered suffix.

#### On mobile

Open `.audioscore` or MIDI files directly from your vault, or select **Open score or MIDI** in the score panel to browse your device. You can view the staff, play from any measure, and export MIDI, text, or PDF.

## Fine-tuning transcription (Desktop)

### Per-track options (`Transcription options`)

Expand **Transcription options** in the sidebar to adjust the score before or after analyzing:

- **Score settings:** Key, meter, pitch range, minimum note duration, and minimum amplitude.
- **Note timing:** Keep the original onset times (**As played**) or snap to 16th or 32nd notes (default).
- **Tempo tracking:** Tempo is fixed by default. With automatic BPM, enable **Follow tempo** to estimate tempo per measure and save tempo changes to both the score and MIDI. Enter a BPM to lock it.
- **Fast re-analysis:** While the audio stays open, changing these options or BPM and clicking **Analyze** reuses the already detected notes. Switching the model or changing sensitivity thresholds reruns note detection (Basic Pitch and Piano Transcription store separate thresholds).

### Default settings (`Settings → Audio Score`)

Adjust your defaults, select **Save**, and re-analyze the original audio:

- **Missing notes:** Lower **Onset Threshold** slightly.
- **Too many short stray notes:** Raise **Min Note Duration**.
- **6/8 time:** Set **Beats per Measure** to `6` and **Beat Unit** to `8`.
- **Exclude low notes:** Set **Pitch Range** to **Cut Bass**.

![Note detection thresholds, meter, pitch range and model settings](docs/images/guide/en-settings.png)

## Privacy, network use, and credits

### Privacy & offline use

- **No account or payment required.**
- **Local processing:** Your audio and scores stay on your device and are never uploaded. Basic Pitch transcription, score viewing, and all exports work completely offline.
- **Local file access:** The file picker and drag-and-drop can read files you explicitly select outside your vault.

### Optional downloads & caching

All JavaScript is bundled with the plugin. Optional audio samples, models, and WebAssembly runtimes are downloaded on first use and cached locally in IndexedDB:

| Asset | Approx. size | Source | Notes |
| --- | --- | --- | --- |
| Salamander Grand Piano samples | ~2 MB | `tonejs.github.io` | Downloaded on first playback (including clicking a measure). Cached for offline playback across scores; falls back to a synthesized tone if unavailable. Clearing cache re-downloads. |
| Piano Transcription model | ~134 MB | Google Cloud Storage | Optional piano model; cached in IndexedDB. |
| ONNX Runtime (WASM) | — | jsDelivr | Used by Piano Transcription; SHA-256 verified before every use. |
| Demucs model & WASM runtime | ~63 MB | Google Cloud Storage | Optional source separation; WASM is SHA-256 verified before every use. |

- **iPhone / iPad audio tip:** Turn off Silent Mode if the measure highlight moves without sound.
- **Memory note:** Long recordings and parallel workers require more memory.

### Credits & licenses

- **Audio Score** — MIT License.
- **UI & PDF:** [Preact](https://preactjs.com/) (MIT), [pdf-lib](https://pdf-lib.js.org/) (MIT).
- **Piano playback samples:** [Salamander Grand Piano by Alexander Holm](https://github.com/Tonejs/audio/blob/master/salamander/README) ([CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)). Playback adjusts pitch, level, and release locally.
- **Transcription & separation models:**
  - [Basic Pitch](https://github.com/spotify/basic-pitch) by Spotify (Apache 2.0)
  - [ByteDance Piano Transcription](https://github.com/bytedance/piano_transcription) (code MIT, model CC BY 4.0)
  - [Demucs](https://github.com/adefossez/demucs) by Meta (code MIT; `htdemucs_6s` weights are intended for research)
- **Inference runtimes:** [TensorFlow.js](https://github.com/tensorflow/tfjs) (Apache 2.0), [ONNX Runtime](https://github.com/microsoft/onnxruntime) (MIT).

## Manual installation

If you prefer not to install from Obsidian's Community plugins browser:

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/takeshy/obsidian-audio-score/releases/latest) (or build `main.js` locally as shown below).
2. Place all three files into `<vault>/.obsidian/plugins/audio-score/`.
3. Reload Obsidian and enable **Audio Score** in **Settings → Community plugins**.

## Development

```sh
npm ci
npm run lint
npm test
npm run build
```

The build outputs `main.js` to the repository root. Use `npm run dev` to watch for source changes.

### Prepare a release

1. Update the version in `package.json`, `package-lock.json`, and `manifest.json`, and add the matching minimum Obsidian version to `versions.json`.
2. Commit and push to `main` without creating a tag.
3. GitHub Actions validates versions, runs lint and tests, builds the plugin, and creates a draft release with `main.js`, `manifest.json`, and `styles.css` (skipping if a tag or release—including a draft—already exists for that version).
4. Review and publish the draft release manually on GitHub.

The KiokuFlow edition lives in [hub-audio-score](https://github.com/takeshy/hub-audio-score).
