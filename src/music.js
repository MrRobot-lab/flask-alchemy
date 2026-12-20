import { getLevelConfig } from './engine.js';

/**
 * Generative Ambient Soundtrack Engine for "Алхимия Колб" (Flask Alchemy).
 *
 * 100% procedural Web Audio API synthesis (zero external audio assets):
 * - Studio master chain: Warm low-shelf -> Silky high-shelf -> Air lowpass ->
 *   Shared 2.9s Stereo Velvet Hall ConvolverNode -> Gentle mastering compressor.
 * - Per-theme spatial bus: 2.2s silky crossfade, tempo-synced stereo ping-pong
 *   delay with damped feedback, and an LFO-modulated breathing analog pad filter.
 * - Expressive acoustic-electronic instruments: Felt Piano (with soft hammer
 *   transient & velocity-sensitive filter), Velvet Rhodes, Breathing Silk Pad,
 *   Crystalline Glass Harp, Kalimba / Music Box, Concert Harp, Soft Marimba,
 *   Warm Cello / Upright Bass (with smooth legato glide), and Wind-Chime Bloom.
 * - 8 distinct themes x 4 organic variations = 32 evolving musical moods, each
 *   unfolding over a 16-bar A-B-A'-C dynamic arc with call-and-response motifs,
 *   breathing rests, and graceful voice-leading.
 */

const FLOOR = 0.00001;
const DEFAULT_VOLUME = 0.24;
const CROSSFADE_SEC = 2.2;
const STOP_FADE_SEC = 0.14;
const SCHEDULE_INTERVAL_MS = 110;
const LOOKAHEAD_SEC = 0.38;

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const midiToHz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

function safeFreq(hz, fallback = 440) {
  return Number.isFinite(hz) ? clamp(hz, 24, 16000) : fallback;
}

function safeGain(g, min = FLOOR) {
  return Number.isFinite(g) ? clamp(g, min, 1.0) : min;
}

function safePan(p) {
  return Number.isFinite(p) ? clamp(p, -1, 1) : 0;
}

function humanize(jitterSec = 0.008) {
  return (Math.random() * 2 - 1) * jitterSec;
}

// ============================================================================
// 1. LUSH OPEN-VOICING CHORD LIBRARY (MIDI pitches, bass separated from pad)
// ============================================================================
const CHORDS = {
  // Sunlit Apothecary (D major / D Lydian warmth)
  Dmaj9:     { bass: 38, pad: [50, 57, 61, 64], tones: [62, 64, 66, 69, 73] },
  Gmaj9:     { bass: 43, pad: [50, 54, 59, 64], tones: [62, 66, 67, 71, 74] },
  Gmaj7s11:  { bass: 43, pad: [50, 59, 61, 66], tones: [61, 66, 67, 71, 74] },
  Bm9:       { bass: 47, pad: [50, 57, 61, 66], tones: [61, 62, 66, 69, 73] },
  A6add9:    { bass: 45, pad: [52, 57, 61, 66], tones: [61, 64, 66, 69, 73] },
  Em9:       { bass: 40, pad: [52, 55, 59, 66], tones: [62, 64, 66, 67, 71] },
  Fsm7:      { bass: 42, pad: [52, 57, 61, 64], tones: [61, 64, 66, 69, 73] },

  // Emerald Conservatory (F Lydian lushness)
  Fmaj9:     { bass: 41, pad: [53, 57, 60, 64], tones: [60, 64, 65, 67, 69, 72] },
  Fmaj7s11:  { bass: 41, pad: [53, 57, 64, 71], tones: [64, 65, 69, 71, 72, 76] },
  G6add9:    { bass: 43, pad: [52, 57, 59, 62], tones: [62, 64, 67, 69, 71, 74] },
  Am9:       { bass: 45, pad: [52, 55, 59, 64], tones: [60, 64, 67, 69, 71, 76] },
  Cmaj9:     { bass: 36, pad: [52, 55, 59, 62], tones: [60, 62, 64, 67, 71, 74] },
  Dm9:       { bass: 38, pad: [53, 57, 60, 64], tones: [60, 62, 64, 65, 69, 72] },
  Em7:       { bass: 40, pad: [52, 55, 59, 62], tones: [62, 64, 67, 71, 74] },

  // Crystal Prism (A major / F#m9 crystalline shimmer)
  Amaj9:     { bass: 45, pad: [52, 56, 61, 64], tones: [61, 64, 68, 69, 71, 76] },
  Fsm9:      { bass: 42, pad: [52, 57, 61, 68], tones: [61, 64, 66, 68, 69, 73] },
  Dmaj9Lyd:  { bass: 38, pad: [52, 57, 61, 66], tones: [61, 62, 66, 68, 69, 73] },
  Esus4_9:   { bass: 40, pad: [52, 57, 59, 66], tones: [61, 64, 66, 68, 71, 76] },
  Csm7:      { bass: 49, pad: [56, 59, 64, 68], tones: [61, 64, 68, 71, 76] },
  Bm11:      { bass: 47, pad: [54, 57, 62, 64], tones: [61, 62, 64, 66, 69, 73] },

  // Twilight Observatory (A Dorian / G maj7 cosmic stillness)
  Am11:      { bass: 45, pad: [52, 55, 60, 62], tones: [60, 62, 64, 67, 69, 72] },
  Dadd9:     { bass: 38, pad: [52, 57, 62, 66], tones: [62, 64, 66, 69, 74] },
  Gmaj9Obs:  { bass: 43, pad: [50, 57, 59, 66], tones: [62, 66, 67, 69, 71, 74] },
  Cmaj7s11:  { bass: 36, pad: [52, 59, 62, 66], tones: [60, 62, 64, 66, 67, 71] },
  Em11:      { bass: 40, pad: [50, 55, 59, 64], tones: [62, 64, 67, 69, 71, 74] },
  Bm7Obs:    { bass: 47, pad: [54, 57, 62, 66], tones: [62, 64, 66, 69, 71, 74] },

  // Evening Elixir (Eb major / C min9 cozy study)
  Ebmaj9:    { bass: 39, pad: [51, 58, 62, 65], tones: [62, 63, 65, 67, 70, 74] },
  Cm9:       { bass: 36, pad: [51, 55, 58, 62], tones: [60, 62, 63, 67, 70, 74] },
  Abmaj9:    { bass: 44, pad: [51, 55, 60, 63], tones: [60, 63, 65, 67, 70, 72] },
  Fm9:       { bass: 41, pad: [51, 55, 60, 65], tones: [60, 63, 65, 67, 70, 72] },
  Bb13sus:   { bass: 46, pad: [51, 55, 58, 60], tones: [60, 62, 63, 65, 67, 70] },
  Gm9:       { bass: 43, pad: [50, 53, 58, 62], tones: [62, 65, 67, 69, 70, 74] },

  // Deep Mystery (E minor / Dorian resonant sanctuary)
  Em9Mys:    { bass: 40, pad: [50, 55, 59, 66], tones: [62, 64, 66, 67, 71, 74] },
  Cmaj9Mys:  { bass: 36, pad: [50, 55, 59, 64], tones: [60, 62, 64, 67, 71, 74] },
  Am9Mys:    { bass: 45, pad: [52, 55, 60, 67], tones: [60, 62, 64, 67, 69, 71] },
  Bm7Mys:    { bass: 47, pad: [54, 57, 62, 66], tones: [62, 64, 66, 69, 71, 74] },
  D6_9:      { bass: 38, pad: [52, 57, 59, 66], tones: [62, 64, 66, 69, 71, 74] },
  Gmaj7Mys:  { bass: 43, pad: [50, 55, 59, 66], tones: [62, 66, 67, 71, 74] },

  // Clockwork Precision (G Mixolydian / crisp luminous harmony)
  Gadd9:     { bass: 43, pad: [50, 55, 59, 62], tones: [62, 64, 67, 69, 71, 74] },
  Fmaj9Clk:  { bass: 41, pad: [52, 57, 60, 64], tones: [60, 62, 64, 65, 69, 72] },
  Cadd9:     { bass: 48, pad: [52, 55, 60, 62], tones: [60, 62, 64, 67, 72, 74] },
  Dsus4Clk:  { bass: 38, pad: [50, 55, 57, 62], tones: [60, 62, 64, 67, 69, 74] },
  Dm9Clk:    { bass: 38, pad: [53, 57, 60, 64], tones: [60, 62, 64, 65, 69, 72] },
  Am7Clk:    { bass: 45, pad: [52, 55, 60, 64], tones: [60, 62, 64, 67, 69, 72] },

  // Master Sanctum (Bb major / G minor noble orchestral cathedral)
  Bbmaj9:    { bass: 46, pad: [53, 58, 62, 65], tones: [60, 62, 65, 69, 70, 74] },
  Ebmaj7s11: { bass: 39, pad: [53, 55, 58, 62], tones: [62, 63, 65, 67, 69, 70] },
  Gm9Snc:    { bass: 43, pad: [50, 53, 58, 62], tones: [62, 65, 67, 69, 70, 74] },
  F6add9:    { bass: 41, pad: [50, 55, 57, 60], tones: [60, 62, 65, 67, 69, 72] },
  Cm11Snc:   { bass: 36, pad: [51, 55, 58, 65], tones: [60, 62, 63, 65, 67, 70] },
  Dm7Snc:    { bass: 38, pad: [53, 57, 60, 65], tones: [60, 62, 65, 69, 72] },
};

