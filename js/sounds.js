// Generated sounds: short confirmation tones, and a silent loop that keeps the iOS audio
// session alive across a pause.

import { log } from './log.js';
import { settings } from './state.js';
import { audio } from './ui/dom.js';

// Installed to the home screen, iOS will not let the app restart audio from
// the lock screen once it has fully paused: the player reports "playing" but
// stays silent until the app is opened. Playing a silent loop alongside keeps
// the audio session open across a pause, so play works again from the lock
// screen. It stops itself after a while so a forgotten pause costs no battery.
const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const KEEP_ALIVE_MS = 15 * 60 * 1000;
let keep = null, keepTimer = null, keepKind = '';
// The loop's clip, by settings.keepLoop: 10 s, or half a second. While the book is paused the
// loop is the only thing playing, and the lock screen takes it for the book: pause is offered for
// a paused book. Seen with both clips on an iPhone (iOS 18.7, 2026-11-30), and reported by others
// as beyond a page's reach: mediaSession.playbackState is only a hint to iOS. A hum from Web
// Audio in the loop's place is reported not to hold the session at all (WebKit suspends it in the
// background), so it was not kept.
const CLIP = { long: 10, short: 0.5 };
const loopKind = () => (settings.keepLoop === true ? 'long' : CLIP[settings.keepLoop] ? settings.keepLoop : 'off');
export let keepOn = false;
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
function silentWav(seconds) {
  const rate = 8000, { buf } = wav(rate, rate * seconds, 8);
  new Uint8Array(buf, 44).fill(128);   // 8-bit silence is the midpoint
  return new Blob([buf], { type: 'audio/wav' });
}
// A silent track as long as a book, for the book's own player during a pause (`hold` in
// js/player.js): AAC in an MP4 file, where silence is the same 4 bytes for every frame, so nine
// hours are under 3 MB and made in a few hundredths of a second. The frame is what ffmpeg's
// encoder writes for silence (mono, AAC-LC); the boxes are the fewest a player needs, with the
// index ahead of the sound so any place can be found at once.
function silentTrack(seconds) {
  const RATE = 22050, FRAME = [0x01, 0x18, 0x20, 0x07], PER = 100;   // PER frames to a chunk
  const chunks = Math.max(1, Math.ceil(seconds * RATE / 1024 / PER)), n = chunks * PER, dur = n * 1024;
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
          box('stbl', full('stsd', 0, u32(1), mp4a), full('stts', 0, u32(1), u32(n), u32(1024)), full('stsc', 0, u32(1), u32(1), u32(PER), u32(1)),
            full('stsz', 0, u32(FRAME.length), u32(n)), full('stco', 0, u32(chunks), offsets))))));
  const ftyp = box('ftyp', str('M4A '), u32(0), str('M4A '), str('mp42'), str('isom'));
  const bytes = n * FRAME.length, first = ftyp.length + moov(new Array(chunks * 4).fill(0)).length + 8, offsets = [];
  for (let c = 0; c < chunks; c++) offsets.push(...u32(first + c * PER * FRAME.length));
  const head = Uint8Array.from([...ftyp, ...moov(offsets), ...u32(bytes + 8), ...str('mdat')]), out = new Uint8Array(head.length + bytes);
  out.set(head); out.set(FRAME, head.length);
  for (let done = FRAME.length; done < bytes; done *= 2) out.copyWithin(head.length + done, head.length, head.length + Math.min(done, bytes - done));
  return new Blob([out], { type: 'audio/mp4' });
}
const quiet = { seconds: 0, url: '' };
export function silenceUrl(seconds) {
  const whole = Math.ceil(seconds);
  if (quiet.seconds !== whole) { if (quiet.url) URL.revokeObjectURL(quiet.url); quiet.seconds = whole; quiet.url = URL.createObjectURL(silentTrack(whole)); }
  return quiet.url;
}
// The loop plays only while the book is paused (since 2026-11-30; before, from the first play on).
// The lock screen is drawn from one of the page's players, and on an iPhone (iOS 18.7) it was the
// loop or a tone as often as the book: with every other player off the bar was right, and with the
// loop on it showed the loop's place (0:02, back to 0:00) whenever iOS drew it afresh. What fits
// what was seen is that iOS takes the player that started last. So during playing only the book
// plays, and it starts after the loop does.
// At a tap on play: the loop is started once and stopped, since iOS only lets a page start sound it
// has already started from a tap. The book, started by the same tap, is then started over, so that
// it is the last to have started.
let keepReadied = false;
export function keepReady() {
  const kind = loopKind();
  if (!standalone || kind === 'off') return;
  if (!keep) { keep = new Audio(URL.createObjectURL(silentWav(CLIP[kind]))); keep.loop = true; keepKind = kind; keepReadied = false; }
  if (keepReadied) return;
  keepReadied = true;
  keep.play().then(() => {
    log('keep-alive: ready (' + CLIP[kind] + ' s clip)');
    if (keepOn) return;   // paused meanwhile: the loop is wanted
    keep.pause();
    if (!audio.paused) { audio.pause(); const p = audio.play(); if (p) p.catch(() => {}); }
  }, (e) => { keepReadied = false; log('keep-alive not ready: ' + e.name); });
}
// On at a pause, off once the book is playing again.
export function keepAlive(on) {
  clearTimeout(keepTimer);
  if (on) {
    if (!standalone || !keep || !keepReadied || loopKind() === 'off') return;
    if (keepOn && !keep.paused) return;
    keepOn = true;
    keep.play().then(() => log('keep-alive: on'), (e) => { keepOn = false; log('keep-alive failed: ' + e.name); });
  } else if (keepOn) {
    keepOn = false;
    keep.pause();
    log('keep-alive: off');
  }
}
// After a pause, the silent loop runs on for a while, then stops.
export function keepAliveLater() {
  if (keepOn) keepTimer = setTimeout(() => keepAlive(false), KEEP_ALIVE_MS);
}
// The two ways of holding on to the audio session, as set in Settings → Diagnostics: the loop
// above, and telling Safari outright that the app plays audio (being tried: it may do the
// loop's job). Called at launch and when either setting changes.
export function applyAudio() {
  // Another clip, or none: the loop stops, and the next play starts the one chosen.
  if (keep && loopKind() !== keepKind) { keepAlive(false); URL.revokeObjectURL(keep.src); keep = null; keepReadied = false; }
  const session = navigator.audioSession, type = settings.audioPlayback ? 'playback' : 'auto';
  if (!session || session.type === type) return;
  try { session.type = type; log('audio session: ' + type); } catch (e) { log('audio session refused: ' + e.name); }
}
applyAudio();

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
function toneWav(notes, name) {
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
  return new Blob([buf], { type: 'audio/wav' });
}
const fx = {};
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
export function primeSounds() {
  if (fxReady || !settings.sounds) return;
  fxReady = true;
  for (const key of Object.keys(SOUNDS)) {
    const a = fx[key] || (fx[key] = made(new Audio(URL.createObjectURL(toneWav(SOUNDS[key], voiceOf(key))))));
    a.preload = 'auto';
    const p = a.play();
    a.pause();
    if (p) p.catch((e) => { if (e.name === 'NotAllowedError') { fxReady = false; log('sound "' + key + '" not allowed: ' + e.message); } });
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
  const a = readySound(key);
  a.muted = false;   // it may still be on its silent first play
  try { a.currentTime = 0; } catch (e) {}
  const p = a.play();
  if (p) p.catch((e) => log('sound "' + key + '" did not play: ' + e.name));
  bookLast();
  return a;
}
