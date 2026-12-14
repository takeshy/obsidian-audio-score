export interface Translations {
  pluginName: string;
  guide: string;
  settingsTitle: string;
  // Score panel
  openScore: string;
  mobileHint: string;
  loading: string;
  analyzeHint: string;
  orDragDrop: string;
  analyze: string;
  analyzing: string;
  exportSuccess: string;
  exportError: string;
  noNotes: string;
  textExport: string;
  abort: string;
  totalNotes: string;
  duration: string;
  bpm: string;
  key: string;
  measures: string;
  clef: string;
  treble: string;
  bass: string;
  // Progress stages
  stageDecoding: string;
  stageLoadingDemucs: string;
  stageSeparating: string;
  stageLoadingModel: string;
  stageLoadingOrt: string;
  stagePitch: string;
  stageQuantizing: string;
  stageDone: string;
  // Settings
  onsetThreshold: string;
  frameThreshold: string;
  minNoteDuration: string;
  beatsPerMeasure: string;
  beatUnit: string;
  bpmOverride: string;
  bpmOverrideHint: string;
  pitchRange: string;
  pitchRangeAll: string;
  pitchRangeCutBass: string;
  pitchRangeMelody: string;
  minAmplitude: string;
  detectorType: string;
  detectorBasicPitch: string;
  detectorPianoTranscription: string;
  sourceSeparation: string;
  download: string;
  demucs: string;
  demucsHint: string;
  stemVaultHint: string;
  loadAudio: string;
  resetDefaults: string;
  save: string;
  cancel: string;
  // Errors
  errorDecode: string;
  errorAnalysis: string;
  errorNoAudio: string;
  // Current file
  currentFile: string;
  analyzeCurrentFile: string;
  // Playback
  play: string;
  stop: string;
  adjustScore: string;
  grid: string;
  originalTiming: string;
  variableTempo: string;
  sensitivity: string;
  automatic: string;
  retained: string;
  allStems: string;
  original: string;
  changeStems: string;
  thenAnalyze: string;
  cachedNotes: string;
  eta: string;
  invalidAnalysis: string;
  grandStaff: string;
  zoomIn: string;
  zoomOut: string;
  zoomReset: string;
  simplify: string;
  simplifyHint: string;
  follow: string;
  followHint: string;
  loadingPiano: string;
  pianoUnsaved: string;
  pianoFallback: string;
  // PDF export
  savePdf: string;
  savePdfSuccess: string;
  // MIDI
  midiExport: string;
  midiExportSuccess: string;
  midiSaving: string;
  midiSaveVault: string;
  saveVaultMidi: string;
  // Main view
  mainViewEmpty: string;
}