// ============================================================================
// 2. EIGHT DISTINCT THEMES x FOUR COMPOSED VARIATIONS (32 MUSICAL MOODS)
//    Motif entries: [beatOffset (0..7.5 across 2 bars), scaleStep, durBeats, vel]
// ============================================================================
const THEMES = [
  {
    id: 'sunlit',
    nameRu: 'Утренняя мастерская',
    nameEn: 'Sunlit Apothecary',
    tempoBpm: 66,
    scale: [62, 64, 66, 67, 69, 71, 73, 74, 76, 78, 81], // D major / warm bright range
    padTone: { minHz: 420, maxHz: 1380, lfoHz: 0.085, warmth: 'warm', wet: 0.44, delayWet: 0.24 },
    voices: { lead: 'feltPiano', counter: 'pluckedHarp', accent: 'glassHarp', bass: 'celloBass' },
    progressions: [
      ['Dmaj9', 'Gmaj9', 'Bm9', 'A6add9'],
      ['Gmaj9', 'A6add9', 'Fsm7', 'Bm9'],
      ['Dmaj9', 'Gmaj7s11', 'Em9', 'A6add9'],
      ['Bm9', 'Gmaj9', 'Dmaj9', 'A6add9'],
    ],
    calls: [
      [[0.0, 2, 1.8, 0.88], [1.5, 4, 1.4, 0.78], [3.0, 5, 2.2, 0.86], [5.5, 4, 1.6, 0.72]],
      [[0.5, 4, 1.5, 0.84], [2.0, 6, 1.8, 0.90], [4.0, 5, 1.6, 0.80], [6.0, 2, 2.0, 0.74]],
      [[0.0, 0, 2.0, 0.82], [2.0, 2, 1.2, 0.76], [3.5, 4, 1.8, 0.88], [5.5, 6, 2.2, 0.84]],
      [[1.0, 5, 1.6, 0.86], [2.5, 4, 1.4, 0.76], [4.0, 2, 2.2, 0.82], [6.5, 1, 1.4, 0.70]],
    ],
    answers: [
      [[0.0, 6, 1.6, 0.84], [1.5, 5, 1.5, 0.78], [3.0, 4, 2.0, 0.82], [5.5, 2, 2.4, 0.74]],
      [[0.5, 5, 1.4, 0.80], [2.0, 4, 1.8, 0.84], [4.0, 2, 1.8, 0.78], [6.0, 0, 2.2, 0.72]],
      [[0.0, 7, 2.0, 0.88], [2.5, 6, 1.4, 0.78], [4.0, 4, 2.4, 0.82]],
      [[0.5, 4, 1.8, 0.82], [2.5, 2, 1.6, 0.76], [4.5, 1, 1.5, 0.74], [6.0, 2, 2.0, 0.76]],
    ],
  },
  {
    id: 'conservatory',
    nameRu: 'Изумрудная оранжерея',
    nameEn: 'Emerald Conservatory',
    tempoBpm: 62,
    scale: [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 79], // F Lydian (C-D-E-F-G-A-B)
    padTone: { minHz: 390, maxHz: 1260, lfoHz: 0.072, warmth: 'lush', wet: 0.48, delayWet: 0.27 },
    voices: { lead: 'rhodes', counter: 'kalimba', accent: 'glassHarp', bass: 'celloBass' },
    progressions: [
      ['Fmaj9', 'G6add9', 'Am9', 'Cmaj9'],
      ['Fmaj7s11', 'Em7', 'Dm9', 'Cmaj9'],
      ['Dm9', 'Cmaj9', 'G6add9', 'Fmaj7s11'],
      ['Fmaj9', 'Am9', 'G6add9', 'Dm9'],
    ],
    calls: [
      [[0.0, 3, 2.2, 0.86], [2.5, 5, 1.5, 0.80], [4.0, 6, 2.4, 0.88], [6.5, 5, 1.4, 0.72]],
      [[0.5, 5, 1.8, 0.84], [2.5, 7, 1.8, 0.88], [4.5, 6, 1.6, 0.78], [6.0, 4, 2.0, 0.74]],
      [[0.0, 2, 1.6, 0.80], [1.5, 5, 1.6, 0.84], [3.0, 7, 2.2, 0.90], [5.5, 6, 2.0, 0.78]],
      [[1.0, 6, 2.0, 0.86], [3.0, 5, 1.5, 0.78], [5.0, 4, 2.4, 0.82]],
    ],
    answers: [
      [[0.0, 7, 1.8, 0.85], [2.0, 6, 1.5, 0.78], [3.5, 5, 1.8, 0.80], [5.5, 4, 2.4, 0.74]],
      [[0.5, 6, 1.6, 0.82], [2.0, 5, 1.6, 0.78], [4.0, 3, 2.4, 0.80]],
      [[0.0, 8, 2.0, 0.86], [2.5, 7, 1.4, 0.78], [4.0, 5, 2.0, 0.80], [6.0, 3, 2.0, 0.72]],
      [[0.5, 5, 1.6, 0.82], [2.5, 4, 1.6, 0.76], [4.5, 2, 2.6, 0.78]],
    ],
  },
  {
    id: 'prism',
    nameRu: 'Хрустальная призма',
    nameEn: 'Crystal Prism',
    tempoBpm: 68,
    scale: [61, 64, 66, 68, 69, 71, 73, 76, 78, 80, 81], // A major crystalline register
    padTone: { minHz: 480, maxHz: 1520, lfoHz: 0.095, warmth: 'airy', wet: 0.50, delayWet: 0.30 },
    voices: { lead: 'glassHarp', counter: 'musicBox', accent: 'pluckedHarp', bass: 'celloBass' },
    progressions: [
      ['Amaj9', 'Fsm9', 'Dmaj9Lyd', 'Esus4_9'],
      ['Dmaj9Lyd', 'Csm7', 'Bm11', 'Amaj9'],
      ['Fsm9', 'Dmaj9Lyd', 'Amaj9', 'Esus4_9'],
      ['Amaj9', 'Csm7', 'Fsm9', 'Dmaj9Lyd'],
    ],
    calls: [
      [[0.0, 4, 2.0, 0.84], [2.0, 6, 1.6, 0.80], [3.5, 7, 2.4, 0.88], [6.0, 6, 1.8, 0.74]],
      [[0.5, 6, 1.5, 0.82], [2.0, 8, 1.8, 0.88], [4.0, 7, 1.8, 0.80], [6.0, 5, 2.0, 0.74]],
      [[0.0, 3, 1.8, 0.80], [2.0, 5, 1.4, 0.78], [3.5, 6, 2.0, 0.86], [6.0, 8, 2.0, 0.82]],
      [[1.0, 7, 1.8, 0.86], [3.0, 6, 1.6, 0.78], [5.0, 4, 2.4, 0.80]],
    ],
    answers: [
      [[0.0, 8, 1.6, 0.84], [1.5, 7, 1.6, 0.78], [3.5, 5, 2.0, 0.80], [5.5, 4, 2.4, 0.72]],
      [[0.5, 7, 1.6, 0.82], [2.5, 6, 1.8, 0.78], [4.5, 4, 2.6, 0.78]],
      [[0.0, 9, 2.0, 0.86], [2.5, 7, 1.6, 0.80], [4.5, 6, 1.6, 0.76], [6.0, 4, 2.0, 0.72]],
      [[0.5, 6, 1.8, 0.82], [2.5, 5, 1.5, 0.76], [4.0, 3, 2.6, 0.76]],
    ],
  },
  {
    id: 'twilight_rain',
    nameRu: 'Вечерний эликсир',
    nameEn: 'Evening Elixir',
    tempoBpm: 60,
    scale: [60, 62, 63, 65, 67, 70, 72, 74, 75, 77, 79], // Eb major / C minor 9 cozy
    padTone: { minHz: 340, maxHz: 1120, lfoHz: 0.068, warmth: 'velvet', wet: 0.46, delayWet: 0.25 },
    voices: { lead: 'feltPiano', counter: 'rhodes', accent: 'kalimba', bass: 'celloBass' },
    progressions: [
      ['Ebmaj9', 'Cm9', 'Abmaj9', 'Bb13sus'],
      ['Cm9', 'Gm9', 'Abmaj9', 'Fm9'],
      ['Abmaj9', 'Bb13sus', 'Gm9', 'Cm9'],
      ['Ebmaj9', 'Fm9', 'Gm9', 'Abmaj9'],
    ],
    calls: [
      [[0.0, 4, 2.2, 0.84], [2.5, 5, 1.4, 0.76], [4.0, 6, 2.4, 0.86], [6.5, 4, 1.5, 0.72]],
      [[0.5, 2, 1.8, 0.82], [2.5, 4, 1.8, 0.86], [4.5, 5, 2.0, 0.82], [6.5, 3, 1.4, 0.70]],
      [[0.0, 6, 2.0, 0.86], [2.0, 5, 1.5, 0.78], [3.5, 4, 2.2, 0.82], [6.0, 2, 2.0, 0.74]],
      [[1.0, 4, 1.8, 0.82], [3.0, 6, 1.8, 0.86], [5.0, 7, 2.4, 0.84]],
    ],
    answers: [
      [[0.0, 7, 1.8, 0.84], [2.0, 6, 1.6, 0.78], [4.0, 4, 2.0, 0.80], [6.0, 2, 2.2, 0.72]],
      [[0.5, 5, 1.8, 0.82], [2.5, 4, 1.6, 0.76], [4.5, 2, 2.6, 0.76]],
      [[0.0, 5, 1.6, 0.80], [2.0, 4, 1.6, 0.76], [3.5, 3, 1.8, 0.78], [5.5, 2, 2.4, 0.74]],
      [[0.5, 6, 1.8, 0.84], [2.5, 5, 1.6, 0.78], [4.5, 4, 2.6, 0.76]],
    ],
  },
  {
    id: 'observatory',
    nameRu: 'Звёздная обсерватория',
    nameEn: 'Twilight Observatory',
    tempoBpm: 56,
    scale: [59, 60, 62, 64, 66, 67, 69, 71, 72, 74, 76], // A Dorian / G maj7 cosmic
    padTone: { minHz: 330, maxHz: 1180, lfoHz: 0.06, warmth: 'deep', wet: 0.54, delayWet: 0.31 },
    voices: { lead: 'feltPiano', counter: 'musicBox', accent: 'glassHarp', bass: 'celloBass' },
    progressions: [
      ['Am11', 'Dadd9', 'Gmaj9Obs', 'Cmaj7s11'],
      ['Cmaj7s11', 'Em11', 'Bm7Obs', 'Am11'],
      ['Am11', 'Gmaj9Obs', 'Dadd9', 'Em11'],
      ['Em11', 'Cmaj7s11', 'Gmaj9Obs', 'Dadd9'],
    ],
    calls: [
      [[0.0, 3, 2.6, 0.84], [3.0, 5, 2.0, 0.82], [5.5, 6, 2.4, 0.86]],
      [[0.5, 6, 2.0, 0.84], [2.5, 7, 2.0, 0.88], [5.0, 5, 2.6, 0.78]],
      [[0.0, 2, 2.2, 0.80], [2.5, 3, 1.8, 0.78], [4.5, 6, 2.8, 0.86]],
      [[1.0, 7, 2.4, 0.86], [3.5, 6, 1.8, 0.78], [5.5, 4, 2.4, 0.76]],
    ],
    answers: [
      [[0.0, 7, 2.2, 0.84], [2.5, 5, 2.0, 0.78], [5.0, 3, 2.8, 0.74]],
      [[0.5, 6, 2.0, 0.82], [3.0, 4, 2.0, 0.78], [5.5, 2, 2.4, 0.72]],
      [[0.0, 8, 2.2, 0.86], [2.5, 7, 1.8, 0.78], [4.5, 5, 2.8, 0.76]],
      [[1.0, 5, 2.0, 0.80], [3.5, 3, 2.0, 0.76], [5.5, 2, 2.4, 0.72]],
    ],
  },
  {
    id: 'mystery',
    nameRu: 'Тайна глубин',
    nameEn: 'Deep Mystery',
    tempoBpm: 52,
    scale: [59, 60, 62, 64, 66, 67, 69, 71, 74, 76, 78], // E natural minor / Dorian
    padTone: { minHz: 300, maxHz: 1020, lfoHz: 0.055, warmth: 'deep', wet: 0.56, delayWet: 0.34 },
    voices: { lead: 'glassHarp', counter: 'kalimba', accent: 'musicBox', bass: 'celloBass' },
    progressions: [
      ['Em9Mys', 'Cmaj9Mys', 'Am9Mys', 'Bm7Mys'],
      ['Cmaj9Mys', 'D6_9', 'Em9Mys', 'Gmaj7Mys'],
      ['Em9Mys', 'Bm7Mys', 'Cmaj9Mys', 'Am9Mys'],
      ['Am9Mys', 'Em9Mys', 'D6_9', 'Bm7Mys'],
    ],
    calls: [
      [[0.0, 3, 3.0, 0.82], [3.5, 4, 2.2, 0.80], [6.0, 5, 2.0, 0.84]],
      [[0.5, 7, 2.6, 0.84], [3.5, 6, 2.0, 0.78], [5.5, 4, 2.4, 0.76]],
      [[0.0, 5, 2.4, 0.82], [3.0, 7, 2.2, 0.86], [5.5, 8, 2.4, 0.82]],
      [[1.0, 4, 2.4, 0.80], [4.0, 3, 2.8, 0.78]],
    ],
    answers: [
      [[0.5, 7, 2.2, 0.82], [3.0, 5, 2.2, 0.78], [5.5, 3, 2.6, 0.74]],
      [[0.0, 6, 2.4, 0.80], [3.0, 4, 2.0, 0.76], [5.5, 3, 2.4, 0.72]],
      [[0.5, 7, 2.4, 0.84], [3.5, 6, 2.0, 0.78], [6.0, 5, 2.0, 0.74]],
      [[0.0, 5, 2.2, 0.80], [2.5, 4, 2.0, 0.76], [5.0, 2, 2.8, 0.74]],
    ],
  },
  {
    id: 'clockwork',
    nameRu: 'Точный расчёт',
    nameEn: 'Clockwork Precision',
    tempoBpm: 74,
    scale: [60, 62, 64, 65, 67, 69, 71, 72, 74, 76, 79], // G Mixolydian / bright logic
    padTone: { minHz: 440, maxHz: 1320, lfoHz: 0.105, warmth: 'crisp', wet: 0.36, delayWet: 0.24 },
    voices: { lead: 'softMarimba', counter: 'feltPiano', accent: 'pluckedHarp', bass: 'celloBass' },
    progressions: [
      ['Gadd9', 'Fmaj9Clk', 'Cadd9', 'Dsus4Clk'],
      ['Gadd9', 'Dm9Clk', 'Am7Clk', 'Cadd9'],
      ['Cadd9', 'Fmaj9Clk', 'Gadd9', 'Am7Clk'],
      ['Dm9Clk', 'Cadd9', 'Gadd9', 'Dsus4Clk'],
    ],
    calls: [
      [[0.0, 4, 1.0, 0.86], [1.0, 5, 1.0, 0.74], [2.0, 7, 1.4, 0.88], [3.5, 5, 1.0, 0.74], [5.0, 4, 1.5, 0.82], [6.5, 2, 1.2, 0.72]],
      [[0.0, 7, 1.2, 0.86], [1.5, 5, 1.0, 0.76], [2.5, 4, 1.2, 0.80], [4.0, 5, 1.4, 0.84], [6.0, 7, 1.6, 0.82]],
      [[0.0, 2, 1.0, 0.82], [1.0, 4, 1.0, 0.76], [2.0, 5, 1.2, 0.84], [3.5, 7, 1.5, 0.88], [5.5, 8, 1.8, 0.84]],
      [[0.5, 5, 1.2, 0.84], [2.0, 4, 1.0, 0.74], [3.0, 2, 1.2, 0.80], [4.5, 4, 1.4, 0.82], [6.0, 5, 1.5, 0.78]],
    ],
    answers: [
      [[0.0, 8, 1.2, 0.86], [1.5, 7, 1.0, 0.76], [2.5, 5, 1.4, 0.82], [4.0, 4, 1.6, 0.80], [6.0, 2, 1.8, 0.74]],
      [[0.0, 5, 1.2, 0.82], [1.5, 4, 1.0, 0.74], [3.0, 2, 1.4, 0.80], [5.0, 4, 2.0, 0.78]],
      [[0.0, 7, 1.2, 0.84], [1.0, 5, 1.0, 0.76], [2.5, 4, 1.4, 0.82], [4.5, 5, 1.2, 0.76], [6.0, 4, 1.8, 0.74]],
      [[0.5, 7, 1.2, 0.84], [2.0, 5, 1.2, 0.78], [3.5, 4, 1.6, 0.82], [5.5, 2, 2.0, 0.76]],
    ],
  },
  {
    id: 'sanctum',
    nameRu: 'Рунный чертог',
    nameEn: 'Master Sanctum',
    tempoBpm: 58,
    scale: [58, 60, 62, 63, 65, 67, 69, 70, 72, 74, 77], // Bb major / G minor noble
    padTone: { minHz: 350, maxHz: 1280, lfoHz: 0.064, warmth: 'cathedral', wet: 0.54, delayWet: 0.28 },
    voices: { lead: 'pluckedHarp', counter: 'feltPiano', accent: 'glassHarp', bass: 'celloBass' },
    progressions: [
      ['Bbmaj9', 'Ebmaj7s11', 'Gm9Snc', 'F6add9'],
      ['Ebmaj7s11', 'F6add9', 'Dm7Snc', 'Gm9Snc'],
      ['Gm9Snc', 'Cm11Snc', 'Ebmaj7s11', 'Bbmaj9'],
      ['Bbmaj9', 'Gm9Snc', 'Ebmaj7s11', 'F6add9'],
    ],
    calls: [
      [[0.0, 4, 2.2, 0.88], [2.0, 6, 1.8, 0.84], [4.0, 7, 2.4, 0.90], [6.5, 6, 1.5, 0.76]],
      [[0.0, 7, 2.0, 0.88], [2.5, 6, 1.6, 0.80], [4.5, 4, 2.4, 0.84]],
      [[0.5, 2, 1.8, 0.82], [2.5, 4, 1.8, 0.86], [4.5, 7, 2.6, 0.90]],
      [[0.0, 5, 2.0, 0.86], [2.0, 7, 1.8, 0.88], [4.0, 8, 2.2, 0.90], [6.5, 7, 1.4, 0.78]],
    ],
    answers: [
      [[0.0, 8, 2.0, 0.86], [2.5, 7, 1.6, 0.80], [4.5, 5, 1.8, 0.80], [6.5, 4, 1.8, 0.74]],
      [[0.5, 6, 1.8, 0.84], [2.5, 5, 1.6, 0.78], [4.5, 4, 2.6, 0.80]],
      [[0.0, 7, 2.2, 0.86], [2.5, 5, 1.8, 0.80], [5.0, 4, 2.6, 0.78]],
      [[0.5, 6, 1.8, 0.82], [2.5, 4, 1.8, 0.78], [4.5, 2, 2.8, 0.76]],
    ],
  },
];

