/* Online metronome. Lookahead scheduler: a timer wakes every 25 ms and queues clicks on the
   Web Audio clock a short time ahead, so the clicks themselves never depend on timer accuracy. */
(function (root) {
  'use strict';
  var MIN = 30, MAX = 300;
  var METERS = { '2/4': 2, '3/4': 3, '4/4': 4, '5/4': 5, '6/8': 6, '7/8': 7, '9/8': 9, '12/8': 12 };

  function clampBpm(v) { v = Math.round(Number(v)); if (!isFinite(v)) return 120; return Math.min(MAX, Math.max(MIN, v)); }

  // Average of the last few tap intervals (ms timestamps). A gap over 2 s starts over.
  function tapTempo(taps) {
    var t = taps.slice(-5), iv = [];
    for (var i = 1; i < t.length; i++) { var d = t[i] - t[i - 1]; if (d > 2000) iv = []; else iv.push(d); }
    if (!iv.length) return null;
    var avg = iv.reduce(function (a, b) { return a + b; }, 0) / iv.length;
    return clampBpm(60000 / avg);
  }

  function defaultLevels(beats) { var l = []; for (var i = 0; i < beats; i++) l.push(i === 0 ? 2 : 1); return l; }

  // Advance state and return every click whose time falls before horizon.
  // state: {next, beat, bpm, levels}. Each click: {time, beat, level}.
  function schedule(state, horizon) {
    var out = [];
    while (state.next < horizon) {
      out.push({ time: state.next, beat: state.beat, level: state.levels[state.beat] });
      state.next += 60 / state.bpm;
      state.beat = (state.beat + 1) % state.levels.length;
    }
    return out;
  }

  var api = { clampBpm: clampBpm, tapTempo: tapTempo, defaultLevels: defaultLevels, schedule: schedule, METERS: METERS, MIN: MIN, MAX: MAX };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.Metronome = api;

  // ---------- UI ----------
  var LANG = (function (l) { l = (l || 'en').toLowerCase(); return l.indexOf('zh-hant') === 0 ? 'zh-Hant' : l.indexOf('zh') === 0 ? 'zh-Hans' : l.slice(0, 2); })(document.documentElement.lang);
  var STR = {
    en: { start: 'Start', stop: 'Stop', noAudio: 'This browser does not support Web Audio.', silent: 'On iPhone, turn off silent mode if you hear nothing.', levels: ['muted', 'normal', 'accent'], beat: function (n, l) { return 'Beat ' + n + ': ' + l + '. Tap to change'; }, tapped: function (b) { return 'Tap tempo: ' + b + ' BPM'; }, keep: 'Keep tapping…' },
    de: { start: 'Start', stop: 'Stopp', noAudio: 'Dieser Browser unterstützt kein Web Audio.', silent: 'Auf dem iPhone den Stumm-Modus ausschalten, falls du nichts hörst.', levels: ['stumm', 'normal', 'betont'], beat: function (n, l) { return 'Schlag ' + n + ': ' + l + '. Tippen zum Ändern'; }, tapped: function (b) { return 'Tap-Tempo: ' + b + ' BPM'; }, keep: 'Weiter tippen…' },
    es: { start: 'Iniciar', stop: 'Detener', noAudio: 'Este navegador no admite Web Audio.', silent: 'En el iPhone, desactiva el modo silencio si no oyes nada.', levels: ['silenciado', 'normal', 'acento'], beat: function (n, l) { return 'Tiempo ' + n + ': ' + l + '. Pulsa para cambiar'; }, tapped: function (b) { return 'Tap tempo: ' + b + ' BPM'; }, keep: 'Sigue pulsando…' },
    fr: { start: 'Démarrer', stop: 'Arrêter', noAudio: 'Ce navigateur ne prend pas en charge Web Audio.', silent: 'Sur iPhone, désactivez le mode silencieux si vous n’entendez rien.', levels: ['coupé', 'normal', 'accent'], beat: function (n, l) { return 'Temps ' + n + ' : ' + l + '. Touchez pour changer'; }, tapped: function (b) { return 'Tap tempo : ' + b + ' BPM'; }, keep: 'Continuez à taper…' },
    ja: { start: '開始', stop: '停止', noAudio: 'このブラウザは Web Audio に対応していません。', silent: 'iPhone で音が出ない場合は、消音モードをオフにしてください。', levels: ['ミュート', '通常', 'アクセント'], beat: function (n, l) { return n + '拍目：' + l + '。タップで変更'; }, tapped: function (b) { return 'タップテンポ：' + b + ' BPM'; }, keep: 'タップを続けて…' },
    ko: { start: '시작', stop: '정지', noAudio: '이 브라우저는 Web Audio를 지원하지 않습니다.', silent: 'iPhone에서 소리가 안 들리면 무음 모드를 끄세요.', levels: ['음소거', '보통', '강세'], beat: function (n, l) { return n + '박: ' + l + '. 눌러서 변경'; }, tapped: function (b) { return '탭 템포: ' + b + ' BPM'; }, keep: '계속 탭하세요…' },
    'zh-Hans': { start: '开始', stop: '停止', noAudio: '此浏览器不支持 Web Audio。', silent: '在 iPhone 上听不到声音时，请关闭静音模式。', levels: ['静音', '普通', '重音'], beat: function (n, l) { return '第 ' + n + ' 拍：' + l + '。点按切换'; }, tapped: function (b) { return '点按测速：' + b + ' BPM'; }, keep: '继续点按…' },
    'zh-Hant': { start: '開始', stop: '停止', noAudio: '此瀏覽器不支援 Web Audio。', silent: '在 iPhone 上聽不到聲音時，請關閉靜音模式。', levels: ['靜音', '一般', '重音'], beat: function (n, l) { return '第 ' + n + ' 拍：' + l + '。點按切換'; }, tapped: function (b) { return '點按測速：' + b + ' BPM'; }, keep: '繼續點按…' }
  };
  var S = STR[LANG] || STR.en;
  var $ = function (id) { return document.getElementById(id); };
  var ctx = null, timer = 0, raf = 0, running = false, queue = [], taps = [];
  var state = { next: 0, beat: 0, bpm: 120, levels: defaultLevels(4) };
  var saved = {};
  try { saved = JSON.parse(localStorage.getItem('metronome') || '{}'); } catch (e) {}
  state.bpm = clampBpm(saved.bpm || 120);
  var meter = METERS[saved.meter] ? saved.meter : '4/4';
  state.levels = defaultLevels(METERS[meter]);

  function save() { try { localStorage.setItem('metronome', JSON.stringify({ bpm: state.bpm, meter: meter })); } catch (e) {} }

  function click(time, level) {
    if (level === 0) return;
    var osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = level === 2 ? 1600 : 1000;
    var peak = (level === 2 ? 0.5 : 0.3) * Number($('vol').value);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), time + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.04);
    osc.connect(g); g.connect(ctx.destination);
    osc.start(time); osc.stop(time + 0.05);
  }

  function tick() {
    // Background tabs throttle timers to about 1 s, so look further ahead while hidden.
    var ahead = document.hidden ? 1.5 : 0.12;
    schedule(state, ctx.currentTime + ahead).forEach(function (n) { click(n.time, n.level); queue.push(n); });
  }

  function draw() {
    raf = requestAnimationFrame(draw);
    var now = ctx.currentTime, cur = null;
    while (queue.length && queue[0].time <= now) cur = queue.shift();
    if (cur) {
      var dots = $('beats').children;
      for (var i = 0; i < dots.length; i++) dots[i].classList.toggle('on', i === cur.beat);
    }
  }

  function startStop() {
    if (running) {
      running = false; clearInterval(timer); cancelAnimationFrame(raf); queue = [];
      var dots = $('beats').children; for (var i = 0; i < dots.length; i++) dots[i].classList.remove('on');
      $('play').textContent = S.start; $('play').setAttribute('aria-pressed', 'false');
      return;
    }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { $('status').innerHTML = '<span class="err">' + S.noAudio + '</span>'; return; }
    ctx = ctx || new AC();
    if (ctx.resume) ctx.resume();
    running = true;
    state.beat = 0; state.next = ctx.currentTime + 0.06;
    tick(); timer = setInterval(tick, 25);
    raf = requestAnimationFrame(draw);
    $('play').textContent = S.stop; $('play').setAttribute('aria-pressed', 'true');
    $('status').textContent = S.silent;
  }

  function setBpm(v) {
    state.bpm = clampBpm(v);
    $('bpmv').firstChild.nodeValue = state.bpm;
    $('bpm').value = state.bpm; $('bpmn').value = state.bpm;
    save();
  }

  var LABEL = S.levels;
  function buildBeats() {
    var box = $('beats'); box.innerHTML = '';
    state.levels.forEach(function (lv, i) {
      var b = document.createElement('button');
      b.type = 'button'; b.textContent = i + 1; b.dataset.level = lv;
      b.setAttribute('aria-label', S.beat(i + 1, LABEL[lv]));
      b.addEventListener('click', function () {
        var nl = (state.levels[i] + 2) % 3; // accent -> normal -> muted -> accent
        state.levels[i] = nl; b.dataset.level = nl;
        b.setAttribute('aria-label', S.beat(i + 1, LABEL[nl]));
      });
      box.appendChild(b);
    });
  }

  function setMeter(m) {
    meter = m; state.levels = defaultLevels(METERS[m]);
    if (state.beat >= state.levels.length) state.beat = 0;
    $('meter').value = m; buildBeats(); save();
  }

  function tap() {
    var now = performance.now();
    if (taps.length && now - taps[taps.length - 1] > 2000) taps = [];
    taps.push(now); if (taps.length > 6) taps.shift();
    var b = tapTempo(taps);
    if (b) setBpm(b);
    $('status').textContent = b ? S.tapped(b) : S.keep;
  }

  document.addEventListener('DOMContentLoaded', function () {
    setBpm(state.bpm); setMeter(meter);
    $('play').addEventListener('click', startStop);
    $('tap').addEventListener('click', tap);
    $('bpm').addEventListener('input', function (e) { setBpm(e.target.value); });
    $('bpmn').addEventListener('change', function (e) { setBpm(e.target.value); });
    $('minus').addEventListener('click', function () { setBpm(state.bpm - 1); });
    $('plus').addEventListener('click', function () { setBpm(state.bpm + 1); });
    $('meter').addEventListener('change', function (e) { setMeter(e.target.value); });
    document.addEventListener('keydown', function (e) {
      var tag = (e.target && e.target.tagName) || '';
      if (/INPUT|SELECT|TEXTAREA|BUTTON/.test(tag) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === ' ') { e.preventDefault(); startStop(); }
      else if (e.key === 't' || e.key === 'T') tap();
      else if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); setBpm(state.bpm + 1); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); setBpm(state.bpm - 1); }
    });
  });
})(this);
