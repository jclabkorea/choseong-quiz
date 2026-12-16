/* ============================================================
   prefetch.js — v1.5.1 레벨 확장 팩 백그라운드 프리페치
   ------------------------------------------------------------
   로컬 문항은 Lv.1~10 (12주제 · 1,700문항).
   Lv.10 을 다 풀었거나 Lv.11 이상에 도전하거나, 단계별 게임
   10단계(v1.7.1)에 들어서면 다음 구간 문항 240개
   (Lv.11~12 · 12주제 × 10문항 × 2레벨)를 원격 확장 팩에서 미리 받아
   문제은행에 합친다. 그래서 "문제가 바닥나서 멈추는 순간"이 없다.

   · 팩 주소: data/packs/lv11.json (웹·앱 모두 같은 상대 경로)
   · 성공하면 Store.mergeRemote 로 합치고 다시는 받지 않는다(세션 내).
   · 실패(오프라인·404)해도 게임은 그대로 — 변형 엔진이 이어 받는다.
   ============================================================ */
var Prefetch = (function () {
  'use strict';

  var PACKS = [
    { lv: 11, file: 'data/packs/lv11.json', levels: [11, 12], count: 240 }
  ];
  var state = { loading: false, loaded: {}, count: 0, error: '', asked: 0 };

  function packFor(level) {
    var lv = Math.max(1, level || 1);
    for (var i = 0; i < PACKS.length; i++) {
      if (lv >= PACKS[i].lv - 1 && !state.loaded[PACKS[i].file]) return PACKS[i];
    }
    return null;
  }

  function url(file) {
    /* ?v 는 캐시 무효화용 — 자원 버전과 같게 둔다 */
    var v = (window.APP_VERSION_TAG || '1.5.1');
    return file + '?v=' + v;
  }

  function merge(items) {
    if (!Array.isArray(items) || !items.length) return 0;
    if (window.Store && Store.mergeRemote) return Store.mergeRemote(items);
    return 0;
  }

  /**
   * 팩을 받아 둔다. cb(err, added)
   * 이미 받았으면 즉시 cb(null, 0).
   */
  function load(pack, cb) {
    pack = pack || PACKS[0];
    var done = cb || function () {};
    if (state.loaded[pack.file]) { done(null, 0); return true; }
    if (state.loading) { done(null, 0); return false; }
    if (typeof fetch !== 'function') { state.error = 'no_fetch'; done('no_fetch', 0); return false; }
    state.loading = true;
    state.error = '';
    fetch(url(pack.file), { cache: 'force-cache' })
      .then(function (r) {
        if (!r.ok) throw new Error('http_' + r.status);
        return r.json();
      })
      .then(function (data) {
        var items = (data && data.items) || [];
        var added = merge(items);
        state.loaded[pack.file] = true;
        state.count += items.length;
        state.loading = false;
        if (window.Analytics && Analytics.event) Analytics.event('pack_load', { pack: pack.file, n: items.length });
        if (window.UI && UI.bridge && UI.bridge.logEvent) UI.bridge.logEvent('pack_load', { pack: pack.file, n: items.length });
        done(null, added, items.length);
      })
      .catch(function (e) {
        state.loading = false;
        state.error = String((e && e.message) || e || 'error');
        done(state.error, 0);
      });
    return true;
  }

  /** 지금 레벨·단계에서 팩이 필요한가 — 필요하면 조용히 받아 둔다
      v1.7.1 — 프로필 Lv.10 뿐 아니라 스테이지 10단계(Store.packLevel ≥ 10)에도 받는다 */
  function maybe(cb) {
    if (!window.Store) return false;
    var need = false;
    try { need = Store.needsPack(); } catch (e) { need = false; }
    if (!need) return false;
    var lv = (Store.packLevel ? Store.packLevel() : Store.levelInfo().level);
    var pack = packFor(lv);
    if (!pack) {
      /* 신호는 왔는데 레벨 기준이 안 닿는 경우(예전 저장소) — 아직 안 받은 첫 팩을 받는다 */
      for (var i = 0; i < PACKS.length; i++) {
        if (!state.loaded[PACKS[i].file]) { pack = PACKS[i]; break; }
      }
    }
    if (!pack) return false;
    state.asked += 1;
    load(pack, cb);
    return true;
  }

  function status() {
    return {
      loading: state.loading,
      loaded: Object.keys(state.loaded),
      count: state.count,
      error: state.error,
      needed: window.Store ? (function () { try { return Store.needsPack(); } catch (e) { return false; } })() : false
    };
  }

  /** 테스트·개발용 — 팩 파일을 직접 지정해 받는다 */
  function loadFile(file, cb) {
    return load({ lv: 1, file: file }, cb);
  }

  return {
    PACKS: PACKS,
    load: load,
    loadFile: loadFile,
    maybe: maybe,
    status: status,
    packFor: packFor,
    reset: function () { state = { loading: false, loaded: {}, count: 0, error: '', asked: 0 }; }
  };
})();