export const AMBIENT_TRACKS = Object.freeze(
  THEMES.map(({ id, nameRu, nameEn }) => Object.freeze({ id, nameRu, nameEn }))
);

export function getTrackIdForLevel(levelNumber, modifier = null) {
  const num = Number.isFinite(Number(levelNumber)) ? Number(levelNumber) : 1;
  const level = getLevelConfig(num);
  const mod = modifier ?? level.modifier;
  switch (mod) {
    case '?':
    case 'mystery':
      return 'mystery';
    case 'color_filter':
      return 'prism';
    case 'move_limit':
      return 'clockwork';
    case 'sealed_flask':
    case 'rune_seal':
    case 'master_trial':
      return 'sanctum';
  }
  if (level.mysteryMode) return 'mystery';
  if (level.level <= 15) return 'sunlit';
  if (level.level <= 30) return 'conservatory';
  if (level.level <= 45) return 'twilight_rain';
  return 'observatory';
}

// ============================================================================
// 3. PROCEDURAL BUFFERS (VELVET HALL IMPULSE RESPONSE + SOFT HAMMER NOISE)
// ============================================================================

/**
 * Generates a lush 2.9s stereo velvet-hall impulse response buffer:
 * - 24ms pre-delay so melodic transients sit cleanly in front of the hall wash
 * - Early reflections for realistic wooden apothecary / cathedral warmth
 * - Decorrelated stereo diffuse tail with progressive high-frequency damping
 */
