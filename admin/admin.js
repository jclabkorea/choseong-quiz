/* ============================================================
   초성상식 관리자 · admin.js
   ------------------------------------------------------------
   GitHub Pages: https://jclabkorea.github.io/choseong-quiz/admin/
   · Firebase Auth (Google / 이메일) — jclabkorea@gmail.com 만 통과
   · Firestore: config/app · config/daily_schedule · questions · reports · push_campaigns
   · 초성 추출/칩 생성/검증은 앱 빌드와 같은 tools/question-tools.js 를 그대로 쓴다.
   ============================================================ */

import { initializeApp } from "https://www.gstatic.com/firebasejs/12.5.0/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signInWithEmailAndPassword,
  onAuthStateChanged, signOut, setPersistence, browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/12.5.0/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, collection, getDocs, addDoc,
  query, orderBy, limit, serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.5.0/firebase-firestore.js";

/* ---------- 설정 ---------- */
const firebaseConfig = {
  apiKey: "AIzaSyAfPpsA-On5gfnmXVNV4korMd9yFhWBKIE",
  authDomain: "choseong-quiz.firebaseapp.com",
  projectId: "choseong-quiz",
  storageBucket: "choseong-quiz.firebasestorage.app",
  messagingSenderId: "741927787357",
  appId: "1:741927787357:web:7f976222b3311536a666b4",
  measurementId: "G-RGLH4SN01M"
};
const ADMIN_EMAIL = "jclabkorea@gmail.com";
const PROJECT = "choseong-quiz";
const CONSOLE = `https://console.firebase.google.com/project/${PROJECT}`;
const Q = window.QuestionTools || null;

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

/* ---------- 상태 ---------- */
const state = {
  user: null,
  view: "dash",
  config: null,          // config/app
  schedule: {},          // config/daily_schedule.dates
  questions: [],         // 번들 + Firestore 병합
  bundleMeta: null,
  reports: [],
  campaigns: [],
  quiz: {                // 퀴즈 관리 화면 상태
    search: "", category: "전체", onlyRemote: false,
    editing: null, draft: null, limit: 40, dirty: false
  },
  daily: { date: null, pick: "", selected: [] },
  loaded: false
};

/* ---------- 작은 도구 ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = (n) => (n < 10 ? "0" + n : "" + n);
function todayKey(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function toast(msg, kind = "") {
  const box = $("#toasts");
  const el = document.createElement("div");
  el.className = "toast " + kind;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => { el.style.opacity = "0"; el.style.transition = "opacity .2s"; }, 2400);
  setTimeout(() => el.remove(), 2700);
}
function setTitle(t) { $("#viewTitle").textContent = t; }
function fmtTime(ts) {
  if (!ts) return "—";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  if (isNaN(d.getTime())) return "—";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function defaultConfig() {
  return {
    ads: { banner: true, interstitial: true, rewarded: true, interstitialInterval: 2 },
    hints: { dailyRewardCount: 5, rewardPerAd: 1 },
    notice: { on: false, title: "", body: "", version: "" },
    version: { latest: "1.1.0", min: "1.0.0", storeUrl: "" }
  };
}
function deepMerge(base, over) {  const out = JSON.parse(JSON.stringify(base || {}));
  Object.keys(over || {}).forEach((k) => {
    const v = over[k];
    if (v && typeof v === "object" && !Array.isArray(v)) out[k] = deepMerge(out[k] || {}, v);
    else out[k] = v;
  });
  return out;
}

/* ---------- 로그인 ---------- */
state.daily.date = todayKey();   // 헬퍼 정의 후 초기화(TDZ 회피)
setPersistence(auth, browserLocalPersistence).catch(() => {});

$("#btnGoogle").addEventListener("click", async () => {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  $("#loginMsg").textContent = "";
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    $("#loginMsg").textContent = authError(e);
  }
});

$("#emailForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#loginMsg").textContent = "";
  const email = $("#emailInput").value.trim();
  const pw = $("#passwordInput").value;
  if (!email || !pw) { $("#loginMsg").textContent = "이메일과 비밀번호를 입력해 주세요."; return; }
  try {
    await signInWithEmailAndPassword(auth, email, pw);
  } catch (err) {
    $("#loginMsg").textContent = authError(err);
  }
});

function authError(e) {
  const code = (e && e.code) || "";
  if (code.includes("popup-closed-by-user")) return "로그인 창을 닫았어요. 다시 시도해 주세요.";
  if (code.includes("popup-blocked")) return "브라우저가 팝업을 막았어요. 팝업을 허용하고 다시 시도해 주세요.";
  if (code.includes("unauthorized-domain")) return "이 도메인이 승인되지 않았어요. Firebase 콘솔의 승인된 도메인을 확인해 주세요.";
  if (code.includes("wrong-password") || code.includes("invalid-credential")) return "비밀번호가 맞지 않아요.";
  if (code.includes("user-not-found")) return "이 이메일의 계정이 없어요.";
  if (code.includes("operation-not-allowed")) return "이 로그인 방법이 꺼져 있어요(Firebase Authentication → 로그인 방법).";
  return "로그인하지 못했어요: " + (e && e.message ? e.message : code);
}

$("#btnLogout").addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, async (user) => {
  $("#boot").hidden = true;
  if (!user) {
    state.user = null;
    $("#main").hidden = true;
    $("#login").hidden = false;
    return;
  }
  if ((user.email || "").toLowerCase() !== ADMIN_EMAIL) {
    $("#login").hidden = false;
    $("#main").hidden = true;
    $("#loginMsg").textContent = `${user.email} 계정은 관리자가 아니에요. ${ADMIN_EMAIL} 로 로그인해 주세요.`;
    await signOut(auth);
    return;
  }
  state.user = user;
  $("#login").hidden = true;
  $("#main").hidden = false;
  $("#whoEmail").textContent = user.email;
  await bootData();
});

/* ---------- 데이터 로드 ---------- */
async function bootData(force = false) {
  if (state.loaded && !force) return;
  $("#connState").textContent = "불러오는 중";
  $("#connState").className = "pill";
  try {
    const [cfgSnap, schSnap] = await Promise.all([
      getDoc(doc(db, "config", "app")),
      getDoc(doc(db, "config", "daily_schedule"))
    ]);
    state.config = cfgSnap.exists() ? deepMerge(defaultConfig(), cfgSnap.data()) : defaultConfig();
    if (!cfgSnap.exists()) state.configExists = false; else state.configExists = true;
    const sch = schSnap.exists() ? schSnap.data() : null;
    state.schedule = (sch && sch.dates) || {};
    await loadQuestions();
    await Promise.all([loadReports(), loadCampaigns()]);
    state.loaded = true;
    $("#connState").textContent = "Firestore 연결됨";
    $("#connState").className = "pill ok";
    render();
  } catch (e) {
    console.error(e);
    $("#connState").textContent = "연결 오류";
    $("#connState").className = "pill bad";
    toast("데이터를 불러오지 못했어요: " + (e.message || e), "bad");
  }
}

