/* ============================================================
   sound.js — WebAudio 효과음 (외부 음원 파일 없음)
   기본 OFF. 설정에서 켠 경우에만 소리가 난다.
   앱이 백그라운드로 가면 즉시 멈춘다.
   ============================================================ */
var Sound = (function () {
  'use strict';
  var ctx = null;

  function ensure() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try { ctx = new AC(); } catch (e) { return null; }
    }
    if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} }
    return ctx;
  }

  function tone(freq, startAt, dur, type, peak) {
    var c = ensure();
    if (!c) return;
    var t0 = c.currentTime + startAt;
    var osc = c.createOscillator();
    var g = c.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak || 0.09, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(c.destination);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  }

  function enabled() { return !!(Store.state.settings.sound); }

  return {
    enabled: enabled,
    tap: function () { if (!enabled()) return; tone(1180, 0, 0.05, 'triangle', 0.035); },
    pop: function () { if (!enabled()) return; tone(880, 0, 0.07, 'sine', 0.05); },
    correct: function () {
      if (!enabled()) return;
      tone(660, 0, 0.11, 'sine', 0.08);
      tone(990, 0.1, 0.16, 'sine', 0.075);
    },
    wrong: function () {
      if (!enabled()) return;
      tone(220, 0, 0.16, 'sawtooth', 0.045);
      tone(165, 0.1, 0.2, 'sawtooth', 0.04);
    },
    finish: function () {
      if (!enabled()) return;
      tone(523, 0, 0.1, 'sine', 0.07);
      tone(659, 0.09, 0.1, 'sine', 0.07);
      tone(784, 0.18, 0.2, 'sine', 0.07);
    },
    stop: function () { if (ctx && ctx.state === 'running') { try { ctx.suspend(); } catch (e) {} } }
  };
})();

document.addEventListener('visibilitychange', function () {
  if (document.hidden) Sound.stop();
});
