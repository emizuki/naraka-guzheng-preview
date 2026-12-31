'use strict';

const input = document.querySelector('#file');
const play = document.querySelector('#play');
const stopButton = document.querySelector('#stop');
const seek = document.querySelector('#seek');
const elapsed = document.querySelector('#elapsed');
const duration = document.querySelector('#duration');
const filename = document.querySelector('#filename');
const notice = document.querySelector('#notice');

let notes = [];
let trackDuration = 0;
let position = 0;
let playing = false;
let resumeOnRelease = false;
let loadingFile;
let timer;
let frame;
const sources = new Set();
// The original samples ring for up to two seconds, independent of MIDI note-off.
const release = 2;
const blockFrames = sampleRate / 4;

function foldPitch(n) {
  if (n < 48) return 48 + n % 12;
  if (n > 83) return 72 + n % 12;
  return n;
}

function timeLabel(seconds) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

function showPosition(seconds, fromSeek = false) {
  if (seconds === position) return;
  if (Math.floor(seconds) !== Math.floor(position)) elapsed.textContent = timeLabel(seconds);
  position = seconds;
  if (!fromSeek) seek.valueAsNumber = seconds;
  seek.style.setProperty('--fill', `${seconds / trackDuration * 100}%`);
}

function updateControls() {
  play.disabled = !notes.length || !tones;
  play.classList.toggle('playing', playing);
  play.title = playing ? 'Tạm dừng' : 'Phát';
  play.setAttribute('aria-label', play.title);
  stopButton.disabled = !playing && position === 0;
  seek.disabled = !notes.length;
}

function pause() {
  clearTimeout(timer);
  cancelAnimationFrame(frame);
  for (const source of sources) source.stop();
  sources.clear();
  clearLights();
  playing = false;
  resumeOnRelease = false;
  updateControls();
}

function resetPlayback() {
  showPosition(0);
  pause();
}

// Mix only the part of each pluck inside this block, including tails across seeks.
function mixBlock(first, from, length) {
  const buffer = audio.createBuffer(1, length, sampleRate);
  const mix = buffer.getChannelData(0);
  for (let i = first; i < notes.length; i++) {
    const note = notes[i];
    const offset = Math.round(note.time * sampleRate) - from;
    if (offset >= length) break;
    const pcm = tones[note.pitch - 48].getChannelData(0);
    const end = Math.min(length, offset + pcm.length);
    for (let j = Math.max(0, offset); j < end; j++) mix[j] += pcm[j - offset];
  }
  return buffer;
}

function start() {
  enableAudio();
  if (position >= trackDuration) showPosition(0);
  const origin = audio.currentTime + .025 - position;
  const next = notes.findIndex(note => note.time >= position);
  let visible = next === -1 ? notes.length : next;
  // Tracks and folded octaves can strike one key together. Keep every voice in the mix.
  const lastFlash = new Array(tones.length);
  let first = visible;
  while (first > 0 && notes[first - 1].time > position - release) first--;

  // Adjacent blocks share an exact sample boundary, even after a fractional seek.
  const originFrame = Math.round(origin * sampleRate);
  const endFrame = Math.ceil(trackDuration * sampleRate);
  let cursor = Math.round(position * sampleRate);

  function schedule() {
    const head = Math.ceil(audio.currentTime * sampleRate) - originFrame;
    const horizon = Math.min(endFrame, head + 3 * blockFrames);
    cursor = Math.max(cursor, head);
    while (cursor < horizon) {
      while (first < notes.length && notes[first].time + release <= cursor / sampleRate) first++;
      if (first === notes.length) return;
      cursor = Math.max(cursor, Math.round(notes[first].time * sampleRate));
      if (cursor >= horizon) break;

      const length = Math.min(blockFrames, endFrame - cursor);
      const buffer = mixBlock(first, cursor, length);
      const due = originFrame + cursor;
      const late = Math.max(0, Math.ceil(audio.currentTime * sampleRate) - due);
      if (late < length) {
        const source = playBuffer(buffer, (due + late) / sampleRate, late / sampleRate);
        sources.add(source);
        source.onended = () => sources.delete(source);
      }
      cursor += length;
    }
    if (cursor < endFrame) timer = setTimeout(schedule, 180);
  }

  function draw() {
    // Follow the frame reaching the speakers, not the lookahead used for audio.
    const heard = audio.getOutputTimestamp?.().contextTime ?? audio.currentTime;
    const now = heard - origin;
    if (now >= trackDuration) {
      resetPlayback();
      return;
    }
    while (visible < notes.length && notes[visible].time <= now) {
      const { pitch, time } = notes[visible++];
      const index = pitch - 48;
      if (now - time >= .2 || lastFlash[index] === time) continue;
      lastFlash[index] = time;
      light(pitch);
    }
    if (now > position) showPosition(now);
    frame = requestAnimationFrame(draw);
  }

  playing = true;
  updateControls();
  schedule();
  draw();
}

async function loadFile(file) {
  if (!file) return;
  loadingFile = file;
  notice.textContent = '';
  let midi;
  try {
    const bytes = await file.arrayBuffer();
    if (file !== loadingFile) return;
    midi = new Midi(bytes);
  } catch {
    if (file === loadingFile) notice.textContent = 'Không đọc được tệp. Hãy chọn tệp .mid hoặc .midi hợp lệ.';
    return;
  }
  const sequence = [];
  for (const track of midi.tracks) {
    for (const note of track.notes) sequence.push({ pitch: foldPitch(note.midi), time: note.time });
  }
  if (!sequence.length || !Number.isFinite(midi.duration)) {
    notice.textContent = 'Tệp MIDI không có nốt nào để phát.';
    return;
  }
  notes = sequence.sort((a, b) => a.time - b.time);
  trackDuration = Math.max(midi.duration, notes.at(-1).time + release);
  seek.max = trackDuration;
  filename.textContent = file.name;
  filename.title = file.name;
  duration.textContent = timeLabel(trackDuration);
  resetPlayback();
}

play.addEventListener('click', () => playing ? pause() : start());
stopButton.addEventListener('click', resetPlayback);
seek.addEventListener('input', () => {
  if (playing) {
    pause();
    resumeOnRelease = true;
  }
  showPosition(seek.valueAsNumber, true);
  updateControls();
});
seek.addEventListener('change', () => {
  if (resumeOnRelease && position < trackDuration) start();
  resumeOnRelease = false;
});
document.querySelector('#open').addEventListener('click', () => input.click());
input.addEventListener('change', () => {
  loadFile(input.files[0]);
  input.value = '';
});
document.addEventListener('dragover', event => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  document.body.classList.add('dragging');
});
document.addEventListener('dragleave', event => {
  if (!event.relatedTarget) document.body.classList.remove('dragging');
});
document.addEventListener('drop', event => {
  event.preventDefault();
  document.body.classList.remove('dragging');
  loadFile(event.dataTransfer.files[0]);
});