function createVelvetHallIR(ctx, durationSec = 2.9) {
  if (typeof ctx.createBuffer !== 'function') return null;
  const sr = Number.isFinite(ctx.sampleRate) && ctx.sampleRate > 0 ? ctx.sampleRate : 44100;
  const length = Math.max(1, Math.floor(sr * durationSec));
  const buffer = ctx.createBuffer(2, length, sr);
  if (!buffer || typeof buffer.getChannelData !== 'function') return null;

  const preDelaySamples = Math.floor(sr * 0.024);
  const earlyTaps = [
    [0.024, 0.42, 0.20],
    [0.037, 0.22, 0.38],
    [0.051, 0.31, 0.19],
    [0.068, 0.18, 0.29],
    [0.086, 0.24, 0.16],
    [0.109, 0.14, 0.21],
  ];

  // Deterministic PRNG for clean, artifact-free stereo IR every session
  let seed = 0x51a7b3c9;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed / 4294967296) * 2 - 1;
  };

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lp1 = 0;
    let lp2 = 0;
    let peak = 0.0001;

    // Diffuse velvet tail with progressive spectral darkening
    for (let i = preDelaySamples; i < length; i++) {
      const t = (i - preDelaySamples) / (length - preDelaySamples);
      // Smooth fade-in of diffuse wash (avoid harsh onset) + exponential decay
      const bloom = Math.min(1, (i - preDelaySamples) / (sr * 0.075));
      const decay = Math.pow(1 - t, 2.85) * Math.exp(-t * 3.4);
      // One-pole lowpass gets progressively warmer as the reverb tail decays
      const coeff = 0.22 - t * 0.14;
      const white = rand();
      lp1 += coeff * (white - lp1);
      lp2 += (coeff * 0.85) * (lp1 - lp2);
      const sample = lp2 * bloom * decay;
      data[i] = sample;
      const abs = Math.abs(sample);
      if (abs > peak) peak = abs;
    }

    // Add gentle early reflections
    for (const [sec, lGain, rGain] of earlyTaps) {
      const idx = Math.floor(sec * sr);
      if (idx >= 0 && idx < length) {
        const tap = (ch === 0 ? lGain : rGain) * peak * 0.45;
        data[idx] += tap;
        if (idx + 1 < length) data[idx + 1] += tap * 0.55;
      }
    }

    // Normalize gently so wet sends are predictable across sample rates
    let maxVal = 0.0001;
    for (let i = 0; i < length; i++) {
      const a = Math.abs(data[i]);
      if (a > maxVal) maxVal = a;
    }
    const norm = 0.48 / maxVal;
    for (let i = 0; i < length; i++) {
      data[i] *= norm;
    }
  }
  return buffer;
}

/**
 * Generates a short (0.04s) soft pink-ish noise buffer used for subtle felt piano
 * hammer touches and wooden kalimba/marimba mallet warmth.
 */
function createSoftNoiseBuffer(ctx) {
  if (typeof ctx.createBuffer !== 'function') return null;
  const sr = Number.isFinite(ctx.sampleRate) && ctx.sampleRate > 0 ? ctx.sampleRate : 44100;
  const length = Math.max(1, Math.floor(sr * 0.045));
  const buffer = ctx.createBuffer(1, length, sr);
  if (!buffer || typeof buffer.getChannelData !== 'function') return null;
  const data = buffer.getChannelData(0);
  let seed = 0x29c4d17f;
  let last = 0;
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const white = (seed / 4294967296) * 2 - 1;
    last = last * 0.72 + white * 0.28;
    const env = Math.sin((i / length) * Math.PI);
    data[i] = last * env;
  }
  return buffer;
}

// ============================================================================
// 4. WEB AUDIO GRAPH HELPERS (GRACEFUL FALLBACKS FOR MINIMAL ENVIRONMENTS)
// ============================================================================

function makeFilter(ctx, type, hz, q = 0.65, gainDb = 0) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = safeFreq(hz, 1200);
  if (f.Q) f.Q.value = q;
  if (f.gain && gainDb !== 0) f.gain.value = gainDb;
  return f;
}

function makePanner(ctx, panValue = 0) {
  if (typeof ctx.createStereoPanner === 'function') {
    const p = ctx.createStereoPanner();
    p.pan.value = safePan(panValue);
    return p;
  }
  const passthrough = ctx.createGain();
  passthrough.gain.value = 1;
  return passthrough;
}

function scheduleStopCleanup(ctx, at, fn) {
  if (typeof ctx.createConstantSource === 'function') {
    try {
      const sentinel = ctx.createConstantSource();
      sentinel.onended = () => {
        try { sentinel.disconnect(); } catch {}
        fn();
      };
      sentinel.start();
      sentinel.stop(Math.max(ctx.currentTime + 0.01, at));
      return;
    } catch {
      // Fall back to setTimeout below
    }
  }
  const delayMs = Math.max(20, Math.ceil((at - ctx.currentTime) * 1000));
  const timer = setTimeout(fn, delayMs);
  if (timer && typeof timer.unref === 'function') timer.unref();
}

function safeDisconnect(...nodes) {
  for (const n of nodes) {
    if (!n) continue;
    try { n.disconnect(); } catch {}
  }
}

// ============================================================================
// 5. EXPRESSIVE MULTI-LAYERED INSTRUMENT SYNTHESIZERS
// ============================================================================

