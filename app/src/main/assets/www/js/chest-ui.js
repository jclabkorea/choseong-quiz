/* ============================================================
   chest-ui.js — v1.5.0 보물상자 그림과 개봉 풀스크린 연출
   ------------------------------------------------------------
   · 상자는 아이콘이 아니라 '물건' — 나무 몸통 · 덮는 뚜껑 · 민트 쇠테 · 황금 자물쇠.
   · 등급(노멀·희귀·에픽·전설·초월)마다 색이 다르고, 등급이 높을수록 크게 빛난다.
   · 연출 순서: 어두워짐 → 상자 낙하 → 덜컹덜컹(틈새 빛) → 뚜껑 열림 · 빛줄기 · 컨페티
                → 보상 카드 → '받기' 를 눌러야 실제 지급(Store.chestClaim).
   · 저장소에 until(절대 시각)을 두므로 앱을 껐다 켜도 타이머가 이어진다.
   ============================================================ */
var ChestUI = (function () {
  'use strict';

  /* ---------- 등급별 상자 색 ---------- */
  var PALETTE = {
    normal: { woodA: '#EFC08C', woodB: '#D19A5F', woodLine: '#8A5C33', grain: '#B98046', side: '#B87F44',
              lidA: '#F7D6AC', lidB: '#E0AE79', rim: '#C2894F', metalA: '#9FD6C4', metalB: '#6FB4A1', metalLine: '#3F7A6B',
              goldA: '#FDE6A9', goldB: '#EDBB5B', goldLine: '#A97C26', glow: 'rgba(255,226,158,.75)' },
    rare:    { woodA: '#F0C79B', woodB: '#D3A06A', woodLine: '#8A5C33', grain: '#BC8A52', side: '#B8823F',
              lidA: '#FBE3C0', lidB: '#E5B884', rim: '#C98F52', metalA: '#A9E7D3', metalB: '#5FC3A6', metalLine: '#2F7F68',
              goldA: '#FDF0BC', goldB: '#F0C86A', goldLine: '#A97C26', glow: 'rgba(150,236,208,.8)' },
    epic:    { woodA: '#D9CBF2', woodB: '#B49FDD', woodLine: '#6B5A9B', grain: '#9C86C9', side: '#9A83C9',
              lidA: '#E9DEFB', lidB: '#CBB8EE', rim: '#A48FD4', metalA: '#CBBEF4', metalB: '#9A85D8', metalLine: '#6A55A8',
              goldA: '#FDF0C8', goldB: '#F0C86A', goldLine: '#A97C26', glow: 'rgba(196,170,255,.85)' },
    legend:  { woodA: '#F7CE93', woodB: '#DFA35B', woodLine: '#8A5C33', grain: '#C4874A', side: '#CE9048',
              lidA: '#FFE6B8', lidB: '#EFC078', rim: '#D79B4E', metalA: '#FFE6A2', metalB: '#EFC35F', metalLine: '#A97C26',
              goldA: '#FFF3CE', goldB: '#F3C85F', goldLine: '#9C6E1C', glow: 'rgba(255,214,120,.95)' },
    myth:    { woodA: '#F5C8D8', woodB: '#DE9CB4', woodLine: '#8E4E67', grain: '#C9809A', side: '#CE8AA2',
              lidA: '#FDE0EA', lidB: '#EFB1C6', rim: '#D98FAA', metalA: '#F7D7E6', metalB: '#E39CBC', metalLine: '#A85F7E',
              goldA: '#FFF3CE', goldB: '#F4CE6A', goldLine: '#9C6E1C', glow: 'rgba(255,190,220,.95)' }
  };

  var uid = 0;

  /* ---------- 상자 SVG (상태 = locked | ready | opened) ---------- */
  function chestSVG(state, opts) {
    opts = opts || {};
    var id = 'cg' + (++uid);
    var C = PALETTE[opts.tier] || PALETTE.normal;
    var locked = state === 'locked';
    var open = !!opts.open;
    var empty = !!opts.empty;
    var w = opts.w || 74, h = opts.h || 68;
    var cls = 'cm-chest st-' + state + (open ? ' opened' : '') + (locked ? ' is-locked' : '') + (empty ? ' is-empty' : '');

    var lid = 'M15 50V31.4C15 28 18.4 25 22.8 25h54.4C81.6 25 85 28 85 31.4V50Z';
    var body = 'M16 52h68a4.5 4.5 0 0 1 4.5 4.5v22A4.5 4.5 0 0 1 84 83H16a4.5 4.5 0 0 1-4.5-4.5v-22A4.5 4.5 0 0 1 16 52z';
    var dim = locked ? ' opacity=".92"' : '';

    return '<svg class="' + cls + '" viewBox="0 0 100 92" width="' + w + '" height="' + h + '" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
      '<defs>' +
        '<linearGradient id="' + id + 'w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + C.woodA + '"/><stop offset="1" stop-color="' + C.woodB + '"/></linearGradient>' +
        '<linearGradient id="' + id + 'l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + C.lidA + '"/><stop offset="1" stop-color="' + C.lidB + '"/></linearGradient>' +
        '<linearGradient id="' + id + 'm" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="' + C.metalB + '"/><stop offset=".32" stop-color="' + C.metalA + '"/><stop offset="1" stop-color="' + C.metalB + '"/></linearGradient>' +
        '<linearGradient id="' + id + 'g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + C.goldA + '"/><stop offset="1" stop-color="' + C.goldB + '"/></linearGradient>' +
        '<radialGradient id="' + id + 'in" cx=".5" cy=".25" r=".8"><stop offset="0" stop-color="#FFF8E0"/><stop offset=".45" stop-color="' + C.goldB + '"/><stop offset="1" stop-color="#8A5728"/></radialGradient>' +
        '<clipPath id="' + id + 'bc"><path d="' + body + '"/></clipPath>' +
        '<clipPath id="' + id + 'lc"><path d="' + lid + '"/></clipPath>' +
      '</defs>' +

      '<ellipse cx="50" cy="88" rx="33" ry="4.4" fill="#7A5533" opacity=".22"/>' +

      /* 몸통 */
      '<path d="' + body + '" fill="url(#' + id + 'w)" stroke="' + C.woodLine + '" stroke-width="2.9" stroke-linejoin="round"' + dim + '/>' +
      '<g clip-path="url(#' + id + 'bc)">' +
        '<path d="M18 64h64M18 73h64" stroke="' + C.grain + '" stroke-width="1.6" opacity=".5"/>' +
        '<rect x="74" y="48" width="14" height="40" fill="' + C.side + '" opacity=".5"/>' +
      '</g>' +
      '<path d="M12.8 49.4h74.4a3.6 3.6 0 0 1 0 7.2H12.8a3.6 3.6 0 0 1 0-7.2z" fill="' + C.rim + '" stroke="' + C.woodLine + '" stroke-width="2.5"/>' +
      '<rect x="17" y="81.5" width="14" height="7" rx="3" fill="' + C.woodB + '" stroke="' + C.woodLine + '" stroke-width="2.2"/>' +
      '<rect x="69" y="81.5" width="14" height="7" rx="3" fill="' + C.woodB + '" stroke="' + C.woodLine + '" stroke-width="2.2"/>' +
      '<g clip-path="url(#' + id + 'bc)">' +
        '<rect x="24.5" y="53" width="7" height="36" fill="url(#' + id + 'm)" stroke="' + C.metalLine + '" stroke-width="1.7"/>' +
        '<rect x="68.5" y="53" width="7" height="36" fill="url(#' + id + 'm)" stroke="' + C.metalLine + '" stroke-width="1.7"/>' +
      '</g>' +

      /* 열린 안쪽 */
      '<g class="in-open">' +
        '<ellipse cx="50" cy="53.6" rx="36" ry="8.8" fill="#3F2611"/>' +
        '<ellipse cx="50" cy="53.4" rx="34.4" ry="7.8" fill="none" stroke="#6B4423" stroke-width="2"/>' +
        '<ellipse cx="50" cy="53" rx="28" ry="5.4" fill="url(#' + id + 'in)"/>' +
        (empty ? '' :
          '<circle cx="37" cy="52.4" r="4.8" fill="#FBE08F" stroke="#A97C26" stroke-width="1.8"/>' +
          '<circle cx="57.5" cy="54" r="4.1" fill="#FBE08F" stroke="#A97C26" stroke-width="1.8"/>' +
          '<circle cx="47" cy="50.4" r="3.7" fill="#FFF3CE" stroke="#A97C26" stroke-width="1.8"/>') +
      '</g>' +

      /* 뚜껑 */
      '<g class="lid">' +
        '<path d="' + lid + '" fill="url(#' + id + 'l)" stroke="' + C.woodLine + '" stroke-width="2.9" stroke-linejoin="round"/>' +
        '<g clip-path="url(#' + id + 'lc)">' +
          '<path d="M13 33h74M13 39.5h74" stroke="' + C.grain + '" stroke-width="1.3" opacity=".3"/>' +
          '<rect x="24.5" y="20" width="7" height="34" fill="url(#' + id + 'm)" stroke="' + C.metalLine + '" stroke-width="1.7"/>' +
          '<rect x="68.5" y="20" width="7" height="34" fill="url(#' + id + 'm)" stroke="' + C.metalLine + '" stroke-width="1.7"/>' +
        '</g>' +
        '<path d="M12.8 45.6h74.4a3.2 3.2 0 0 1 0 6.4H12.8a3.2 3.2 0 0 1 0-6.4z" fill="' + C.rim + '" stroke="' + C.woodLine + '" stroke-width="2"/>' +
        '<path d="M20.5 33.5c.6-3.6 2.4-6 5.2-7.2" fill="none" stroke="#FFF9EE" stroke-width="3" stroke-linecap="round" opacity=".85"/>' +
        '<g class="lockplate">' +
          '<path d="M43 39.6h14v11.8a5.4 5.4 0 0 1-5.4 5.4h-3.2a5.4 5.4 0 0 1-5.4-5.4z" fill="url(#' + id + 'g)" stroke="' + C.goldLine + '" stroke-width="2.4" stroke-linejoin="round"/>' +
          '<circle cx="50" cy="47.4" r="2.7" fill="' + C.goldLine + '"/>' +
          '<path d="M50 48.4v5.2" stroke="' + C.goldLine + '" stroke-width="2.6" stroke-linecap="round"/>' +
        '</g>' +
      '</g>' +

      /* 잠김 — 앞에 드리운 자물쇠 */
      (locked ?
        '<g class="padlock">' +
          '<path d="M43.6 63v-4.8a6.4 6.4 0 0 1 12.8 0V63" fill="none" stroke="#6E6050" stroke-width="3.2" stroke-linecap="round"/>' +
          '<rect x="39.6" y="62" width="20.8" height="14" rx="4" fill="#D3C1A8" stroke="#6E6050" stroke-width="2.4"/>' +
          '<circle cx="50" cy="68" r="2.4" fill="#6E6050"/><path d="M50 68.8v3" stroke="#6E6050" stroke-width="2.2" stroke-linecap="round"/>' +
        '</g>' : '') +
    '</svg>';
  }

  function coinSVG(size) {
    size = size || 18;
    return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" aria-hidden="true">' +
      '<circle cx="12" cy="12" r="10" fill="#F7DA96" stroke="#C08E3A" stroke-width="2"/>' +
      '<circle cx="12" cy="12" r="6.2" fill="#FBF0DA" stroke="#D9A64F" stroke-width="1.6"/>' +
      '<path d="M12 8.6l1.05 2.2 2.4.3-1.75 1.7.42 2.4-2.12-1.15-2.12 1.15.42-2.4L8.55 11.1l2.4-.3z" fill="#EBCB86"/></svg>';
  }
  function itemSVG(size) {
    size = size || 18;
    return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" aria-hidden="true">' +
      '<path d="M12 2.4l2.3 5.4 5.9.6-4.4 3.9 1.3 5.8L12 15.1l-5.1 3 1.3-5.8L3.8 8.4l5.9-.6z" fill="#B7DED2" stroke="#5C9887" stroke-width="1.9" stroke-linejoin="round"/></svg>';
  }
  var ITEM_NAME = { syll: '음절 공개권', remove: '오답 제거권', meaning: '뜻 힌트권', time: '시간 +5초', double: '점수 2배', shield: '출석 보호권',
    key: '상자 열쇠', summon: '캐릭터 소환권', revive: '부활권' };

  /* ---------- 모달 ---------- */
  var M = null;
  var timers = [];
  var st = { open: false, i: 0, tier: 'normal', reward: null, bursted: false, closed: false, kind: 'chest', letterId: null };
  var lastTier = 'normal';

  function clearTimers() { timers.forEach(clearTimeout); timers = []; }
  function later(fn, ms) { timers.push(setTimeout(fn, ms)); }

  function build() {
    var el = document.createElement('div');
    el.className = 'cm-root';
    el.id = 'chestModal';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML =
      '<div class="cm-scrim" data-act="chest:close"></div>' +
      '<div class="cm-stage" id="cmStage">' +
        '<div class="cm-rays" id="cmRays"></div>' +
        '<div class="cm-glow" id="cmGlow"></div>' +
        '<div class="cm-dust" id="cmDust"></div>' +
        '<div class="cm-confetti" id="cmConfetti"></div>' +
        '<div class="cm-pod" id="cmPod"></div>' +
        '<div class="cm-seam" id="cmSeam"></div>' +
        '<div class="cm-chestwrap" id="cmChest"></div>' +
        '<div class="cm-flash" id="cmFlash"></div>' +
        '<div class="cm-tap" id="cmTap">탭해서 열기</div>' +
        '<div class="cm-reward" id="cmReward"></div>' +
      '</div>' +
      '<div class="cm-panel" id="cmPanel">' +
        '<div class="cm-ribbon"><b id="cmRibbon">상자 열었어요!</b></div>' +
        '<div class="cm-row" id="cmRow"></div>' +
        '<button class="cm-ok" id="cmOk" data-act="chest:take">받기</button>' +
        '<p class="cm-hint" id="cmHint">받기를 누르면 코인과 아이템이 들어와요</p>' +
      '</div>';
    document.getElementById('app').appendChild(el);
    return el;
  }

  function refs() {
    if (!M) M = document.getElementById('chestModal') || build();
    return {
      root: M,
      stage: M.querySelector('#cmStage'),
      chest: M.querySelector('#cmChest'),
      rays: M.querySelector('#cmRays'),
      glow: M.querySelector('#cmGlow'),
      dust: M.querySelector('#cmDust'),
      confetti: M.querySelector('#cmConfetti'),
      flash: M.querySelector('#cmFlash'),
      tap: M.querySelector('#cmTap'),
      reward: M.querySelector('#cmReward'),
      panel: M.querySelector('#cmPanel'),
      row: M.querySelector('#cmRow'),
      hint: M.querySelector('#cmHint'),
      ribbon: M.querySelector('#cmRibbon'),
      ok: M.querySelector('#cmOk')
    };
  }

  function resetDom() {
    var r = refs();
    r.root.className = 'cm-root';
    r.root.setAttribute('aria-hidden', 'true');
    r.chest.innerHTML = chestSVG('ready', { tier: st.tier, open: false, w: 226, h: 208 });
    r.chest.className = 'cm-chestwrap';
    r.flash.className = 'cm-flash';
    r.reward.className = 'cm-reward';
    r.reward.innerHTML = '';
    r.panel.className = 'cm-panel';
    r.confetti.innerHTML = '';
    r.dust.innerHTML = '';
  }

  function spawnConfetti(n) {
    var colors = ['#F0A987', '#8FC3B4', '#EBCB86', '#F6C8B6', '#B7DED2', '#F2CE7A', '#FFF3CE', '#E7A0A0'];
    var html = '';
    for (var i = 0; i < (n || 46); i++) {
      var a = (Math.PI * 2 * i) / (n || 46) + Math.random() * 0.5;
      var dist = 90 + Math.random() * 150;
      var x = Math.round(Math.cos(a) * dist), y = Math.round(Math.sin(a) * dist * 0.82 - 55);
      var rot = Math.round(Math.random() * 720 - 360);
      var col = colors[i % colors.length];
      var wpx = 6 + Math.round(Math.random() * 6), hpx = 9 + Math.round(Math.random() * 9);
      var rad = Math.random() > 0.65 ? '50%' : '2px';
      html += '<span style="--x:' + x + 'px;--y:' + y + 'px;--r:' + rot + 'deg;background:' + col +
        ';width:' + wpx + 'px;height:' + hpx + 'px;border-radius:' + rad +
        ';animation-delay:' + (Math.random() * 0.1).toFixed(2) + 's"></span>';
    }
    refs().confetti.innerHTML = html;
  }

  function spawnDust(big) {
    var n = big ? 7 : 5, html = '';
    for (var i = 0; i < n; i++) {
      var dx = Math.round((i - (n - 1) / 2) * (big ? 30 : 22));
      html += '<span style="--dx:' + dx + 'px;left:calc(50% + ' + Math.round(dx * 0.25) + 'px);animation-delay:' + (i * 26) + 'ms"></span>';
    }
    refs().dust.innerHTML = html;
  }

  function rewardList(rw) {
    var out = '';
    if (rw.coins) {
      out += '<div class="cm-ritem"><span class="cm-ri">' + coinSVG(20) + '</span>' +
        '<span class="cm-rt"><b>코인 +' + rw.coins + '</b><em>상점에서 쓰기</em></span></div>';
    }
    Object.keys(rw.items || {}).forEach(function (k) {
      if (!rw.items[k]) return;
      out += '<div class="cm-ritem"><span class="cm-ri item">' + itemSVG(20) + '</span>' +
        '<span class="cm-rt"><b>' + ITEM_NAME[k] + ' +' + rw.items[k] + '</b><em>막힐 때 쓰기</em></span></div>';
    });
    if (rw.xp) {
      out += '<div class="cm-ritem"><span class="cm-ri xp">✦</span>' +
        '<span class="cm-rt"><b>XP +' + rw.xp + '</b><em>레벨 올리기</em></span></div>';
    }
    /* v1.7.2 #7732 — 상자에서 나온 '캐릭터 조각' (여러 캐릭터 조각이면 한 줄씩 깔끔히)
       v1.7.0 이후 성급·합성은 없으므로 새 해금 / 해금까지 남은 조각 / 다음 레벨업까지 남은 조각으로 안내한다. */
    if (rw.char) {
      var clist = Array.isArray(rw.char) ? rw.char : [rw.char];
      clist.forEach(function (cd) {
        if (!cd) return;
        var cs = (window.Store && Store.charState) ? Store.charState(cd.id) : null;
        var unlocked = cs ? !!cs.unlocked : !!(cd.unlocked || cd.completed);
        var cnote, pct, held = cs ? cs.shards : (cd.shards || 0);
        if (cd.completed) {
          cnote = '새 캐릭터 해금!' + (held > 0 ? (' · 남은 조각 ' + held + '개') : '');
          pct = 100;
        } else if (!unlocked) {
          var un = cd.need || 10;
          var uleft = Math.max(0, un - held);
          cnote = '조각 ' + held + ' / ' + un + ' — ' + uleft + '개 더 모으면 해금';
          pct = Math.min(100, Math.round((held / Math.max(1, un)) * 100));
        } else if (cs && cs.maxed) {
          cnote = 'Lv.' + cs.cap + ' MAX · 조각 ' + held + '개';
          pct = 100;
        } else {
          var nn = cs ? cs.shardNeed : (cd.shardNeed || 1);
          var nleft = Math.max(0, nn - held);
          cnote = '조각 ' + held + ' / ' + nn + ' — ' + (nleft ? (nleft + '개 더 모으면 레벨업') : '레벨업 가능!');
          pct = Math.min(100, Math.round((held / Math.max(1, nn)) * 100));
        }
        out += '<div class="cm-ritem"><span class="cm-ri char">' +
          ((window.Mascot && Mascot.draw) ? Mascot.draw(cd.id, 22, 'pet') : '') + '</span>' +
          '<span class="cm-rt"><b>' + cd.name + ' 조각 +' + (cd.pieces || 1) + '</b>' +
          '<em>' + (cd.tierName ? cd.tierName + ' · ' : '') + cnote + '</em>' +
          '<span class="cm-shbar"><i style="width:' + pct + '%"></i></span></span></div>';
      });
    }
    return out;
  }

  function countUp(el, to) {
    var t0 = (window.performance && performance.now) ? performance.now() : Date.now(), dur = 560;
    function tick(t) {
      var k = Math.min(1, (t - t0) / dur);
      var e = 1 - Math.pow(1 - k, 2.4);
      el.textContent = '+' + Math.round(to * e);
      if (k < 1) requestAnimationFrame(tick);
      else el.textContent = '+' + to;
    }
    requestAnimationFrame(tick);
  }

  function showReward() {
    var r = refs();
    var rw = st.reward || { coins: 0, items: {} };
    var big = rw.coins ? rw.coins : (Object.keys(rw.items || {})[0] || '');
    var isCoin = !!rw.coins;
    r.reward.innerHTML = '<div class="cm-card">' +
      '<span class="cm-spark s1">✦</span><span class="cm-spark s2">✦</span><span class="cm-spark s3">✦</span>' +
      '<span class="cm-ric">' + (isCoin ? coinSVG(40) : itemSVG(40)) + '</span>' +
      '<div class="cm-amt" id="cmAmt">' + (isCoin ? '+' + rw.coins : '+' + big) + '</div>' +
      '<div class="cm-lbl">' + (isCoin ? '코인' : (ITEM_NAME[big] || '아이템')) + '</div>' +
      '</div>';
    r.reward.className = 'cm-reward go';
    var amt = document.getElementById('cmAmt');
    if (amt && isCoin) { amt.textContent = '+0'; countUp(amt, rw.coins); }

    r.row.innerHTML = rewardList(rw);
    if (st.kind === 'letter') {
      r.ribbon.textContent = '운영자 선물이 도착했어요!';
      r.hint.textContent = '받기를 누르면 가방과 재화에 바로 들어와요';
    } else {
      var t = Store.chestTier(st.tier);
      r.ribbon.textContent = t.name + ' 상자 열었어요!';
      var left = Store.chests().empty;
      r.hint.textContent = left > 0
        ? '받기를 누르면 코인·아이템·캐릭터 조각이 들어와요 · 남은 빈 칸 ' + left + ' / ' + Store.CHEST_SLOTS
        : '받기를 누르면 코인·아이템·캐릭터 조각이 들어와요 · 상자 4칸이 가득 찼어요';
    }
    r.panel.className = 'cm-panel show';
  }

  function burst() {
    if (st.bursted) return;
    st.bursted = true;
    var r = refs();
    r.root.classList.remove('rattling');
    /* 뚜껑이 열린 그림으로 갈아 끼운다 — 빛줄기·컨페티가 그 위로 터진다 */
    r.chest.innerHTML = chestSVG('opened', { tier: st.tier, open: true, w: 226, h: 208 });
    r.chest.className = 'cm-chestwrap burst';
    r.root.classList.add('bursted');
    r.flash.className = 'cm-flash';
    void r.flash.offsetWidth;
    r.flash.className = 'cm-flash go';
    spawnConfetti(46);
    spawnDust(true);
    later(showReward, 340);
  }

  function begin(tier, reward, act, kind, letterId) {
    clearTimers();
    st.open = true;
    st.tier = tier || 'normal';
    st.reward = reward || { coins: 0, items: {} };
    st.bursted = false; st.closed = false;
    st.kind = kind || 'chest';
    st.letterId = letterId || null;
    lastTier = st.tier;
    resetDom();
    var r = refs();
    if (r.ok) {
      r.ok.dataset.act = act || 'chest:take';
      if (kind === 'letter') r.ok.dataset.id = String(letterId || '');
    }
    r.root.classList.add('on');
    r.root.setAttribute('aria-hidden', 'false');
    r.chest.classList.add('drop');
    later(function () {
      r.chest.classList.remove('drop');
      r.chest.classList.add('rattle');
      r.root.classList.add('rattling');
      spawnDust(false);
    }, 620);
    later(burst, 1720);
  }

  function open(i) {
    var res = Store.chestOpen(i);
    if (!res.ok) return false;
    st.i = i;
    begin(res.tier.key, res.reward, 'chest:take', 'chest');
    var r = refs();
    if (r.ok) r.ok.dataset.i = String(i);
    return true;
  }

  /** v1.5.1 — 편지함의 선물을 같은 개봉 연출로 연다. 받기는 App 이 처리(letter:take). */
  function openLetter(letter) {
    if (!letter) return false;
    /* #5721 — 선물이 없는 일반 편지는 상자를 열지 않는다 */
    var has = (window.Store && Store.letterHasGift) ? Store.letterHasGift(letter.reward) : !!letter.reward;
    if (!has) return false;
    var rw = letter.reward || {};
    var tier = rw.chest || 'epic';
    return (begin(tier, { coins: rw.coins || 0, items: rw.items || {}, xp: rw.xp || 0 },
      'letter:take', 'letter', letter.id), true);
  }

  function close() {
    if (!M) return;
    clearTimers();
    st.closed = true; st.open = false;
    var r = refs();
    r.root.classList.remove('on', 'bursted', 'rattling');
    r.root.setAttribute('aria-hidden', 'true');
    later(function () { if (M) resetDom(); }, 300);
  }

  function isOpen() { return !!(M && st.open && !st.closed); }

  /* ---------- 홈 4칸 렌더용 조각 ---------- */
  function slotHTML(c) {
    var t = c.tier;
    var cls = 'g-slot ' + c.status + (t ? ' t-' + t.key : '');
    var inner;
    if (c.status === 'empty') {
      inner = '<span class="g-slotbtn"><span class="g-emptybox"><i>+</i></span></span>' +
        '<span class="g-chip off">빈 상자</span>';
    } else {
      var chestState = c.status === 'locked' ? 'locked' : (c.status === 'opened' ? 'opened' : 'ready');
      inner = '<span class="g-slotbtn">' +
        (c.status === 'ready' || c.status === 'opened' ? '<span class="g-halo"></span>' : '') +
        chestSVG(chestState, { tier: c.slot.k, open: c.status === 'opened', w: 80, h: 74 }) +
        (c.status === 'ready' ? '<span class="g-ctag">열기</span>' : '') +
        (c.status === 'opened' ? '<span class="g-ctag">받기</span>' : '') +
        '</span>' +
        '<span class="g-chip' + (c.status === 'charging' ? ' live' : (c.status === 'ready' || c.status === 'opened' ? ' on' : '')) + '"' +
          (c.status === 'charging' ? ' data-chest-timer="' + c.i + '"' : '') + '>' +
          (c.status === 'locked' ? '탭해서 시작' :
            c.status === 'charging' ? (Store.shortLeft ? Store.shortLeft(c.left) : Store.mmss(c.left)) :
            c.status === 'ready' ? '열기 가능!' : '받기') +
        '</span>';
    }
    return '<button class="' + cls + '" data-act="chest:tap" data-i="' + c.i + '" aria-label="' + (c.i + 1) + '번째 상자 ' + c.name + '">' +
      '<span class="g-tname">' + (t ? t.name : '') + '</span>' + inner + '</button>';
  }

  /* 홈에서 1초마다 남은 시간만 갱신 — 상태가 바뀌면 홈을 다시 그린다
     v1.6.3 — '열기 가능' 상태가 계속되면 매초 홈 전체를 다시 그려(탭이 끊기고 애니메이션이 리셋됨)
     상태 묶음(signature)이 바뀔 때만 한 번 다시 그린다. */
  var ticker = null;
  var lastSig = '';
  function startTicker(onChange) {
    stopTicker();
    lastSig = '';
    ticker = setInterval(function () {
      if (window.App && App.screen !== 'home') { stopTicker(); return; }
      var list = Store.chests().slots;
      var sig = '';
      list.forEach(function (c) {
        var el = document.querySelector('[data-chest-timer="' + c.i + '"]');
        if (el && c.status === 'charging') el.textContent = (Store.shortLeft ? Store.shortLeft(c.left) : Store.mmss(c.left));
        sig += c.status + ':' + (c.tier ? c.tier.key : '') + '|';
      });
      if (!lastSig) { lastSig = sig; return; }
      if (sig !== lastSig) {
        lastSig = sig;
        if (onChange) onChange();
      }
    }, 1000);
  }
  function stopTicker() { if (ticker) { clearInterval(ticker); ticker = null; } }

  /* 테스트용 — 열기 연출을 즉시 끝낸다 */
  function fastForward() {
    if (!st.open) return false;
    clearTimers();
    burst();
    return true;
  }

  return {
    open: open, openLetter: openLetter, close: close, burst: burst, isOpen: isOpen, slotHTML: slotHTML,
    startTicker: startTicker, stopTicker: stopTicker, fastForward: fastForward,
    svg: chestSVG, coin: coinSVG, item: itemSVG, lastTier: function () { return lastTier; }
  };
})();
