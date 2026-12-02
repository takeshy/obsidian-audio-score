# Audio Score for Obsidian

Turn audio in your vault into playable sheet music. Basic Pitch runs on your device with its model bundled, so you can transcribe offline. Audio Score also opens MIDI files and exports scores as MIDI or PDF.

[日本語](README_ja.md)

![Sheet music, playback and vault exports in Obsidian](docs/images/obsidian-score.png)

## Installation

This plugin targets Obsidian Desktop 1.8.7 or later. Download `main.js`, `manifest.json` and `styles.css` from a release, or build `main.js` locally with the commands below. Place the three files in `<vault>/.obsidian/plugins/audio-score/`, reload Obsidian and enable **Audio Score** in **Settings → Community plugins**.

## Using Audio Score

1. Right-click an audio file in the vault, choose **Open in Audio Score**, and select **Analyze**. To import from your device, run **Audio Score: Open score panel** from a note and select **Load Audio File**.
2. A new `.audioscore` file appears alongside the audio. Click a measure to start playing there. Use **Save MIDI to vault** or **PDF** to export. Device imports save to the vault root. Existing filenames get a numbered suffix.
3. Open a saved `.audioscore`, `.mid`, or `.midi` directly from the file explorer.

For piano recordings, select **Piano Transcription**. For a mixed recording, use **Source Separation** to isolate piano, vocals, bass, drums, guitar, or other instruments. Select a stem to listen, save a WAV, or analyze it.

## Network use and attribution

Basic Pitch, score viewing and MIDI/PDF export work offline. Audio stays on the device. The optional piano model (about 134 MB) and Demucs model (about 63 MB) download from Google Cloud Storage. Demucs also downloads its JavaScript and WASM runtime there. These assets are cached in IndexedDB. Piano Transcription loads ONNX Runtime Web from jsDelivr when used. Long recordings and parallel workers require more memory.

The plugin source is MIT licensed. [Basic Pitch](https://github.com/spotify/basic-pitch) is by Spotify (Apache 2.0). The piano model is based on [ByteDance Piano Transcription](https://github.com/bytedance/piano_transcription) (code MIT, model CC BY 4.0). Source separation uses [Demucs](https://github.com/adefossez/demucs) by Meta (MIT code). The htdemucs_6s weights are intended for research. Inference uses [TensorFlow.js](https://github.com/tensorflow/tfjs) (Apache 2.0) and [ONNX Runtime](https://github.com/microsoft/onnxruntime) (MIT).

## Development

```sh
npm ci
npm test
npm run build
```

The build writes `main.js` to the repository root. Use `npm run dev` to watch source changes. For a release, update `package.json`, the lockfile, `manifest.json`, and `versions.json`. Push a tag matching the manifest version exactly (for example `0.1.0`) to publish the three plugin files.

The KiokuFlow edition lives in [hub-audio-score](https://github.com/takeshy/hub-audio-score).