function playSoftTransient(ctx, bus, targetNode, time, velocity, centerHz, amount = 0.018, durSec = 0.022) {
  if (!bus.noiseBuffer || typeof ctx.createBufferSource !== 'function') return;
  const src = ctx.createBufferSource();
  src.buffer = bus.noiseBuffer;
  const bp = makeFilter(ctx, 'bandpass', centerHz, 1.4);
  const env = ctx.createGain();
  const level = safeGain(amount * velocity);
  env.gain.setValueAtTime(FLOOR, time);
  env.gain.linearRampToValueAtTime(level, time + 0.004);
  env.gain.exponentialRampToValueAtTime(FLOOR, time + durSec);

  src.connect(bp).connect(env).connect(targetNode);
  bus.sources.add(src);
  src.onended = () => {
    bus.sources.delete(src);
    safeDisconnect(src, bp, env);
  };
  src.start(time);
  src.stop(time + durSec + 0.008);
}

/**
 * Dispatches one expressive note on the active theme bus.
 * Voices: feltPiano | rhodes | silkPad | glassHarp | kalimba | musicBox |
 *         pluckedHarp | softMarimba | celloBass | windChime
 */
function triggerVoice(ctx, bus, time, voice, midi, duration, velocity, pan, prevMidi = null) {
  const hz = safeFreq(midiToHz(midi), 440);
  const vel = clamp(Number.isFinite(velocity) ? velocity : 0.7, 0.05, 1.0);
  const dur = clamp(Number.isFinite(duration) ? duration : 1.5, 0.12, 14.0);
  const t0 = Math.max(ctx.currentTime + 0.004, Number.isFinite(time) ? time : ctx.currentTime + 0.01);

  const panner = makePanner(ctx, pan);
  const dest = voice === 'silkPad' ? bus.padInput : bus.input;
  panner.connect(dest);

  const attachOsc = (type, freq, detuneCents, attack, peakGain, decayDur, holdRatio, target, extraSetup = null) => {
    const f = safeFreq(freq, 440);
    if (f > 5400) return;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f, t0);
    if (detuneCents && osc.detune) {
      osc.detune.setValueAtTime(detuneCents, t0);
    }
    if (extraSetup) extraSetup(osc);

    const lvl = safeGain(peakGain);
    const midLvl = safeGain(lvl * holdRatio);
    const tPeak = t0 + Math.max(0.005, attack);
    const tMid = tPeak + Math.max(0.02, decayDur * 0.42);
    const tEnd = Math.max(tMid + 0.02, tPeak + Math.max(0.06, decayDur));

    env.gain.setValueAtTime(FLOOR, t0);
    env.gain.linearRampToValueAtTime(lvl, tPeak);
    env.gain.exponentialRampToValueAtTime(midLvl, tMid);
    env.gain.exponentialRampToValueAtTime(FLOOR, tEnd);

    osc.connect(env).connect(target);
    bus.sources.add(osc);
    const trackNode = { osc, env };
    osc.onended = () => {
      bus.sources.delete(osc);
      safeDisconnect(trackNode.osc, trackNode.env);
    };
    osc.start(t0);
    osc.stop(tEnd + 0.015);
    return tEnd;
  };

  let maxEnd = t0 + dur + 0.5;

  if (voice === 'feltPiano') {
    // Velocity-sensitive warm lowpass filter simulating soft wool felt hammers
    const vcf = makeFilter(ctx, 'lowpass', 900 + vel * 1750, 0.55);
    vcf.frequency.setValueAtTime(safeFreq(950 + vel * 1850), t0);
    vcf.frequency.exponentialRampToValueAtTime(safeFreq(440 + vel * 240), t0 + dur * 0.78);
    vcf.connect(panner);

    playSoftTransient(ctx, bus, vcf, t0, vel, 880, 0.017, 0.018);

    const e1 = attachOsc('triangle', hz, 0, 0.014, 0.088 * vel, dur * 1.15, 0.36, vcf);
    const e2 = attachOsc('sine', hz, 3.2, 0.018, 0.042 * vel, dur * 1.05, 0.32, vcf);
    const e3 = attachOsc('sine', hz * 2, -2.0, 0.012, 0.022 * vel, dur * 0.55, 0.24, vcf);
    maxEnd = Math.max(e1 || maxEnd, e2 || 0, e3 || 0);
    scheduleStopCleanup(ctx, maxEnd + 0.06, () => safeDisconnect(vcf, panner));
    return;
  }

  if (voice === 'rhodes') {
    const vcf = makeFilter(ctx, 'lowpass', 1500 + vel * 1200, 0.65);
    vcf.frequency.setValueAtTime(safeFreq(1450 + vel * 1250), t0);
    vcf.frequency.exponentialRampToValueAtTime(520, t0 + dur * 0.85);
    vcf.connect(panner);

    const e1 = attachOsc('sine', hz, 0, 0.018, 0.095 * vel, dur * 1.2, 0.42, vcf);
    const e2 = attachOsc('triangle', hz * 2, 1.8, 0.012, 0.024 * vel, dur * 0.58, 0.25, vcf);
    const e3 = attachOsc('sine', hz * 3.004, 0, 0.009, 0.012 * vel, dur * 0.26, 0.18, vcf);
    maxEnd = Math.max(e1 || maxEnd, e2 || 0, e3 || 0);
    scheduleStopCleanup(ctx, maxEnd + 0.06, () => safeDisconnect(vcf, panner));
    return;
  }

  if (voice === 'silkPad') {
    // Routed through bus.padInput (which has the slow-breathing LFO lowpass!)
    const atk = clamp(dur * 0.32, 0.95, 1.9);
    const tail = dur * 1.05;
    const e1 = attachOsc('sawtooth', hz, -7.5, atk, 0.024 * vel, tail, 0.58, panner);
    const e2 = attachOsc('sawtooth', hz, 7.5, atk * 1.08, 0.024 * vel, tail, 0.58, panner);
    const e3 = attachOsc('sine', hz, 0, atk * 0.85, 0.046 * vel, tail * 1.06, 0.62, panner);
    maxEnd = Math.max(e1 || maxEnd, e2 || 0, e3 || 0);
    scheduleStopCleanup(ctx, maxEnd + 0.08, () => safeDisconnect(panner));
    return;
  }

  if (voice === 'glassHarp') {
    // Rubbed crystal singing bowl / alchemical flask resonance
    const atk = clamp(dur * 0.16, 0.14, 0.42);
    const e1 = attachOsc('sine', hz, 0, atk, 0.068 * vel, dur * 1.32, 0.46, panner);
    const e2 = attachOsc('sine', hz, 4.5, atk * 1.2, 0.032 * vel, dur * 1.26, 0.44, panner);
    const e3 = attachOsc('sine', hz * 2.003, 0, atk * 0.9, 0.020 * vel, dur * 0.85, 0.34, panner);
    const e4 = attachOsc('sine', hz * 2.996, 0, atk * 1.1, 0.008 * vel, dur * 0.52, 0.26, panner);
    maxEnd = Math.max(e1 || maxEnd, e2 || 0, e3 || 0, e4 || 0);
    scheduleStopCleanup(ctx, maxEnd + 0.08, () => safeDisconnect(panner));
    return;
  }

  if (voice === 'kalimba') {
    const vcf = makeFilter(ctx, 'lowpass', 2400, 0.7);
    vcf.connect(panner);
    playSoftTransient(ctx, bus, vcf, t0, vel, 1550, 0.015, 0.014);
    const e1 = attachOsc('sine', hz, 0, 0.007, 0.088 * vel, dur * 0.92, 0.28, vcf, (osc) => {
      if (osc.detune) {
        osc.detune.setValueAtTime(-24, t0);
        osc.detune.linearRampToValueAtTime(0, t0 + 0.028);
      }
    });
    const e2 = attachOsc('sine', hz * 2.98, 0, 0.006, 0.016 * vel, dur * 0.24, 0.16, vcf);
    maxEnd = Math.max(e1 || maxEnd, e2 || 0);
    scheduleStopCleanup(ctx, maxEnd + 0.06, () => safeDisconnect(vcf, panner));
    return;
  }

  if (voice === 'musicBox') {
    const e1 = attachOsc('sine', hz, 0, 0.006, 0.058 * vel, dur * 1.15, 0.32, panner);
    const e2 = attachOsc('sine', hz * 2.002, 0, 0.005, 0.022 * vel, dur * 0.62, 0.22, panner);
    const e3 = attachOsc('sine', hz * 3.985, 0, 0.005, 0.008 * vel, dur * 0.28, 0.16, panner);
    maxEnd = Math.max(e1 || maxEnd, e2 || 0, e3 || 0);
    scheduleStopCleanup(ctx, maxEnd + 0.06, () => safeDisconnect(panner));
    return;
  }

  if (voice === 'pluckedHarp') {
    const vcf = makeFilter(ctx, 'lowpass', 2200 + vel * 1200, 0.6);
    vcf.frequency.setValueAtTime(safeFreq(2200 + vel * 1200), t0);
    vcf.frequency.exponentialRampToValueAtTime(560, t0 + dur * 0.7);
    vcf.connect(panner);
    playSoftTransient(ctx, bus, vcf, t0, vel, 1300, 0.012, 0.014);
    const e1 = attachOsc('triangle', hz, 0, 0.010, 0.084 * vel, dur * 1.12, 0.34, vcf);
    const e2 = attachOsc('sine', hz * 2, 1.5, 0.009, 0.028 * vel, dur * 0.56, 0.24, vcf);
    const e3 = attachOsc('sine', hz * 3.005, 0, 0.008, 0.010 * vel, dur * 0.28, 0.18, vcf);
    maxEnd = Math.max(e1 || maxEnd, e2 || 0, e3 || 0);
    scheduleStopCleanup(ctx, maxEnd + 0.06, () => safeDisconnect(vcf, panner));
    return;
  }

  if (voice === 'softMarimba') {
    const vcf = makeFilter(ctx, 'lowpass', 2100, 0.6);
    vcf.connect(panner);
    playSoftTransient(ctx, bus, vcf, t0, vel, 1150, 0.014, 0.013);
    const e1 = attachOsc('sine', hz, 0, 0.007, 0.092 * vel, dur * 0.85, 0.26, vcf);
    const e2 = attachOsc('triangle', hz, 0, 0.008, 0.026 * vel, dur * 0.45, 0.22, vcf);
    const e3 = attachOsc('sine', hz * 3.98, 0, 0.006, 0.014 * vel, dur * 0.20, 0.15, vcf);
    maxEnd = Math.max(e1 || maxEnd, e2 || 0, e3 || 0);
    scheduleStopCleanup(ctx, maxEnd + 0.06, () => safeDisconnect(vcf, panner));
    return;
  }

  if (voice === 'celloBass') {
    // Sub-warm cello / upright bass with smooth legato pitch glide & warm 2nd harmonic
    const vcf = makeFilter(ctx, 'lowpass', 390, 0.65);
    vcf.connect(panner);

    const hasGlide = Number.isFinite(prevMidi) && Math.abs(prevMidi - midi) > 0 && Math.abs(prevMidi - midi) <= 7;
    const fromHz = hasGlide ? safeFreq(midiToHz(prevMidi), hz) : hz;
    const glideSetup = hasGlide
      ? (osc) => {
          osc.frequency.setValueAtTime(fromHz, t0);
          osc.frequency.exponentialRampToValueAtTime(hz, t0 + 0.22);
        }
      : null;

    const e1 = attachOsc('triangle', hz, 0, 0.36, 0.105 * vel, dur * 1.05, 0.56, vcf, glideSetup);
    const e2 = attachOsc('sine', hz, -2.5, 0.32, 0.072 * vel, dur * 1.08, 0.58, vcf, glideSetup);
    const e3 = attachOsc('sine', hz * 2, 0, 0.40, 0.036 * vel, dur * 0.88, 0.48, vcf, hasGlide
      ? (osc) => {
          osc.frequency.setValueAtTime(safeFreq(fromHz * 2, hz * 2), t0);
          osc.frequency.exponentialRampToValueAtTime(safeFreq(hz * 2), t0 + 0.22);
        }
      : null);
    maxEnd = Math.max(e1 || maxEnd, e2 || 0, e3 || 0);
    scheduleStopCleanup(ctx, maxEnd + 0.08, () => safeDisconnect(vcf, panner));
    return;
  }

  if (voice === 'windChime') {
    // Ultra-delicate phrase-transition shimmer (never intrusive)
    const e1 = attachOsc('sine', hz, 0, 0.055, 0.030 * vel, dur * 1.45, 0.42, panner);
    const e2 = attachOsc('sine', hz * 2.004, 0, 0.070, 0.011 * vel, dur * 0.95, 0.30, panner);
    maxEnd = Math.max(e1 || maxEnd, e2 || 0);
    scheduleStopCleanup(ctx, maxEnd + 0.08, () => safeDisconnect(panner));
    return;
  }

  // Fallback warm sine
  const e = attachOsc('sine', hz, 0, 0.04, 0.06 * vel, dur, 0.35, panner);
  scheduleStopCleanup(ctx, (e || maxEnd) + 0.06, () => safeDisconnect(panner));
}