async function loadQuestions() {
  const res = await fetch("../app/src/main/assets/www/data/questions.json", { cache: "no-store" });
  if (!res.ok) throw new Error("번들 문항을 읽지 못했어요 (" + res.status + ")");
  const bundle = await res.json();
  state.bundleMeta = { updatedAt: bundle.updatedAt, version: bundle.version, count: bundle.items.length };

  const snap = await getDocs(collection(db, "questions"));
  const remote = new Map();
  snap.forEach((d) => remote.set(d.id, d.data()));

  const merged = bundle.items.map((item) => {
    if (remote.has(item.id)) {
      const r = remote.get(item.id);
      remote.delete(item.id);
      return { ...item, ...r, active: r.active !== false, _remote: true };
    }
    return { ...item, active: true, _remote: false };
  });
  remote.forEach((v, id) => merged.push({ ...v, id, active: v.active !== false, _remote: true }));
  merged.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  state.questions = merged;
}

async function loadReports() {
  try {
    const qy = query(collection(db, "reports"), orderBy("createdAt", "desc"), limit(60));
    const snap = await getDocs(qy);
    state.reports = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) {
    // createdAt 이 없는 예전 문서가 있으면 정렬에서 빠질 수 있어 한 번 더 시도한다
    const snap = await getDocs(collection(db, "reports"));
    state.reports = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }
}

async function loadCampaigns() {
  try {
    const qy = query(collection(db, "push_campaigns"), orderBy("createdAt", "desc"), limit(20));
    const snap = await getDocs(qy);
    state.campaigns = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) {
    state.campaigns = [];
  }
}

/* ---------- 렌더 라우터 ---------- */
const VIEWS = {
  dash: { title: "대시보드", render: renderDash },
  quiz: { title: "퀴즈 관리", render: renderQuiz },
  daily: { title: "데일리 편성", render: renderDaily },
  config: { title: "광고·아이템", render: renderConfig },
  notice: { title: "공지·업데이트", render: renderNotice },
  reports: { title: "오류 제보함", render: renderReports },
  push: { title: "푸시 발송", render: renderPush }
};

function go(view) {
  state.view = view;
  setTitle(VIEWS[view].title);
  $$("#nav button").forEach((b) => b.classList.toggle("on", b.dataset.view === view));
  render();
}
function render() {
  const v = VIEWS[state.view] || VIEWS.dash;
  $("#view").innerHTML = v.render();
  updateBadges();
  if (state.view === "quiz") bindQuizForm();
}
function updateBadges() {
  const open = state.reports.filter((r) => (r.status || "open") === "open").length;
  const dot = $("#reportsDot");
  if (dot) dot.hidden = open === 0;
}

$("#nav").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-view]");
  if (!b) return;
  go(b.dataset.view);
});
$("#btnReload").addEventListener("click", (e) => {
  e.preventDefault();
  state.loaded = false;
  bootData(true);
});

/* ============================================================
   1. 대시보드
   ============================================================ */
function renderDash() {
  const total = state.questions.length;
  const remote = state.questions.filter((q) => q._remote).length;
  const inactive = state.questions.filter((q) => q.active === false).length;
  const openReports = state.reports.filter((r) => (r.status || "open") === "open").length;
  const scheduled = Object.keys(state.schedule || {}).filter((k) => k >= todayKey()).length;
  const recent = state.reports.slice(0, 5);

  const recentRows = recent.length
    ? recent.map((r) => `<tr><td><span class="chip ${(r.status || "open") === "open" ? "red" : "green"}">${(r.status || "open") === "open" ? "미확인" : "수정완료"}</span></td>
        <td><div class="q">${esc(r.questionText || "(문항 정보 없음)")}</div><div class="id">${esc(r.questionId || "—")}</div></td>
        <td>${esc((r.message || "").slice(0, 60))}</td>
        <td class="muted">${fmtTime(r.createdAt)}</td></tr>`).join("")
    : `<tr><td colspan="4"><div class="emptybox"><div class="t">아직 들어온 제보가 없어요</div><div class="s">앱 설정 → 문제 오류 신고로 들어옵니다</div></div></td></tr>`;

  return `
  <div class="grid c4">
    <div class="stat blue"><div class="k">전체 문항</div><div class="v">${total}</div><div class="s">번들 ${state.bundleMeta ? state.bundleMeta.count : 0} + 원격 ${remote}</div></div>
    <div class="stat ${openReports ? "red" : "green"}"><div class="k">미처리 오류 제보</div><div class="v">${openReports}</div><div class="s">최근 ${state.reports.length}건 기준</div></div>
    <div class="stat amber"><div class="k">푸시 발송 이력</div><div class="v">${state.campaigns.length}</div><div class="s">push_campaigns</div></div>
    <div class="stat"><div class="k">앞으로의 데일리 편성</div><div class="v">${scheduled}</div><div class="s">특정 날짜 커스텀 ${Object.keys(state.schedule || {}).length}건</div></div>
  </div>

  <div class="card" style="margin-top:12px">
    <h2>빠른 이동 <span class="chip ${inactive ? "amber" : "green"}">비활성 ${inactive}문항</span></h2>
    <div class="desc">관리자 페이지에서 바로 처리하는 일들이에요.</div>
    <div class="wrap" style="margin-top:12px">
      <button class="btn primary sm" data-act="dash:quiz">문항 추가·수정</button>
      <button class="btn sm" data-act="dash:daily">오늘의 10문제 편성</button>
      <button class="btn sm" data-act="dash:reports">오류 제보 확인 (${openReports})</button>
      <button class="btn sm" data-act="dash:push">푸시 준비</button>
      ${state.configExists === false ? '<button class="btn ghost sm" data-act="dash:seed">기본 설정 문서 만들기</button>' : ""}
    </div>
  </div>

  <div class="card">
    <h2>최근 오류 제보</h2>
    <div class="tblwrap" style="margin-top:10px">
      <table class="tbl"><thead><tr><th>상태</th><th>문항</th><th>내용</th><th>접수</th></tr></thead>
      <tbody>${recentRows}</tbody></table>
    </div>
  </div>

  <div class="card">
    <h2>Firebase 콘솔 바로가기</h2>
    <div class="desc">Analytics·Crashlytics 같은 실시간 지표는 콘솔에서 봅니다(무료 플랜 그대로 사용).</div>
    <div class="wrap" style="margin-top:12px">
      <a class="btn sm" href="${CONSOLE}/analytics" target="_blank" rel="noopener">Analytics 대시보드 ↗</a>
      <a class="btn sm" href="${CONSOLE}/crashlytics" target="_blank" rel="noopener">Crashlytics ↗</a>
      <a class="btn sm" href="${CONSOLE}/firestore/data" target="_blank" rel="noopener">Firestore 데이터 ↗</a>
      <a class="btn sm" href="${CONSOLE}/messaging" target="_blank" rel="noopener">Cloud Messaging ↗</a>
      <a class="btn sm" href="${CONSOLE}/appdistribution" target="_blank" rel="noopener">App Distribution ↗</a>
    </div>
    <div class="sep"></div>
    <div class="rowline">
      <div class="grow">
        <div style="font-size:13px;font-weight:800">현재 앱 설정</div>
        <div class="hint">배너 ${state.config.ads.banner ? "ON" : "OFF"} · 전면 ${state.config.ads.interstitial ? "ON" : "OFF"}(${state.config.ads.interstitialInterval}판마다) · 보상형 ${state.config.ads.rewarded ? "ON" : "OFF"} · 일일 광고 힌트 ${state.config.hints.dailyRewardCount}회</div>
      </div>
      <button class="btn sm" data-act="dash:config">광고·아이템 설정</button>
    </div>
  </div>`;
}

