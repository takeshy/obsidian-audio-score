import * as React from "preact/compat";
import type { AnalysisSettings } from "../types";
import type { Translations } from "../i18n";
import { keySignature } from "../core/musicTheory";

export function AnalysisOptions({ i, settings, change, disabled, manualTempo }: {
  i: Translations;
  settings: AnalysisSettings;
  change: (next: AnalysisSettings) => void;
  disabled: boolean;
  manualTempo: boolean;
}) {
  const update = (patch: Partial<AnalysisSettings>) => change({ ...settings, ...patch });
  const piano = settings.detectorType === "piano_transcription";
  return <details className="audio-score-options">
    <summary>{i.adjustScore}</summary>
    <fieldset disabled={disabled}>
      <label>{i.key}
        <select value={settings.keyOverride} onChange={e => update({ keyOverride: Number(e.currentTarget.value) })}>
          <option value={-1}>{i.automatic}</option>
          {Array.from({ length: 24 }, (_, n) => {
            const key = keySignature(n % 12, n < 12 ? "major" : "minor");
            return <option key={n} value={n}>{key.root} {key.mode}</option>;
          })}
        </select>
      </label>
      <label>{i.beatsPerMeasure}
        <select value={settings.beatsPerMeasure} onChange={e => update({ beatsPerMeasure: Number(e.currentTarget.value) })}>
          {Array.from({ length: 12 }, (_, n) => <option key={n} value={n + 1}>{n + 1}</option>)}
        </select>
      </label>
      <label>{i.beatUnit}
        <select value={settings.beatUnit} onChange={e => update({ beatUnit: Number(e.currentTarget.value) })}>
          {[2, 4, 8].map(n => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      <label>{i.grid}
        <select value={settings.subdivisions} onChange={e => update({ subdivisions: Number(e.currentTarget.value) as 0 | 4 | 8 })}>
          <option value={0}>{i.originalTiming}</option>
          <option value={4}>1/16</option>
          <option value={8}>1/32</option>
        </select>
      </label>
      <label>{i.variableTempo}
        <input type="checkbox" disabled={manualTempo} checked={!manualTempo && settings.adaptiveTempo}
          onChange={e => update({ adaptiveTempo: e.currentTarget.checked })} />
      </label>
      <label>{i.pitchRange}
        <select value={settings.pitchRange}
          onChange={e => update({ pitchRange: e.currentTarget.value as AnalysisSettings["pitchRange"] })}>
          <option value="all">{i.pitchRangeAll}</option>
          <option value="cut_bass">{i.pitchRangeCutBass}</option>
          <option value="melody">{i.pitchRangeMelody}</option>
        </select>
      </label>
      <label>{i.minNoteDuration}
        <input type="number" min={0.01} max={1} step={0.01} value={settings.minNoteDuration}
          onChange={e => update({ minNoteDuration: Number(e.currentTarget.value) })} />
      </label>
      <label>{i.minAmplitude}
        <input type="number" min={0} max={1} step={0.01} value={settings.minAmplitude}
          onChange={e => update({ minAmplitude: Number(e.currentTarget.value) })} />
      </label>
      <small>{i.sensitivity}</small>
      <label>{i.onsetThreshold}
        <input type="number" min={piano ? 0.05 : 0} max={1} step={0.05}
          value={piano ? settings.pianoOnset : settings.onsetThreshold}
          onChange={e => update({ [piano ? "pianoOnset" : "onsetThreshold"]: Number(e.currentTarget.value) })} />
      </label>
      <label>{i.frameThreshold}
        <input type="number" min={piano ? 0.05 : 0} max={1} step={0.05}
          value={piano ? settings.pianoFrame : settings.frameThreshold}
          onChange={e => update({ [piano ? "pianoFrame" : "frameThreshold"]: Number(e.currentTarget.value) })} />
      </label>
    </fieldset>
  </details>;
}
