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
  var LANG = (function (l) { l = (l || 'en').toLowerCase(); return l.indexOf('zh-hant') === 0 ? 'zh-Hant' : l.indexOf('zh') === 0 ? 'zh-Hans' : l.slice(0, 2); })(document.documentElement.lang);
  var STR = {
    en: { cents: ' cents', target: 'target ', inTune: 'In tune', flat: 'Flat: tune up', sharp: 'Sharp: tune down', play: 'Play a note', noMic: 'This browser has no microphone access. Try Safari or Chrome over https.', asking: 'Asking for the microphone…', stopBtn: 'Stop tuner', startBtn: 'Start tuner', listening: 'Listening. Play one note and let it ring.', blocked: 'Microphone access was blocked. Allow the microphone for this site in your browser settings, then tap Start again.', noOpen: 'Could not open the microphone', stopped: 'Stopped. The microphone is off.' },
    de: { cents: ' Cent', target: 'Ziel ', inTune: 'Gestimmt', flat: 'Zu tief: höher stimmen', sharp: 'Zu hoch: tiefer stimmen', play: 'Spiel einen Ton', noMic: 'Dieser Browser hat keinen Mikrofonzugriff. Versuch es mit Safari oder Chrome über https.', asking: 'Mikrofonzugriff wird angefragt…', stopBtn: 'Stimmgerät stoppen', startBtn: 'Stimmgerät starten', listening: 'Hört zu. Spiel einen Ton und lass ihn klingen.', blocked: 'Der Mikrofonzugriff wurde blockiert. Erlaube das Mikrofon für diese Seite in den Browsereinstellungen und tippe dann erneut auf Start.', noOpen: 'Mikrofon konnte nicht geöffnet werden', stopped: 'Gestoppt. Das Mikrofon ist aus.' },
    es: { cents: ' cents', target: 'objetivo ', inTune: 'Afinado', flat: 'Bajo: sube la afinación', sharp: 'Alto: baja la afinación', play: 'Toca una nota', noMic: 'Este navegador no tiene acceso al micrófono. Prueba con Safari o Chrome por https.', asking: 'Pidiendo acceso al micrófono…', stopBtn: 'Detener afinador', startBtn: 'Iniciar afinador', listening: 'Escuchando. Toca una nota y déjala sonar.', blocked: 'Se ha bloqueado el acceso al micrófono. Permite el micrófono para este sitio en los ajustes del navegador y vuelve a pulsar Iniciar.', noOpen: 'No se pudo abrir el micrófono', stopped: 'Detenido. El micrófono está apagado.' },
    fr: { cents: ' cents', target: 'cible ', inTune: 'Juste', flat: 'Trop bas : remontez', sharp: 'Trop haut : descendez', play: 'Jouez une note', noMic: 'Ce navigateur n’a pas accès au micro. Essayez Safari ou Chrome en https.', asking: 'Demande d’accès au micro…', stopBtn: 'Arrêter l’accordeur', startBtn: 'Démarrer l’accordeur', listening: 'À l’écoute. Jouez une note et laissez-la sonner.', blocked: 'L’accès au micro a été bloqué. Autorisez le micro pour ce site dans les réglages du navigateur, puis touchez Démarrer à nouveau.', noOpen: 'Impossible d’ouvrir le micro', stopped: 'Arrêté. Le micro est coupé.' },
    ja: { cents: ' セント', target: '目標 ', inTune: '合っています', flat: '低い：上げて', sharp: '高い：下げて', play: '音を1つ鳴らしてください', noMic: 'このブラウザはマイクを使えません。https で Safari か Chrome をお試しください。', asking: 'マイクへのアクセスを確認中…', stopBtn: 'チューナーを停止', startBtn: 'チューナーを開始', listening: '聴いています。音を1つ鳴らして伸ばしてください。', blocked: 'マイクへのアクセスがブロックされました。ブラウザの設定でこのサイトのマイクを許可してから、もう一度「開始」をタップしてください。', noOpen: 'マイクを開けませんでした', stopped: '停止しました。マイクはオフです。' },
    ko: { cents: ' 센트', target: '목표 ', inTune: '맞음', flat: '낮음: 올리세요', sharp: '높음: 내리세요', play: '음을 하나 연주하세요', noMic: '이 브라우저는 마이크를 사용할 수 없습니다. https에서 Safari나 Chrome을 사용해 보세요.', asking: '마이크 권한 요청 중…', stopBtn: '튜너 중지', startBtn: '튜너 시작', listening: '듣는 중. 음을 하나 연주하고 울리게 두세요.', blocked: '마이크 접근이 차단되었습니다. 브라우저 설정에서 이 사이트의 마이크를 허용한 뒤 다시 시작을 누르세요.', noOpen: '마이크를 열 수 없습니다', stopped: '중지됨. 마이크가 꺼졌습니다.' },
    'zh-Hans': { cents: ' 音分', target: '目标 ', inTune: '已调准', flat: '偏低：调高', sharp: '偏高：调低', play: '请弹一个音', noMic: '此浏览器无法使用麦克风。请通过 https 使用 Safari 或 Chrome。', asking: '正在请求麦克风权限…', stopBtn: '停止调音', startBtn: '开始调音', listening: '正在聆听。弹一个音，让它持续发声。', blocked: '麦克风权限被阻止。请在浏览器设置中允许本网站使用麦克风，然后再点“开始”。', noOpen: '无法打开麦克风', stopped: '已停止，麦克风已关闭。' },
    'zh-Hant': { cents: ' 音分', target: '目標 ', inTune: '已調準', flat: '偏低：調高', sharp: '偏高：調低', play: '請彈一個音', noMic: '此瀏覽器無法使用麥克風。請透過 https 使用 Safari 或 Chrome。', asking: '正在請求麥克風權限…', stopBtn: '停止調音', startBtn: '開始調音', listening: '正在聆聽。彈一個音，讓它持續發聲。', blocked: '麥克風權限被封鎖。請在瀏覽器設定中允許本網站使用麥克風，然後再點「開始」。', noOpen: '無法開啟麥克風', stopped: '已停止，麥克風已關閉。' }
  };
  var S = STR[LANG] || STR.en;
  function fmt(x, d) { return LANG === 'en' ? x.toFixed(d) : x.toLocaleString(document.documentElement.lang, { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: false }); }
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
    $('hz').textContent = fmt(hz, 1) + ' Hz';
    var c = Math.round(n.cents) || 0; // avoid -0
    $('cents').textContent = (c > 0 ? '+' : '') + c + S.cents;
    $('target').textContent = S.target + fmt(n.target, 2) + ' Hz';
    var pos = 50 + Math.max(-50, Math.min(50, n.cents));
    $('needle').style.left = pos + '%';
    $('meter').classList.toggle('ok', Math.abs(n.cents) <= 5);
    $('meter').setAttribute('aria-valuenow', String(Math.round(n.cents)));
    $('verdict').textContent = Math.abs(n.cents) <= 5 ? S.inTune : (n.cents < 0 ? S.flat : S.sharp);
  }

  function loop(t) {
    raf = requestAnimationFrame(loop);
    if (t - lastT < 45) return; // ~20 readings per second is plenty
    lastT = t;
    analyser.getFloatTimeDomainData(buf);
    if (rms(buf) < 0.008) {
      if (!silentSince) silentSince = t;
      if (t - silentSince > 1200) { recent = []; $('verdict').textContent = S.play; }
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
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { $('status').innerHTML = '<span class="err">' + S.noMic + '</span>'; return; }
    var AC = window.AudioContext || window.webkitAudioContext;
    ctx = ctx || new AC();
    if (ctx.resume) ctx.resume();
    $('status').textContent = S.asking;
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }).then(function (s) {
      stream = s;
      var src = ctx.createMediaStreamSource(s);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 4096;
      buf = new Float32Array(analyser.fftSize);
      src.connect(analyser);
      btn.textContent = S.stopBtn; btn.setAttribute('aria-pressed', 'true');
      $('status').textContent = S.listening;
      $('verdict').textContent = S.play;
      raf = requestAnimationFrame(loop);
    }).catch(function (err) {
      var msg = (err && err.name === 'NotAllowedError') ? S.blocked : S.noOpen + ' (' + (err && err.name || 'error') + ').';
      $('status').innerHTML = '<span class="err">' + msg + '</span>';
    });
  }

  function stop() {
    cancelAnimationFrame(raf);
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = null; recent = [];
    $('start').textContent = S.startBtn; $('start').setAttribute('aria-pressed', 'false');
    $('status').textContent = S.stopped;
  }

  document.addEventListener('DOMContentLoaded', function () {
    setA4(a4);
    $('start').addEventListener('click', start);
    $('a4').addEventListener('input', function (e) { setA4(e.target.value); });
    $('a4n').addEventListener('change', function (e) { setA4(e.target.value); });
    $('a4reset').addEventListener('click', function () { setA4(440); });
  });
})(this);