/* ============================================================
   2. 퀴즈 관리
   ============================================================ */
const CATS = ["역사", "과학·자연", "사회·상식", "사자성어", "속담"];
const PREFIX = { "역사": "HIS", "과학·자연": "SCI", "사회·상식": "SOC", "사자성어": "IDM", "속담": "PRV" };

function questionIndex() {
  const map = new Map();
  state.questions.forEach((q) => map.set(q.id, q));
  return map;
}
function nextId(cat) {
  const pre = PREFIX[cat] || "GEN";
  let max = 0;
  state.questions.forEach((q) => {
    const m = new RegExp("^" + pre + "-(\\d{4})$").exec(q.id || "");
    if (m) max = Math.max(max, parseInt(m[1], 10));
  });
  return `${pre}-${String(max + 1).padStart(4, "0")}`;
}

function filteredQuestions() {
  const s = state.quiz.search.trim().toLowerCase();
  return state.questions.filter((q) => {
    if (state.quiz.category !== "전체" && q.category !== state.quiz.category) return false;
    if (state.quiz.onlyRemote && !q._remote) return false;
    if (!s) return true;
    return (q.id || "").toLowerCase().includes(s) || (q.question || "").toLowerCase().includes(s) || (q.answer || "").toLowerCase().includes(s);
  });
}

function renderQuiz() {
  const list = filteredQuestions();
  const shown = list.slice(0, state.quiz.limit);
  const rows = shown.map((q) => `
    <tr>
      <td class="id">${esc(q.id)}</td>
      <td>${esc(q.category)}</td>
      <td><div class="q">${esc(q.question)}</div></td>
      <td>${q.answerMode === "choice" ? '<span class="chip">4지선다</span>' : '<span class="chip blue">초성</span>'}</td>
      <td>${q.active === false ? '<span class="chip red">비활성</span>' : q._remote ? '<span class="chip green">원격</span>' : '<span class="chip">번들</span>'}</td>
      <td><button class="btn sm" data-act="quiz:edit" data-id="${esc(q.id)}">수정</button></td>
    </tr>`).join("");

  const editor = state.quiz.editing ? editorHtml(state.quiz.editing) : `
    <div class="card">
      <h2>문항 편집</h2>
      <div class="desc">왼쪽 목록에서 문제를 고르거나 <b>새 문항</b>을 누르세요. 초성과 음절 칩은 정답에서 자동으로 만들어지고, 규칙 검증도 같은 코드로 돌아갑니다.</div>
      <div class="wrap" style="margin-top:12px">
        <button class="btn primary" data-act="quiz:new">새 문항 만들기</button>
        <button class="btn" data-act="quiz:seed">번들 200문항을 Firestore에 올리기</button>
      </div>
      <div class="hint" style="margin-top:10px">번들 문항은 앱에 이미 들어 있어서 올리지 않아도 앱에서 풀 수 있습니다. 원격에 올리면 앱 재설치 없이 고칠 수 있어요.</div>
    </div>`;

  return `
  <div class="split">
    <div>
      <div class="card">
        <h2>문항 목록 <span class="chip">${list.length} / ${state.questions.length}</span></h2>
        <div class="rowline" style="margin-top:12px;gap:8px;flex-wrap:wrap">
          <input type="text" id="qSearch" placeholder="문항·정답·ID 검색" value="${esc(state.quiz.search)}" style="flex:1;min-width:180px;height:40px">
          <select id="qCat" style="width:150px;height:40px">
            <option value="전체">전체 주제</option>
            ${CATS.map((c) => `<option value="${esc(c)}" ${state.quiz.category === c ? "selected" : ""}>${esc(c)}</option>`).join("")}
          </select>
          <label class="switch"><input type="checkbox" id="qRemote" ${state.quiz.onlyRemote ? "checked" : ""}><span class="tg"><i></i></span><span class="lb">원격만</span></label>
        </div>
        <div class="tblwrap" style="margin-top:12px">
          <table class="tbl"><thead><tr><th>ID</th><th>주제</th><th>문항</th><th>유형</th><th>출처</th><th></th></tr></thead>
          <tbody>${rows || '<tr><td colspan="6"><div class="emptybox"><div class="t">조건에 맞는 문항이 없어요</div></div></td></tr>'}</tbody></table>
        </div>
        ${list.length > shown.length ? `<div style="text-align:center;margin-top:12px"><button class="btn sm" data-act="quiz:more">${Math.min(40, list.length - shown.length)}개 더 보기</button></div>` : ""}
      </div>
    </div>
    <div id="editorCol">${editor}</div>
  </div>`;
}

