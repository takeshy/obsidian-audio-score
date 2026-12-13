import * as React from "preact/compat";
import type { ScoreData, ChordAnnotation } from "./types";
import type { PlaybackHandle } from "./core/player";

export interface StoreState {
  score: ScoreData | null;
  chordAnnotations: ChordAnnotation[];
  exportBase: string;
  status: string;
  playbackHandle: PlaybackHandle | null;
}

export function createScoreStore() {
  let state: StoreState = { score: null, chordAnnotations: [], exportBase: "", status: "", playbackHandle: null };
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    setState: (partial: Partial<StoreState>) => {
      state = { ...state, ...partial };
      for (const listener of listeners) listener();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

// Each Obsidian tab owns its score and playback state.
export const ScoreStoreContext = React.createContext(createScoreStore());

export function useStore() {
  const store = React.useContext(ScoreStoreContext);
  const snapshot = React.useSyncExternalStore(store.subscribe, store.getState);
  return { ...snapshot, setState: store.setState, getState: store.getState };
}