const en: Translations = {
  guide: "User guide",
  pluginName: "Audio Score",
  settingsTitle: "Audio Score Settings",
  openScore: "Open score or MIDI",
  mobileHint: "Open an .audioscore or MIDI file. To transcribe audio, use Audio Score on desktop.",
  loading: "Loading…",
  analyzeHint: "Choose Analyze in the right sidebar to create a score.",
  orDragDrop: "or drag & drop an audio file",
  analyze: "Analyze",
  analyzing: "Analyzing...",
  exportSuccess: "Exported successfully",
  exportError: "Export failed",
  noNotes: "No notes detected. Try adjusting the threshold settings.",
  textExport: "Text",
  abort: "Cancel",
  totalNotes: "Notes",
  duration: "Duration",
  bpm: "BPM",
  key: "Key",
  measures: "Measures",
  clef: "Clef",
  treble: "Treble",
  bass: "Bass",
  stageDecoding: "Decoding audio...",
  stageLoadingDemucs: "Loading Demucs WASM...",
  stageSeparating: "Separating audio...",
  stageLoadingModel: "Loading pitch model...",
  stageLoadingOrt: "Loading ONNX Runtime...",
  stagePitch: "Detecting pitch...",
  stageQuantizing: "Quantizing durations...",
  stageDone: "Analysis complete",
  onsetThreshold: "Onset Threshold",
  frameThreshold: "Frame Threshold",
  minNoteDuration: "Min Note Duration (s)",
  beatsPerMeasure: "Beats per Measure",
  beatUnit: "Beat Unit",
  bpmOverride: "BPM Override",
  bpmOverrideHint: "0 = auto-detect, 4–300 BPM",
  pitchRange: "Pitch Range",
  pitchRangeAll: "All (full range)",
  pitchRangeCutBass: "Cut Bass (C3+)",
  pitchRangeMelody: "Melody Only (C4–C7)",
  minAmplitude: "Min Amplitude (0 = off)",
  detectorType: "Analysis Model",
  detectorBasicPitch: "Basic Pitch (general)",
  detectorPianoTranscription: "Piano Transcription (piano)",
  sourceSeparation: "Source Separation (Demucs WASM)",
  download: "Download",
  demucs: "Demucs",
  demucsHint: "Separate all stems before analysis (~60 MB download on first use)",
  stemVaultHint: "Save the selected stem to your vault as a WAV file.",
  loadAudio: "Load",
  resetDefaults: "Reset to Defaults",
  save: "Save",
  cancel: "Cancel",
  errorDecode: "Failed to decode audio file",
  errorAnalysis: "Analysis error",
  errorNoAudio: "Please load an audio file first",
  currentFile: "Current file",
  analyzeCurrentFile: "Analyze",
  play: "Play",
  stop: "Stop",
  adjustScore: "Transcription options",
  grid: "Note timing",
  originalTiming: "As played",
  variableTempo: "Follow tempo (auto BPM)",
  sensitivity: "Changing sensitivity reruns the detector.",
  automatic: "Auto",
  retained: "Keep tracks",
  allStems: "All six tracks",
  original: "Original",
  changeStems: "Clear tracks and choose again",
  thenAnalyze: "Analyze after separation",
  cachedNotes: "Detected notes ready to reuse",
  eta: "About {s}s left",
  invalidAnalysis: "Check the note length, volume and sensitivity settings.",
  grandStaff: "Grand staff",
  zoomIn: "Zoom in",
  zoomOut: "Zoom out",
  zoomReset: "Reset zoom",
  simplify: "Simplify",
  simplifyHint: "Shorten overlapping notes on the staff and in the PDF. Playback stays unchanged.",
  follow: "Follow",
  followHint: "Scroll to the current measure during playback",
  loadingPiano: "Loading piano…",
  pianoUnsaved: "Piano could not be saved offline",
  pianoFallback: "Piano unavailable. Using synth.",
  savePdf: "PDF",
  savePdfSuccess: "PDF saved",
  midiExport: "MIDI",
  midiExportSuccess: "MIDI saved",
  midiSaving: "Saving MIDI...",
  midiSaveVault: "Save to vault",
  saveVaultMidi: "Save MIDI to vault",
  mainViewEmpty: "Load an audio file from the sidebar",
};