function editorHtml(q) {
  const isNew = !!q._new;
  const isChoice = q.answerMode === "choice";
  const choices = (q.choices || ["", "", "", ""]).slice();
  while (choices.length < 4) choices.push("");
  return `
  <div class="card">
    <h2>${isNew ? "새 문항" : "문항 수정"} <span class="chip ${q.active === false ? "red" : "blue"}">${esc(q.id)}</span></h2>
    <form id="quizForm" style="margin-top:12px">
      <div class="formrow">
        <label class="fld"><span>주제</span>
          <select name="category">${CATS.map((c) => `<option ${q.category === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
        </label>
        <label class="fld"><span>난이도 (1~5)</span>
          <select name="difficulty">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${Number(q.difficulty) === n ? "selected" : ""}>${n} ${["", "쉬움", "보통", "보통+", "어려움", "매우 어려움"][n]}</option>`).join("")}</select>
        </label>
      </div>
      <label class="fld"><span>문항 ID</span>
        <input type="text" name="id" value="${esc(q.id)}" ${isNew ? "" : "readonly"} placeholder="HIS-0201">
        <div class="hint">ID 접두는 주제와 맞춰야 해요(HIS/SCI/SOC/IDM/PRV-####). 새 문항은 자동으로 채워집니다.</div>
      </label>
      <label class="fld"><span>질문</span><textarea name="question" rows="3" placeholder="문제로 보여 줄 문장">${esc(q.question || "")}</textarea></label>

      <div class="formrow">
        <label class="fld"><span>정답 유형</span>
          <select name="answerMode">
            <option value="choseong" ${isChoice ? "" : "selected"}>초성 퀴즈</option>
            <option value="choice" ${isChoice ? "selected" : ""}>4지선다</option>
          </select>
        </label>
        <label class="fld"><span>정답</span><input type="text" name="answer" value="${esc(q.answer || "")}" placeholder="훈민정음"></label>
      </div>

      <div id="choicesBox" ${isChoice ? "" : 'style="display:none"'}>
        ${choices.map((c, i) => `<label class="fld"><span>보기 ${"ABCD"[i]}</span><input type="text" name="choice${i}" value="${esc(c)}"></label>`).join("")}
        <div class="hint">보기 4개 중 하나는 정답과 같아야 해요.</div>
      </div>

      <label class="fld"><span>힌트 1</span><input type="text" name="hint1" value="${esc((q.hints || [])[0] || "")}" placeholder="정답을 떠올릴 수 있는 한 줄"></label>
      <label class="fld"><span>해설(짧게)</span><textarea name="explanation" rows="2">${esc(q.explanation || "")}</textarea></label>
      <label class="fld"><span>전체 해설</span><textarea name="explanationFull" rows="3">${esc(q.explanationFull || "")}</textarea></label>
      <label class="fld"><span>태그 (쉼표로 구분)</span><input type="text" name="tags" value="${esc((q.tags || []).join(", "))}"></label>

      <div class="rowline" style="margin-top:14px">
        <label class="switch"><input type="checkbox" name="active" ${q.active === false ? "" : "checked"}><span class="tg"><i></i></span><span class="lb">앱에 노출</span></label>
        <span class="hint" style="margin:0 0 0 auto">${isNew ? "" : "끄면 앱에서 빠집니다(비활성)"}</span>
      </div>

      <div class="preview" id="preview" style="margin-top:14px"></div>

      <div class="btns" style="margin-top:14px">
        <button class="btn primary" type="button" data-act="quiz:save">${isNew ? "문항 만들기" : "저장"}</button>
        <button class="btn" type="button" data-act="quiz:cancel">닫기</button>
        ${isNew ? "" : `<button class="btn danger" type="button" data-act="quiz:disable">${q.active === false ? "다시 노출" : "비활성화"}</button>`}
      </div>
    </form>
  </div>`;
}

function readQuizForm() {
  const f = $("#quizForm");
  if (!f) return null;
  const fd = new FormData(f);
  const mode = fd.get("answerMode");
  const src = {
    id: String(fd.get("id") || "").trim().toUpperCase(),
    category: fd.get("category"),
    difficulty: Number(fd.get("difficulty")),
    question: String(fd.get("question") || "").trim(),
    answer: String(fd.get("answer") || "").trim(),
    choices: mode === "choice" ? [0, 1, 2, 3].map((i) => String(fd.get("choice" + i) || "").trim()) : null,
    hints: [String(fd.get("hint1") || "").trim()].filter(Boolean),
    explanation: String(fd.get("explanation") || "").trim(),
    explanationFull: String(fd.get("explanationFull") || "").trim(),
    tags: String(fd.get("tags") || "").split(",").map((s) => s.trim()).filter(Boolean),
    active: !!fd.get("active"),
    addedAt: todayKey()
  };
  return src;
}

function previewDraft() {
  const box = $("#preview");
  if (!box) return;
  const src = readQuizForm();
  if (!src) return;
  if (!src.answer) { box.innerHTML = '<div class="hint">정답을 입력하면 초성·칩이 자동으로 만들어져요.</div>'; return; }
  if (!Q) { box.innerHTML = '<div class="bad">question-tools.js를 불러오지 못했어요.</div>'; return; }

  let item;
  try {
    const prev = state.quiz.editing || {};
    item = Q.deriveItem({ ...prev, ...src, aliases: [src.answer], verified: true, source: "관리자 입력" }, todayKey());
  } catch (e) {
    box.innerHTML = '<div class="bad">문항을 만들지 못했어요: ' + esc(e.message) + "</div>";
    return;
  }
  const check = Q.validateBank({ schemaVersion: 3, updatedAt: todayKey(), version: "1.1.0", items: [item] });

  let body = "";
  if (item.answerMode === "choseong") {
    const cho = Array.from(item.prompt || "").map((c) => `<span>${esc(c)}</span>`).join("");
    const chips = (item.chips || []).map((c) => `<span>${esc(c)}</span>`).join("");
    body = `<div class="cho">${cho}<span style="border-style:dashed;color:#8B95A5">${item.answerLength}자</span></div>
            <div class="chips">${chips}</div>`;
  } else {
    body = `<div class="chips">${(item.choices || []).map((c) => `<span style="min-width:auto;padding:0 10px">${esc(c)}</span>`).join("")}</div>`;
  }
  const errors = check.errors.filter((e) => !/카테고리 누락/.test(e));
  box.innerHTML = body + (errors.length
    ? `<div class="bad">확인이 필요해요</div><ul>${errors.map((e) => `<li>${esc(e)}</li>`).join("")}</ul>`
    : `<div class="good">규칙 검증 통과 — 초성/칩/보기가 모두 맞아요</div>`);
}

function bindQuizForm() {
  const form = $("#quizForm");
  if (!form) return;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    e.stopPropagation();
    saveQuiz();
    return false;
  });
  form.addEventListener("input", () => { state.quiz.dirty = true; previewDraft(); });
  form.addEventListener("change", (e) => {
    state.quiz.dirty = true;
    if (e.target.name === "answerMode") {
      $("#choicesBox").style.display = e.target.value === "choice" ? "" : "none";
    }
    if (e.target.name === "category" && state.quiz.editing && state.quiz.editing._new) {
      form.querySelector('[name="id"]').value = nextId(e.target.value);
    }
    previewDraft();
  });
  previewDraft();
}

