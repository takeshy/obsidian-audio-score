import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { App, PluginManifest } from "obsidian";
import AudioScorePlugin from "./main";

interface TestView {
  panel?: HTMLElement;
  onOpen(): Promise<void>;
  onClose(): Promise<void>;
}

const host = vi.hoisted(() => ({
  platform: { isMobile: false },
  workspace: {
    on: vi.fn<(event: string, cb: (leaf: { view: object }) => void) => void>(),
    onLayoutReady: vi.fn<(cb: () => void) => void>(), getActiveViewOfType: vi.fn(), getActiveFile: vi.fn(),
    getRightLeaf: vi.fn(), getLeaf: vi.fn(), getLeavesOfType: vi.fn(), revealLeaf: vi.fn(),
  },
  registerView: vi.fn<(id: string, create: (leaf: object) => TestView) => void>(),
  addCommand: vi.fn<(command: { id: string; callback: () => void }) => void>(),
  addRibbonIcon: vi.fn<(icon: string, name: string, click: () => void) => void>(),
  slot: {
    firstChild: null as HTMLElement | null,
    replaceChildren(child?: HTMLElement) { host.slot.firstChild = child ?? null; },
    empty() { host.slot.firstChild = null; },
  },
}));

vi.mock("preact/compat/client", () => ({
  createRoot: () => ({ render: vi.fn(), unmount: vi.fn() }),
}));
vi.mock("obsidian", () => ({
  Plugin: class {
    app = { workspace: host.workspace };
    registerView = host.registerView;
    addCommand = host.addCommand;
    addRibbonIcon = host.addRibbonIcon;
    registerEvent() {}
    registerExtensions() {}
    addSettingTab() {}
  },
  Platform: host.platform,
  FileView: class {},
  ItemView: class {
    contentEl = { addClass: vi.fn(), createDiv: () => host.slot };
  },
  getLanguage: () => "en",
  FuzzySuggestModal: class {}, PluginSettingTab: class {}, Modal: class {},
}));

const panel = "audio-score-panel";
const score = "audio-score-workspace";
const ws = host.workspace;

function start() {
  const plugin = new AudioScorePlugin({} as App, {} as PluginManifest);
  plugin.onload();
  return plugin;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("createDiv", () => ({}));
  host.slot.empty();
  host.platform.isMobile = false;
  ws.getLeavesOfType.mockReturnValue([]);
  ws.getActiveFile.mockReturnValue(null);
});
afterEach(() => vi.unstubAllGlobals());

it("shares one right leaf across startup, ribbon and command without opening an empty score", async () => {
  const leaf = { setViewState: vi.fn().mockResolvedValue(undefined) };
  ws.getRightLeaf.mockReturnValue(leaf);
  start();
  ws.onLayoutReady.mock.calls[0][0]();
  host.addRibbonIcon.mock.calls[0][2]();
  host.addCommand.mock.calls.find(([cmd]) => cmd.id === "open")![0].callback();
  await vi.waitFor(() => expect(ws.revealLeaf).toHaveBeenCalledWith(leaf));
  expect(ws.getRightLeaf).toHaveBeenCalledExactlyOnceWith(false);
  expect(leaf.setViewState).toHaveBeenCalledExactlyOnceWith({ type: panel, active: false });
  expect(ws.getLeaf).not.toHaveBeenCalled();
});

it("moves the same controls back to the sidebar after a tab switch, note or sidebar close", async () => {
  const plugin = start();
  const makeView = host.registerView.mock.calls.find(([id]) => id === score)![1];
  const makeSidebar = host.registerView.mock.calls.find(([id]) => id === panel)![1];
  const a = makeView({}), b = makeView({});
  const sidebar = makeSidebar({});
  ws.getLeavesOfType.mockImplementation(type => type === panel ? [{ view: sidebar }] : [{ view: a }, { view: b }]);
  await sidebar.onOpen();
  const activate = ws.on.mock.calls.find(([event]) => event === "active-leaf-change")![1];
  activate({ view: a });
  expect(host.slot.firstChild).toBe(a.panel);
  activate({ view: b });
  activate({ view: {} });
  expect(plugin.currentScore()).toBe(b);
  expect(host.slot.firstChild).toBe(b.panel);
  await sidebar.onClose();
  const reopened = makeSidebar({});
  ws.getLeavesOfType.mockImplementation(type => type === panel ? [{ view: reopened }] : [{ view: a }]);
  await reopened.onOpen();
  expect(host.slot.firstChild).toBe(b.panel);
  await b.onClose();
  expect(host.slot.firstChild).toBe(a.panel);
  ws.getLeavesOfType.mockImplementation(type => type === panel ? [{ view: reopened }] : []);
  await a.onClose();
  expect(host.slot.firstChild).toBeNull();
});

it("keeps the combined mobile tab and never requests a sidebar", () => {
  host.platform.isMobile = true;
  const leaf = { setViewState: vi.fn().mockResolvedValue(undefined) };
  ws.getLeaf.mockReturnValue(leaf);
  start();
  host.addRibbonIcon.mock.calls[0][2]();
  expect(host.registerView.mock.calls.map(([id]) => id)).toEqual([score]);
  expect(leaf.setViewState).toHaveBeenCalledWith({ type: score, state: { file: undefined }, active: true });
  expect(ws.getRightLeaf).not.toHaveBeenCalled();
});
