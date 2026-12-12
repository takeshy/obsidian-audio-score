# Audio Score for Obsidian

Vault 内の音声から五線譜を作成し、小節をクリックして再生できます。Basic Pitch はモデルを同梱しているためオフラインで採譜できます。MIDI の読み込み、MIDI・テキスト・PDF への書き出しにも対応しています。

[English](README.md)

![Obsidian の譜面タブと Vault に保存した音声・MIDI・PDF](docs/images/obsidian-score.png)

## インストール

Obsidian 1.8.7 以降のデスクトップ版とモバイル版に対応しています。[最新リリース](https://github.com/takeshy/obsidian-audio-score/releases/latest)の `main.js`、`manifest.json`、`styles.css` を使うか、下記の手順で `main.js` をビルドします。3ファイルを `<Vault>/.obsidian/plugins/audio-score/` に置き、Obsidian を再読み込みして **設定 → コミュニティプラグイン** から **Audio Score** を有効にします。

## 使い方

楽譜パネルの **使い方** ボタン、またはコマンドパレットの **Audio Score: 使い方を開く** から、画面写真付きのマニュアルをオフラインで読めます。画像を選択すると拡大できます。

### 1. ファイルを開く

- **Vault 内の音声** はデスクトップで右クリックし、**Audio Score で開く** を選びます。
- **端末の音声** はノートを開いた状態で音符アイコンを押すか、コマンド **Audio Score: 楽譜パネルを開く** を実行します。**音声ファイルを読み込む** を選ぶか、空のパネルにファイルをドロップします。
- **保存済みの楽譜や MIDI** は Vault の `.audioscore`、`.mid`、`.midi` を直接開いて手順 3 に進みます。

![音声ファイルを読み込むボタンとドロップ領域](docs/images/guide/ja-open.png)

### 2. 音声から採譜する（デスクトップ）

まずは **BPM 指定** を空欄にして **Basic Pitch** で **解析** を押します。テンポがずれた場合は BPM を指定して再度解析します。処理を止めるには **中止** を押すか、タブを閉じます。

![Morning.wav の BPM 指定、音源分離、解析モデル、解析ボタン](docs/images/guide/ja-analyze.png)

ピアノの録音には **Piano Transcription** を選べます。複数の楽器が入った音源は **音源分離** でピアノ・ボーカル・ベース・ドラム・ギター・その他に分けられます。パートを選び、**再生** で試聴、**Vault に保存** で WAV 保存、**解析** で採譜します。

### 3. 楽譜を再生して書き出す

**再生** で先頭から、五線譜の小節を選ぶとそこから再生します。再生中の小節には色が付きます。

![再生中の小節と MIDI・テキスト・PDF の書き出しボタン](docs/images/guide/ja-playing.png)

| 操作 | 保存される内容 |
| --- | --- |
| 解析完了時に自動保存 | 再び開ける楽譜（`.audioscore`） |
| MIDI を Vault に保存 | 演奏データ。読み込んだ MIDI はペダルや音色の変更も保持 |
| テキスト | 小節ごとの音名と音価 |
| PDF | 印刷用の楽譜。長い譜面は複数ページに分割 |

保存先は元ファイルと同じフォルダです。端末から取り込んだ場合は Vault 直下です。同名ファイルがあれば連番が付きます。

MIDI のテンポ・拍子の変化を反映し、小節をまたぐ音符をタイで表示します。同時に鳴る音から三和音や七の和音を端末内で判定します。保存済みのコード注釈を優先し、単音の旋律にはコード名を付けません。

**モバイル** では Vault 内の楽譜や MIDI を開くか、楽譜パネルの **楽譜・MIDIを開く** から端末のファイルを選べます。五線譜表示、小節からの再生、MIDI・テキスト・PDF の保存に対応しています。

### 4. 採譜結果を調整する（デスクトップ）

**設定 → Audio Score** で、音が抜ける場合はオンセット閾値を少し下げ、短い音を拾いすぎる場合は最小音符長を上げます。6/8 拍子なら分子を 6、分母を 8 にします。低音を省くには音域フィルタの **低音カット** を選びます。**保存** 後、元の音声をもう一度解析します。

![音符の検出条件、拍子、音域フィルタ、解析モデルの設定](docs/images/guide/ja-settings.png)

## 外部通信とモデル

アカウント登録や支払いは不要です。Basic Pitch、譜面表示、MIDI・テキスト・PDF 出力はオフラインで利用できます。ファイル選択やドラッグ＆ドロップでは、利用者が指定した Vault 外のファイルも読み込みます。音声は端末内で処理します。

JavaScript はすべてプラグインに同梱しています。オプションのピアノモデル（約134 MB）、Demucs モデル（約63 MB）と Demucs 用の WebAssembly は Google Cloud Storage から、ピアノ採譜用の WebAssembly は jsDelivr からダウンロードします。これらのファイルは IndexedDB にキャッシュし、WebAssembly は使用前に毎回 SHA-256 で照合します。長い録音や並列処理では多くのメモリを使用します。

プラグイン本体のライセンスは MIT です。モデルとライブラリの作者・ライセンスは [英語版 README](README.md#network-use-and-attribution) を参照してください。

## 開発

```sh
npm ci
npm run lint
npm test
npm run build
```

`main.js` はリポジトリ直下に生成されます。`npm run dev` で変更を監視できます。KiokuFlow 版は [hub-audio-score](https://github.com/takeshy/hub-audio-score) にあります。

### リリースの準備

`package.json`、`package-lock.json`、`manifest.json` のバージョンを更新し、`versions.json` に対応する Obsidian の最低バージョンを追記します。タグは作成せず、変更をコミットして `main` に push します。

GitHub Actions がバージョンの整合性チェック、lint、テスト、ビルドを実行し、`main.js`、`manifest.json`、`styles.css` を添付したリリースの下書きを作成します。同じバージョンのタグまたはリリース（下書き含む）がすでにある場合はスキップします。GitHub 上で下書きを確認し、手動で公開してください。