async function saveQuiz() {
  if (state.saving) return;
  const src = readQuizForm();
  if (!src) return;
  if (!Q) { toast("question-tools.js를 불러오지 못했어요", "bad"); return; }
  if (!src.id) { toast("문항 ID를 입력해 주세요", "bad"); return; }
  if (!PREFIX[src.category] || !new RegExp("^" + PREFIX[src.category] + "-\\d{4}$").test(src.id)) {
    toast(`ID는 ${PREFIX[src.category]}-0000 형식이어야 해요`, "bad");
    return;
  }
  const prev = state.quiz.editing || {};
  const item = Q.deriveItem({ ...prev, ...src, aliases: [src.answer], verified: true, source: "관리자 입력" }, src.addedAt);
  item.active = src.active;
  const check = Q.validateBank({ schemaVersion: 3, updatedAt: todayKey(), version: "1.1.0", items: [item] });
  const errors = check.errors.filter((e) => !/카테고리 누락/.test(e));
  if (errors.length) {
    toast("규칙 검증에 걸렸어요: " + errors[0], "bad");
    return;
  }
  const btn = $('[data-act="quiz:save"]');
  if (btn) { btn.classList.add("off"); btn.textContent = "저장 중…"; }
  state.saving = true;
  try {
    const payload = {
      ...item,
      updatedAt: serverTimestamp(),
      updatedBy: ADMIN_EMAIL
    };
    await setDoc(doc(db, "questions", item.id), payload, { merge: true });
    state.quiz.dirty = false;
    await loadQuestions();
    state.quiz.editing = state.questions.find((q) => q.id === item.id) || null;
    toast("저장했어요 · 앱은 다음 실행 때 반영됩니다", "ok");
    render();
  } catch (e) {
    toast("저장하지 못했어요: " + (e.message || e), "bad");
    if (btn) { btn.classList.remove("off"); btn.textContent = "저장"; }
  } finally {
    state.saving = false;
  }
}

async function toggleActive(id) {
  const q = questionIndex().get(id);
  if (!q) return;
  if (!Q) return;
  const nextActive = q.active === false;
  const item = Q.deriveItem({ ...q, aliases: q.aliases || [q.answer] }, q.addedAt || todayKey());
  item.active = nextActive;
  try {
    await setDoc(doc(db, "questions", id), { ...item, active: nextActive, updatedAt: serverTimestamp(), updatedBy: ADMIN_EMAIL }, { merge: true });
    await loadQuestions();
    state.quiz.editing = state.questions.find((x) => x.id === id) || null;
    toast(nextActive ? "다시 노출합니다" : "비활성화했어요", "ok");
    render();
  } catch (e) {
    toast("변경하지 못했어요: " + (e.message || e), "bad");
  }
}

async function seedBundle() {
  if (!confirm("번들 200문항을 Firestore questions 컬렉션에 올릴까요?\n(이미 있는 문항은 그대로 덮어씁니다)")) return;
  const btn = $('[data-act="quiz:seed"]');
  let done = 0;
  if (btn) { btn.classList.add("off"); }
  try {
    for (const q of state.questions.filter((x) => !x._remote)) {
      const base = Q.deriveItem({ ...q, aliases: q.aliases || [q.answer] }, q.addedAt || todayKey());
      base.active = q.active !== false;
      await setDoc(doc(db, "questions", q.id), { ...base, updatedAt: serverTimestamp(), updatedBy: ADMIN_EMAIL }, { merge: true });
      done += 1;
      if (btn) btn.textContent = `올리는 중 ${done} / ${state.questions.filter((x) => !x._remote).length}`;
    }
    await loadQuestions();
    toast(`${done}문항을 Firestore에 올렸어요`, "ok");
    render();
  } catch (e) {
    toast("중간에 실패했어요: " + (e.message || e), "bad");
    render();
  }
}

/* ============================================================
   3. 데일리 편성
   ============================================================ */
function renderDaily() {
  const d = state.daily;
  const saved = state.schedule[d.date] || [];
  const list = Object.keys(state.schedule || {}).sort().filter((k) => k >= todayKey()).slice(0, 8);
  const s = d.pick.trim().toLowerCase();
  const pool = state.questions
    .filter((q) => q.active !== false)
    .filter((q) => !s || (q.question || "").toLowerCase().includes(s) || (q.answer || "").toLowerCase().includes(s) || q.id.toLowerCase().includes(s))
    .slice(0, 40);

  const slots = Array.from({ length: 10 }, (_, i) => {
    const id = d.selected[i];
    const q = id ? questionIndex().get(id) : null;
    if (!q) return `<div class="slot empty"><span class="n">${i + 1}</span><span class="t">비어 있음 — 날짜를 지정하지 않으면 자동 출제</span></div>`;
    return `<div class="slot"><span class="n">${i + 1}</span><span class="t">${esc(q.question)}</span>
      <span class="c chip">${esc(q.category)}</span>
      <button class="x" data-act="daily:remove" data-i="${i}" aria-label="빼기">×</button></div>`;
  }).join("");

  const picker = pool.map((q) => `<button class="it" data-act="daily:add" data-id="${esc(q.id)}">
      <span class="t">${esc(q.question)}</span><span class="c">${esc(q.id)}</span></button>`).join("");

  const savedRows = list.length
    ? list.map((k) => `<tr><td class="id">${k}</td><td>${(state.schedule[k] || []).length}문제</td>
        <td><button class="btn sm" data-act="daily:load" data-date="${k}">불러오기</button></td></tr>`).join("")
    : `<tr><td colspan="3"><div class="emptybox"><div class="t">예약된 날짜가 없어요</div><div class="s">날짜를 골라 10문제를 정하면 그날은 이 문제가 나갑니다</div></div></td></tr>`;

  return `
  <div class="split">
    <div class="card">
      <h2>문제 고르기 <span class="chip">${d.selected.length} / 10</span></h2>
      <div class="desc">특정 날짜에 낼 문제를 직접 정합니다. 정하지 않은 날은 200문항에서 날짜 시드로 자동 출제됩니다.</div>
      <div class="rowline" style="margin-top:12px;gap:8px">
        <input type="date" id="dailyDate" value="${esc(d.date)}" style="width:170px">
        <input type="text" id="dailySearch" placeholder="문항·정답 검색" value="${esc(d.pick)}" style="flex:1;height:44px">
      </div>
      <div class="listpick" style="margin-top:10px">${picker || '<div class="emptybox"><div class="t">검색 결과가 없어요</div></div>'}</div>
      <div class="btns" style="margin-top:12px">
        <button class="btn primary" data-act="daily:save">이 날짜로 저장 (${esc(d.date)})</button>
        <button class="btn" data-act="daily:auto">자동 10문제 채우기</button>
        <button class="btn" data-act="daily:clear">비우기</button>
        ${saved.length ? `<button class="btn ghost" data-act="daily:load" data-date="${esc(d.date)}">저장된 편성 불러오기(${saved.length})</button>` : ""}
      </div>
    </div>

    <div>
      <div class="card">
        <h2>${esc(d.date)} 편성 <span class="chip ${d.selected.length === 10 ? "green" : "amber"}">${d.selected.length}/10</span></h2>
        <div class="slots" style="margin-top:12px">${slots}</div>
      </div>
      <div class="card">
        <h2>예약된 날짜</h2>
        <div class="tblwrap" style="margin-top:10px"><table class="tbl"><thead><tr><th>날짜</th><th>문항</th><th></th></tr></thead><tbody>${savedRows}</tbody></table></div>
      </div>
    </div>
  </div>`;
}