// ============================================================================
// 6. PER-THEME SPATIAL BUS (LFO BREATHING PAD + PING-PONG DELAY + REVERB SEND)
// ============================================================================

function createThemeBus(ctx, masterInput, reverbInput, noiseBuffer, beat, padTone, start) {
  const input = ctx.createGain();
  const padInput = ctx.createGain();
  const fadeOut = ctx.createGain();

  // Breathing LFO-modulated warm lowpass filter for Silk Pads
  const minHz = padTone?.minHz ?? 360;
  const maxHz = padTone?.maxHz ?? 1280;
  const centerHz = (minHz + maxHz) * 0.5;
  const sweepHz = (maxHz - minHz) * 0.5;
  const padFilter = makeFilter(ctx, 'lowpass', centerHz, 0.72);
  padInput.connect(padFilter).connect(input);

  const lfo = ctx.createOscillator();
  const lfoDepth = ctx.createGain();
  lfo.type = 'sine';
  lfo.frequency.value = padTone?.lfoHz ?? 0.075;
  lfoDepth.gain.value = sweepHz;
  lfo.connect(lfoDepth).connect(padFilter.frequency);
  lfo.start(Math.max(ctx.currentTime, start));

  // Smooth 2.2s silky fade-in on theme entry
  fadeOut.gain.setValueAtTime(0, start);
  fadeOut.gain.linearRampToValueAtTime(1, start + CROSSFADE_SEC);

  // Direct dry path
  input.connect(fadeOut);
  fadeOut.connect(masterInput);

  // Shared Velvet Hall Reverb send (fades cleanly with the bus)
  let reverbSend = null;
  if (reverbInput) {
    reverbSend = ctx.createGain();
    reverbSend.gain.value = padTone?.wet ?? 0.46;
    fadeOut.connect(reverbSend).connect(reverbInput);
  }

  // Warm tempo-synced stereo ping-pong delay with highpass + damping lowpass
  const delayNodes = [];
  if (typeof ctx.createDelay === 'function') {
    const delaySend = ctx.createGain();
    delaySend.gain.value = padTone?.delayWet ?? 0.25;
    input.connect(delaySend);

    const dLeft = ctx.createDelay(2.5);
    const dRight = ctx.createDelay(2.5);
    dLeft.delayTime.value = clamp(beat * 0.75, 0.12, 1.8);
    dRight.delayTime.value = clamp(beat * 0.5, 0.12, 1.8);

    const hpL = makeFilter(ctx, 'highpass', 180, 0.5);
    const lpL = makeFilter(ctx, 'lowpass', 1650, 0.55);
    const panL = makePanner(ctx, -0.68);
    const fbL = ctx.createGain();
    fbL.gain.value = 0.52;

    const hpR = makeFilter(ctx, 'highpass', 180, 0.5);
    const lpR = makeFilter(ctx, 'lowpass', 1550, 0.55);
    const panR = makePanner(ctx, 0.68);
    const fbR = ctx.createGain();
    fbR.gain.value = 0.38;

    delaySend.connect(dLeft);
    dLeft.connect(hpL).connect(lpL);
    lpL.connect(panL).connect(fadeOut);
    lpL.connect(fbL).connect(dRight);

    dRight.connect(hpR).connect(lpR);
    lpR.connect(panR).connect(fadeOut);
    lpR.connect(fbR).connect(dLeft);

    delayNodes.push(delaySend, dLeft, dRight, hpL, lpL, panL, fbL, hpR, lpR, panR, fbR);
  }

  const sources = new Set();
  let retired = false;

  return {
    input,
    padInput,
    noiseBuffer,
    sources,
    retire(at, seconds) {
      if (retired) return;
      retired = true;
      const now = Math.max(ctx.currentTime, at);
      const fadeDur = Math.max(0.03, seconds);
      const end = now + fadeDur;
      const g = fadeOut.gain;
      if (typeof g.cancelAndHoldAtTime === 'function') {
        g.cancelAndHoldAtTime(now);
      } else {
        g.cancelScheduledValues(now);
        const approx = clamp((now - start) / CROSSFADE_SEC, 0, 1);
        g.setValueAtTime(approx, now);
      }
      g.linearRampToValueAtTime(0, end);

      for (const src of sources) {
        try { src.stop(end + 0.02); } catch {}
      }
      try { lfo.stop(end + 0.03); } catch {}

      scheduleStopCleanup(ctx, end + 0.08, () => {
        safeDisconnect(lfo, lfoDepth, padFilter, padInput, input, fadeOut, reverbSend, ...delayNodes);
        sources.clear();
      });
    },
  };
}

// ============================================================================
// 7. ORGANIC MUSICAL COMPOSER (A - B - A' - C 16-BAR DYNAMIC ARC)
// ============================================================================

function snapToHarmony(pitch, chordTones) {
  let best = pitch;
  let bestDist = Infinity;
  for (const t of chordTones) {
    for (const oct of [-12, 0, 12]) {
      const cand = t + oct;
      if (cand < 55 || cand > 86) continue;
      const d = Math.abs(cand - pitch);
      if (d < bestDist) {
        bestDist = d;
        best = cand;
      }
    }
  }
  return best;
}

