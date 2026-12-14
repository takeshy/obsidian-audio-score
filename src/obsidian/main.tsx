import * as React from "preact/compat";
import { createRoot } from "preact/compat/client";
import {
  App, FileView, FuzzySuggestModal, getLanguage, ItemView, normalizePath, Notice, Platform, Plugin, PluginSettingTab,
  requestUrl, type SettingDefinitionItem, TFile, WorkspaceLeaf,
} from "obsidian";
import { t } from "../i18n";
import { GuideModal } from "./guide";
import modelAssets from "./model-assets.json";
import { ScoreStoreContext, createScoreStore, useStore } from "../store";
import { MainView } from "../ui/MainView";
import { ScorePanel } from "../ui/ScorePanel";
import { SettingsPanel } from "../ui/SettingsPanel";

const VIEW = "audio-score-workspace";
const SIDEBAR = "audio-score-panel";
const scoreExtensions = ["audioscore", "mid", "midi"];
const audioExtensions = ["mp3", "wav", "ogg", "flac", "aac", "m4a", "webm", "wma"];
const accepted = new Set(Platform.isMobile ? scoreExtensions : [...scoreExtensions, ...audioExtensions]);
const japanese = () => getLanguage().startsWith("ja");

const panelTitle = () => japanese() ? "楽譜パネルを開く" : "Open score panel";
const notifyError = (error: unknown) => { new Notice(error instanceof Error ? error.message : String(error)); };

class SourcePicker extends FuzzySuggestModal<TFile> {
  constructor(app: App, private choose: (file: TFile) => void) {
    super(app);
    this.setPlaceholder(japanese() ? "オーディオ・楽譜・MIDI を検索…" : "Find audio, scores or MIDI…");
  }
  getItems() { return this.app.vault.getFiles().filter(file => accepted.has(file.extension.toLowerCase())); }
  getItemText(file: TFile) { return file.path; }
  onChooseItem(file: TFile) { this.choose(file); }
}

export default class AudioScorePlugin extends Plugin {
  private settingsListeners = new Set<(settings: unknown) => void>();
  private async readSettings(): Promise<Record<string, unknown>> {
    const data: unknown = await this.loadData();
    return data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : {};
  }

  readonly storage = {
    get: async (key: string) => (await this.readSettings())[key],
    set: async (key: string, value: unknown) => {
      await this.saveData({ ...await this.readSettings(), [key]: value });
      if (key === "analysisSettings") {
        for (const listener of this.settingsListeners) listener(value);
      }
      new Notice(japanese() ? "設定を保存しました。" : "Settings saved.");
    },
  };