async function saveDaily() {
  const d = state.daily;
  if (!d.selected.length) { toast("문제를 하나 이상 골라 주세요", "bad"); return; }
  try {
    const dates = { ...(state.schedule || {}) };
    if (d.selected.length) dates[d.date] = d.selected.slice(0, 10);
    else delete dates[d.date];
    await setDoc(doc(db, "config", "daily_schedule"), { dates, updatedAt: serverTimestamp(), updatedBy: ADMIN_EMAIL }, { merge: true });
    state.schedule = dates;
    toast(`${d.date} 편성을 저장했어요`, "ok");
    render();
  } catch (e) {
    toast("저장하지 못했어요: " + (e.message || e), "bad");
  }
}

/* ============================================================
   4. 광고·아이템 / 5. 공지
   ============================================================ */
function sw(name, on, label) {
  return `<label class="switch"><input type="checkbox" name="${name}" ${on ? "checked" : ""}><span class="tg"><i></i></span><span class="lb">${esc(label)}</span></label>`;
}

function renderConfig() {
  const c = state.config;
  return `
  <div class="card">
    <h2>광고 <span class="chip">config/app</span></h2>
    <div class="desc">앱을 다시 켜면(또는 다음 실행 때) 반영됩니다. 꺼 두면 그 자리는 비워집니다.</div>
    <div class="wrap" style="margin-top:14px;gap:22px">
      ${sw("banner", c.ads.banner, "배너 광고")}
      ${sw("interstitial", c.ads.interstitial, "전면 광고")}
      ${sw("rewarded", c.ads.rewarded, "보상형 광고(힌트·지난 문제)")}
    </div>
    <div class="formrow" style="margin-top:14px">
      <label class="fld"><span>전면 광고 노출 간격 (판 수)</span><input type="number" name="interstitialInterval" min="0" max="20" value="${Number(c.ads.interstitialInterval) || 0}"><div class="hint">2면 두 판마다 한 번. 0이면 띄우지 않아요.</div></label>
    </div>
  </div>

  <div class="card">
    <h2>아이템 · 힌트 <span class="chip">config/app</span></h2>
    <div class="formrow" style="margin-top:14px">
      <label class="fld"><span>1일 광고 힌트 횟수</span><input type="number" name="dailyRewardCount" min="0" max="50" value="${Number(c.hints.dailyRewardCount) || 0}"><div class="hint">하루에 보상형 광고로 받을 수 있는 힌트 수</div></label>
      <label class="fld"><span>광고 1회당 힌트</span><input type="number" name="rewardPerAd" min="1" max="5" value="${Number(c.hints.rewardPerAd) || 1}"></label>
    </div>
  </div>

  <div class="card">
    <h2>버전 안내 <span class="chip">config/app</span></h2>
    <div class="formrow" style="margin-top:14px">
      <label class="fld"><span>최신 버전</span><input type="text" name="latest" value="${esc(c.version.latest || "")}" placeholder="1.1.0"></label>
      <label class="fld"><span>최소 지원 버전</span><input type="text" name="min" value="${esc(c.version.min || "")}" placeholder="1.0.0"></label>
    </div>
    <label class="fld"><span>스토어 주소</span><input type="text" name="storeUrl" value="${esc(c.version.storeUrl || "")}" placeholder="https://play.google.com/store/apps/details?id=com.jclab.chonseongquiz"></label>
    <div class="btns" style="margin-top:16px"><button class="btn primary" data-act="config:save">광고·아이템 설정 저장</button></div>
  </div>`;
}

function renderNotice() {
  const n = state.config.notice;
  return `
  <div class="card">
    <h2>앱 실행 시 공지 팝업 <span class="chip">config/app</span></h2>
    <div class="desc">켜 두면 앱을 열 때 한 번 팝업이 뜹니다. 버전을 바꾸면 같은 공지를 다시 보여 줍니다.</div>
    <div style="margin-top:14px">${sw("on", n.on, "공지 팝업 사용")}</div>
    <label class="fld"><span>제목</span><input type="text" name="title" value="${esc(n.title || "")}" placeholder="초성상식 1.1.0 업데이트 안내"></label>
    <label class="fld"><span>본문</span><textarea name="body" rows="5" placeholder="새로운 기능과 고친 점을 적어 주세요.">${esc(n.body || "")}</textarea></label>
    <div class="formrow">
      <label class="fld"><span>적용 버전</span><input type="text" name="version" value="${esc(n.version || "")}" placeholder="1.1.0"></label>
    </div>
    <div class="btns" style="margin-top:16px">
      <button class="btn primary" data-act="notice:save">공지 저장</button>
      <button class="btn" data-act="notice:off">팝업 끄기</button>
    </div>
    <div class="sep"></div>
    <div class="hint">인앱 공지는 앱이 Firestore를 읽는 순간 바로 뜨므로, 푸시 없이도 전체 사용자에게 알릴 수 있어요.</div>
  </div>`;
}

/* ============================================================
   6. 오류 제보함
   ============================================================ */
function renderReports() {
  const rows = state.reports.map((r) => {
    const open = (r.status || "open") === "open";
    return `<tr>
      <td><span class="chip ${open ? "red" : "green"}">${open ? "미확인" : "수정완료"}</span></td>
      <td class="id">${esc(r.questionId || "—")}</td>
      <td><div class="q">${esc(r.questionText || "")}</div></td>
      <td>${esc(r.message || "")}</td>
      <td class="muted">${esc(r.contact || "—")}</td>
      <td class="muted">${fmtTime(r.createdAt)}</td>
      <td><div class="btns">
        ${r.questionId ? `<button class="btn sm" data-act="reports:fix" data-id="${esc(r.questionId)}">문제 수정</button>` : ""}
        ${open ? `<button class="btn sm green" data-act="reports:done" data-id="${esc(r.id)}">완료</button>` : ""}
      </div></td></tr>`;
  }).join("");

  return `
  <div class="card">
    <h2>문제 오류 제보함 <span class="chip ${state.reports.filter((r) => (r.status || "open") === "open").length ? "red" : "green"}">미확인 ${state.reports.filter((r) => (r.status || "open") === "open").length}건</span></h2>
    <div class="desc">앱의 <b>설정 → 문제 오류 신고</b>로 들어온 제보입니다. 문항을 고친 뒤 <b>완료</b>를 눌러 주세요.</div>
  </div>
  <div class="tblwrap" style="margin-top:12px">
    <table class="tbl"><thead><tr><th>상태</th><th>문항</th><th>문항 내용</th><th>제보</th><th>연락처</th><th>접수</th><th></th></tr></thead>
    <tbody>${rows || '<tr><td colspan="7"><div class="emptybox"><div class="t">아직 제보가 없어요</div><div class="s">앱에서 문제를 신고하면 여기로 들어옵니다</div></div></td></tr>'}</tbody></table>
  </div>`;
}

/* ============================================================
   7. 푸시 발송
   ============================================================ */