const ja: Translations = {
  guide: "使い方",
  pluginName: "Audio Score",
  settingsTitle: "Audio Score 設定",
  openScore: "楽譜・MIDIを開く",
  mobileHint: "楽譜（.audioscore）またはMIDIを選んでください。オーディオからの採譜はデスクトップ版で行えます。",
  loading: "読み込み中…",
  analyzeHint: "右サイドバーで「解析」を押すと楽譜が表示されます。",
  orDragDrop: "またはオーディオファイルをドラッグ＆ドロップ",
  analyze: "解析",
  analyzing: "解析中...",
  exportSuccess: "エクスポート成功",
  exportError: "エクスポート失敗",
  noNotes: "音符が検出されませんでした。閾値設定を調整してください。",
  textExport: "テキスト",
  abort: "中止",
  totalNotes: "音符数",
  duration: "長さ",
  bpm: "BPM",
  key: "調",
  measures: "小節数",
  clef: "音部記号",
  treble: "ト音記号",
  bass: "ヘ音記号",
  stageDecoding: "オーディオをデコード中...",
  stageLoadingDemucs: "Demucs WASM 読み込み中...",
  stageSeparating: "音源分離中...",
  stageLoadingModel: "ピッチモデル読み込み中...",
  stageLoadingOrt: "ONNX Runtime 読み込み中...",
  stagePitch: "ピッチ検出中...",
  stageQuantizing: "音価量子化中...",
  stageDone: "解析完了",
  onsetThreshold: "オンセット閾値",
  frameThreshold: "フレーム閾値",
  minNoteDuration: "最小音符長 (秒)",
  beatsPerMeasure: "拍子（分子）",
  beatUnit: "拍子（分母）",
  bpmOverride: "BPM 指定",
  bpmOverrideHint: "0 = 自動検出、4〜300 BPM",
  pitchRange: "音域フィルタ",
  pitchRangeAll: "全帯域",
  pitchRangeCutBass: "低音カット (C3以上)",
  pitchRangeMelody: "メロディのみ (C4〜C7)",
  minAmplitude: "最小振幅 (0 = 無効)",
  detectorType: "解析モデル",
  detectorBasicPitch: "Basic Pitch (汎用)",
  detectorPianoTranscription: "Piano Transcription (ピアノ専用)",
  sourceSeparation: "音源分離 (Demucs WASM)",
  download: "ダウンロード",
  demucs: "Demucs",
  demucsHint: "解析前に全ステムを分離（初回は約60MBダウンロード）",
  stemVaultHint: "選択したステムを WAV ファイルとして Vault に保存できます。",
  loadAudio: "読み込む",
  resetDefaults: "デフォルトに戻す",
  save: "保存",
  cancel: "キャンセル",
  errorDecode: "オーディオファイルのデコードに失敗しました",
  errorAnalysis: "解析エラー",
  errorNoAudio: "先にオーディオファイルを読み込んでください",
  currentFile: "現在のファイル",
  analyzeCurrentFile: "解析",
  play: "再生",
  stop: "停止",
  adjustScore: "採譜の調整",
  grid: "発音位置",
  originalTiming: "演奏どおり",
  variableTempo: "テンポ変化を追う（自動 BPM）",
  sensitivity: "検出感度を変えると再推論します。",
  automatic: "自動",
  retained: "残す音源",
  allStems: "全6パート",
  original: "原曲",
  changeStems: "分離結果をクリアして選び直す",
  thenAnalyze: "分離後に続けて解析",
  cachedNotes: "検出済みの音符を再利用できます",
  eta: "残り約 {s} 秒",
  invalidAnalysis: "音符長・音量・検出感度の設定値を確認してください。",
  grandStaff: "大譜表",
  zoomIn: "拡大",
  zoomOut: "縮小",
  zoomReset: "倍率をリセット",
  simplify: "簡略譜",
  simplifyHint: "楽譜と PDF で重なる音の余韻を短く表示します。再生は変わりません。",
  follow: "追従",
  followHint: "再生中の小節まで自動スクロール",
  loadingPiano: "ピアノ音源を準備中…",
  pianoUnsaved: "ピアノ音源を端末に保存できませんでした",
  pianoFallback: "音源を読み込めず合成音で再生中",
  savePdf: "PDF",
  savePdfSuccess: "PDF を保存しました",
  midiExport: "MIDI",
  midiExportSuccess: "MIDI を保存しました",
  midiSaving: "MIDI 保存中...",
  midiSaveVault: "Vault に保存",
  saveVaultMidi: "MIDI を Vault に保存",
  mainViewEmpty: "サイドバーからオーディオファイルを読み込んでください",
};

const translations: Record<string, Translations> = { en, ja };

export function t(locale?: string): Translations {
  if (locale && locale.startsWith("ja")) return ja;
  return translations[locale ?? "en"] ?? en;
}