  onload() {
    this.registerView(VIEW, leaf => new ScoreView(leaf, this, this.deviceFiles.get(leaf)));
    const ws = this.app.workspace;
    if (!Platform.isMobile) {
      this.registerView(SIDEBAR, leaf => new ScoreSidebar(leaf, this));
      this.registerEvent(ws.on("active-leaf-change", leaf => {
        if (leaf?.view instanceof ScoreView) this.select(leaf.view);
      }));
      ws.onLayoutReady(() => {
        if (this.unloaded) return;
        const active = ws.getActiveViewOfType(ScoreView);
        if (active) this.select(active);
        void this.ensureSidebar().catch(notifyError);
      });
    }
    for (const extension of scoreExtensions) {
      // Another plugin may already own one of the MIDI extensions.
      try { this.registerExtensions([extension], VIEW); }
      catch (error) { console.warn(`Audio Score: .${extension} association unavailable`, error); }
    }
    const openLabel = japanese() ? "Audio Score で開く" : "Open in Audio Score";
    const openPanel = () => {
      const file = ws.getActiveFile();
      if (Platform.isMobile || (file && accepted.has(file.extension.toLowerCase()) && !ws.getActiveViewOfType(ScoreView))) {
        void this.openScore(file).catch(notifyError);
      } else {
        this.showSidebar();
      }
    };
    this.addCommand({ id: "open", name: panelTitle(), callback: openPanel });
    this.addCommand({
      id: "open-guide", name: japanese() ? "使い方を開く" : "Open user guide",
      callback: () => this.openGuide(),
    });
    this.addRibbonIcon("music", "Audio Score", openPanel);
    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
      if (file instanceof TFile && accepted.has(file.extension.toLowerCase())) {
        menu.addItem(item => item.setTitle(openLabel).setIcon("music").onClick(() => this.openScore(file).catch(notifyError)));
      }
    }));
    if (!Platform.isMobile) this.addSettingTab(new ScoreSettings(this.app, this));
  }

  private unloaded = false;
  private sidebarOpening?: Promise<WorkspaceLeaf>;
  private selected?: ScoreView;
  // Device files are available when the tab is constructed, never in saved workspace state.
  private deviceFiles = new WeakMap<WorkspaceLeaf, File>();

  onunload() {
    this.unloaded = true;
    this.selected = undefined;
  }

  private async ensureSidebar() {
    if (this.sidebarOpening) return this.sidebarOpening;
    const ws = this.app.workspace;
    const existing = ws.getLeavesOfType(SIDEBAR)[0];
    if (existing) return existing;
    const leaf = ws.getRightLeaf(false);
    if (!leaf) return null;
    this.sidebarOpening = leaf.setViewState({ type: SIDEBAR, active: false }).then(() => leaf);
    try { return await this.sidebarOpening; }
    finally { this.sidebarOpening = undefined; }
  }

  showSidebar() {
    void this.ensureSidebar().then(leaf => {
      if (leaf && !this.unloaded) return this.app.workspace.revealLeaf(leaf);
    }).catch(notifyError);
  }

  select(view?: ScoreView) {
    if (this.unloaded || Platform.isMobile) return;
    this.selected = view;
    for (const leaf of this.app.workspace.getLeavesOfType(SIDEBAR)) {
      if (leaf.view instanceof ScoreSidebar) leaf.view.display(view);
    }
  }

  currentScore() { return this.selected; }

  release(view: ScoreView) {
    if (this.selected !== view) return;
    const next = this.app.workspace.getLeavesOfType(VIEW)
      .map(leaf => leaf.view).find((other): other is ScoreView => other instanceof ScoreView && other !== view);
    this.select(next);
  }

  pickSource() {
    new SourcePicker(this.app, file => { void this.openScore(file).catch(notifyError); }).open();
  }

  async openDevice(file: File) {
    const leaf = this.app.workspace.getLeaf("tab");
    this.deviceFiles.set(leaf, file);
    try { await leaf.setViewState({ type: VIEW, active: true }); }
    finally { this.deviceFiles.delete(leaf); }
  }

  openGuide() {
    new GuideModal(this.app).open();
  }

  private async openScore(file: TFile | null) {
    const path = file && accepted.has(file.extension.toLowerCase()) ? file.path : undefined;
    const workspace = this.app.workspace;
    const existing = workspace.getLeavesOfType(VIEW).find(leaf => leaf.getViewState().state?.file === path);
    if (existing) {
      await workspace.revealLeaf(existing);
      workspace.setActiveLeaf(existing, { focus: true });
      if (existing.view instanceof ScoreView) this.select(existing.view);
    } else {
      await workspace.getLeaf("tab").setViewState({ type: VIEW, state: { file: path }, active: true });
    }
    if (!Platform.isMobile) this.showSidebar();
  }

  apiFor(source: TFile | null) {
    const { vault } = this.app;
    const requireFile = (path: string) => {
      const file = vault.getFileByPath(path);
      if (!file) throw new Error(`File not found: ${path}`);
      return file;
    };
    const createFile = async (name: string, data: string | ArrayBuffer) => {
      const folder = source?.parent?.path ?? "/";
      const filename = name.replace(/[\\/:*?"<>|]/g, "_");
      const dot = filename.lastIndexOf(".");
      for (let index = 0; ; index++) {
        const suffix = index ? ` (${index})` : "";
        const path = normalizePath(`${folder}/${filename.slice(0, dot)}${suffix}${filename.slice(dot)}`);
        if (vault.getAbstractFileByPath(path)) continue;
        try {
          const file = typeof data === "string"
            ? await vault.create(path, data) : await vault.createBinary(path, data);
          new Notice(japanese() ? `${file.path} に保存しました。` : `Saved to ${file.path}`);
          return { id: file.path, name: file.name };
        } catch (error) {
          if (!vault.getAbstractFileByPath(path)) throw error;
        }
      }
    };
    return {
      storage: this.storage,
      openGuide: () => this.openGuide(),
      onSettingsChange: (listener: (settings: unknown) => void) => {
        this.settingsListeners.add(listener);
        return () => { this.settingsListeners.delete(listener); };
      },
      files: {
        createFile,
        readBinary: (path: string) => vault.readBinary(requireFile(path)),
        readFile: (path: string) => vault.read(requireFile(path)),
      },
      assets: {
        async fetch(name: string) {
          const asset = modelAssets.find(entry => entry.name === name);
          if (!asset) throw new Error(`Unknown model asset: ${name}`);
          return (await requestUrl(asset.url)).arrayBuffer;
        },
      },
    };
  }
}

type ScoreAPI = ReturnType<AudioScorePlugin["apiFor"]>;

function ScoreWorkspace({ api, file, panel, device, showPanel }: {
  api: ScoreAPI; file: TFile | null; panel?: HTMLElement; device?: File; showPanel: () => void;
}) {
  const { score, status } = useStore();
  const controls = <ScorePanel audioAnalysisEnabled={!!panel} api={api} language={getLanguage()}
    fileId={file?.path} fileName={file?.name} device={device} />;
  return <>
    {panel ? React.createPortal(controls, panel) : controls}
    {score && <MainView language={getLanguage()} savePdf={api.files.createFile} />}
    {panel && !score && <div className="audio-score-main-empty">
      <span>{device?.name ?? file?.name}</span>
      <span>{status || t(getLanguage()).mainViewEmpty}</span>
      <button onClick={showPanel}>{panelTitle()}</button>
    </div>}
  </>;
}

class ScoreView extends FileView {
  private root?: ReturnType<typeof createRoot>;
  // The portal target belongs to the tab. Moving it keeps analysis jobs, decoded
  // audio and form inputs alive even when the sidebar closes or changes tabs.
  readonly panel = Platform.isMobile ? undefined : createDiv("audio-score-tab-panel");

  constructor(leaf: WorkspaceLeaf, private plugin: AudioScorePlugin, private device?: File) {
    super(leaf);
    this.allowNoFile = true;
  }

  getViewType() { return VIEW; }
  getDisplayText() { return this.file?.name || this.device?.name || "Audio Score"; }
  getIcon() { return "music"; }
  canAcceptExtension(extension: string) { return accepted.has(extension.toLowerCase()); }

  async reveal() {
    await this.app.workspace.revealLeaf(this.leaf);
    this.app.workspace.setActiveLeaf(this.leaf, { focus: true });
  }

  private showPanel = () => {
    this.plugin.select(this);
    this.plugin.showSidebar();
  };

  protected async onOpen() {
    this.contentEl.addClass("audio-score-workspace");
    if (this.panel) {
      this.contentEl.addClass("audio-score-sheet");
      this.addAction("music", panelTitle(), this.showPanel);
    }
    this.mount(null, this.device);
    this.registerEvent(this.app.vault.on("modify", file => {
      if (file === this.file && file instanceof TFile) this.mount(file);
    }));
  }
  async onLoadFile(file: TFile) {
    this.mount(file);
    const ws = this.app.workspace;
    if (this.panel && ws.layoutReady && ws.getActiveViewOfType(ScoreView) === this) this.showPanel();
  }
  async onRename(file: TFile) { this.mount(file); }
  async onUnloadFile() { this.clearRoot(); }
  protected async onClose() {
    this.plugin.release(this);
    this.clearRoot();
  }

  private mount(file: TFile | null, device?: File) {
    this.clearRoot();
    this.device = device;
    const root = this.root = createRoot(this.contentEl);
    root.render(<ScoreStoreContext.Provider value={createScoreStore()}>
      <ScoreWorkspace api={this.plugin.apiFor(file)} file={file} panel={this.panel}
        device={device} showPanel={this.showPanel} />
    </ScoreStoreContext.Provider>);
    const selected = this.plugin.currentScore();
    if (this.panel && (!selected || selected === this || this.app.workspace.getActiveViewOfType(ScoreView) === this)) {
      this.plugin.select(this);
    }
  }

  private clearRoot() {
    this.root?.unmount();
    this.root = undefined;
  }
}

class ScoreSidebar extends ItemView {
  private root?: ReturnType<typeof createRoot>;
  private slot?: HTMLElement;

  constructor(leaf: WorkspaceLeaf, private plugin: AudioScorePlugin) { super(leaf); }
  getViewType() { return SIDEBAR; }
  getDisplayText() { return "Audio Score"; }
  getIcon() { return "music"; }

  protected async onOpen() {
    this.contentEl.addClass("audio-score-workspace", "audio-score-sidebar");
    this.root = createRoot(this.contentEl.createDiv("audio-score-picker"));
    this.slot = this.contentEl.createDiv();
    this.display(this.plugin.currentScore());
  }

  display(view?: ScoreView) {
    this.root?.render(<SourceControls plugin={this.plugin} view={view} />);
    if (this.slot && this.slot.firstChild !== view?.panel) {
      this.slot.replaceChildren(...(view?.panel ? [view.panel] : []));
      this.contentEl.scrollTop = 0;
    }
  }

  protected async onClose() {
    this.slot?.empty();
    this.root?.unmount();
  }
}

function SourceControls({ plugin, view }: { plugin: AudioScorePlugin; view?: ScoreView }) {
  const i = t(getLanguage());
  const input = React.useRef<HTMLInputElement>(null);
  const load = (file?: File) => { if (file) void plugin.openDevice(file).catch(notifyError); };
  return <>
    <div className="audio-score-header">
      <h2>{i.pluginName}</h2>
      <button className="audio-score-btn audio-score-btn-sm" onClick={() => plugin.openGuide()}>{i.guide}</button>
    </div>
    <div className="audio-score-input-section"
      onDragOver={event => { event.preventDefault(); event.stopPropagation(); }}
      onDrop={event => {
        event.preventDefault();
        event.stopPropagation();
        load(event.dataTransfer?.files[0]);
      }}>
      <button className="audio-score-btn mod-cta audio-score-load-btn" onClick={() => plugin.pickSource()}>
        {japanese() ? "Vault から開く" : "Open from vault"}
      </button>
      <input ref={input} type="file" accept="audio/*,.mid,.midi,.audioscore" hidden
        onChange={event => { load(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />
      <button className="audio-score-btn audio-score-load-btn" onClick={() => input.current?.click()}>
        {japanese() ? "端末から開く" : "Open from device"}
      </button>
      <p className="audio-score-hint">{i.orDragDrop}</p>
    </div>
    {view && <button className="audio-score-target" title={japanese() ? "楽譜タブを表示" : "Show score tab"}
      onClick={() => { void view.reveal().catch(notifyError); }}>{view.file?.path || view.getDisplayText()}</button>}
  </>;
}

class ScoreSettings extends PluginSettingTab {
  private root?: ReturnType<typeof createRoot>;
  constructor(app: App, private audioScore: AudioScorePlugin) {
    super(app, audioScore);
  }

  // Search indexes the whole form, whose fields are saved together.
  getSettingDefinitions(): SettingDefinitionItem[] {
    const language = getLanguage();
    const i = t(language);
    return [{
      name: i.settingsTitle,
      aliases: [i.onsetThreshold, i.frameThreshold, i.minNoteDuration, i.beatsPerMeasure,
        i.beatUnit, i.pitchRange, i.minAmplitude, i.detectorType, "Basic Pitch", "Piano Transcription"],
      render: setting => {
        setting.setClass("audio-score-settings-row");
        const root = createRoot(setting.controlEl);
        root.render(<SettingsPanel api={this.audioScore} language={language} embedded />);
        return () => root.unmount();
      },
    }];
  }

  // Obsidian versions before 1.13 render the same form via display().
  display() {
    this.hide();
    this.root = createRoot(this.containerEl);
    this.root.render(<SettingsPanel api={this.audioScore} language={getLanguage()} />);
  }
  hide() {
    this.root?.unmount();
    this.root = undefined;
  }
}
