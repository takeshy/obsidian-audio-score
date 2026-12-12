# Audio Score for Obsidian

Turn audio in your vault into playable sheet music. Basic Pitch runs on your device with its model bundled, so you can transcribe offline. Audio Score also opens MIDI files and exports scores as MIDI, text or PDF.

[日本語](README_ja.md)

![Sheet music, playback and vault exports in Obsidian](docs/images/obsidian-score.png)

## Installation

Requires Obsidian 1.8.7 or later on desktop or mobile. Download `main.js`, `manifest.json` and `styles.css` from a release, or build `main.js` locally with the commands below. Place the three files in `<vault>/.obsidian/plugins/audio-score/`, reload Obsidian and enable **Audio Score** in **Settings → Community plugins**.

## Using Audio Score

1. On desktop, right-click an audio file in the vault, choose **Open in Audio Score**, and select **Analyze**. To import from your device, run **Audio Score: Open score panel** from a note and select **Load Audio File**.
2. A new `.audioscore` file appears alongside the audio. Click a measure to start playing there. Use **Save MIDI to vault**, **Text** or **PDF** to export. Device imports save to the vault root. Existing filenames get a numbered suffix.
3. Open a saved `.audioscore`, `.mid`, or `.midi` directly from the file explorer.

On mobile, open an `.audioscore` or MIDI file from the vault, or choose **Open score or MIDI** in the score panel. You can view the staff, play from any measure, and export MIDI, text or PDF. Audio transcription and Demucs run on desktop.

Audio Score labels common triads and seventh chords from notes sounding together, using the pitches in the score. Existing chord annotations take precedence. Chord naming works offline and leaves unaccompanied melodies unlabeled.

Imported MIDI files retain tempo and meter changes. Saving an imported MIDI file copies the original events, including pedals and program changes. Sustained notes display ties across bars. PDF export renders one page at a time.

On desktop, set **Pitch Range** in the plugin settings to filter the transcription. Use **Cancel** to stop transcription or source separation. Closing the tab also stops analysis.

For piano recordings, select **Piano Transcription**. For a mixed recording, use **Source Separation** to isolate piano, vocals, bass, drums, guitar, or other instruments. Select a stem to listen, save a WAV, or analyze it.

## Network use and attribution

No account or payment is required. Basic Pitch, score viewing and all exports work offline. The file picker and drag and drop can read files you select outside your vault. Audio stays on your device.

The optional piano model (about 134 MB) and Demucs model (about 63 MB) download from Google Cloud Storage. Demucs also downloads its JavaScript and WASM runtime there. These assets are cached in IndexedDB. Piano Transcription loads ONNX Runtime Web from jsDelivr when used. Long recordings and parallel workers require more memory.

The plugin source is MIT licensed. [Basic Pitch](https://github.com/spotify/basic-pitch) is by Spotify (Apache 2.0). The piano model is based on [ByteDance Piano Transcription](https://github.com/bytedance/piano_transcription) (code MIT, model CC BY 4.0). Source separation uses [Demucs](https://github.com/adefossez/demucs) by Meta (MIT code). The htdemucs_6s weights are intended for research. Inference uses [TensorFlow.js](https://github.com/tensorflow/tfjs) (Apache 2.0) and [ONNX Runtime](https://github.com/microsoft/onnxruntime) (MIT).

## Development

```sh
npm ci
npm run lint
npm test
npm run build
```

The build writes `main.js` to the repository root. Use `npm run dev` to watch source changes. For a release, update `package.json`, the lockfile, `manifest.json`, and `versions.json`. Push a tag matching the manifest version exactly (for example `0.1.0`) to publish the three plugin files.

The KiokuFlow edition lives in [hub-audio-score](https://github.com/takeshy/hub-audio-score).