/**
 * Composes one 4-bar phrase inside a 16-bar (4-stage) musical arc:
 * - stage 0 (A):  Intimate opening — silk pad + warm cello + main motif
 * - stage 1 (B):  Blooming — adds stereo counter-melody weaving in the rests
 * - stage 2 (A'): Luminous peak — expressive octave lift, gentle harp motion, wind-chime bloom
 * - stage 3 (C):  Reflective breath — sparse resolution & space before next variation/theme
 */
function composePhrase(theme, variation, phraseIndex, beat) {
  const stage = phraseIndex % 4;
  const prog = theme.progressions[variation % theme.progressions.length];
  const scale = theme.scale;
  const { lead, counter, accent, bass } = theme.voices;
  const events = [];

  const add = (beatPos, voice, midi, durBeats, vel, pan, prevMidi = null) => {
    const jitter = voice === 'silkPad' || voice === 'celloBass' ? 0 : humanize(0.008);
    const when = Math.max(0, beatPos * beat + jitter);
    const dynVel = clamp(vel * (0.9 + Math.random() * 0.14), 0.08, 1.0);
    events.push({ when, voice, midi, duration: durBeats * beat, velocity: dynVel, pan, prevMidi });
  };

  // Dynamic contour across the 4 stages of the 16-bar arc
  const padPresence = [0.76, 0.88, 1.0, 0.64][stage];
  const bassPresence = [0.72, 0.86, 0.96, 0.58][stage];

  // 1) Harmonic foundation: Breathing Silk Pad + Warm Cello/Upright Bass
  let prevBass = null;
  prog.forEach((symbol, bar) => {
    const chord = CHORDS[symbol];
    if (!chord) return;
    const barBeat = bar * 4;
    const isSparseTail = stage === 3 && bar >= 2;

    // Warm cello/upright bass with smooth legato glide
    add(barBeat, bass, chord.bass, isSparseTail ? 4.8 : 4.3, bassPresence * (bar === 0 ? 1.0 : 0.9), 0, prevBass);
    prevBass = chord.bass;

    // Gentle mid-bar bass breath on Peak stage
    if (stage === 2 && (bar === 1 || bar === 3) && Math.random() < 0.65) {
      add(barBeat + 2.0, bass, chord.bass + 12, 2.2, 0.42, 0.08, chord.bass);
    }

    // Breathing Silk Pad — gently staggered open chord voicing in stereo
    chord.pad.forEach((pitch, idx) => {
      if (isSparseTail && idx === chord.pad.length - 1) return;
      const spread = (idx - (chord.pad.length - 1) * 0.5) * 0.32;
      const stagger = idx * 0.055;
      add(barBeat + stagger, 'silkPad', pitch, isSparseTail ? 5.2 : 4.8, padPresence * (idx === 0 ? 0.92 : 0.82), spread);
    });

    // Subtle acoustic chord roll on bars 0 & 2 for lush tactile warmth
    if (!isSparseTail && (stage === 1 || stage === 2) && (bar === 0 || bar === 2)) {
      const rollVoice = theme.id === 'clockwork' ? 'pluckedHarp' : 'feltPiano';
      chord.pad.slice(1).forEach((pitch, idx) => {
        if (Math.random() < 0.22) return;
        add(
          barBeat + 0.06 + idx * 0.11,
          rollVoice,
          pitch + (idx === 2 ? 12 : 0),
          2.6,
          0.38 * padPresence,
          -0.28 + idx * 0.24
        );
      });
    }
  });

  // 2) Composed Call (bars 0..1) and Answer (bars 2..3) Melody
  const callIdx = (variation + (stage === 2 ? 1 : 0)) % theme.calls.length;
  const ansIdx = (variation + Math.floor(phraseIndex / 2)) % theme.answers.length;
  const callMotif = theme.calls[callIdx];
  const answerMotif = theme.answers[ansIdx];

  const renderMotif = (motif, baseBar, isAnswer) => {
    // On Stage 3 (Reflective Breath), let bars 2-3 breathe into open space!
    if (stage === 3 && isAnswer) {
      // Just one tender lingering resolution note on bar 2 beat 0
      const chord = CHORDS[prog[baseBar]];
      if (chord) {
        const resolvePitch = snapToHarmony(scale[Math.min(4, scale.length - 1)], chord.tones);
        add(baseBar * 4 + 0.5, lead, resolvePitch, 4.5, 0.58, 0.05);
      }
      return;
    }

    const octaveLift = stage === 2 && !isAnswer && Math.random() < 0.45 ? 12 : 0;
    const stepShift = stage === 1 && Math.random() < 0.35 ? 1 : 0;

    motif.forEach(([localBeat, degree, durBeats, baseVel], idx) => {
      // Gentle organic breathing: occasionally skip a passing inner note on sparse stages
      if (idx > 0 && idx < motif.length - 1 && stage === 0 && Math.random() < 0.14) return;

      const absBeat = baseBar * 4 + localBeat;
      const bar = clamp(Math.floor(absBeat / 4), 0, 3);
      const chord = CHORDS[prog[bar]];
      if (!chord) return;

      const degIdx = clamp(degree + stepShift, 0, scale.length - 1);
      let pitch = scale[degIdx] + octaveLift;
      if (pitch > 84) pitch -= 12;

      // Anchor downbeats & phrase endpoints smoothly onto lush chord tones
      const beatInBar = absBeat % 4;
      const isStrong = idx === 0 || idx === motif.length - 1 || beatInBar === 0 || beatInBar === 2;
      if (isStrong) {
        pitch = snapToHarmony(pitch, chord.tones);
      }

      // Expressive phrase arch (gentle crescendo to midpoint, warm taper at end)
      const arch = 0.86 + 0.18 * Math.sin(((idx + 0.5) / motif.length) * Math.PI);
      const stageBoost = [0.84, 0.92, 1.0, 0.72][stage];
      const pan = Math.sin(phraseIndex * 0.9 + baseBar + idx * 0.7) * 0.38;

      // Occasional delicate grace-note anticipation on Stage 2 peak
      if (stage === 2 && idx === 0 && Math.random() < 0.4) {
        const gracePitch = scale[clamp(degIdx - 1, 0, scale.length - 1)];
        add(Math.max(0, absBeat - 0.22), lead, gracePitch, 0.4, baseVel * 0.42, pan - 0.12);
      }

      add(absBeat, lead, pitch, durBeats * (theme.id === 'mystery' ? 1.25 : 1.0), baseVel * arch * stageBoost, pan);
    });
  };

  renderMotif(callMotif, 0, false);
  renderMotif(answerMotif, 2, true);

  // 3) Stereo Counter-Melody & Arpeggio Weave (Stages 1 & 2, filling melodic rests)
  if (stage === 1 || stage === 2) {
    prog.forEach((symbol, bar) => {
      const chord = CHORDS[symbol];
      if (!chord) return;
      const barBeat = bar * 4;
      const side = bar % 2 === 0 ? -0.54 : 0.54;

      if (theme.id === 'clockwork') {
        // Gentle crystalline pulse on offbeats for focused precision
        const offsets = stage === 2 ? [0.5, 1.5, 2.5, 3.5] : [1.5, 3.5];
        offsets.forEach((off, i) => {
          const tone = chord.tones[(bar + i) % chord.tones.length];
          add(barBeat + off, counter, tone, 0.9, 0.48 + (i % 2) * 0.12, side * (i % 2 ? -0.7 : 0.7));
        });
      } else {
        // Delicate answering 2-note harp/kalimba/musicBox reply in the breathing space
        const replyBeat = pick([1.75, 2.25, 2.75]);
        const highTones = chord.tones.slice(-4);
        const p1 = highTones[(bar + variation) % highTones.length];
        const p2 = highTones[(bar + variation + 2) % highTones.length];
        add(barBeat + replyBeat, counter, p1, 2.2, stage === 2 ? 0.62 : 0.48, side);
        if (stage === 2 || Math.random() < 0.55) {
          add(barBeat + replyBeat + 0.75, counter, p2, 2.6, stage === 2 ? 0.54 : 0.40, side * 0.65);
        }
      }
    });
  }

  // 4) Crystalline Accent & Phrase-Transition Wind-Chime Bloom (tasteful & rare)
  if (stage === 2) {
    const firstChord = CHORDS[prog[0]];
    if (firstChord) {
      const top = firstChord.tones[firstChord.tones.length - 1];
      add(0.25, accent, top + (top < 74 ? 12 : 0), 3.6, 0.58, -0.58);
      // Ethereal wind-chime pair on peak bar 0
      const chimeBase = top < 74 ? top + 12 : top;
      add(0.08, 'windChime', chimeBase, 3.4, 0.65, 0.66);
      add(0.42, 'windChime', chimeBase + 7 <= 91 ? chimeBase + 7 : chimeBase + 5, 3.8, 0.52, -0.62);
    }
    const bar2Chord = CHORDS[prog[2]];
    if (bar2Chord) {
      const accentTone = pick(bar2Chord.tones.slice(-3));
      add(8 + pick([1.5, 2.5]), accent, accentTone, 3.2, 0.56, 0.56);
    }
  } else if (stage === 3) {
    // One luminous crystalline chime as the reflective phrase resolves
    const lastChord = CHORDS[prog[3]];
    if (lastChord) {
      const tone = lastChord.tones[lastChord.tones.length - 1];
      add(12.5, 'windChime', tone < 75 ? tone + 12 : tone, 4.2, 0.54, 0.52);
    }
  }

  events.sort((a, b) => a.when - b.when);
  return events;
}

