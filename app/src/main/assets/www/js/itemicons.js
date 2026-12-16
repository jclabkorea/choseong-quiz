/* ============================================================
   itemicons.js — 가방·상점 아이템 전용 그림 아이콘 (v1.7.0 #7524)
   ------------------------------------------------------------
   담백한 파스텔 톤. 아이템 종류마다 한 가지 그림을 정해 두고
   가방·상점·결과 화면이 같은 그림을 함께 쓴다.

     ItemIcon.pic('syll', 40)   → <svg …>

   종류: syll remove meaning time double shield key summon revive
         coin shard pass ads token chest xp
   ============================================================ */
var ItemIcon = (function () {
  'use strict';

  var C = {
    mint: '#8FC3B4', mintD: '#5E9C8B', mintL: '#D9EDE7',
    peach: '#F0A987', peachD: '#C97A57', peachL: '#FBE2D4',
    butter: '#F3D089', butterD: '#C79A44', butterL: '#FBEFD2',
    lilac: '#B9A6DC', lilacD: '#8A72B8', lilacL: '#EAE2F7',
    rose: '#EFA6BC', roseD: '#C2718B', roseL: '#FBDDE5',
    ink: '#53463D', cream: '#FFFCF6', cream2: '#FBF2E5'
  };

  /* 24 그리드 안에 그리는 그림 — 색은 여기서만 정한다 */
  var PIC = {
    syll: function () {
      return '<rect x="3.4" y="6.2" width="17.2" height="12.6" rx="3.4" fill="' + C.cream + '" stroke="' + C.mintD + '" stroke-width="1.7"/>' +
        '<rect x="5.6" y="8.6" width="5.6" height="7.4" rx="1.8" fill="' + C.mintL + '" stroke="' + C.mintD + '" stroke-width="1.2"/>' +
        '<path d="M8.4 9.8v5M6.8 10.6h3.2M6.8 13.4h3.2" stroke="' + C.mintD + '" stroke-width="1.1" stroke-linecap="round"/>' +
        '<circle cx="15.4" cy="10.6" r="1.1" fill="' + C.butterD + '"/><circle cx="18" cy="10.6" r="1.1" fill="' + C.butterD + '"/>' +
        '<circle cx="16.7" cy="14.2" r="1.5" fill="' + C.peach + '" opacity=".85"/>';
    },
    remove: function () {
      return '<rect x="3.2" y="4.6" width="17.6" height="14.8" rx="3.4" fill="' + C.cream + '" stroke="' + C.peachD + '" stroke-width="1.7"/>' +
        '<path d="M7 9.4h6.2M7 12h8.4M7 14.6h4" stroke="' + C.ink + '" stroke-width="1.5" stroke-linecap="round" opacity=".35"/>' +
        '<path d="M14.6 12.4l5 5M19.6 12.4l-5 5" stroke="' + C.roseD + '" stroke-width="2.4" stroke-linecap="round"/>';
    },
    meaning: function () {
      return '<path d="M5 5.4h9.4l4.6 4.6v8.6a1.4 1.4 0 0 1-1.4 1.4H5a1.4 1.4 0 0 1-1.4-1.4V6.8A1.4 1.4 0 0 1 5 5.4z" fill="' + C.butterL + '" stroke="' + C.butterD + '" stroke-width="1.7" stroke-linejoin="round"/>' +
        '<path d="M14.2 5.6v4.6h4.6" fill="none" stroke="' + C.butterD + '" stroke-width="1.5"/>' +
        '<path d="M7 12.4h7M7 15.2h5" stroke="' + C.ink + '" stroke-width="1.4" stroke-linecap="round" opacity=".45"/>';
    },
    time: function () {
      return '<circle cx="12" cy="13" r="7.4" fill="' + C.cream + '" stroke="' + C.mintD + '" stroke-width="1.8"/>' +
        '<path d="M12 9.2V13l2.8 1.8" stroke="' + C.peachD + '" stroke-width="1.9" stroke-linecap="round"/>' +
        '<path d="M9.4 3.4h5.2" stroke="' + C.mintD + '" stroke-width="1.8" stroke-linecap="round"/>' +
        '<path d="M18.6 6.4l1.6-1.6" stroke="' + C.mintD + '" stroke-width="1.6" stroke-linecap="round"/>';
    },
    double: function () {
      return '<rect x="3" y="6.6" width="8" height="10.8" rx="2.6" fill="' + C.peachL + '" stroke="' + C.peachD + '" stroke-width="1.6"/>' +
        '<rect x="13" y="6.6" width="8" height="10.8" rx="2.6" fill="' + C.peach + '" stroke="' + C.peachD + '" stroke-width="1.6"/>' +
        '<path d="M5.6 10.4l1.6 3.2M7.2 10.4l-1.6 3.2" stroke="' + C.peachD + '" stroke-width="1.4" stroke-linecap="round"/>' +
        '<path d="M15.6 10.4l1.6 3.2M17.2 10.4l-1.6 3.2" stroke="' + C.cream + '" stroke-width="1.4" stroke-linecap="round"/>';
    },
    shield: function () {
      return '<path d="M12 3.4 5 6.1v5.6c0 4.2 2.9 7.5 7 8.7 4.1-1.2 7-4.5 7-8.7V6.1z" fill="' + C.mintL + '" stroke="' + C.mintD + '" stroke-width="1.8" stroke-linejoin="round"/>' +
        '<path d="M8.8 12.2l2.4 2.4 4-4.4" fill="none" stroke="' + C.mintD + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
    },
    key: function () {
      return '<circle cx="8.6" cy="11.4" r="3.6" fill="' + C.butterL + '" stroke="' + C.butterD + '" stroke-width="1.8"/>' +
        '<path d="M12.2 11.4h8.2M17.4 11.4v3.4M19.8 11.4v2.4" stroke="' + C.butterD + '" stroke-width="1.9" stroke-linecap="round"/>' +
        '<circle cx="8.6" cy="11.4" r="1.2" fill="' + C.butterD + '"/>';
    },
    summon: function () {
      return '<path d="M3.6 8.2h16.8v3.2a2.3 2.3 0 0 0 0 4.6v3.2H3.6v-3.2a2.3 2.3 0 0 0 0-4.6z" fill="' + C.lilacL + '" stroke="' + C.lilacD + '" stroke-width="1.7" stroke-linejoin="round"/>' +
        '<path d="M13.6 8.6v11" stroke="' + C.lilacD + '" stroke-width="1.5" stroke-dasharray="2 2.2"/>' +
        '<path d="M8.4 13.4l1.2 2.4 2.4 1.2-2.4 1.2-1.2 2.4" fill="none" stroke="' + C.lilacD + '" stroke-width="1.4" stroke-linejoin="round"/>' +
        '<circle cx="17.4" cy="14.4" r="2.6" fill="' + C.rose + '" opacity=".9"/>';
    },
    revive: function () {
      return '<path d="M12 20.4S4.4 15.8 4.4 10.6a4.2 4.2 0 0 1 7.6-2.4 4.2 4.2 0 0 1 7.6 2.4c0 5.2-7.6 9.8-7.6 9.8z" fill="' + C.roseL + '" stroke="' + C.roseD + '" stroke-width="1.8" stroke-linejoin="round"/>' +
        '<path d="M12 9.6v6M9.6 12h4.8" stroke="' + C.roseD + '" stroke-width="1.8" stroke-linecap="round"/>';
    },
    coin: function () {
      return '<circle cx="12" cy="12" r="8.4" fill="' + C.butter + '" stroke="' + C.butterD + '" stroke-width="1.8"/>' +
        '<circle cx="12" cy="12" r="5.6" fill="none" stroke="' + C.butterD + '" stroke-width="1.3" opacity=".7"/>' +
        '<path d="M13.8 9.8c-.6-.7-3.3-.9-3.3.7 0 1.6 3.3.7 3.3 2.4 0 1.6-2.9 1.5-3.6.7" fill="none" stroke="' + C.butterD + '" stroke-width="1.6" stroke-linecap="round"/>';
    },
    shard: function () {
      return '<path d="M12 3.6l3 3-1.4 1.4 1.2 1.2 3.8-.4 1.4 3.2-2 2.6 1.2 4.4-3.4 1.8-3.4-1.8-3.4 1.8-3.4-1.8 1.2-4.4-2-2.6L4.4 8l3.8.4 1.2-1.2L8 5.8z" fill="' + C.mintL + '" stroke="' + C.mintD + '" stroke-width="1.6" stroke-linejoin="round"/>';
    },
    pass: function () {
      return '<rect x="3.4" y="6" width="17.2" height="12" rx="3" fill="' + C.peachL + '" stroke="' + C.peachD + '" stroke-width="1.7"/>' +
        '<path d="M7.4 6.4v11.2" stroke="' + C.peachD + '" stroke-width="1.5" stroke-dasharray="2 2.4"/>' +
        '<path d="M12.4 9.2l1 2.2 2.4.3-1.8 1.7.5 2.4-2.1-1.2-2.1 1.2.5-2.4-1.8-1.7 2.4-.3z" fill="' + C.butter + '" stroke="' + C.butterD + '" stroke-width="1"/>';
    },
    ads: function () {
      return '<rect x="3.4" y="6.4" width="17.2" height="11.2" rx="3" fill="' + C.cream + '" stroke="' + C.ink + '" stroke-width="1.6" opacity=".85"/>' +
        '<path d="M8 15.4V9l4.4 2.2-1.2 1.1 2.6 2.6" fill="none" stroke="' + C.ink + '" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" opacity=".45"/>' +
        '<path d="M5.6 17.4 18.4 7.4" stroke="' + C.roseD + '" stroke-width="2.2" stroke-linecap="round"/>' +
        '<circle cx="16.6" cy="10.4" r="2.6" fill="' + C.roseL + '" stroke="' + C.roseD + '" stroke-width="1.4"/>';
    },
    token: function () {
      return '<circle cx="12" cy="12" r="8.2" fill="' + C.cream2 + '" stroke="' + C.ink + '" stroke-width="1.6" opacity=".8"/>' +
        '<path d="M8.6 9.4l1.4 2.6 2.6.4-1.9 1.8.5 2.6-2.3-1.3-2.3 1.3.5-2.6L5.2 12.4l2.6-.4z" fill="' + C.butter + '" stroke="' + C.butterD + '" stroke-width=".9"/>' +
        '<path d="M15 9.6h4M15 12.4h4M15 15.2h2.6" stroke="' + C.ink + '" stroke-width="1.3" stroke-linecap="round" opacity=".35"/>';
    },
    chest: function () {
      return '<rect x="3.4" y="9.6" width="17.2" height="9.4" rx="2.4" fill="' + C.butterL + '" stroke="' + C.butterD + '" stroke-width="1.8"/>' +
        '<path d="M3.6 10.4c0-3.4 3.8-5.6 8.4-5.6s8.4 2.2 8.4 5.6" fill="' + C.peachL + '" stroke="' + C.butterD + '" stroke-width="1.8"/>' +
        '<rect x="10.4" y="11.6" width="3.2" height="4" rx="1" fill="' + C.butterD + '"/>';
    },
    xp: function () {
      return '<path d="M12 3.6 14.5 9l5.9.8-4.3 4.1 1 5.9-5.1-2.8-5.1 2.8 1-5.9L3.6 9.8 9.5 9z" fill="' + C.butterL + '" stroke="' + C.butterD + '" stroke-width="1.7" stroke-linejoin="round"/>';
    },
    /* v1.7.3 #7917 — 보물상자 시간 가속권(번개 단 구름 상자) */
    chestspeed: function () {
      return '<rect x="3.4" y="10.4" width="17.2" height="8.8" rx="2.4" fill="' + C.mintL + '" stroke="' + C.mintD + '" stroke-width="1.8"/>' +
        '<path d="M3.6 11.2c0-3.4 3.8-5.6 8.4-5.6s8.4 2.2 8.4 5.6" fill="' + C.cream + '" stroke="' + C.mintD + '" stroke-width="1.8"/>' +
        '<path d="M12.6 6.6l-2.8 4.2h2.6l-1 4.2 4.2-5h-2.8z" fill="' + C.butter + '" stroke="' + C.butterD + '" stroke-width="1.2" stroke-linejoin="round"/>';
    },
    /* v1.7.3 #7917 — 보물상자 자동 열기(돌아가는 화살표 상자) */
    chestauto: function () {
      return '<rect x="3.6" y="11" width="16.8" height="8.4" rx="2.4" fill="' + C.lilacL + '" stroke="' + C.lilacD + '" stroke-width="1.8"/>' +
        '<path d="M3.8 11.8c0-3.2 3.7-5.4 8.2-5.4s8.2 2.2 8.2 5.4" fill="' + C.cream + '" stroke="' + C.lilacD + '" stroke-width="1.8"/>' +
        '<path d="M8 19.4a7.4 7.4 0 0 1 12-5.6" fill="none" stroke="' + C.lilacD + '" stroke-width="1.7" stroke-linecap="round"/>' +
        '<path d="M20.6 10.2v3.8h-3.8" fill="none" stroke="' + C.lilacD + '" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>' +
        '<path d="M10.4 14.2l1.6 3.2 1.6-3.2" fill="none" stroke="' + C.roseD + '" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>';
    }
  };

  function pic(kind, size, cls) {
    var k = PIC[kind] ? kind : 'coin';
    var s = size || 40;
    return '<svg class="itic' + (cls ? ' ' + cls : '') + '" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" aria-hidden="true">' + PIC[k]() + '</svg>';
  }
  /* 배지 배경 톤 — 종류마다 같은 색을 쓴다 */
  var TONE = {
    syll: 'mint', remove: 'peach', meaning: 'butter', time: 'mint', double: 'peach',
    shield: 'mint', key: 'butter', summon: 'lilac', revive: 'rose', coin: 'butter',
    shard: 'mint', pass: 'peach', ads: 'rose', token: 'plain', chest: 'butter', xp: 'butter',
    chestspeed: 'mint', chestauto: 'lilac'
  };
  function tone(kind) { return TONE[kind] || 'plain'; }

  return { pic: pic, tone: tone };
})();
