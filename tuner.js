/* Online chromatic tuner. Pitch detection: YIN (de Cheveigne & Kawahara, 2002). Runs in the browser only. */
(function (root) {
  'use strict';
  var NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

  // YIN pitch estimate for a Float32Array frame. Returns Hz, or -1 when no clear pitch.
  function yin(buf, sampleRate, opts) {
    opts = opts || {};
    var threshold = opts.threshold || 0.12;
    var minHz = opts.minHz || 40, maxHz = opts.maxHz || 2000;
    var tauMin = Math.max(2, Math.floor(sampleRate / maxHz));
    var tauMax = Math.min(Math.floor(sampleRate / minHz), Math.floor(buf.length / 2));
    var W = buf.length - tauMax;
    if (tauMax <= tauMin || W < 32) return -1;
    var d = new Float32Array(tauMax + 1), i, tau;
    for (tau = 1; tau <= tauMax; tau++) {
      var s = 0;
      for (i = 0; i < W; i++) { var x = buf[i] - buf[i + tau]; s += x * x; }
      d[tau] = s;
    }
    // cumulative mean normalized difference
    var cm = new Float32Array(tauMax + 1), run = 0;
    cm[0] = 1;
    for (tau = 1; tau <= tauMax; tau++) { run += d[tau]; cm[tau] = run > 0 ? d[tau] * tau / run : 1; }
    var best = -1;
    for (tau = tauMin; tau <= tauMax; tau++) {
      if (cm[tau] < threshold) {
        while (tau + 1 <= tauMax && cm[tau + 1] < cm[tau]) tau++;
        best = tau; break;
      }
    }
    if (best < 0) return -1;
    // parabolic interpolation on the raw difference function
    var t = best;
    if (t > 1 && t < tauMax) {
      var a = d[t - 1], b = d[t], c = d[t + 1], den = a + c - 2 * b;
      if (den !== 0) t = t + (a - c) / (2 * den);
    }
    return sampleRate / t;
  }

  function rms(buf) { var s = 0; for (var i = 0; i < buf.length; i++) s += buf[i] * buf[i]; return Math.sqrt(s / buf.length); }

  // Nearest equal-tempered note for a frequency, given the A4 reference.
  function noteFromFreq(hz, a4) {
    a4 = a4 || 440;
    var midiFloat = 69 + 12 * Math.log2(hz / a4);
    var midi = Math.round(midiFloat);
    var cents = Math.round((midiFloat - midi) * 1000) / 10;
    return { midi: midi, name: NAMES[((midi % 12) + 12) % 12], octave: Math.floor(midi / 12) - 1, cents: cents, target: a4 * Math.pow(2, (midi - 69) / 12) };
  }

  function clampA4(v) { v = Math.round(Number(v)); if (!isFinite(v)) return 440; return Math.min(450, Math.max(430, v)); }

  function median(arr) { var s = arr.slice().sort(function (a, b) { return a - b; }); var m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

  var api = { yin: yin, rms: rms, noteFromFreq: noteFromFreq, clampA4: clampA4, median: median };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.Tuner = api;

  // ---------- UI ----------
  var $ = function (id) { return document.getElementById(id); };
  var ctx = null, stream = null, analyser = null, buf = null, raf = 0, recent = [], lastT = 0, silentSince = 0;
  var a4 = 440;
  try { a4 = clampA4(localStorage.getItem('tuner.a4') || 440); } catch (e) {}

  function setA4(v) {
    a4 = clampA4(v);
    $('a4').value = a4; $('a4n').value = a4; $('a4v').textContent = a4 + ' Hz';
    try { localStorage.setItem('tuner.a4', a4); } catch (e) {}
  }

  function show(hz) {
    var n = noteFromFreq(hz, a4);
    $('note').innerHTML = n.name + '<sub>' + n.octave + '</sub>';
    $('hz').textContent = hz.toFixed(1) + ' Hz';
    var c = Math.round(n.cents) || 0; // avoid -0
    $('cents').textContent = (c > 0 ? '+' : '') + c + ' cents';
    $('target').textContent = 'target ' + n.target.toFixed(2) + ' Hz';
    var pos = 50 + Math.max(-50, Math.min(50, n.cents));
    $('needle').style.left = pos + '%';
    $('meter').classList.toggle('ok', Math.abs(n.cents) <= 5);
    $('meter').setAttribute('aria-valuenow', String(Math.round(n.cents)));
    $('verdict').textContent = Math.abs(n.cents) <= 5 ? 'In tune' : (n.cents < 0 ? 'Flat: tune up' : 'Sharp: tune down');
  }

  function loop(t) {
    raf = requestAnimationFrame(loop);
    if (t - lastT < 45) return; // ~20 readings per second is plenty
    lastT = t;
    analyser.getFloatTimeDomainData(buf);
    if (rms(buf) < 0.008) {
      if (!silentSince) silentSince = t;
      if (t - silentSince > 1200) { recent = []; $('verdict').textContent = 'Play a note'; }
      return;
    }
    silentSince = 0;
    var hz = yin(buf, ctx.sampleRate);
    if (hz <= 0) return;
    recent.push(hz); if (recent.length > 5) recent.shift();
    show(median(recent));
  }

  function start() {
    var btn = $('start');
    if (stream) { stop(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { $('status').innerHTML = '<span class="err">This browser has no microphone access. Try Safari or Chrome over https.</span>'; return; }
    var AC = window.AudioContext || window.webkitAudioContext;
    ctx = ctx || new AC();
    if (ctx.resume) ctx.resume();
    $('status').textContent = 'Asking for the microphone…';
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }).then(function (s) {
      stream = s;
      var src = ctx.createMediaStreamSource(s);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 4096;
      buf = new Float32Array(analyser.fftSize);
      src.connect(analyser);
      btn.textContent = 'Stop tuner'; btn.setAttribute('aria-pressed', 'true');
      $('status').textContent = 'Listening. Play one note and let it ring.';
      $('verdict').textContent = 'Play a note';
      raf = requestAnimationFrame(loop);
    }).catch(function (err) {
      var msg = (err && err.name === 'NotAllowedError') ? 'Microphone access was blocked. Allow the microphone for this site in your browser settings, then tap Start again.' : 'Could not open the microphone (' + (err && err.name || 'error') + ').';
      $('status').innerHTML = '<span class="err">' + msg + '</span>';
    });
  }

  function stop() {
    cancelAnimationFrame(raf);
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = null; recent = [];
    $('start').textContent = 'Start tuner'; $('start').setAttribute('aria-pressed', 'false');
    $('status').textContent = 'Stopped. The microphone is off.';
  }

  document.addEventListener('DOMContentLoaded', function () {
    setA4(a4);
    $('start').addEventListener('click', start);
    $('a4').addEventListener('input', function (e) { setA4(e.target.value); });
    $('a4n').addEventListener('change', function (e) { setA4(e.target.value); });
    $('a4reset').addEventListener('click', function () { setA4(440); });
  });
})(this);
