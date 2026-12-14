import { getLanguage, Modal, Platform, setIcon } from "obsidian";
import openJa from "../../docs/images/guide/ja-open.png";
import analyzeJa from "../../docs/images/guide/ja-analyze.png";
import playingJa from "../../docs/images/guide/ja-playing.png";
import settingsJa from "../../docs/images/guide/ja-settings.png";
import openEn from "../../docs/images/guide/en-open.png";
import analyzeEn from "../../docs/images/guide/en-analyze.png";
import playingEn from "../../docs/images/guide/en-playing.png";
import settingsEn from "../../docs/images/guide/en-settings.png";

interface Topic {
  label: string;
  heading: string;
  image: string;
  alt: string;
  steps: [string, string][];
}

function topics(ja: boolean, mobile: boolean): Topic[] {
  const open: Topic = ja ? {
    label: "開く", heading: "オーディオや楽譜を開く", image: openJa,
    alt: "右サイドバーで Vault または端末から開くボタンとドロップ領域",
    steps: [
      ["保存済みの楽譜", "Vault で .audioscore、.mid、.midi を選ぶと、そのまま楽譜が開きます。"],
      ["Vault 内のオーディオ", "デスクトップでは音符アイコンで右サイドバーを開き、「Vault から開く」で検索します。オーディオファイルの右クリックから「Audio Score で開く」も選べます。"],
      ["端末のファイル", mobile
        ? "ノートを開き、音符アイコンから「楽譜・MIDIを開く」を選びます。オーディオの採譜と音源分離はデスクトップ版で行えます。"
        : "右サイドバーの「端末から開く」を選ぶか、点線の枠にファイルをドロップします。"],
    ],
  } : {
    label: "Open", heading: "Open audio or sheet music", image: openEn,
    alt: "Desktop file picker and drop area",
    steps: [
      ["Saved scores", "Select an .audioscore, .mid or .midi file in your vault to open the staff directly."],
      ["Audio in your vault", "On desktop, select the music icon to open the right sidebar and choose Open from vault. You can also right-click an audio file and select Open in Audio Score."],
      ["Files on your device", mobile
        ? "From a note, tap the music icon and choose Open score or MIDI. Use the desktop app for transcription and source separation."
        : "Choose Open from device in the right sidebar or drop a file inside the dashed border."],
    ],
  };

  const analyze: Topic = ja ? {
    label: "採譜", heading: "録音から楽譜を作る", image: analyzeJa,
    alt: "Morning.wav の BPM 指定、音源分離、解析モデル、解析ボタン",
    steps: [
      ["まずはそのまま解析", "BPM 指定は空欄で自動検出します。Basic Pitch を選び、「解析」を押すとオフラインで採譜できます。テンポがずれたら BPM を入力して再度解析します。"],
      ["特定の楽器だけ聴きたいとき", "「残す音源」で楽器を選び「音源分離」を押します。「分離後に続けて解析」で自動採譜できます。選んだ音を「再生」で確認し、「解析」で採譜するか「Vault に保存」で WAV を保存します。"],
      ["採譜の調整", "「採譜の調整」で調や拍子、発音位置を変更し、もう一度「解析」を押します。モデルと検出感度が同じなら検出済みの音符を再利用します。"],
      ["通信と中止", "ピアノ専用モデルと音源分離はモデルなどのダウンロードに通信を使います。オーディオは端末内で処理します。別のタブに移っても解析は続きます。止めるには「中止」を押すか、楽譜タブを閉じます。"],
    ],
  } : {
    label: "Analyze", heading: "Transcribe a recording", image: analyzeEn,
    alt: "BPM override, separation, model and Analyze controls for Morning.wav",
    steps: [
      ["Start with Basic Pitch", "Leave BPM Override blank and choose Analyze for offline transcription. If the tempo sounds wrong, enter the BPM and analyze again."],
      ["Isolate an instrument", "Choose a track under Keep tracks and run Source Separation. Enable Analyze after separation to transcribe it automatically. Use Play to listen, Analyze to transcribe or Save to vault to keep a WAV file."],
      ["Transcription options", "Adjust the key, meter or onset grid and choose Analyze again. Keeping the model and thresholds unchanged reuses detected notes."],
      ["Downloads and cancellation", "Piano Transcription and Demucs use the network to load models and runtimes. Audio stays on your device. Analysis continues when you switch tabs. Select Cancel or close the score tab to stop processing."],
    ],
  };

  const play: Topic = ja ? {
    label: "再生・保存", heading: "小節を選んで聴く", image: playingJa,
    alt: "再生中の小節が色付きで表示された楽譜と MIDI・テキスト・PDF の保存ボタン",
    steps: [
      ["再生位置を選ぶ", "「再生」で先頭から、五線譜の小節を選ぶとそこから再生します。再生中の小節には色が付きます。「停止」で止めます。"],
      ["表示を調整する", "− と ＋ で倍率を変えます。「追従」を切ると再生中も自由にスクロールできます。「簡略譜」を切ると画面と PDF に元の音価とタイを表示します。再生音は変わりません。"],
      ["ピアノ音源", "初回の再生時に約2 MBの音源を端末に保存します。以降はオフラインでも再生できます。音源を取得できない場合は合成音で再生します。"],
      ["書き出す", mobile
        ? "演奏データは「MIDI を Vault に保存」、小節ごとの音名と音価は「テキスト」、印刷用の楽譜は「PDF」を選びます。"
        : "右サイドバーで対象ファイル名を確認し、「MIDI を Vault に保存」か「テキスト」を選びます。ファイル名を押すと楽譜タブに戻り、「PDF」で印刷用の楽譜を保存できます。"],
      ["保存先", "採譜した楽譜は .audioscore として自動保存されます。楽譜も書き出したファイルも元ファイルと同じフォルダに、端末から取り込んだ場合は Vault 直下に保存されます。同名なら連番が付きます。"],
    ],
  } : {
    label: "Play & save", heading: "Listen from any measure", image: playingEn,
    alt: "The current measure highlighted during playback and the MIDI, text and PDF buttons",
    steps: [
      ["Play from the staff", "Select Play to start at the beginning or select a measure to start there. The current bar is highlighted. Choose Stop to finish."],
      ["Adjust the view", "Use − and + to zoom. Turn off Follow to scroll freely during playback. Turn off Simplify to show original note values and ties on screen and in the PDF. Playback stays the same."],
      ["Piano sound", "The first playback saves about 2 MB of piano samples on this device for offline use. If the samples are unavailable, you’ll hear a synthesized tone."],
      ["Export", mobile
        ? "Choose Save MIDI to vault for performance data, Text for note names and durations by measure, or PDF for a printable score."
        : "Check the filename in the right sidebar and choose Save MIDI to vault or Text. Click the filename to return to the score tab and choose PDF for a printable score."],
      ["Find your files", "Transcription saves an .audioscore file automatically. Scores and exports appear beside the source file or in the vault root for device imports. Existing names get a numbered suffix."],
    ],
  };

  const settings: Topic = ja ? {
    label: "設定", heading: "採譜結果を調整する", image: settingsJa,
    alt: "音符の検出条件、拍子、音域フィルタ、解析モデルを選ぶ設定画面",
    steps: [
      ["音が抜けるとき", "「設定」→「Audio Score」でオンセット閾値を少し下げます。不要な短い音が多いときは、最小音符長を上げます。"],
      ["拍子や音域を合わせる", "6/8 拍子なら分子を 6、分母を 8 にします。低音を省きたい場合は音域フィルタの「低音カット」を選びます。"],
      ["反映する", "「保存」を押し、元のオーディオをもう一度解析します。保存済みの楽譜はそのまま残ります。"],
    ],
  } : {
    label: "Settings", heading: "Fine-tune the transcription", image: settingsEn,
    alt: "Note detection thresholds, meter, pitch range and model settings",
    steps: [
      ["Missing notes", "In Settings → Audio Score, lower Onset Threshold slightly. If you hear too many short notes, raise Min Note Duration."],
      ["Meter and range", "For 6/8 time, set Beats per Measure to 6 and Beat Unit to 8. Select Cut Bass under Pitch Range to exclude low notes."],
      ["Apply changes", "Select Save and analyze the original audio again. Your previous score stays in the vault."],
    ],
  };
  return mobile ? [play, open] : [open, analyze, play, settings];
}

