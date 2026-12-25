// Generated sounds: short confirmation tones, and the silent track the book's player plays during a
// pause (see `hold` in js/player.js).

import { detail, log } from './log.js';
import { settings } from './state.js';
import { audio, bookPaused } from './ui/dom.js';

// A mono PCM WAV file of n samples, 8 or 16 bits. Returns the buffer and a
// view on it; the samples start at byte 44.
function wav(rate, n, bits) {
  const bytes = bits / 8, buf = new ArrayBuffer(44 + n * bytes), v = new DataView(buf);
  const str = (o, t) => { for (let k = 0; k < t.length; k++) v.setUint8(o + k, t.charCodeAt(k)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * bytes, true); str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * bytes, true); v.setUint16(32, bytes, true); v.setUint16(34, bits, true);
  str(36, 'data'); v.setUint32(40, n * bytes, true);
  return { buf, v };
}
// A silent track as long as a book, for the book's own player during a pause (`hold` in
// js/player.js): AAC in an MP4 file, where silence is the same 4 bytes for every frame, so nine
// hours are under 3 MB and made in a few hundredths of a second. The frame is what ffmpeg's
// encoder writes for silence (mono, AAC-LC); the boxes are the fewest a player needs, with the
// index ahead of the sound so any place can be found at once.
function silentTrack(seconds) {
  const RATE = 22050, FRAME = [0x01, 0x18, 0x20, 0x07], PER = 100;   // PER frames to a chunk
  // n frames of 1024 samples (46 ms each), in chunks of PER; the last chunk holds what is left, so the
  // length is right to the frame (the lock screen shows it).
  const n = Math.max(1, Math.round(seconds * RATE / 1024)), chunks = Math.ceil(n / PER), rest = n - (chunks - 1) * PER, dur = n * 1024;
  const u32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255], u16 = (v) => [(v >> 8) & 255, v & 255];
  const str = (s) => [...s].map((c) => c.charCodeAt(0));
  const box = (type, ...parts) => { const body = parts.flat(); return [...u32(body.length + 8), ...str(type), ...body]; };
  const full = (type, flags, ...parts) => box(type, u32(flags), ...parts);
  const matrix = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap(u32);
  const config = [(2 << 3) | (7 >> 1), ((7 & 1) << 7) | (1 << 3)];   // AAC-LC, 22050 Hz (index 7), one channel
  const esds = full('esds', 0, [3, 23 + config.length, 0, 1, 0, 4, 15 + config.length, 0x40, 0x15, 0, 0, 0, ...u32(8000), ...u32(8000), 5, config.length, ...config, 6, 1, 2]);
  const mp4a = box('mp4a', [0, 0, 0, 0, 0, 0], u16(1), u32(0), u32(0), u16(1), u16(16), u16(0), u16(0), u32(RATE * 65536), esds);
  const moov = (offsets) => box('moov',
    full('mvhd', 0, u32(0), u32(0), u32(RATE), u32(dur), u32(0x10000), u16(0x100), u16(0), u32(0), u32(0), matrix, new Array(24).fill(0), u32(2)),
    box('trak',
      full('tkhd', 3, u32(0), u32(0), u32(1), u32(0), u32(dur), u32(0), u32(0), u16(0), u16(0), u16(0x100), u16(0), matrix, u32(0), u32(0)),
      box('mdia',
        full('mdhd', 0, u32(0), u32(0), u32(RATE), u32(dur), u16(0x55c4), u16(0)),
        full('hdlr', 0, u32(0), str('soun'), u32(0), u32(0), u32(0), [0]),
        box('minf', full('smhd', 0, u16(0), u16(0)), box('dinf', full('dref', 0, u32(1), full('url ', 1))),
          box('stbl', full('stsd', 0, u32(1), mp4a), full('stts', 0, u32(1), u32(n), u32(1024)), (rest === PER || chunks === 1 ? full('stsc', 0, u32(1), u32(1), u32(rest), u32(1)) : full('stsc', 0, u32(2), u32(1), u32(PER), u32(1), u32(chunks), u32(rest), u32(1))),
            full('stsz', 0, u32(FRAME.length), u32(n)), full('stco', 0, u32(chunks), offsets))))));
  const ftyp = box('ftyp', str('M4A '), u32(0), str('M4A '), str('mp42'), str('isom'));
  const bytes = n * FRAME.length, first = ftyp.length + moov(new Array(chunks * 4).fill(0)).length + 8, offsets = [];
  for (let c = 0; c < chunks; c++) offsets.push(...u32(first + c * PER * FRAME.length));
  const head = Uint8Array.from([...ftyp, ...moov(offsets), ...u32(bytes + 8), ...str('mdat')]), out = new Uint8Array(head.length + bytes);
  out.set(head); out.set(FRAME, head.length);
  for (let done = FRAME.length; done < bytes; done *= 2) out.copyWithin(head.length + done, head.length, head.length + Math.min(done, bytes - done));
  return new Blob([out], { type: 'audio/mp4' });
}
// (Silence as MP3, and AAC played at full speed for its first second, were compared against the
// glitch heard at each pause on an iPhone, 2026-12-01; AAC as it is was no worse.)
const quiet = { seconds: 0, url: '' };
export function silenceUrl(seconds) {
  const whole = Math.round(seconds * 10) / 10;
  if (quiet.seconds !== whole) { if (quiet.url) URL.revokeObjectURL(quiet.url); quiet.seconds = whole; quiet.url = URL.createObjectURL(silentTrack(whole)); }
  return quiet.url;
}

