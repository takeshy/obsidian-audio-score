# Audio Score for Obsidian

Vault 内の音声から五線譜を作成し、小節をクリックして再生できます。Basic Pitch はモデルを同梱しているためオフラインで採譜できます。MIDI の読み込み、MIDI・テキスト・PDF への書き出しにも対応しています。

[English](README.md)

![Obsidian の譜面タブと Vault に保存した音声・MIDI・PDF](docs/images/obsidian-score.png)

## インストール

Obsidian 1.8.7 以降のデスクトップ版とモバイル版に対応しています。リリースの `main.js`、`manifest.json`、`styles.css` を使うか、下記の手順で `main.js` をビルドします。3ファイルを `<Vault>/.obsidian/plugins/audio-score/` に置き、Obsidian を再読み込みして **設定 → コミュニティプラグイン** から **Audio Score** を有効にします。

## 使い方

1. デスクトップで Vault の音声ファイルを右クリックして **Audio Score で開く → 解析** を選びます。端末から取り込む場合は、ノートを開いた状態でコマンド **Audio Score: 楽譜パネルを開く** を実行し、**音声ファイルを読み込む** を選びます。
2. 音声と同じフォルダーに `.audioscore` が保存されます。小節をクリックするとその位置から再生できます。**MIDI を Vault に保存**、**テキスト**、**PDF** で書き出せます。端末から取り込んだ場合の保存先は Vault 直下です。同名ファイルがある場合は連番が付きます。
3. 保存した `.audioscore`、`.mid`、`.midi` はファイル一覧から直接開けます。

モバイルでは、Vault の `.audioscore` や MIDI を直接開くか、楽譜パネルの **楽譜・MIDIを開く** から端末のファイルを選べます。五線譜表示、小節からの再生、MIDI・テキスト・PDF の保存に対応します。音声からの採譜と Demucs による音源分離はデスクトップで実行します。

同時に鳴っている音から、三和音や七の和音のコード名を端末内で判定して表示します。保存済みのコード注釈があればそちらを使い、単音の旋律にはコード名を付けません。

ピアノの録音には **Piano Transcription** を選べます。複数の楽器が入った音源は **音源分離** を実行し、ピアノ・ボーカル・ベース・ドラム・ギター・その他からパートを選んで、試聴、WAV 保存、採譜ができます。

MIDI のテンポや拍子の変化を反映し、小節をまたぐ音符はタイで表示します。読み込んだ MIDI を保存すると、ペダルや音色の変更を含む元の演奏データをそのまま複製します。長い譜面の PDF はページごとに描画します。

デスクトップでは、設定の **音域フィルタ** で採譜する音域を選べます。採譜や音源分離は **中止** ボタンまたはタブを閉じることで停止できます。

## 外部通信とモデル

アカウント登録や支払いは不要です。Basic Pitch、譜面表示、MIDI・テキスト・PDF 出力はオフラインで利用できます。ファイル選択やドラッグ＆ドロップでは、利用者が指定した Vault 外のファイルも読み込みます。音声は端末内で処理します。

オプションのピアノモデル（約134 MB）、Demucs モデル（約63 MB）、Demucs の JavaScript・WASM は Google Cloud Storage から取得して IndexedDB にキャッシュします。ピアノ採譜は使用時に jsDelivr から ONNX Runtime Web を読み込みます。長い録音や並列処理では多くのメモリを使用します。

プラグイン本体のライセンスは MIT です。モデルとライブラリの作者・ライセンスは [英語版 README](README.md#network-use-and-attribution) を参照してください。

## 開発

```sh
npm ci
npm run lint
npm test
npm run build
```

`main.js` はリポジトリ直下に生成されます。`npm run dev` で変更を監視できます。KiokuFlow 版は [hub-audio-score](https://github.com/takeshy/hub-audio-score) にあります。