function renderPush() {
  const rows = state.campaigns.map((c) => `<tr>
      <td><div class="q">${esc(c.title || "")}</div></td>
      <td>${esc(c.body || "")}</td>
      <td><span class="chip blue">${esc(c.topic || "all_users")}</span></td>
      <td class="muted">${fmtTime(c.createdAt)}</td>
    </tr>`).join("");

  return `
  <div class="card">
    <h2>푸시 캠페인 준비 <span class="chip">Firebase Cloud Messaging</span></h2>
    <div class="desc">Spark(무료) 플랜에서는 앱에서 바로 발송(서버 키 사용)할 수 없어요. 여기서 <b>제목·본문·토픽·Payload</b>를 만들고, Firebase 콘솔의 FCM 캠페인에 붙여 넣어 발송합니다. 이력은 <b>push_campaigns</b>에 남습니다.</div>
    <div class="formrow" style="margin-top:14px">
      <label class="fld"><span>제목</span><input type="text" name="title" id="pushTitle" placeholder="오늘의 10문제가 도착했어요"></label>
      <label class="fld"><span>토픽</span>
        <select name="topic" id="pushTopic">
          <option value="all_users">all_users — 전체</option>
          <option value="daily_quiz">daily_quiz — 오늘의 문제</option>
        </select>
      </label>
    </div>
    <label class="fld"><span>본문</span><textarea name="body" id="pushBody" rows="3" placeholder="지금 열고 3분이면 끝나요. 연속 출석도 이어가세요!"></textarea></label>
    <div class="btns" style="margin-top:14px">
      <button class="btn primary" data-act="push:build">Payload 만들고 이력 저장</button>
      <a class="btn" href="${CONSOLE}/messaging" target="_blank" rel="noopener">FCM 콘솔 열기 ↗</a>
      <a class="btn" href="${CONSOLE}/messaging/notification" target="_blank" rel="noopener">새 캠페인 만들기 ↗</a>
    </div>
    <div id="pushOut" style="margin-top:14px"></div>
  </div>

  <div class="card">
    <h2>발송 이력 <span class="chip">push_campaigns</span></h2>
    <div class="tblwrap" style="margin-top:10px"><table class="tbl"><thead><tr><th>제목</th><th>본문</th><th>토픽</th><th>만든 시각</th></tr></thead><tbody>${rows || '<tr><td colspan="4"><div class="emptybox"><div class="t">아직 만든 캠페인이 없어요</div></div></td></tr>'}</tbody></table></div>
  </div>`;
}

function pushPayload() {
  const title = $("#pushTitle").value.trim();
  const body = $("#pushBody").value.trim();
  const topic = $("#pushTopic").value;
  if (!title || !body) { toast("제목과 본문을 입력해 주세요", "bad"); return null; }
  return {
    title, body, topic,
    data: { title, body, type: topic === "daily_quiz" ? "daily" : "notice" },
    android: { priority: "high", notification: { channel_id: "choseong_notice" } }
  };
}

async function buildPush() {
  const p = pushPayload();
  if (!p) return;
  $("#pushOut").innerHTML = `
    <div class="card" style="background:var(--surf2);border-color:var(--line)">
      <div style="font-size:13px;font-weight:800">FCM HTTP v1 Payload (복사해서 쓰세요)</div>
      <textarea id="pushJson" rows="9" class="mono" style="margin-top:8px">${esc(JSON.stringify({
        message: {
          topic: p.topic,
          notification: { title: p.title, body: p.body },
          data: p.data,
          android: { priority: "high", notification: { channel_id: "choseong_notice" } }
        }
      }, null, 2))}</textarea>
      <div class="btns" style="margin-top:10px">
        <button class="btn sm" data-act="push:copy">Payload 복사</button>
        <a class="btn sm" href="${CONSOLE}/messaging" target="_blank" rel="noopener">콘솔에서 캠페인 만들기 ↗</a>
      </div>
      <div class="hint">콘솔 → Cloud Messaging → 새 캠페인 → 알림 → 제목/본문 입력 → <b>대상: 토픽 ${esc(p.topic)}</b> → 게시하면 앱이 켜진 사용자에게 바로 도착합니다.</div>
    </div>`;
  try {
    await addDoc(collection(db, "push_campaigns"), {
      title: p.title, body: p.body, topic: p.topic,
      status: "prepared", channel: "choseong_notice",
      createdAt: serverTimestamp(), createdBy: ADMIN_EMAIL
    });
    await loadCampaigns();
    toast("Payload를 만들고 이력을 저장했어요", "ok");
    render();
  } catch (e) {
    toast("이력 저장 실패: " + (e.message || e), "bad");
  }
}

/* ============================================================
   설정 문서 시드
   ============================================================ */
async function seedConfig() {
  try {
    await setDoc(doc(db, "config", "app"), { ...defaultConfig(), updatedAt: serverTimestamp(), updatedBy: ADMIN_EMAIL }, { merge: true });
    const sch = await getDoc(doc(db, "config", "daily_schedule"));
    if (!sch.exists()) {
      await setDoc(doc(db, "config", "daily_schedule"), { dates: {}, updatedAt: serverTimestamp(), updatedBy: ADMIN_EMAIL }, { merge: true });
    }
    state.configExists = true;
    state.loaded = false;
    await bootData(true);
    toast("기본 설정 문서를 만들었어요", "ok");
  } catch (e) {
    toast("만들지 못했어요: " + (e.message || e), "bad");
  }
}

async function saveConfig() {
  const view = $("#view");
  const num = (n) => {
    const el = view.querySelector(`[name="${n}"]`);
    return el ? Number(el.value) : 0;
  };
  const chk = (n) => {
    const el = view.querySelector(`[name="${n}"]`);
    return el ? !!el.checked : false;
  };
  const txt = (n) => {
    const el = view.querySelector(`[name="${n}"]`);
    return el ? String(el.value).trim() : "";
  };
  const patch = {
    ads: {
      banner: chk("banner"),
      interstitial: chk("interstitial"),
      rewarded: chk("rewarded"),
      interstitialInterval: Math.max(0, num("interstitialInterval"))
    },
    hints: {
      dailyRewardCount: Math.max(0, num("dailyRewardCount")),
      rewardPerAd: Math.max(1, num("rewardPerAd"))
    },
    version: { latest: txt("latest"), min: txt("min"), storeUrl: txt("storeUrl") },
    updatedAt: serverTimestamp(),
    updatedBy: ADMIN_EMAIL
  };
  try {
    await setDoc(doc(db, "config", "app"), patch, { merge: true });
    state.config = deepMerge(state.config, patch);
    state.configExists = true;
    toast("광고·아이템 설정을 저장했어요", "ok");
  } catch (e) {
    toast("저장하지 못했어요: " + (e.message || e), "bad");
  }
}