export class GuideModal extends Modal {
  onOpen() {
    const ja = getLanguage().startsWith("ja");
    this.setTitle(ja ? "Audio Score の使い方" : "Audio Score user guide");
    this.modalEl.addClass("audio-score-guide");
    const pages = topics(ja, Platform.isMobile);
    const nav = this.contentEl.createDiv("audio-score-guide-nav");
    const body = this.contentEl.createDiv("audio-score-guide-body");
    const buttons = pages.map((topic, index) => {
      const button = nav.createEl("button", { text: topic.label });
      button.onclick = () => select(index);
      return button;
    });

    function select(index: number) {
      buttons.forEach((button, i) => button.setAttribute("aria-pressed", String(i === index)));
      const page = pages[index];
      body.empty();
      body.scrollTop = 0;
      body.createEl("h3", { text: page.heading });
      const figure = body.createEl("figure");
      const caption = figure.createEl("figcaption");
      caption.createSpan({ text: ja ? "デスクトップ版" : "Desktop" });
      const zoom = caption.createEl("button");
      const frame = figure.createDiv("audio-score-guide-frame");
      const image = frame.createEl("img", { attr: { src: page.image, alt: page.alt } });
      function setZoom(large: boolean) {
        frame.toggleClass("is-zoomed", large);
        frame.scrollLeft = 0;
        zoom.empty();
        setIcon(zoom.createSpan(), large ? "zoom-out" : "zoom-in");
        zoom.createSpan({ text: large ? (ja ? "元に戻す" : "Fit image") : (ja ? "拡大" : "Enlarge") });
      }
      setZoom(false);
      zoom.onclick = image.onclick = () => setZoom(!frame.hasClass("is-zoomed"));
      const list = body.createEl("dl");
      for (const [name, detail] of page.steps) {
        list.createEl("dt", { text: name });
        list.createEl("dd", { text: detail });
      }
    }
    select(0);
  }

  onClose() {
    this.contentEl.empty();
  }
}