// ============================================================================
// 8. AMBIENT MUSIC ENGINE (PUBLIC API COMPATIBLE WITH src/main.js)
// ============================================================================

export class AmbientMusicEngine {
  constructor() {
    this.ctx = null;
    this.owned = false;
    this.enabled = true;
    this.muted = false;
    this.paused = false;
    this.unlocked = false;
    this.volume = DEFAULT_VOLUME;

    this.index = 0;
    this.autoRotate = true;
    this.variationIndex = 0;
    this.phrase = 0;
    this.resumeBar = 0;

    this.timer = null;
    this.bus = null;
    this.beat = 60 / THEMES[0].tempoBpm;
    this.start = 0;
    this.events = [];
    this.cursor = 0;

    // Master studio bus nodes (created per attached AudioContext)
    this.masterInput = null;
    this.masterGain = null;
    this.reverbInput = null;
    this.noiseBuffer = null;
    this._masterNodes = [];

    this._stateChanged = () => this._sync();
  }

  attachContext(audioCtx) {
    if (!audioCtx || audioCtx === this.ctx) return;
    if (this.ctx) {
      if (typeof this.ctx.removeEventListener === 'function') {
        this.ctx.removeEventListener('statechange', this._stateChanged);
      }
      this._stop();
      safeDisconnect(...this._masterNodes);
      this._masterNodes = [];
      if (this.owned && typeof this.ctx.close === 'function') {
        this.ctx.close().catch(() => {});
      }
    }

    this.owned = false;
    this.ctx = audioCtx;
    this._buildMasterChain(audioCtx);

    if (typeof audioCtx.addEventListener === 'function') {
      audioCtx.addEventListener('statechange', this._stateChanged);
    }
    this._sync();
  }

  _buildMasterChain(ctx) {
    const masterInput = ctx.createGain();
    const lowShelf = makeFilter(ctx, 'lowshelf', 150, 0.7, 2.4);
    const highShelf = makeFilter(ctx, 'highshelf', 4200, 0.7, -3.2);
    const airLp = makeFilter(ctx, 'lowpass', 6200, 0.45);

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0;

    let finalNode = masterGain;
    const nodes = [masterInput, lowShelf, highShelf, airLp, masterGain];

    if (typeof ctx.createDynamicsCompressor === 'function') {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.knee.value = 16;
      comp.ratio.value = 3.2;
      comp.attack.value = 0.018;
      comp.release.value = 0.28;
      masterGain.connect(comp).connect(ctx.destination);
      nodes.push(comp);
      finalNode = comp;
    } else {
      masterGain.connect(ctx.destination);
    }

    masterInput.connect(lowShelf).connect(highShelf).connect(airLp).connect(masterGain);

    // Shared Stereo Velvet Hall ConvolverNode (with graceful fallback)
    let reverbInput = null;
    if (typeof ctx.createConvolver === 'function') {
      const ir = createVelvetHallIR(ctx, 2.9);
      if (ir) {
        const convolver = ctx.createConvolver();
        convolver.buffer = ir;
        const revHp = makeFilter(ctx, 'highpass', 140, 0.5);
        const revLp = makeFilter(ctx, 'lowpass', 3400, 0.55);
        const revReturn = ctx.createGain();
        revReturn.gain.value = 0.72;

        revHp.connect(convolver).connect(revLp).connect(revReturn).connect(masterInput);
        reverbInput = revHp;
        nodes.push(revHp, convolver, revLp, revReturn);
      }
    }

    this.masterInput = masterInput;
    this.masterGain = masterGain;
    this.reverbInput = reverbInput;
    this.noiseBuffer = createSoftNoiseBuffer(ctx);
    this._masterNodes = nodes;
    void finalNode;
  }

  unlock() {
    this.unlocked = true;
    this._sync(true);
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    this._sync(true);
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    this._sync(true);
  }

  setSystemPaused(paused) {
    this.paused = Boolean(paused);
    this._sync(true);
  }

  setVolume(vol) {
    if (!Number.isFinite(vol)) return;
    this.volume = clamp(vol, 0, 1);
    this._sync(true);
  }

  setTrack(trackId, autoRotate = true) {
    const index = THEMES.findIndex((t) => t.id === trackId);
    if (index < 0) return;
    this.autoRotate = Boolean(autoRotate);
    if (index === this.index) return;
    this.index = index;
    this.phrase = 0;
    this.resumeBar = 0;
    this.variationIndex = 0;
    if (this.bus && this.ctx) {
      this._begin(this.ctx.currentTime + 0.03);
      this._tick();
    }
  }

  nextTrack() {
    const track = AMBIENT_TRACKS[(this.index + 1) % THEMES.length];
    this.setTrack(track.id, this.autoRotate);
    return track;
  }

  getCurrentTrack() {
    return { ...AMBIENT_TRACKS[this.index], variationIndex: this.variationIndex };
  }

  _sync(resume = false) {
    if (!this.unlocked || !this.enabled || this.muted || this.paused || !this.volume) {
      this._stop();
      return;
    }
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtor = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!resume || !AudioCtor) return this._stop();
      this.attachContext(new AudioCtor());
      this.owned = true;
    }
    const ctx = this.ctx;
    if (ctx.state !== 'running') {
      this._stop();
      if (resume && typeof ctx.resume === 'function') {
        ctx.resume().then(this._stateChanged).catch(() => {});
      }
      return;
    }
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(safeGain(this.volume, 0), ctx.currentTime, 0.085);
    }
    if (this.timer !== null) return;
    this._begin(ctx.currentTime + 0.04, this.resumeBar);
    this.resumeBar = 0;
    this._tick();
    this.timer = setInterval(() => this._tick(), SCHEDULE_INTERVAL_MS);
  }

  _stop() {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (!this.bus || !this.ctx) return;
    const now = this.ctx.currentTime;
    const barLen = 4 * this.beat;
    this.resumeBar = barLen > 0 ? clamp(Math.floor((now - this.start) / barLen), 0, 3) : 0;
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(0, now, 0.025);
    }
    this.bus.retire(now, STOP_FADE_SEC);
    this.bus = null;
  }

  _begin(start, bar = 0) {
    const theme = THEMES[this.index];
    if (this.bus) {
      this.bus.retire(start, CROSSFADE_SEC);
    }
    this.beat = 60 / theme.tempoBpm;
    this.bus = createThemeBus(
      this.ctx,
      this.masterInput,
      this.reverbInput,
      this.noiseBuffer,
      this.beat,
      theme.padTone,
      start
    );
    if (bar > 0 && this.events.length > 0) {
      const offset = bar * 4 * this.beat;
      this.start = start - offset;
      const idx = this.events.findIndex((ev) => ev.when >= offset);
      this.cursor = idx >= 0 ? idx : this.events.length;
    } else {
      this._phrase(start);
    }
  }

  _phrase(start) {
    this.start = start;
    this.events = composePhrase(THEMES[this.index], this.variationIndex, this.phrase, this.beat);
    this.cursor = 0;
  }

  _tick() {
    if (!this.bus || !this.ctx) return;
    const now = this.ctx.currentTime;
    const horizon = now + LOOKAHEAD_SEC;

    const schedule = () => {
      while (this.cursor < this.events.length) {
        const ev = this.events[this.cursor];
        const at = this.start + ev.when;
        if (at >= horizon) break;
        this.cursor++;
        if (at > now + 0.005) {
          triggerVoice(this.ctx, this.bus, at, ev.voice, ev.midi, ev.duration, ev.velocity, ev.pan, ev.prevMidi);
        }
      }
    };

    schedule();

    const boundary = this.start + 16 * this.beat;
    if (boundary >= horizon) return;

    // Rebase gracefully after tab sleep — never replay overdue bursts of notes
    const nextStart = Math.max(boundary, now + 0.03);
    this.phrase++;

    const theme = THEMES[this.index];
    const numVariations = theme.progressions.length;

    if (this.autoRotate && this.phrase >= 4) {
      // Silky 2.2s crossfade into the next theme after completing a full 16-bar arc
      this.index = (this.index + 1) % THEMES.length;
      this.phrase = 0;
      this.variationIndex = Math.floor(Math.random() * THEMES[this.index].progressions.length);
      this._begin(nextStart);
    } else {
      // Advance organically to a different variation on every 4-bar section
      this.variationIndex = (this.variationIndex + 1) % numVariations;
      this._phrase(nextStart);
    }
    schedule();
  }
}