async function saveNotice() {
  const view = $("#view");
  const get = (n) => view.querySelector(`[name="${n}"]`);
  const notice = {
    on: !!get("on").checked,
    title: String(get("title").value || "").trim(),
    body: String(get("body").value || "").trim(),
    version: String(get("version").value || "").trim()
  };
  if (notice.on && (!notice.title || !notice.body)) { toast("공지를 켜려면 제목과 본문이 필요해요", "bad"); return; }
  try {
    await setDoc(doc(db, "config", "app"), { notice, updatedAt: serverTimestamp(), updatedBy: ADMIN_EMAIL }, { merge: true });
    state.config.notice = notice;
    toast("공지를 저장했어요", "ok");
    render();
  } catch (e) {
    toast("저장하지 못했어요: " + (e.message || e), "bad");
  }
}

async function resolveReport(id) {
  try {
    await setDoc(doc(db, "reports", id), { status: "done", resolvedAt: serverTimestamp(), resolvedBy: ADMIN_EMAIL }, { merge: true });
    await loadReports();
    render();
    toast("수정완료로 표시했어요", "ok");
  } catch (e) {
    toast("변경하지 못했어요: " + (e.message || e), "bad");
  }
}

/* ============================================================
   이벤트 위임
   ============================================================ */
document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-act]");
  if (!el) return;
  const act = el.dataset.act;

  /* 대시보드 */
  if (act === "dash:quiz") return go("quiz");
  if (act === "dash:daily") return go("daily");
  if (act === "dash:reports") return go("reports");
  if (act === "dash:push") return go("push");
  if (act === "dash:config") return go("config");
  if (act === "dash:seed") return seedConfig();

  /* 퀴즈 */
  if (act === "quiz:edit") {
    const q = questionIndex().get(el.dataset.id);
    if (!q) return;
    state.quiz.editing = { ...q };
    state.quiz.dirty = false;
    return render();
  }
  if (act === "quiz:new") {
    const cat = state.quiz.category === "전체" ? CATS[0] : state.quiz.category;
    state.quiz.editing = {
      _new: true, id: nextId(cat), category: cat, difficulty: 2, question: "", answer: "",
      choices: null, hints: [], explanation: "", explanationFull: "", tags: [], active: true, addedAt: todayKey()
    };
    state.quiz.dirty = false;
    return render();
  }
  if (act === "quiz:save") { e.preventDefault(); return saveQuiz(); }
  if (act === "quiz:disable") { e.preventDefault(); return toggleActive(state.quiz.editing.id); }
  if (act === "quiz:cancel") { e.preventDefault(); state.quiz.editing = null; state.quiz.dirty = false; return render(); }
  if (act === "quiz:seed") { e.preventDefault(); return seedBundle(); }
  if (act === "quiz:more") { state.quiz.limit += 40; return render(); }

  /* 데일리 */
  if (act === "daily:add") {
    const d = state.daily;
    if (d.selected.length >= 10) { toast("10문제까지 고를 수 있어요"); return; }
    if (d.selected.indexOf(el.dataset.id) < 0) d.selected.push(el.dataset.id);
    return render();
  }
  if (act === "daily:remove") {
    state.daily.selected.splice(Number(el.dataset.i), 1);
    return render();
  }
  if (act === "daily:save") return saveDaily();
  if (act === "daily:clear") { state.daily.selected = []; return render(); }
  if (act === "daily:auto") {
    const pool = state.questions.filter((q) => q.active !== false).slice();
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    state.daily.selected = pool.slice(0, 10).map((q) => q.id);
    return render();
  }
  if (act === "daily:load") {
    state.daily.date = el.dataset.date;
    state.daily.selected = (state.schedule[el.dataset.date] || []).slice(0, 10);
    return render();
  }

  /* 설정·공지 */
  if (act === "config:save") return saveConfig();
  if (act === "notice:save") return saveNotice();
  if (act === "notice:off") {
    try {
      await setDoc(doc(db, "config", "app"), { notice: { on: false }, updatedAt: serverTimestamp() }, { merge: true });
      state.config.notice.on = false;
      render();
      toast("공지 팝업을 껐어요", "ok");
    } catch (err) { toast("변경하지 못했어요", "bad"); }
    return;
  }

  /* 제보 */
  if (act === "reports:done") return resolveReport(el.dataset.id);
  if (act === "reports:fix") {
    const q = questionIndex().get(el.dataset.id);
    if (!q) { toast("이 문항을 찾지 못했어요(번들/원격에 없음)", "bad"); return; }
    state.quiz.editing = { ...q };
    state.quiz.dirty = false;
    go("quiz");
    return;
  }

  /* 푸시 */
  if (act === "push:build") return buildPush();
  if (act === "push:copy") {
    const ta = $("#pushJson");
    if (!ta) return;
    try { await navigator.clipboard.writeText(ta.value); toast("Payload를 복사했어요", "ok"); }
    catch (err) { ta.select(); toast("복사가 막혀 있어요. 직접 선택해 복사해 주세요", "bad"); }
    return;
  }
});

document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.id === "qSearch") { state.quiz.search = t.value; state.quiz.limit = 40; renderListOnly(); }
  if (t.id === "dailySearch") { state.daily.pick = t.value; render(); setTimeout(() => { const s = $("#dailySearch"); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }, 0); }
  if (t.id === "dailyDate") { state.daily.date = t.value; state.daily.selected = (state.schedule[t.value] || []).slice(0, 10); render(); }
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "qCat") { state.quiz.category = t.value; render(); }
  if (t.id === "qRemote") { state.quiz.onlyRemote = t.checked; render(); }
  if (t.id === "dailyDate") { state.daily.date = t.value; state.daily.selected = (state.schedule[t.value] || []).slice(0, 10); render(); }
});

/* 목록만 다시 그리기(검색할 때 포커스가 튀지 않게) */
function renderListOnly() {
  if (state.view !== "quiz") return;
  const list = filteredQuestions().slice(0, state.quiz.limit);
  const tb = $("#view tbody");
  if (!tb) return;
  tb.innerHTML = list.map((q) => `
    <tr>
      <td class="id">${esc(q.id)}</td>
      <td>${esc(q.category)}</td>
      <td><div class="q">${esc(q.question)}</div></td>
      <td>${q.answerMode === "choice" ? '<span class="chip">4지선다</span>' : '<span class="chip blue">초성</span>'}</td>
      <td>${q.active === false ? '<span class="chip red">비활성</span>' : q._remote ? '<span class="chip green">원격</span>' : '<span class="chip">번들</span>'}</td>
      <td><button class="btn sm" data-act="quiz:edit" data-id="${esc(q.id)}">수정</button></td>
    </tr>`).join("") || '<tr><td colspan="6"><div class="emptybox"><div class="t">조건에 맞는 문항이 없어요</div></div></td></tr>';
}

/* 시작: 로그인 상태가 오기 전까지 부팅 화면 */
if (!Q) console.warn("question-tools.js 없음 — 초성 자동 생성/검증을 쓸 수 없습니다.");
window.__choseongAdmin = { state, go, bootData };