// ---------- sounds ----------
// Short tones that confirm an action when the phone is out of sight: two
// rising notes for a bookmark, a quick up or down pair for skipping forward
// or back, three notes at a picture or table. They play through their own
// small audio elements alongside the book.
const SOUNDS = {
  mark: [[880, 70], [1320, 120]],
  fwd: [[700, 45], [1050, 55]],
  back: [[1050, 45], [700, 55]],
  figure: [[660, 90], [880, 90], [1100, 150]],
  bark: [[620, 120], [0, 168], [560, 140]],   // Borky, tapped: two barks 0.42 s apart, as his two lunges are (a pitch of 0 is a rest)
};
// How the notes are voiced. Each style may change the pitch and length of a
// note and shapes its wave and its fade: `wave(x)` takes the number of
// cycles so far (its fraction is the position in the cycle) and `fade(k, len)` the sample's place in the note.
const sine = (x) => Math.sin(2 * Math.PI * x);
const VOICES = {
  chime: { pitch: 1, stretch: 1, wave: sine, fade: (k, len) => Math.min(1, k / 200, (len - k) / 400) },
  soft: { pitch: 0.5, stretch: 1.5, wave: sine, fade: (k, len) => Math.min(1, k / 700, (len - k) / 1100) },
  bell: { pitch: 1, stretch: 2.2, wave: (x) => (sine(x) + 0.5 * sine(2 * x) + 0.25 * sine(3 * x)) / 1.75, fade: (k, len) => Math.min(1, k / 60) * Math.exp(-4 * k / len) },
  click: { pitch: 1.6, stretch: 0.28, wave: (x) => (sine(x) > 0 ? 0.6 : -0.6), fade: (k, len) => Math.min(1, k / 20, (len - k) / 60) },
  // A robot dog's bark, after how a real one looks on a spectrogram: a burst under a fifth of a second
  // that starts hard and dies away, a stack of harmonics strongest around 1 kHz whose pitch jumps up
  // and falls back (`slide(t)`, t from 0 to 1 along the note), a rough undertone at half the pitch, and
  // breath: noise let through a band around `band` Hz, `noise(t)` of the mix, most at the start.
  bark: { pitch: 0.6, stretch: 1.25,
    wave: (x) => (0.5 * sine(x) + 0.9 * sine(2 * x) + 0.7 * sine(3 * x) + 0.4 * sine(4 * x) + 0.25 * sine(5 * x) + 0.15 * sine(6 * x) + 0.35 * sine(0.5 * x)) / 2.6,
    slide: (t) => 0.8 + 0.5 * Math.exp(-(((t - 0.22) / 0.25) ** 2)),
    band: 1100, noise: (t) => 0.3 + 0.4 * Math.exp(-9 * t),
    fade: (k, len) => 1.7 * Math.min(1, k / 250) * Math.exp(-3.4 * k / len) * Math.min(1, (len - k) / 200) },   // 1.7: as loud as the other voices
};
// Which setting names each sound's voice.
const WHEN = { mark: 'soundMark', fwd: 'soundSkip', back: 'soundSkip', figure: 'soundFigure' };
// Sounds that always have the same voice.
const OWN = { bark: 'bark' };
// The voice chosen for a sound, or 'none'. Settings saved when there was one
// style for everything, and a switch per event, are read as they were meant.
function voiceOf(key) {
  if (OWN[key]) return OWN[key];
  const v = settings[WHEN[key]];
  if (v === false) return 'none';
  return typeof v === 'string' ? v : settings.soundStyle || 'chime';
}
function toneData(notes, name) {
  const rate = 22050, gap = 0.03, voice = VOICES[name] || VOICES.chime;
  // Loudness 50 is the level the tones always had.
  const level = 0.6 * Math.max(10, Math.min(100, settings.soundVolume || 50)) / 100;
  const lengths = notes.map(([, ms]) => Math.max(1, Math.floor(rate * ms * voice.stretch / 1000)));
  const { buf, v } = wav(rate, lengths.reduce((sum, len) => sum + len + Math.floor(rate * gap), 0), 16);
  let at = 0;
  notes.forEach(([freq], n) => {
    const len = lengths[n], f = freq * voice.pitch;
    let x = 0;   // how many cycles the wave has made; counted up, so that a sliding pitch stays smooth
    // Noise, for a voice that has some: white noise through a resonator at the voice's band. The same
    // numbers every time, so a sound is the same sound each time it is made.
    const r = 0.93, b1 = 2 * r * Math.cos(2 * Math.PI * (voice.band || 1000) / rate), b2 = -r * r;
    let seed = 12345 + n, y1 = 0, y2 = 0;
    for (let k = 0; f && k < len; k++) {
      let s = voice.wave(x);
      if (voice.noise) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const y = (seed / 2147483648 - 1) * (1 - r) * 1.2 + b1 * y1 + b2 * y2;
        y2 = y1; y1 = y;
        const mix = voice.noise(k / len);
        s = s * (1 - mix) + Math.max(-1, Math.min(1, y)) * mix;
      }
      v.setInt16(44 + (at + k) * 2, Math.round(s * voice.fade(k, len) * level * 32767), true);
      x += f * (voice.slide ? voice.slide(k / len) : 1) / rate;
    }
    at += len + Math.floor(rate * gap);
  });
  return { buf, rate };
}
function toneWav(notes, name) {
  return new Blob([toneData(notes, name).buf], { type: 'audio/wav' });
}
const fx = {};
export const onIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
// A second HTML player can leave the book clock running but the book
// inaudible on iOS. Keep the book on its native player and send just the
// short cue to Web Audio. Unlock once from Play, then handle interruptions
// on each press (previously every other locked cue could be lost).
let cueContext, cueNumber = 0;
function unlockCue() {
  if (cueContext && cueContext.state !== 'closed') return;
  const Context = window.AudioContext || window.webkitAudioContext;
  cueContext = new Context();
  const ctx = cueContext;
  ctx.onstatechange = () => detail('bookmark audio: ' + ctx.state);
  ctx.resume().catch(e => log('bookmark audio unlock failed: ' + e.name));
}
async function playCue() {
  const n = ++cueNumber, started = Date.now();
  try {
    unlockCue();
    const ctx = cueContext;
    if (ctx.state !== 'running') {
      detail('resuming bookmark audio from ' + ctx.state);
      await ctx.resume();
    }
    // A locked context can resume only when the phone is unlocked again.
    if (n !== cueNumber || Date.now() - started > 1500 || ctx.state !== 'running') {
      detail('bookmark sound expired: ' + ctx.state);
      return;
    }
    const { buf, rate } = toneData(SOUNDS.mark, voiceOf('mark'));
    const pcm = new Int16Array(buf, 44);
    const buffer = ctx.createBuffer(1, pcm.length, rate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) samples[i] = pcm[i] / 32768;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    // iOS may interrupt a running context as the tone starts. Resume the
    // same source once. Never replay a backlog of old cues on unlock.
    const resume = () => {
      if (ctx.state !== 'interrupted' && ctx.state !== 'suspended') return;
      ctx.removeEventListener('statechange', resume);
      if (n === cueNumber && !bookPaused() && Date.now() - started < 1500) {
        detail('resuming interrupted bookmark sound');
        ctx.resume().catch(e => log('bookmark resume failed: ' + e.name));
      }
    };
    ctx.addEventListener('statechange', resume);
    const expiry = setTimeout(() => {
      ctx.removeEventListener('statechange', resume);
      source.disconnect();
      source.stop();
      detail('bookmark sound timed out: ' + ctx.state);
    }, 1500);
    source.onended = () => {
      clearTimeout(expiry);
      ctx.removeEventListener('statechange', resume);
      source.disconnect();
      detail('bookmark sound ended: ' + ctx.state);
      toneEnded();
    };
    source.start();
    detail('bookmark sound started: ' + ctx.state);
  } catch (e) { log('bookmark sound failed: ' + e.name); }
}
let fxReady = false;
// The lock screen is drawn from one of the page's players, and after a tone has played it is drawn
// from the tone: paused, at 0:00, while the book plays on (an iPhone, iOS 18.7, 2026-11-30). What
// was tried against that and dropped: emptying the tone's player when it ends (no better, and the
// tone came late); pausing and playing the book when a tone ends (it cut into the book, and after a
// skip it left the book stuck); the tones from Web Audio (iOS interrupts it on every other tone
// while the phone is locked, and swaps the lock screen's skip buttons for track buttons); a silent
// second player kept in step with the book (the lock screen went wrong in other ways). What works
// (2026-12-01): when a tone ends, the lock screen is sent the book's title and place again
// (`onToneEnd`, then `setMediaSession` in js/player.js), which has iOS choose afresh which player
// to show, without touching any playback.
let toneEnded = () => {};
export function onToneEnd(fn) { toneEnded = fn; }
function made(a) { a.addEventListener('ended', () => toneEnded()); return a; }
// After a tone is started from a tap, the book's player is told again what it is already doing,
// so that it is the last player the tap touched.
function bookLast() {
  try { if (audio.paused) audio.pause(); else { const p = audio.play(); if (p) p.catch(() => {}); } } catch (e) {}
}
// iOS only lets a page start sound it has already started once from a tap, so each tone is
// started the first time the user presses play, and stopped again at once, before a sound of it
// is made. Asking from the tap is what counts. A tone that was played out here, even muted, ended
// just after the book had started, and the lock screen was then drawn from it (wrong place and
// state on first locking, until a pause and play; an iPhone, iOS 18.7, 2026-12-01).
// A tone not yet loaded can ignore the pause and start once it has loaded, heard over the book at
// random a moment after play. So it is primed muted, and if it starts all the same it is stopped as
// soon as it does, before it can play out, and the lock screen is sent the book again (`toneEnded`).
// `sound` unmutes it and takes it out of `priming`, so a real tone asked for meanwhile is left alone.
const priming = new Set();
export function primeSounds() {
  if (!settings.sounds) return;
  if (onIOS && settings.markOverAudio && voiceOf('mark') !== 'none') {
    try { unlockCue(); } catch (e) { log('bookmark audio unavailable: ' + e.name); }
  }
  if (fxReady) return;
  fxReady = true;
  for (const key of Object.keys(SOUNDS)) {
    const a = fx[key] || (fx[key] = made(new Audio(URL.createObjectURL(toneWav(SOUNDS[key], voiceOf(key))))));
    a.preload = 'auto';
    a.muted = true;
    priming.add(a);
    const p = a.play();
    a.pause();
    if (p) p.then(() => {
      if (!priming.delete(a)) return;
      a.pause();
      try { a.currentTime = 0; } catch (e) {}
      a.muted = false;
      detail('sound "' + key + '" started while being readied; stopped');
      toneEnded();
    }, (e) => {
      if (priming.delete(a)) a.muted = false;
      if (e.name === 'NotAllowedError') { fxReady = false; log('sound "' + key + '" not allowed: ' + e.message); }
    });
    else { priming.delete(a); a.muted = false; }
  }
}
// A sound or the loudness changed: make the tones again, and play one to hear it.
// Called from a tap in Settings, which is also what lets iOS play them later.
export function retuneSounds(preview) {
  for (const key of Object.keys(SOUNDS)) {
    const a = fx[key] || (fx[key] = made(new Audio()));
    if (a.src) URL.revokeObjectURL(a.src);
    a.src = URL.createObjectURL(toneWav(SOUNDS[key], voiceOf(key)));
    a.preload = 'auto'; a.muted = false;
  }
  fxReady = false;   // the silent first play happens again at the next press of play
  if (preview && fx[preview] && voiceOf(preview) !== 'none') { fx[preview].play().catch(() => {}); bookLast(); }
}
// Makes a sound's player ahead of its first use, so that use does not wait for it to load.
export function readySound(key) {
  if (fx[key]) return fx[key];
  const a = fx[key] = made(new Audio(URL.createObjectURL(toneWav(SOUNDS[key], voiceOf(key)))));
  a.preload = 'auto'; a.load();
  return a;
}
// Plays a sound, and returns its player (or nothing when sounds are off): on iOS a sound starts a
// moment after it is asked for, and a caller with something to show in time with it can wait for
// the player's "playing" event.
export function sound(key) {
  if (!settings.sounds || voiceOf(key) === 'none') return;
  if (key === 'mark' && onIOS && !bookPaused()) {
    if (settings.markOverAudio) playCue();
    else detail('bookmark sound skipped during iOS playback');
    return;
  }
  const a = readySound(key);
  a.muted = false;   // it may still be on its silent first play
  priming.delete(a);
  try { a.currentTime = 0; } catch (e) {}
  const p = a.play();
  if (p) p.catch((e) => log('sound "' + key + '" did not play: ' + e.name));
  bookLast();
  return a;
}
