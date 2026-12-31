'use strict';

const keys = new Map();
const shortcuts = new Map();
const repeatAnimations = new Map();
const hint = document.querySelector('#hint');
const level = document.querySelector('#volume');
const mute = document.querySelector('#mute');
const punctuation = { Comma: ',', Period: '.', Semicolon: ';', Slash: '/', Minus: '-', BracketLeft: '[' };
const degrees = [1, 1, 2, 2, 3, 4, 4, 5, 5, 6, 6, 7];
const syllables = ['do', 're', 'mi', 'fa', 'so', 'la', 'ti'];
const names = ['Đô', 'Rê', 'Mi', 'Fa', 'Sol', 'La', 'Si'];

function buildBank(bank, start, bindings, column) {
  for (const [index, shortcut] of [...bindings].entries()) {
    const pitch = start + index;
    const octave = Math.floor(pitch / 12) - 1;
    const degree = degrees[pitch % 12];
    const sharp = degree === degrees[pitch % 12 - 1];
    const key = document.createElement('button');
    key.type = 'button';
    key.disabled = true;
    key.className = `note octave-${octave}${sharp ? ' sharp' : ''}`;
    key.dataset.pitch = pitch;
    key.style.gridColumn = `${sharp ? column - 1 : column} / span 2`;
    if (!sharp) column += 2;
    key.setAttribute('aria-label', `${names[degree - 1]}${sharp ? ' thăng' : ''} ${octave}, phím ${shortcut}`);
    key.setAttribute('aria-keyshortcuts', shortcut);
    key.innerHTML = `<span class="disc">
      <span class="degree">${sharp ? '<i>♯</i>' : ''}${degree}</span>
      <span class="syllable">${syllables[degree - 1]}</span>
    </span><kbd>${shortcut}</kbd>`;
    key.addEventListener('pointerdown', event => {
      if (event.button === 0 && !key.disabled) playByHand(pitch);
    });
    // Keyboard and assistive activation have no preceding pointerdown.
    key.addEventListener('click', event => {
      if (event.detail === 0) playByHand(pitch);
    });
    key.addEventListener('animationend', event => {
      // The shortcut's flash ends slightly before the disc's.
      repeatAnimations.delete(key);
      if (event.animationName === 'pluck') key.classList.remove('ringing');
    });
    bank.append(key);
    keys.set(pitch, key);
    shortcuts.set(shortcut, pitch);
  }
}

// The in-game split is between E4 and F4. The lower bank starts half a key to the right.
buildBank(document.querySelector('#high'), 65, 'Q2W3E4RT6Y7UI9O0P-[', 1);
buildBank(document.querySelector('#low'), 48, 'ZSXDCVGBHNJM,L.;/', 2);

document.addEventListener('keydown', event => {
  if (event.ctrlKey || event.altKey || event.metaKey || event.repeat || event.isComposing) return;
  // Match the game's physical layout; also accept the same characters on a numpad.
  const shortcut = /^(Key|Digit)/.test(event.code) ? event.code.at(-1) : punctuation[event.code] ?? event.key.toUpperCase();
  const pitch = shortcuts.get(shortcut);
  if (!pitch || keys.get(pitch).disabled) return;
  event.preventDefault();
  playByHand(pitch);
});

function light(pitch) {
  const key = keys.get(pitch);
  if (!key.classList.contains('ringing')) {
    key.classList.add('ringing');
    return;
  }

  let flashes = repeatAnimations.get(key);
  if (!flashes) {
    flashes = key.getAnimations({ subtree: true })
      .filter(a => a.animationName === 'pluck' || a.animationName === 'tag');
    repeatAnimations.set(key, flashes);
  }
  for (const flash of flashes) flash.currentTime = 0;
}

function clearLights() {
  repeatAnimations.clear();
  for (const key of keys.values()) key.classList.remove('ringing');
}

const sampleRate = 44100;
let tones;
let audio;
let output;
let lastVolume = Number(level.value);

async function loadTones(encoded) {
  const decoder = new OfflineAudioContext(1, 1, sampleRate);
  try {
    tones = await Promise.all(encoded.map(text => {
      const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(text) : Uint8Array.from(atob(text), c => c.charCodeAt(0));
      return decoder.decodeAudioData(bytes.buffer);
    }));
  } catch {
    hint.textContent = 'Không đọc được bộ tiếng đàn. Hãy thử trình duyệt mới hơn.';
    return;
  }
  for (const key of keys.values()) key.disabled = false;
  hint.textContent = 'Gõ phím hoặc chạm vào nốt để chơi';
  updateControls();
}

function enableAudio() {
  if (!audio) {
    audio = new AudioContext({ latencyHint: 'interactive', sampleRate });
    output = audio.createGain();
    output.gain.value = level.valueAsNumber / 100;
    output.connect(audio.destination);
  }
  if (audio.state !== 'running') audio.resume();
}

function playBuffer(buffer, when, offset = 0) {
  const source = audio.createBufferSource();
  source.buffer = buffer;
  source.connect(output);
  source.start(when, offset);
  return source;
}

function playByHand(pitch) {
  enableAudio();
  playBuffer(tones[pitch - 48], audio.currentTime);
  light(pitch);
}

function changeVolume() {
  const value = level.valueAsNumber;
  if (value) lastVolume = value;
  if (output) output.gain.setTargetAtTime(value / 100, audio.currentTime, .008);
  level.style.setProperty('--fill', `${value}%`);
  mute.classList.toggle('muted', !value);
  mute.title = value ? 'Tắt tiếng' : 'Bật tiếng';
  mute.setAttribute('aria-label', mute.title);
}
level.addEventListener('input', changeVolume);
mute.addEventListener('click', () => {
  level.value = level.valueAsNumber ? 0 : lastVolume;
  changeVolume();
});
