/* ============================================================
   초성상식 관리자 · admin.js  (v1.4.2)
   ------------------------------------------------------------
   GitHub Pages: https://jclabkorea.github.io/choseong-quiz/admin/
   · Firebase Auth (Google / 이메일) — 관리자 계정만 통과
   · Firestore: config/app · config/daily_schedule · questions · reports
                push_campaigns · audit_logs · admin_users
                stats_daily · stats_questions
   · 초성 추출/칩 생성/검증은 앱 빌드와 같은 tools/question-tools.js,
     유형 변형은 앱과 같은 js/variants.js 를 그대로 쓴다.

   메뉴 12개 = 기존 7개 + 5대 영역
     대시보드 · 퀴즈 관리 · 콘텐츠 검수(검수 워크플로·대량 업로드) · 감사·롤백
     데일리 편성 · 배포·점검(점검 모드·버전·피처 플래그/A/B·광고 단위)
     이탈·수익화(퍼널·문항 랭킹·힌트 비율) · 광고·아이템 · 공지·업데이트
     오류 제보함 · 푸시·CRM(예약·세그먼트·A/B) · 보안·백업(RBAC·전체 백업)
   ============================================================ */

import { initializeApp } from "https://www.gstatic.com/firebasejs/12.5.0/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signInWithEmailAndPassword,
  onAuthStateChanged, signOut, setPersistence, browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/12.5.0/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, collection, getDocs, addDoc, deleteDoc,
  query, orderBy, limit, serverTimestamp, Timestamp, writeBatch, onSnapshot
} from "https://www.gstatic.com/firebasejs/12.5.0/firebase-firestore.js";
/* v1.7.6 — 기획·히스토리 문서 데이터 (이 파일만 고치면 3개 메뉴 화면이 바뀐다) */
import { DOCS_DATA } from "./js/docs-data.js?v=1.7.7";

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
const PLAY_CONSOLE = "https://play.google.com/console/u/0/developers/7202593524567951156/app-list";
/* v1.7.6 — 실시간 동시 접속: presence.lastSeen 이 이 시간 안이면 '접속 중'으로 센다 */
const PRESENCE_WINDOW_MS = 3 * 60 * 1000;
const Q = window.QuestionTools || null;
const V = window.QUIZ_VARIANTS || null;

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

/* ---------- 역할 ---------- */
const ROLES = ["super_admin", "editor", "viewer"];
const ROLE_LABEL = { super_admin: "총괄 관리자", editor: "편집자", viewer: "조회자" };
const ROLE_LEVEL = { viewer: 1, editor: 2, super_admin: 3 };
const STATUSES = ["draft", "reviewed", "published", "hidden"];
const STATUS_LABEL = { draft: "초안", reviewed: "검수완료", published: "운영중", hidden: "숨김" };
const STATUS_CHIP = { draft: "amber", reviewed: "blue", published: "green", hidden: "red" };

/* ---------- 상태 ---------- */
const state = {
  user: null,
  role: "viewer",
  view: "dash",
  config: null,          // config/app
  configExists: null,
  users: [],
  usersLoaded: false,
  userQuery: "",
  schedule: {},          // config/daily_schedule.dates
  questions: [],         // 번들 + Firestore 병합
  bundleMeta: null,
  reports: [],
  campaigns: [],
  audit: [],
  admins: [],
  statsDays: [],
  statsQuestions: [],
  statsStages: [],
  purchases: [],
  usersLoading: false,
  /* v1.7.6 — 실시간 동시 접속(presence) 문서 목록 · 감시 해제 함수 */
  presence: [],
  presenceUnsub: null,
  presenceTimer: null,
  /* v1.5.4 이탈·수익화 — 단위(일별·월별·연도별) · 기간 */
  analytics: { unit: "day", preset: 14, from: "", to: "", appRemove: "" },
  loaded: false,
  quiz: {
    search: "", category: "전체", level: "전체", status: "전체", onlyRemote: false,
    editing: null, limit: 40, dirty: false
  },
  daily: { date: null, pick: "", selected: [] },
  bulk: { raw: "", parsed: null, results: [], status: "reviewed", format: "auto" },
  backup: { text: "", info: "" },
  crm: { titleA: "", titleB: "", body: "", topic: "all_users", segment: "all", when: "", ab: true },
  ops: { maintenanceOn: false, message: "", until: "" }
};

/* ---------- 작은 도구 ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = (n) => (n < 10 ? "0" + n : "" + n);
function todayKey(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)); }
function deepMerge(base, over) {
  const out = clone(base || {});
  Object.keys(over || {}).forEach((k) => {
    const v = over[k];
    if (v && typeof v === "object" && !Array.isArray(v)) out[k] = deepMerge(out[k] || {}, v);
    else out[k] = v;
  });
  return out;
}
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
function num(n, d = 0) { const v = Number(n); return isFinite(v) ? v : d; }
function pct(a, b) { return b > 0 ? Math.round(a / b * 100) : 0; }
function defaultConfig() {
  return {
    ads: {
      banner: true, interstitial: true, rewarded: true, interstitialInterval: 5,
      bannerUnitId: "", interstitialUnitId: "", rewardedUnitId: ""
    },
    hints: { dailyRewardCount: 5, rewardPerAd: 1 },
    notice: { on: false, title: "", body: "", version: "" },
    pvp: {
      busyTitle: "현재 접속자가 많아 온라인 대결이 잠시 대기 중이에요",
      busyBody: "혼자 푸는 스테이지·오늘의 10문제는 바로 이용하실 수 있어요",
      waitMs: 5000, aiSpeed: 1, aiAccuracy: 55, levelRange: 2
    },
    shop: [],
    revenue: { ecpm: { banner: 800, interstitial: 6000, rewarded: 12000 } },
    letters: [],
    version: { latest: "1.4.2", min: "1.0.0", storeUrl: "" },
    maintenance: { enabled: false, message: "", until: "" },
    flags: {
      directInput: true, bigText: true, infiniteVariation: true,
      abTest: { on: true, everyA: 2, everyB: 4 }
    }
  };
}

/* ---------- 권한 ---------- */
function can(minRole) { return (ROLE_LEVEL[state.role] || 0) >= (ROLE_LEVEL[minRole] || 99); }
function readOnly() { return state.role === "viewer"; }
function guardWrite() {
  if (!readOnly()) return true;
  toast("조회자 권한이라 저장할 수 없어요", "bad");
  return false;
}

/* ---------- 로그인 ---------- */
state.daily.date = todayKey();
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
    stopPresenceWatch();
    $("#main").hidden = true;
    $("#login").hidden = false;
    return;
  }
  const email = (user.email || "").toLowerCase();
  state.user = user;
  const who = await loadRole(email);
  if (!who.known && email !== ADMIN_EMAIL) {
    $("#login").hidden = false;
    $("#main").hidden = true;
    $("#loginMsg").textContent = `${user.email} 계정은 관리자가 아니에요. ${ADMIN_EMAIL} 로 로그인해 주세요.`;
    await signOut(auth);
    return;
  }
  state.role = who.role;
  $("#login").hidden = true;
  $("#main").hidden = false;
  $("#whoEmail").textContent = user.email;
  $("#whoRole").textContent = ROLE_LABEL[state.role] || state.role;
  applyNav();
  await bootData();
  startPresenceWatch();
});

/* admin_users/{email} 의 role — 문서가 없으면 known=false.
   기본 계정(jclabkorea@gmail.com)은 언제나 super_admin. */
async function loadRole(email) {
  if (email === ADMIN_EMAIL) return { role: "super_admin", known: true };
  try {
    const snap = await getDoc(doc(db, "admin_users", email));
    if (snap.exists()) {
      const r = (snap.data() || {}).role;
      if (ROLES.includes(r)) return { role: r, known: true };
      return { role: "viewer", known: true };
    }
  } catch (e) { /* 규칙 차단 등 */ }
  return { role: "viewer", known: false };
}

function applyNav() {
  $$("#nav button").forEach((b) => {
    const need = b.dataset.role;
    b.hidden = need ? !can(need) : false;
  });
}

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
    state.configExists = cfgSnap.exists();
    const sch = schSnap.exists() ? schSnap.data() : null;
    state.schedule = (sch && sch.dates) || {};
    await loadQuestions();
    await Promise.all([loadReports(), loadCampaigns(), loadAudit(), loadStats(), loadAdmins()]);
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
      return { ...item, ...r, id: item.id, status: statusOf({ ...item, ...r }), _remote: true };
    }
    return { ...item, status: "published", _remote: false };
  });
  remote.forEach((v, id) => merged.push({ ...v, id, status: statusOf(v), _remote: true }));
  merged.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  state.questions = merged;
}

function statusOf(q) {
  if (q.status && STATUSES.includes(q.status)) return q.status;
  if (q.active === false) return "hidden";
  return "published";
}

async function safeList(name, build, fallback = []) {
  try {
    const snap = await getDocs(build());
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) {
    console.warn(name + " 읽기 실패", e.message);
    return fallback;
  }
}

async function loadReports() {
  state.reports = await safeList("reports", () => query(collection(db, "reports"), orderBy("createdAt", "desc"), limit(80)));
  if (!state.reports.length) {
    state.reports = await safeList("reports", () => collection(db, "reports"));
    state.reports.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  }
}
async function loadCampaigns() {
  state.campaigns = await safeList("push_campaigns", () => query(collection(db, "push_campaigns"), orderBy("createdAt", "desc"), limit(40)));
  if (!state.campaigns.length) state.campaigns = await safeList("push_campaigns", () => collection(db, "push_campaigns"));
}
async function loadAudit() {
  state.audit = await safeList("audit_logs", () => query(collection(db, "audit_logs"), orderBy("at", "desc"), limit(120)));
  if (!state.audit.length) state.audit = await safeList("audit_logs", () => collection(db, "audit_logs"));
}
async function loadStats() {
  state.statsDays = await safeList("stats_daily", () => collection(db, "stats_daily"));
  state.statsDays.sort((a, b) => String(b.date || b.id).localeCompare(String(a.date || a.id)));
  state.statsQuestions = await safeList("stats_questions", () => collection(db, "stats_questions"));
  /* v1.5.4 — 레벨별 클리어율(stats_stages) · 결제자 수(purchases, 관리자 읽기) */
  state.statsStages = await safeList("stats_stages", () => collection(db, "stats_stages"));
  state.purchases = await safeList("purchases", () => query(collection(db, "purchases"), limit(1000)));
}
async function loadAdmins() {
  state.admins = await safeList("admin_users", () => collection(db, "admin_users"));
  if (!state.admins.find((a) => (a.email || a.id).toLowerCase() === ADMIN_EMAIL)) {
    state.admins.unshift({ id: ADMIN_EMAIL, email: ADMIN_EMAIL, role: "super_admin", virtual: true });
  }
}

/* ---------- 감사 로그 ---------- */
async function logAudit(entry) {
  if (!state.user) return null;
  const row = {
    at: serverTimestamp(),
    by: state.user.email || "",
    role: state.role,
    action: entry.action,
    target: entry.target || "",
    docPath: entry.docPath || "",
    label: entry.label || "",
    before: entry.before === undefined ? null : entry.before,
    after: entry.after === undefined ? null : entry.after,
    undoable: entry.undoable !== false
  };
  try {
    const ref = await addDoc(collection(db, "audit_logs"), row);
    state.audit.unshift({ id: ref.id, ...row, at: new Date() });
    return ref.id;
  } catch (e) {
    console.warn("audit_logs 쓰기 실패", e.message);
    return null;
  }
}

/* ---------- 라우터 ---------- */
const VIEWS = {
  dash: { title: "대시보드", render: renderDash },
  quiz: { title: "퀴즈 관리", render: renderQuiz },
  content: { title: "콘텐츠 검수", render: renderContent },
  audit: { title: "감사·롤백", render: renderAudit },
  daily: { title: "데일리 편성", render: renderDaily },
  ops: { title: "배포·점검", render: renderOps },
  analytics: { title: "이탈·수익화 지표", render: renderAnalytics },
  config: { title: "광고·아이템", render: renderConfig },
  notice: { title: "공지·업데이트", render: renderNotice },
  pvp: { title: "PvP 매칭·AI", render: renderPvp },
  users: { title: "유저 CS·지급", render: renderUsers },
  shopcfg: { title: "상점·가격", render: renderShopConfig },
  letters: { title: "편지·선물", render: renderLetters },
  reports: { title: "오류 제보함", render: renderReports },
  push: { title: "푸시·CRM", render: renderPush },
  plan: { title: "초성상식 기획", render: renderPlan },
  devhist: { title: "개발 히스토리", render: renderDevHistory },
  relhist: { title: "릴리즈 히스토리", render: renderReleaseHistory },
  system: { title: "보안·권한·백업", render: renderSystem }
};

function go(view) {
  if (!VIEWS[view]) return;
  if (view === "system" && !can("super_admin")) { toast("총괄 관리자만 들어갈 수 있어요", "bad"); return; }
  state.view = view;
  setTitle(VIEWS[view].title);
  $$("#nav button").forEach((b) => b.classList.toggle("on", b.dataset.view === view));
  render();
  window.scrollTo(0, 0);
}
function render() {
  const v = VIEWS[state.view] || VIEWS.dash;
  if (window.__docSpy) { window.removeEventListener("scroll", window.__docSpy); window.__docSpy = null; }
  $("#view").innerHTML = v.render();
  updateBadges();
  if (state.view === "plan" || state.view === "devhist" || state.view === "relhist") bindDocView();
  if (state.view === "quiz") bindQuizForm();
  if (state.view === "ops") bindOpsForm();
  if (state.view === "notice") bindNoticeForm();
  if (state.view === "push") bindCrmForm();
  if (state.view === "users" && !state.usersLoaded && state.user) loadUsers();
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
  const published = state.questions.filter((q) => q.status === "published").length;
  const reviewing = state.questions.filter((q) => q.status === "draft" || q.status === "reviewed").length;
  const openReports = state.reports.filter((r) => (r.status || "open") === "open").length;
  const scheduled = Object.keys(state.schedule || {}).filter((k) => k >= todayKey()).length;
  const recent = state.reports.slice(0, 5);
  const today = state.statsDays.find((d) => (d.date || d.id) === todayKey()) || null;
  const mtOn = !!(state.config && state.config.maintenance && state.config.maintenance.enabled);
  /* v1.7.6 — 실시간 동시 접속(presence) · 누적 설치(첫 실행, stats_daily.first_install 합산) */
  const onlineNow = presenceOnline();
  const installs = installTotal();

  const recentRows = recent.length
    ? recent.map((r) => `<tr><td><span class="chip ${(r.status || "open") === "open" ? "red" : "green"}">${(r.status || "open") === "open" ? "미확인" : "수정완료"}</span></td>
        <td><div class="q">${esc(r.questionText || "(문항 정보 없음)")}</div><div class="id">${esc(r.questionId || "—")}</div></td>
        <td>${esc((r.message || "").slice(0, 60))}</td>
        <td class="muted">${fmtTime(r.createdAt)}</td></tr>`).join("")
    : `<tr><td colspan="4"><div class="emptybox"><div class="t">아직 들어온 제보가 없어요</div><div class="s">앱 설정 → 문제 오류 신고로 들어옵니다</div></div></td></tr>`;

  return `
  ${mtOn ? `<div class="card" style="border-color:#F6D28E;background:#FEF3C7;margin-bottom:12px;border-bottom-color:#F0C46A">
      <div class="rowline"><div class="grow"><div style="font-weight:800">긴급 점검 모드가 켜져 있습니다</div>
      <div class="desc" style="color:#8A5A00">앱을 열면 점검 화면만 보이고 게임으로 들어갈 수 없어요.</div></div>
      <button class="btn sm" data-act="dash:ops">점검 설정 열기</button></div></div>` : ""}
  <div class="grid c4">
    <div class="stat blue"><div class="k">전체 문항</div><div class="v">${total}</div><div class="s">운영중 ${published} · 검수중 ${reviewing} · 원격 ${remote}</div></div>
    <div class="stat ${openReports ? "red" : "green"}"><div class="k">미처리 오류 제보</div><div class="v">${openReports}</div><div class="s">최근 ${state.reports.length}건 기준</div></div>
    <div class="stat amber"><div class="k">푸시 캠페인</div><div class="v">${state.campaigns.length}</div><div class="s">예약 ${state.campaigns.filter((c) => c.status === "scheduled").length}건</div></div>
    <div class="stat"><div class="k">오늘 앱 열기 / 시작</div><div class="v">${num(today && today.app_open)} / ${num(today && today.quiz_start)}</div><div class="s">stats_daily ${today ? todayKey() : "—"}</div></div>
  </div>

  <div class="grid c2" style="margin-top:12px">
    <div class="stat blue"><div class="k">현재 동시 접속</div><div class="v"><span data-live="online">${onlineNow}</span>명</div><div class="s">최근 3분 이내 접속 · presence</div></div>
    <div class="stat green"><div class="k">누적 설치(첫 실행)</div><div class="v">${installs.toLocaleString()}명</div><div class="s">stats_daily.first_install 합산 · <a href="${PLAY_CONSOLE}" target="_blank" rel="noopener">Play Console 바로가기 ↗</a></div></div>
  </div>

  <div class="card" style="margin-top:12px">
    <h2>빠른 이동 <span class="chip">${ROLE_LABEL[state.role] || state.role}</span></h2>
    <div class="desc">관리자 페이지에서 바로 처리하는 일들이에요.</div>
    <div class="wrap" style="margin-top:12px">
      <button class="btn primary sm" data-act="dash:quiz">문항 추가·수정</button>
      <button class="btn sm" data-act="dash:content">대량 업로드·검수</button>
      <button class="btn sm" data-act="dash:daily">오늘의 10문제 편성</button>
      <button class="btn sm" data-act="dash:ops">점검·배포 통제</button>
      <button class="btn sm" data-act="dash:analytics">이탈·수익화 지표</button>
      <button class="btn sm" data-act="dash:reports">오류 제보 확인 (${openReports})</button>
      <button class="btn sm" data-act="dash:push">푸시·CRM</button>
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
    <h2>최근 감사 로그 <span class="chip">audit_logs</span></h2>
    <div class="desc">설정·문항 변경의 변경 전/후 스냅샷과 작업자가 자동 기록됩니다. <b>감사·롤백</b> 메뉴에서 되돌릴 수 있어요.</div>
    <div class="tblwrap" style="margin-top:10px"><table class="tbl">
      <thead><tr><th>시각</th><th>작업</th><th>대상</th><th>작업자</th></tr></thead>
      <tbody>${auditRows(state.audit.slice(0, 5))}</tbody></table></div>
  </div>

  <div class="card">
    <h2>Firebase 콘솔 바로가기</h2>
    <div class="desc">Analytics·Crashlytics 같은 실시간 지표는 콘솔에서 봅니다(무료 플랜 그대로 사용).</div>
    <div class="wrap" style="margin-top:12px">
      <a class="btn sm" href="${CONSOLE}/analytics" target="_blank" rel="noopener">Analytics ↗</a>
      <a class="btn sm" href="${CONSOLE}/crashlytics" target="_blank" rel="noopener">Crashlytics ↗</a>
      <a class="btn sm" href="${CONSOLE}/firestore/data" target="_blank" rel="noopener">Firestore 데이터 ↗</a>
      <a class="btn sm" href="${CONSOLE}/firestore/rules" target="_blank" rel="noopener">보안 규칙 ↗</a>
      <a class="btn sm" href="${CONSOLE}/messaging" target="_blank" rel="noopener">Cloud Messaging ↗</a>
      <a class="btn sm" href="${CONSOLE}/appdistribution" target="_blank" rel="noopener">App Distribution ↗</a>
    </div>
    <div class="sep"></div>
    <div class="rowline">
      <div class="grow">
        <div style="font-size:13px;font-weight:800">현재 앱 설정</div>
        <div class="hint">배너 ${state.config.ads.banner ? "ON" : "OFF"} · 전면 ${state.config.ads.interstitial ? "ON" : "OFF"}(${state.config.ads.interstitialInterval}판마다) · 보상형 ${state.config.ads.rewarded ? "ON" : "OFF"} · 일일 광고 힌트 ${state.config.hints.dailyRewardCount}회 · 무한 변형 ${state.config.flags.infiniteVariation ? "ON" : "OFF"}</div>
      </div>
      <button class="btn sm" data-act="dash:config">광고·아이템 설정</button>
    </div>
  </div>`;
}

function auditRows(list) {
  if (!list.length) return `<tr><td colspan="4"><div class="emptybox"><div class="t">아직 기록이 없어요</div><div class="s">설정을 저장하면 자동으로 쌓입니다</div></div></td></tr>`;
  return list.map((a) => `<tr>
      <td class="muted">${fmtTime(a.at)}</td>
      <td><span class="chip">${esc(a.action || "")}</span></td>
      <td><div class="q">${esc(a.label || a.target || "")}</div><div class="id">${esc(a.docPath || a.target || "")}</div></td>
      <td class="muted">${esc(a.by || "")}</td>
    </tr>`).join("");
}

/* ============================================================
   2. 퀴즈 관리 (+ 검수 상태)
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
    if (state.quiz.level && state.quiz.level !== "전체") {
      const [lo, hi] = levelBandOf(state.quiz.level);
      const d = Number(q.difficulty) || 2;
      if (d < lo || d > hi) return false;
    }
    if (state.quiz.status !== "전체" && q.status !== state.quiz.status) return false;
    if (state.quiz.onlyRemote && !q._remote) return false;
    if (!s) return true;
    return (q.id || "").toLowerCase().includes(s) || (q.question || "").toLowerCase().includes(s) || (q.answer || "").toLowerCase().includes(s);
  });
}

function statusChip(status) {
  return `<span class="chip ${STATUS_CHIP[status] || ""}">${STATUS_LABEL[status] || status}</span>`;
}

/* 난이도(1~5) → 이 문항이 처음 나오는 레벨.
   앱의 레벨 구간은 Lv.1[1,2] · Lv.3[2,3] · Lv.5[3,4] · Lv.7+[4,5] 이다. */
function levelOf(item) {
  const d = Math.max(1, Math.min(5, Number(item && item.difficulty) || 2));
  return [1, 1, 3, 5, 7][d - 1];
}
/* 앱의 레벨 구간(Lv.n 이면 난이도 lo~hi 가 출제된다) */
function levelBandOf(lv) {
  const hi = Math.max(1, Math.min(5, 1 + Math.ceil(Number(lv) / 2)));
  return [Math.max(1, hi - 1), hi];
}
function levelChip(item) {
  const d = Math.max(1, Math.min(5, Number(item && item.difficulty) || 2));
  return `<span class="chip lvl" title="난이도 ${d}">Lv.${levelOf(item)}</span>`;
}

function renderQuiz() {
  const list = filteredQuestions();
  const shown = list.slice(0, state.quiz.limit);
  const rows = shown.map((q) => `
    <tr>
      <td class="id">${esc(q.id)}</td>
      <td>${esc(q.category)}</td>
      <td>${levelChip(q)}</td>
      <td><div class="q">${esc(q.question)}</div></td>
      <td>${q.answerMode === "choice" ? '<span class="chip">4지선다</span>' : '<span class="chip blue">초성</span>'}</td>
      <td>${statusChip(q.status)}${q._remote ? ' <span class="chip green">원격</span>' : ' <span class="chip">번들</span>'}</td>
      <td><button class="btn sm" data-act="quiz:edit" data-id="${esc(q.id)}">수정</button></td>
    </tr>`).join("");

  const editor = state.quiz.editing ? editorHtml(state.quiz.editing) : `
    <div class="card">
      <h2>문항 편집</h2>
      <div class="desc">왼쪽 목록에서 문제를 고르거나 <b>새 문항</b>을 누르세요. 초성과 음절 칩은 정답에서 자동으로 만들어지고, 규칙 검증도 같은 코드로 돌아갑니다.</div>
      <div class="wrap" style="margin-top:12px">
        <button class="btn primary" data-act="quiz:new">새 문항 만들기</button>
        <button class="btn" data-act="quiz:seed">번들 200문항을 Firestore에 올리기</button>
        <button class="btn ghost" data-act="dash:content">대량 업로드로 여러 개 한 번에</button>
      </div>
      <div class="hint" style="margin-top:10px">번들 문항은 앱에 이미 들어 있어서 올리지 않아도 앱에서 풀 수 있습니다. 원격에 올리면 앱 재설치 없이 고칠 수 있어요. 앱에는 <b>운영중(published)</b> 문항만 나갑니다.</div>
    </div>`;

  return `
  <div class="split">
    <div>
      <div class="card">
        <h2>문항 목록 <span class="chip">${list.length} / ${state.questions.length}</span></h2>
        <div class="rowline" style="margin-top:12px;gap:8px;flex-wrap:wrap">
          <input type="text" id="qSearch" placeholder="문항·정답·ID 검색" value="${esc(state.quiz.search)}" style="flex:1;min-width:180px;height:40px">
          <select id="qCat" style="width:140px;height:40px">
            <option value="전체">전체 주제</option>
            ${CATS.map((c) => `<option value="${esc(c)}" ${state.quiz.category === c ? "selected" : ""}>${esc(c)}</option>`).join("")}
          </select>
          <select id="qLevel" style="width:120px;height:40px" title="레벨별로 봅니다(앱에서 그 레벨에 출제되는 난이도)">
            <option value="전체">전체 레벨</option>
            ${[1,2,3,4,5,6,7,8,9,10].map((n) => `<option value="${n}" ${String(state.quiz.level) === String(n) ? "selected" : ""}>Lv.${n}</option>`).join("")}
          </select>
          <select id="qStatus" style="width:130px;height:40px">
            <option value="전체">전체 상태</option>
            ${STATUSES.map((s) => `<option value="${s}" ${state.quiz.status === s ? "selected" : ""}>${STATUS_LABEL[s]}</option>`).join("")}
          </select>
          <label class="switch"><input type="checkbox" id="qRemote" ${state.quiz.onlyRemote ? "checked" : ""}><span class="tg"><i></i></span><span class="lb">원격만</span></label>
        </div>
        <div class="hint" style="margin-top:8px">레벨 = 앱에서 그 문항이 나오는 레벨이에요. <b>Lv.1</b>은 가장 쉬운 구간, 레벨이 오를수록 어려운 난이도만 출제됩니다.</div>
        <div class="tblwrap" style="margin-top:8px">
          <table class="tbl"><thead><tr><th>ID</th><th>주제</th><th>레벨</th><th>문항</th><th>유형</th><th>상태</th><th></th></tr></thead>
          <tbody>${rows || '<tr><td colspan="7"><div class="emptybox"><div class="t">조건에 맞는 문항이 없어요</div></div></td></tr>'}</tbody></table>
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
  const status = statusOf(q);
  const choices = (q.choices || ["", "", "", ""]).slice();
  while (choices.length < 4) choices.push("");
  return `
  <div class="card">
    <h2>${isNew ? "새 문항" : "문항 수정"} <span class="chip ${q.status === "hidden" ? "red" : "blue"}">${esc(q.id)}</span></h2>
    <form id="quizForm" style="margin-top:12px">
      <div class="formrow">
        <label class="fld"><span>주제</span>
          <select name="category">${CATS.map((c) => `<option ${q.category === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
        </label>
        <label class="fld"><span>난이도 (1~5) · 레벨 ${levelChip(q)}</span>
          <select name="difficulty">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${Number(q.difficulty) === n ? "selected" : ""}>${n} ${["", "쉬움", "보통", "보통+", "어려움", "매우 어려움"][n]}</option>`).join("")}</select>
          <div class="hint">앱에서는 <b>Lv.${levelOf(q)}</b> 부터 이 문항이 출제됩니다.</div>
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

      <div class="formrow" style="margin-top:12px">
        <label class="fld"><span>검수 상태</span>
          <select name="status">
            ${STATUSES.map((s) => `<option value="${s}" ${status === s ? "selected" : ""}>${STATUS_LABEL[s]}</option>`).join("")}
          </select>
          <div class="hint">초안 → 검수완료 → 운영중. <b>운영중</b>만 앱에 나갑니다(숨김은 즉시 앱에서 빠짐).</div>
        </label>
        <div class="fld"><span>미리보기 상태</span>
          <div style="height:44px;display:flex;align-items:center;gap:8px">${statusChip(status)}
            <span class="hint" style="margin:0">${status === "published" ? "앱 노출" : "앱 미노출"}</span></div>
        </div>
      </div>

      <div class="preview" id="preview" style="margin-top:14px"></div>

      <div class="btns" style="margin-top:14px">
        <button class="btn primary" type="button" data-act="quiz:save">${isNew ? "문항 만들기" : "저장"}</button>
        <button class="btn" type="button" data-act="quiz:cancel">닫기</button>
        ${isNew ? "" : `<button class="btn danger" type="button" data-act="quiz:disable">${status === "hidden" ? "운영중으로 되돌리기" : "숨기기"}</button>`}
      </div>
    </form>
  </div>`;
}

function readQuizForm() {
  const f = $("#quizForm");
  if (!f) return null;
  const fd = new FormData(f);
  const mode = fd.get("answerMode");
  return {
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
    status: String(fd.get("status") || "published"),
    addedAt: todayKey()
  };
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
  const check = Q.validateBank({ schemaVersion: 3, updatedAt: todayKey(), version: "1.3.1", items: [item] });

  let body = "";
  if (item.answerMode === "choseong") {
    const cho = Array.from(item.prompt || "").map((c) => `<span>${esc(c)}</span>`).join("");
    const chips = (item.chips || []).map((c) => `<span>${esc(c)}</span>`).join("");
    body = `<div class="cho">${cho}<span style="border-style:dashed;color:#8B95A5">${item.answerLength}자</span></div>
            <div class="chips">${chips}</div>`;
  } else {
    body = `<div class="chips">${(item.choices || []).map((c) => `<span style="min-width:auto;padding:0 10px">${esc(c)}</span>`).join("")}</div>`;
  }
  /* 변형 미리보기 — 무한 모드에서 나갈 반대 유형 */
  let variant = "";
  if (V && item.answer) {
    const pool = state.questions.filter((x) => x.category === item.category);
    const v = V.make(item, V.opposite(item), pool);
    variant = v && v.variant
      ? `<div class="hint" style="margin-top:10px">무한 변형(${v.answerMode === "choice" ? "4지선다" : "초성"}) ${v.answerMode === "choice"
          ? (v.choices || []).map((c) => esc(c)).join(" · ")
          : (v.chips || []).map((c) => esc(c)).join(" ")}</div>`
      : "";
  }
  const errors = check.errors.filter((e) => !/카테고리 누락/.test(e));
  box.innerHTML = body + variant + (errors.length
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
  if (state.saving || !guardWrite()) return;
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
  item.status = src.status;
  item.active = src.status === "published";
  const check = Q.validateBank({ schemaVersion: 3, updatedAt: todayKey(), version: "1.3.1", items: [item] });
  const errors = check.errors.filter((e) => !/카테고리 누락/.test(e));
  if (errors.length) {
    toast("규칙 검증에 걸렸어요: " + errors[0], "bad");
    return;
  }
  const before = state.questions.find((q) => q.id === item.id) || null;
  const btn = $('[data-act="quiz:save"]');
  if (btn) { btn.classList.add("off"); btn.textContent = "저장 중…"; }
  state.saving = true;
  try {
    const payload = { ...item, updatedAt: serverTimestamp(), updatedBy: state.user ? state.user.email : "" };
    await setDoc(doc(db, "questions", item.id), payload, { merge: true });
    await logAudit({
      action: before ? "question.update" : "question.create",
      target: item.id,
      docPath: "questions/" + item.id,
      label: `${item.id} · ${item.question}`,
      before: before ? packValue(before) : null,
      after: packValue(item)
    });
    state.quiz.dirty = false;
    await loadQuestions();
    state.quiz.editing = state.questions.find((q) => q.id === item.id) || null;
    toast(`저장했어요 · 상태 ${STATUS_LABEL[item.status]} · 앱은 다음 실행 때 반영됩니다`, "ok");
    render();
  } catch (e) {
    toast("저장하지 못했어요: " + (e.message || e), "bad");
    if (btn) { btn.classList.remove("off"); btn.textContent = "저장"; }
  } finally {
    state.saving = false;
  }
}

async function toggleStatus(id, next) {
  if (!guardWrite()) return;
  const q = questionIndex().get(id);
  if (!q || !Q) return;
  const item = Q.deriveItem({ ...q, aliases: q.aliases || [q.answer] }, q.addedAt || todayKey());
  item.status = next;
  item.active = next === "published";
  try {
    await setDoc(doc(db, "questions", id), { ...item, active: item.active, updatedAt: serverTimestamp(), updatedBy: state.user.email }, { merge: true });
    await logAudit({
      action: "question.status",
      target: id,
      docPath: "questions/" + id,
      label: `${id} · ${STATUS_LABEL[statusOf(q)]} → ${STATUS_LABEL[next]}`,
      before: packValue(q),
      after: packValue(item)
    });
    await loadQuestions();
    state.quiz.editing = state.questions.find((x) => x.id === id) || null;
    toast(next === "published" ? "운영중으로 바꿨어요" : `상태를 ${STATUS_LABEL[next]}로 바꿨어요`, "ok");
    render();
  } catch (e) {
    toast("변경하지 못했어요: " + (e.message || e), "bad");
  }
}

async function seedBundle() {
  if (!guardWrite()) return;
  if (!confirm("번들 200문항을 Firestore questions 컬렉션에 올릴까요?\n(이미 있는 문항은 그대로 덮어씁니다 · 운영중 상태로 올라갑니다)")) return;
  const btn = $('[data-act="quiz:seed"]');
  let done = 0;
  if (btn) btn.classList.add("off");
  try {
    for (const q of state.questions.filter((x) => !x._remote)) {
      const base = Q.deriveItem({ ...q, aliases: q.aliases || [q.answer] }, q.addedAt || todayKey());
      base.status = "published";
      base.active = true;
      await setDoc(doc(db, "questions", q.id), { ...base, updatedAt: serverTimestamp(), updatedBy: state.user.email }, { merge: true });
      done += 1;
      if (btn) btn.textContent = `올리는 중 ${done} / ${state.questions.filter((x) => !x._remote).length}`;
    }
    await logAudit({ action: "question.seed", target: "questions/*", docPath: "questions", label: `번들 ${done}문항 업로드`, before: null, after: { count: done } });
    await loadQuestions();
    toast(`${done}문항을 Firestore에 올렸어요`, "ok");
    render();
  } catch (e) {
    toast("중간에 실패했어요: " + (e.message || e), "bad");
    render();
  }
}

/* ============================================================
   3. 콘텐츠 검수 — 검수 워크플로 요약 + 대량 CSV/JSON 업로드
   ============================================================ */
function renderContent() {
  const counts = { draft: 0, reviewed: 0, published: 0, hidden: 0 };
  state.questions.forEach((q) => { counts[q.status] = (counts[q.status] || 0) + 1; });
  const pending = state.questions.filter((q) => q.status === "draft" || q.status === "reviewed");

  const pendingRows = pending.slice(0, 12).map((q) => `<tr>
      <td class="id">${esc(q.id)}</td><td>${esc(q.category)}</td>
      <td><div class="q">${esc(q.question)}</div></td>
      <td>${statusChip(q.status)}</td>
      <td><div class="btns">
        <button class="btn sm" data-act="content:status" data-id="${esc(q.id)}" data-status="reviewed">검수완료</button>
        <button class="btn sm green" data-act="content:status" data-id="${esc(q.id)}" data-status="published">운영중</button>
        <button class="btn sm" data-act="quiz:edit" data-id="${esc(q.id)}">수정</button>
      </div></td></tr>`).join("");

  const b = state.bulk;
  const resRows = (b.results || []).slice(0, 60).map((r) => `<tr>
      <td class="id">${r.row}</td>
      <td class="id">${esc(r.id || "—")}</td>
      <td><div class="q">${esc((r.item && r.item.question) || r.question || "")}</div></td>
      <td>${r.level === "ok" ? '<span class="chip green">등록 가능</span>' : r.level === "warn" ? '<span class="chip amber">확인 필요</span>' : '<span class="chip red">등록 불가</span>'}</td>
      <td class="muted" style="font-size:12px">${esc((r.issues || []).join(" · "))}</td>
    </tr>`).join("");
  const okCount = (b.results || []).filter((r) => r.level === "ok").length;
  const warnCount = (b.results || []).filter((r) => r.level === "warn").length;
  const badCount = (b.results || []).filter((r) => r.level === "bad").length;

  return `
  <div class="grid c4">
    <div class="stat amber"><div class="k">초안</div><div class="v">${counts.draft || 0}</div><div class="s">작성만 된 문항</div></div>
    <div class="stat blue"><div class="k">검수완료</div><div class="v">${counts.reviewed || 0}</div><div class="s">운영 전 검수 통과</div></div>
    <div class="stat green"><div class="k">운영중</div><div class="v">${counts.published || 0}</div><div class="s">앱에 나가는 문항</div></div>
    <div class="stat red"><div class="k">숨김</div><div class="v">${counts.hidden || 0}</div><div class="s">앱에서 빠진 문항</div></div>
  </div>

  <div class="card">
    <h2>검수 대기 문항 <span class="chip">${pending.length}건</span></h2>
    <div class="desc">초안·검수완료 문항은 앱에 나가지 않습니다. 확인하고 <b>운영중</b>으로 올리면 다음 앱 실행 때 반영됩니다.</div>
    <div class="tblwrap" style="margin-top:12px"><table class="tbl">
      <thead><tr><th>ID</th><th>주제</th><th>문항</th><th>상태</th><th></th></tr></thead>
      <tbody>${pendingRows || '<tr><td colspan="5"><div class="emptybox"><div class="t">검수 대기 문항이 없어요</div><div class="s">대량 업로드에서 초안/검수완료로 등록하면 여기 모입니다</div></div></td></tr>'}</tbody>
    </table></div>
  </div>

  <div class="card">
    <h2>대량 업로드 (CSV / JSON) <span class="chip">중복·유사·초성 검사</span></h2>
    <div class="desc">파일을 올리거나 아래에 붙여넣으세요. 기존 DB와의 중복/유사 문항, 초성·칩 오류를 먼저 검사하고 문제 없는 문항만 한 번에 등록합니다.</div>
    <div class="formrow" style="margin-top:12px">
      <label class="fld"><span>파일 선택 (.csv / .json / .txt)</span><input type="file" id="bulkFile" accept=".csv,.json,.txt"></label>
      <label class="fld"><span>등록 상태</span>
        <select id="bulkStatus">
          <option value="reviewed" ${b.status === "reviewed" ? "selected" : ""}>검수완료로 등록(권장)</option>
          <option value="draft" ${b.status === "draft" ? "selected" : ""}>초안으로 등록</option>
          <option value="published" ${b.status === "published" ? "selected" : ""}>바로 운영중으로 등록</option>
        </select>
      </label>
    </div>
    <label class="fld"><span>붙여넣기</span>
      <textarea id="bulkText" rows="7" class="mono" placeholder="CSV: id,category,question,answer,answerMode,difficulty,explanation&#10;또는 JSON: [{&quot;id&quot;:&quot;HIS-0301&quot;,&quot;category&quot;:&quot;역사&quot;,...}]">${esc(b.raw || "")}</textarea>
    </label>
    <div class="btns" style="margin-top:12px">
      <button class="btn primary" data-act="bulk:parse">검사하기</button>
      <button class="btn" data-act="bulk:sample">예시 채우기</button>
      <button class="btn ghost" data-act="bulk:register" ${okCount ? "" : "disabled"}>문제 없는 ${okCount}문항 등록</button>
    </div>
    ${b.results && b.results.length ? `
      <div class="sep"></div>
      <div class="wrap">
        <span class="chip green">등록 가능 ${okCount}</span>
        <span class="chip amber">확인 필요 ${warnCount}</span>
        <span class="chip red">등록 불가 ${badCount}</span>
        <span class="hint" style="margin:0">확인 필요 문항은 중복/유사 가능성이 있어 기본으로 제외됩니다.</span>
      </div>
      <div class="tblwrap" style="margin-top:10px;max-height:420px;overflow:auto"><table class="tbl">
        <thead><tr><th>#</th><th>ID</th><th>문항</th><th>판정</th><th>사유</th></tr></thead>
        <tbody>${resRows}</tbody></table></div>` : ""}
  </div>

  <div class="card">
    <h2>CSV 형식</h2>
    <div class="desc">첫 줄은 머리글이어야 해요. <span class="mono">id,category,question,answer,answerMode,difficulty,choices,explanation,explanationFull,tags</span></div>
    <div class="hint" style="margin-top:8px">· answerMode: choseong(기본) 또는 choice · choice 일 때 choices 는 <span class="mono">보기1|보기2|보기3|보기4</span> (정답 포함 필수)<br>
    · id 를 비우면 주제 접두로 자동 번호가 붙습니다 · 초성·칩은 정답에서 자동 생성되고, 규칙에 어긋나면 등록에서 제외됩니다.</div>
  </div>`;
}

/* ---------- CSV/JSON 파싱 ---------- */
function parseCsv(text) {
  const rows = [];
  let row = [], field = "", inQ = false;
  const src = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQ) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; }
        else inQ = false;
      } else field += c;
    } else if (c === '"') inQ = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((x) => String(x).trim() !== ""));
}

function parseBulk(text, format = "auto") {
  const raw = String(text || "").trim();
  if (!raw) return { rows: [], errors: ["내용이 비어 있어요"] };
  const looksJson = format === "json" || raw.startsWith("[") || raw.startsWith("{");
  if (looksJson) {
    try {
      const j = JSON.parse(raw);
      const items = Array.isArray(j) ? j : (Array.isArray(j.items) ? j.items : [j]);
      return { rows: items.map((x) => ({ ...x })), errors: [] };
    } catch (e) {
      return { rows: [], errors: ["JSON을 읽지 못했어요: " + e.message] };
    }
  }
  const table = parseCsv(raw);
  if (table.length < 2) return { rows: [], errors: ["머리글 + 최소 1행이 필요해요"] };
  const head = table[0].map((h) => String(h).trim().toLowerCase());
  const need = ["category", "question", "answer"];
  const missing = need.filter((n) => head.indexOf(n) < 0);
  if (missing.length) return { rows: [], errors: ["머리글에 " + missing.join(", ") + " 가 없어요"] };
  const rows = table.slice(1).map((cells) => {
    const o = {};
    head.forEach((h, i) => { o[h] = String(cells[i] == null ? "" : cells[i]).trim(); });
    return o;
  });
  return { rows, errors: [] };
}

function normText(s) {
  return String(s || "").replace(/[\s.,·'"“”‘’?!~\-–—()[\]{}]/g, "").toLowerCase();
}
function similarity(a, b) {
  const A = normText(a), B = normText(b);
  if (!A || !B) return 0;
  if (A === B) return 1;
  const sa = new Set(A.split("")), sb = new Set(B.split(""));
  let inter = 0;
  sa.forEach((c) => { if (sb.has(c)) inter += 1; });
  return inter / Math.max(sa.size, sb.size);
}

/** 대량 행 → {row, id, item, level, issues[]} */
function analyzeBulk(rows, status = "reviewed") {
  const existing = new Map();
  state.questions.forEach((q) => existing.set(q.id, q));
  const usedIds = new Set();
  return rows.map((row, i) => {
    const issues = [];
    let level = "ok";
    const bump = (lv) => { if (lv === "bad" || (lv === "warn" && level === "ok")) level = lv; };

    let category = String(row.category || "").trim();
    if (CATS.indexOf(category) < 0) { issues.push("주제 값이 올바르지 않음"); bump("bad"); category = CATS[0]; }
    const question = String(row.question || "").trim();
    const answer = String(row.answer || "").trim();
    if (question.length < 5) { issues.push("질문이 너무 짧음"); bump("bad"); }
    if (!answer) { issues.push("정답 없음"); bump("bad"); }

    let id = String(row.id || "").trim().toUpperCase();
    if (!id) id = nextIdFor(category, usedIds);
    const pre = PREFIX[category];
    if (pre && !new RegExp("^" + pre + "-\\d{4}$").test(id)) { issues.push(`ID 형식 불일치(${pre}-0000)`); bump("bad"); }
    if (usedIds.has(id)) { issues.push("같은 파일 안에서 ID 중복"); bump("bad"); }
    usedIds.add(id);

    if (existing.has(id)) { issues.push("이미 있는 ID"); bump("warn"); }

    /* 중복/유사 문항 */
    const cand = state.questions.find((q) => q.id !== id && normText(q.question) === normText(question));
    if (cand) { issues.push("같은 질문이 이미 있음(" + cand.id + ")"); bump("bad"); }
    else {
      const near = state.questions.find((q) => q.id !== id && (similarity(q.question, question) >= 0.85 ||
        (q.answer === answer && q.category === category && normText(q.answer) === normText(answer))));
      if (near) { issues.push("유사 문항(" + near.id + ")"); bump("warn"); }
    }

    /* 문항 만들기 + 규칙 검증 */
    let item = null;
    if (!issues.some((x) => x.indexOf("정답 없음") >= 0) && question.length >= 5) {
      if (!Q) { issues.push("question-tools.js 없음"); bump("bad"); }
      else {
        try {
          const mode = String(row.answermode || row.answerMode || "choseong").toLowerCase() === "choice" ? "choice" : "choseong";
          const choicesRaw = row.choices || row["보기"] || "";
          let choices = null;
          if (mode === "choice") {
            choices = Array.isArray(choicesRaw)
              ? choicesRaw.map((s) => String(s).trim()).filter(Boolean)
              : String(choicesRaw).split(/[|/]/).map((s) => s.trim()).filter(Boolean);
            if (choices.length !== 4) { issues.push("보기 4개가 필요"); bump("bad"); }
            else if (choices.indexOf(answer) < 0) { issues.push("보기에 정답이 없음"); bump("bad"); }
            else if (new Set(choices).size !== 4) { issues.push("보기 중복"); bump("bad"); }
          }
          const hints = Array.isArray(row.hints) ? row.hints.slice() : (row.hint ? [row.hint] : []);
          item = Q.deriveItem({
            id, category, difficulty: Number(row.difficulty) || 2,
            question, answer, choices,
            hints,
            explanation: row.explanation || "",
            explanationFull: row.explanationfull || row.explanationFull || row.explanation || "",
            tags: Array.isArray(row.tags) ? row.tags : String(row.tags || "").split(",").map((s) => s.trim()).filter(Boolean),
            aliases: [answer], verified: true, source: "대량 업로드",
            status, active: status === "published"
          }, todayKey());
          const check = Q.validateBank({ schemaVersion: 3, updatedAt: todayKey(), version: "1.3.1", items: [item] });
          const errs = check.errors.filter((e) => !/카테고리 누락/.test(e));
          if (errs.length) { issues.push(...errs.slice(0, 2)); bump("bad"); }
        } catch (e) {
          issues.push("생성 오류: " + e.message); bump("bad");
        }
      }
    }
    return { row: i + 1, id, question, item, level, issues };
  });
}
function nextIdFor(cat, used) {
  let n = 0;
  state.questions.forEach((q) => {
    const m = new RegExp("^" + (PREFIX[cat] || "GEN") + "-(\\d{4})$").exec(q.id || "");
    if (m) n = Math.max(n, parseInt(m[1], 10));
  });
  let id;
  do { n += 1; id = `${PREFIX[cat] || "GEN"}-${String(n).padStart(4, "0")}`; } while (used.has(id));
  return id;
}

async function bulkRegister() {
  if (!guardWrite()) return;
  const ok = (state.bulk.results || []).filter((r) => r.level === "ok" && r.item);
  if (!ok.length) { toast("등록할 문항이 없어요", "bad"); return; }
  const status = state.bulk.status;
  const btn = $('[data-act="bulk:register"]');
  if (btn) { btn.classList.add("off"); btn.textContent = "등록 중…"; }
  let done = 0;
  try {
    for (const r of ok) {
      const item = { ...r.item, status, active: status === "published", updatedAt: serverTimestamp(), updatedBy: state.user.email };
      await setDoc(doc(db, "questions", r.id), item, { merge: true });
      done += 1;
      if (btn) btn.textContent = `등록 중 ${done} / ${ok.length}`;
    }
    await logAudit({
      action: "question.bulk",
      target: "questions/*",
      docPath: "questions",
      label: `대량 업로드 ${done}문항 (${STATUS_LABEL[status]})`,
      before: null,
      after: { count: done, ids: ok.map((r) => r.id).slice(0, 60), status }
    });
    await loadQuestions();
    state.bulk.results = [];
    toast(`${done}문항을 ${STATUS_LABEL[status]} 상태로 등록했어요`, "ok");
    render();
  } catch (e) {
    toast("중간에 실패했어요: " + (e.message || e), "bad");
    render();
  }
}

/* ============================================================
   4. 감사·롤백
   ============================================================ */
function renderAudit() {
  const rows = state.audit.map((a) => `<tr>
      <td class="muted" style="white-space:nowrap">${fmtTime(a.at)}</td>
      <td><span class="chip">${esc(a.action || "")}</span></td>
      <td><div class="q">${esc(a.label || "")}</div><div class="id">${esc(a.docPath || "")}</div></td>
      <td class="muted">${esc(a.by || "")}<div class="id">${esc(ROLE_LABEL[a.role] || a.role || "")}</div></td>
      <td><div class="btns">
        <button class="btn sm" data-act="audit:diff" data-id="${esc(a.id)}">변경 전/후</button>
        ${a.undoable !== false && a.before !== undefined ? `<button class="btn sm danger" data-act="audit:restore" data-id="${esc(a.id)}">이 시점으로 복원</button>` : ""}
      </div></td></tr>`).join("");

  return `
  <div class="card">
    <h2>감사 로그 <span class="chip">audit_logs</span></h2>
    <div class="desc">설정·문항·공지·푸시 변경 시 <b>변경 전/후 스냅샷</b>, 작업자, 시각이 자동 기록됩니다. <b>이 시점으로 복원</b>을 누르면 그 스냅샷으로 되돌립니다(복원 자체도 로그에 남습니다).</div>
    <div class="tblwrap" style="margin-top:12px"><table class="tbl">
      <thead><tr><th>시각</th><th>작업</th><th>대상</th><th>작업자</th><th></th></tr></thead>
      <tbody>${rows || '<tr><td colspan="5"><div class="emptybox"><div class="t">아직 기록이 없어요</div><div class="s">설정을 저장하면 자동으로 쌓입니다</div></div></td></tr>'}</tbody>
    </table></div>
  </div>

  <div class="card">
    <h2>전체 백업 <span class="chip">JSON</span></h2>
    <div class="desc">모든 컬렉션을 한 파일로 내려받습니다. <b>보안·백업</b> 메뉴에서 복구까지 할 수 있어요.</div>
    <div class="btns" style="margin-top:12px">
      <button class="btn primary" data-act="backup:download">전체 DB JSON 다운로드</button>
      <button class="btn" data-act="backup:preview">미리보기</button>
    </div>
    <div id="backupOut" style="margin-top:12px"></div>
  </div>`;
}

async function restoreAudit(id) {
  if (!guardWrite()) return;
  const entry = state.audit.find((a) => a.id === id);
  if (!entry) return;
  if (!confirm(`"${entry.label || entry.action}" 시점으로 되돌릴까요?\n대상: ${entry.docPath || entry.target}`)) return;
  const path = String(entry.docPath || "");
  const bits = path.split("/");
  if (bits.length !== 2) { toast("복원할 문서 경로가 없어요", "bad"); return; }
  const [col, docId] = bits;
  if (col === "config" && !can("editor")) { toast("권한이 없어요", "bad"); return; }
  try {
    if (entry.before == null) {
      await deleteDoc(doc(db, col, docId));
      toast("이때 없던 문서라 삭제했어요", "ok");
    } else {
      const data = unpackValue(entry.before);
      await setDoc(doc(db, col, docId), data);
      toast("복원했어요", "ok");
    }
    const after = entry.before == null ? null : unpackValue(entry.before);
    await logAudit({
      action: "rollback",
      target: entry.target || docId,
      docPath: path,
      label: `${entry.action || ""} 되돌리기 (${fmtTime(entry.at)})`,
      before: entry.after || null,
      after: after
    });
    if (col === "config") { const snap = await getDoc(doc(db, "config", "app")); state.config = snap.exists() ? deepMerge(defaultConfig(), snap.data()) : defaultConfig(); }
    if (col === "questions") await loadQuestions();
    render();
  } catch (e) {
    toast("복원하지 못했어요: " + (e.message || e), "bad");
  }
}

function showDiff(id) {
  const a = state.audit.find((x) => x.id === id);
  if (!a) return;
  const pretty = (v) => v == null ? "—" : JSON.stringify(v, null, 1).slice(0, 1400);
  $("#view").insertAdjacentHTML("afterbegin", `<div class="card" id="diffBox">
    <h2>변경 전/후 <span class="chip">${esc(a.action || "")}</span></h2>
    <div class="desc">${esc(a.label || "")} · ${fmtTime(a.at)} · ${esc(a.by || "")}</div>
    <div class="formrow one" style="margin-top:10px">
      <label class="fld"><span>변경 전(before)</span><textarea class="mono" rows="7" readonly>${esc(pretty(a.before))}</textarea></label>
      <label class="fld"><span>변경 후(after)</span><textarea class="mono" rows="7" readonly>${esc(pretty(a.after))}</textarea></label>
    </div>
    <div class="btns" style="margin-top:10px"><button class="btn sm" data-act="audit:close">닫기</button></div>
  </div>`);
  $("#diffBox").scrollIntoView({ behavior: "smooth", block: "start" });
}

/* ============================================================
   5. 데일리 편성
   ============================================================ */
function renderDaily() {
  const d = state.daily;
  const saved = state.schedule[d.date] || [];
  const list = Object.keys(state.schedule || {}).sort().filter((k) => k >= todayKey()).slice(0, 8);
  const s = d.pick.trim().toLowerCase();
  const pool = state.questions
    .filter((q) => q.status === "published")
    .filter((q) => !s || (q.question || "").toLowerCase().includes(s) || (q.answer || "").toLowerCase().includes(s) || q.id.toLowerCase().includes(s))
    .slice(0, 40);

  const slots = Array.from({ length: 10 }, (_, i) => {
    const id = d.selected[i];
    const q = id ? questionIndex().get(id) : null;
    if (!q) return `<div class="slot empty"><span class="n">${i + 1}</span><span class="t">비어 있음 — 날짜를 지정하지 않으면 무한 엔진이 자동 출제</span></div>`;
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
      <div class="desc">특정 날짜에 낼 문제를 직접 정합니다. 정하지 않은 날은 무한 출제 엔진(신규 → 유형 변형)이 채웁니다.</div>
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
  if (!guardWrite()) return;
  const d = state.daily;
  if (!d.selected.length) { toast("문제를 하나 이상 골라 주세요", "bad"); return; }
  try {
    const before = clone(state.schedule || {});
    const dates = { ...(state.schedule || {}) };
    dates[d.date] = d.selected.slice(0, 10);
    await setDoc(doc(db, "config", "daily_schedule"), { dates, updatedAt: serverTimestamp(), updatedBy: state.user.email }, { merge: true });
    state.schedule = dates;
    await logAudit({
      action: "daily.update", target: "config/daily_schedule", docPath: "config/daily_schedule",
      label: `${d.date} 데일리 편성 ${d.selected.length}문제`, before, after: dates
    });
    toast(`${d.date} 편성을 저장했어요`, "ok");
    render();
  } catch (e) {
    toast("저장하지 못했어요: " + (e.message || e), "bad");
  }
}

/* ============================================================
   6. 배포·점검 (장애 대응 · 배포 통제)
   ============================================================ */
function opsFormFromConfig() {
  const c = state.config;
  state.ops = {
    maintenanceOn: !!c.maintenance.enabled,
    message: c.maintenance.message || "지금은 서버 점검 중이에요.\n조금 뒤에 다시 열어 주세요.",
    until: c.maintenance.until || ""
  };
}

function renderOps() {
  const c = state.config;
  const mt = c.maintenance || { enabled: false, message: "", until: "" };
  const v = c.version || { latest: "", min: "", storeUrl: "" };
  const fl = c.flags || {};
  const ab = fl.abTest || { on: true, everyA: 2, everyB: 4 };
  const mtOn = !!mt.enabled;

  return `
  <div class="grid c4">
    <div class="stat ${mtOn ? "red" : "green"}"><div class="k">점검 모드</div><div class="v">${mtOn ? "ON" : "OFF"}</div><div class="s">${mtOn ? "앱 진입 차단 중" : "정상 운영"}</div></div>
    <div class="stat blue"><div class="k">최소 지원 버전</div><div class="v">${esc(v.min || "—")}</div><div class="s">이 아래는 강제 업데이트</div></div>
    <div class="stat amber"><div class="k">최신 버전</div><div class="v">${esc(v.latest || "—")}</div><div class="s">이 아래는 권장 업데이트</div></div>
    <div class="stat"><div class="k">전면 광고 A/B</div><div class="v">${ab.everyA} / ${ab.everyB}</div><div class="s">${ab.on ? "테스트 진행 중" : "A/B 꺼짐"}</div></div>
  </div>

  <div class="card">
    <h2>긴급 점검 모드 <span class="chip ${mtOn ? "red" : "green"}">${mtOn ? "켜짐" : "꺼짐"}</span></h2>
    <div class="desc">켜면 앱을 열어도 점검 화면만 보이고 게임으로 들어갈 수 없습니다(앱 재시작 또는 다음 실행 때 적용). 종료 시각이 지나면 자동으로 풀립니다.</div>
    <div style="margin-top:14px">
      <label class="switch"><input type="checkbox" id="mtOn" ${mtOn ? "checked" : ""}><span class="tg"><i></i></span><span class="lb">긴급 점검 모드 사용</span></label>
    </div>
    <label class="fld"><span>점검 안내 문구</span><textarea id="mtMessage" rows="3" placeholder="지금은 서버 점검 중이에요.">${esc(mt.message || "")}</textarea></label>
    <div class="formrow">
      <label class="fld"><span>종료 예정 시각(선택)</span><input type="datetime-local" id="mtUntil" value="${esc(toLocalInput(mt.until))}">
        <div class="hint">비우면 직접 끌 때까지 유지됩니다. 지난 시각이면 자동 해제.</div></label>
      <div class="fld"><span>지금 상태</span>
        <div style="height:44px;display:flex;align-items:center;gap:8px">
          <span class="chip ${mtOn ? "red" : "green"}">${mtOn ? "앱 차단" : "정상"}</span>
          <button class="btn sm" data-act="ops:save">점검 설정 저장</button>
        </div>
      </div>
    </div>
  </div>

  <div class="card">
    <h2>버전 통제 <span class="chip">config/app.version</span></h2>
    <div class="desc">앱 버전과 비교해 두 가지 팝업을 띄웁니다. 아래 표처럼 동작해요.</div>
    <div class="tblwrap" style="margin-top:10px">
      <table class="tbl">
        <thead><tr><th>종류</th><th>언제 뜨나</th><th>닫을 수 있나</th><th>앱 동작</th></tr></thead>
        <tbody>
          <tr><td><span class="chip red">강제 업데이트</span></td><td>설치된 버전 &lt; <b>최소 지원 버전</b></td><td>닫기 불가</td><td>업데이트 전까지 게임 이용 불가</td></tr>
          <tr><td><span class="chip amber">선택(권장) 업데이트</span></td><td>최소 버전 이상이지만 &lt; <b>최신 버전</b></td><td><b>나중에</b>로 닫을 수 있음</td><td>닫으면 그대로 플레이</td></tr>
        </tbody>
      </table>
    </div>
    <div class="formrow" style="margin-top:12px">
      <label class="fld"><span>최소 지원 버전 (강제)</span><input type="text" id="verMin" value="${esc(v.min || "")}" placeholder="1.0.0"></label>
      <label class="fld"><span>최신 버전 (권장)</span><input type="text" id="verLatest" value="${esc(v.latest || "")}" placeholder="1.0.0"></label>
    </div>
    <div class="formrow">
      <label class="fld"><span>업데이트 팝업 제목</span><input type="text" id="verTitle" value="${esc(v.title || "")}" placeholder="새 버전이 나왔어요" maxlength="60"></label>
      <label class="fld"><span>스토어·배포 주소</span><input type="text" id="verStore" value="${esc(v.storeUrl || "")}" placeholder="https://play.google.com/store/apps/details?id=com.jclab.choseongquiz"></label>
    </div>
    <label class="fld"><span>업데이트 팝업 내용</span><textarea id="verMessage" rows="3" placeholder="비우면 기본 문구가 나옵니다">${esc(v.message || "")}</textarea></label>
    <div class="hint">제목·내용을 비워 두면 앱 기본 문구(강제/권장)가 나옵니다. 입력하면 그 문구가 그대로 표시됩니다.</div>
    <div class="btns" style="margin-top:12px"><button class="btn primary" data-act="ops:version">버전 정책 저장</button></div>
  </div>

  <div class="card">
    <h2>피처 플래그 · A/B 테스트 <span class="chip">config/app.flags</span></h2>
    <div class="desc">앱을 다시 빌드하지 않고 기능을 켜고 끕니다. 전면 광고 빈도는 설치별 A/B 버킷으로 나뉘어 노출됩니다.</div>
    <div class="wrap" style="margin-top:14px;gap:22px">
      <label class="switch"><input type="checkbox" id="flDirect" ${fl.directInput ? "checked" : ""}><span class="tg"><i></i></span><span class="lb">직접 입력(키보드)</span></label>
      <label class="switch"><input type="checkbox" id="flBig" ${fl.bigText ? "checked" : ""}><span class="tg"><i></i></span><span class="lb">큰 글씨</span></label>
      <label class="switch"><input type="checkbox" id="flVariant" ${fl.infiniteVariation ? "checked" : ""}><span class="tg"><i></i></span><span class="lb">무한 유형 변형</span></label>
    </div>
    <div class="sep"></div>
    <div class="rowline">
      <div class="grow"><div style="font-size:13px;font-weight:800">전면 광고 빈도 A/B</div>
        <div class="hint">A 그룹은 N판마다, B 그룹은 M판마다 전면 광고를 띄웁니다. 설치 시 무작위로 한 번 배정됩니다.</div></div>
      <label class="switch"><input type="checkbox" id="abOn" ${ab.on ? "checked" : ""}><span class="tg"><i></i></span><span class="lb">A/B 사용</span></label>
    </div>
    <div class="formrow" style="margin-top:8px">
      <label class="fld"><span>A 그룹 (판마다)</span><input type="number" id="abA" min="0" max="20" value="${num(ab.everyA, 2)}"></label>
      <label class="fld"><span>B 그룹 (판마다)</span><input type="number" id="abB" min="0" max="20" value="${num(ab.everyB, 4)}"></label>
    </div>
    <div class="btns" style="margin-top:12px"><button class="btn primary" data-act="ops:flags">플래그·A/B 저장</button></div>
  </div>

  <div class="card">
    <h2>광고 단위 ID 원격 교체 <span class="chip">config/app.ads</span></h2>
    <div class="desc">여기에 넣은 ID로 앱이 AdMob을 초기화합니다(MainActivity 가 Firestore 값을 읽어 교체). 비우면 앱에 들어 있는 strings.xml 기본값을 씁니다.</div>
    <label class="fld"><span>배너 광고 단위</span><input type="text" id="adBanner" value="${esc(c.ads.bannerUnitId || "")}" placeholder="ca-app-pub-XXXXXXXX/1111111111"></label>
    <label class="fld"><span>전면 광고 단위</span><input type="text" id="adInter" value="${esc(c.ads.interstitialUnitId || "")}" placeholder="ca-app-pub-XXXXXXXX/2222222222"></label>
    <label class="fld"><span>보상형 광고 단위</span><input type="text" id="adReward" value="${esc(c.ads.rewardedUnitId || "")}" placeholder="ca-app-pub-XXXXXXXX/3333333333"></label>
    <div class="btns" style="margin-top:12px"><button class="btn primary" data-act="ops:ads">광고 단위 저장</button></div>
  </div>`;
}

function toLocalInput(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fromLocalInput(v) {
  if (!v) return "";
  const d = new Date(v);
  return isNaN(d.getTime()) ? "" : d.toISOString();
}
function bindOpsForm() { /* 값은 저장 시점에 읽는다 */ }

async function saveOps(part) {
  if (!guardWrite()) return;
  const view = $("#view");
  const before = clone(state.config);
  let patch = {};
  if (part === "maintenance") {
    patch = {
      maintenance: {
        enabled: !!view.querySelector("#mtOn").checked,
        message: String(view.querySelector("#mtMessage").value || "").trim(),
        until: fromLocalInput(view.querySelector("#mtUntil").value)
      }
    };
  } else if (part === "version") {
    patch = {
      version: {
        min: String(view.querySelector("#verMin").value || "").trim(),
        latest: String(view.querySelector("#verLatest").value || "").trim(),
        title: String(view.querySelector("#verTitle").value || "").trim().slice(0, 60),
        message: String(view.querySelector("#verMessage").value || "").trim().slice(0, 300),
        storeUrl: String(view.querySelector("#verStore").value || "").trim()
      }
    };
  } else if (part === "flags") {
    patch = {
      flags: {
        directInput: !!view.querySelector("#flDirect").checked,
        bigText: !!view.querySelector("#flBig").checked,
        infiniteVariation: !!view.querySelector("#flVariant").checked,
        abTest: {
          on: !!view.querySelector("#abOn").checked,
          everyA: Math.max(0, num(view.querySelector("#abA").value, 2)),
          everyB: Math.max(0, num(view.querySelector("#abB").value, 4))
        }
      }
    };
  } else if (part === "ads") {
    const clean = (sel) => {
      const v = String(view.querySelector(sel).value || "").trim();
      return v && !/^ca-app-pub-/.test(v) ? "" : v;
    };
    patch = {
      ads: {
        bannerUnitId: clean("#adBanner"),
        interstitialUnitId: clean("#adInter"),
        rewardedUnitId: clean("#adReward")
      }
    };
  }
  try {
    await setDoc(doc(db, "config", "app"), { ...patch, updatedAt: serverTimestamp(), updatedBy: state.user.email }, { merge: true });
    state.config = deepMerge(state.config, patch);
    var label = "설정 저장";
    if (part === "maintenance") label = `점검 모드 ${patch.maintenance.enabled ? "ON" : "OFF"}`;
    else if (part === "version") label = `버전 정책 min ${patch.version.min || "—"} / latest ${patch.version.latest || "—"}`;
    else if (part === "flags") label = `피처 플래그 · A/B (${patch.flags.abTest.everyA}/${patch.flags.abTest.everyB})`;
    else if (part === "ads") label = "광고 단위 ID 교체";
    await logAudit({ action: "config." + part, target: "config/app", docPath: "config/app", label, before, after: state.config });
    toast("저장했어요 · 앱은 다음 실행 때 반영됩니다", "ok");
    render();
  } catch (e) {
    toast("저장하지 못했어요: " + (e.message || e), "bad");
  }
}

/* ============================================================
   7. 이탈·수익화 지표 (v1.5.4 — 일별 / 월별 / 연도별 + 기간 선택)
   ------------------------------------------------------------
   · 화면 상단에서 ① 단위(일별·월별·연도별) ② 기간(7·14·30일·전체)
     + 직접 시작일~종료일을 고르면, 아래 모든 카드·표가 같은 기준으로 다시 계산된다.
   · 매출(원·건수) · 광고 예상 수익 · 이탈 퍼널 · 과금 전환율/ARPU/ARPPU ·
     스테이지별 클리어율 · DAU/D+1·D+7 · 캐릭터 성장/아이템 소비 · 앱 삭제 추이
   ============================================================ */
const UNIT_LABEL = { day: "일별", month: "월별", year: "연도별" };
const PERIOD_PRESETS = [7, 14, 30, "all"];

function dayKeyOf(r) {
  const k = String((r && (r.date || r.id)) || "");
  return /^\d{4}-\d{2}-\d{2}/.test(k) ? k.slice(0, 10) : "";
}
function allStatsSorted() {
  return [...state.statsDays].filter((r) => dayKeyOf(r))
    .sort((a, b) => dayKeyOf(a).localeCompare(dayKeyOf(b)));
}
function dayNum(key) {
  const [y, m, d] = String(key).split("-").map(Number);
  return Date.UTC(y || 1970, (m || 1) - 1, d || 1);
}
function shiftDay(key, delta) {
  return todayKey(new Date(dayNum(key) + delta * 86400000));
}
function daysBetween(a, b) { return Math.max(0, Math.round((dayNum(b) - dayNum(a)) / 86400000)); }
function monthOf(key) { return String(key).slice(0, 7); }
function yearOf(key) { return String(key).slice(0, 4); }

/** 지금 보고 있는 기간 — preset(7·14·30·all) 또는 직접 from~to */
function analyticsPeriod(a) {
  const cfg = a || state.analytics || {};
  const all = allStatsSorted();
  const last = all.length ? dayKeyOf(all[all.length - 1]) : todayKey();
  let to = cfg.to || last;
  let from = cfg.from || "";
  if (!from) {
    if (cfg.preset === "all") from = all.length ? dayKeyOf(all[0]) : to;
    else from = shiftDay(to, -(Math.max(1, Number(cfg.preset) || 14) - 1));
  }
  if (from > to) { const t = from; from = to; to = t; }
  return {
    from, to, days: daysBetween(from, to) + 1,
    label: from === to ? from : from + " ~ " + to,
    unit: cfg.unit === "month" || cfg.unit === "year" ? cfg.unit : "day",
    preset: cfg.preset === undefined ? 14 : cfg.preset
  };
}
/** 기간 안의 stats_daily 행만 */
function statsIn(period) {
  return allStatsSorted().filter((r) => {
    const k = dayKeyOf(r);
    return k >= period.from && k <= period.to;
  });
}
/** 단위별로 묶기 — 일별/월별/연도별 */
function bucketOf(day, unit) {
  return unit === "month" ? monthOf(day) : unit === "year" ? yearOf(day) : day;
}
function bucketLabel(key, unit) {
  if (unit === "month") return key.slice(0, 4) + "년 " + Number(key.slice(5, 7)) + "월";
  if (unit === "year") return key + "년";
  return key.slice(5, 7) + "." + key.slice(8, 10);
}
function groupStats(rows, unit) {
  const map = new Map();
  rows.forEach((r) => {
    const k = bucketOf(dayKeyOf(r), unit);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(r);
  });
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]))
    .map(([key, list]) => ({
      key, rows: list, label: bucketLabel(key, unit),
      sums: list.reduce((acc, r) => {
        Object.keys(r).forEach((f) => { if (typeof r[f] === "number") acc[f] = (acc[f] || 0) + r[f]; });
        return acc;
      }, {})
    }));
}
function sumOf(rows, field) { return rows.reduce((n, r) => n + num(r[field]), 0); }

/** 하위 호환 — 숫자면 최근 N일, 'all' 이면 전체 */
function statsRange(days = 14) {
  const all = allStatsSorted();
  return days === "all" ? all : all.slice(-Math.max(1, Number(days) || 14));
}
function funnelOf(rows) {
  const home = sumOf(rows, "home_view");
  const start = sumOf(rows, "quiz_start");
  const q1 = sumOf(rows, "q1_done");
  const q10 = sumOf(rows, "q10_done");
  const sets = sumOf(rows, "set_complete");
  return [
    { key: "home", label: "홈 도달", value: home },
    { key: "start", label: "1번 문제 시작", value: start },
    { key: "q1", label: "1번 완료", value: q1 },
    { key: "q10", label: "10번 완료", value: q10 },
    { key: "set", label: "세트 완료", value: sets }
  ];
}
function rankQuestions() {
  return state.statsQuestions
    .map((s) => {
      const correct = num(s.correct), wrong = num(s.wrong), giveup = num(s.giveup), shown = Math.max(num(s.shown), correct + wrong + giveup);
      return {
        id: s.id || s.questionId || "",
        correct, wrong, giveup, shown,
        wrongRate: pct(wrong + giveup, shown || 1),
        giveupRate: pct(giveup, shown || 1)
      };
    })
    .filter((r) => r.shown > 0)
    .sort((a, b) => (b.wrongRate - a.wrongRate) || (b.shown - a.shown));
}

/* ---------- v1.5.1 매출·광고 수익 집계 ---------- */
const ECPM_DEFAULT = { banner: 800, interstitial: 6000, rewarded: 12000 };
function ecpm() {
  const r = (state.config && state.config.revenue && state.config.revenue.ecpm) || {};
  return {
    banner: num(r.banner, ECPM_DEFAULT.banner),
    interstitial: num(r.interstitial, ECPM_DEFAULT.interstitial),
    rewarded: num(r.rewarded, ECPM_DEFAULT.rewarded)
  };
}
function revenueOf(rows) {
  const iapKrw = sumOf(rows, "iap_krw"), iapCount = sumOf(rows, "iap_count");
  const byProduct = SHOP_BASE.map((p) => ({ id: p.id, name: p.name, n: sumOf(rows, "iap_" + p.id) })).filter((x) => x.n > 0);
  const c = ecpm();
  const ads = {
    banner: sumOf(rows, "ad_banner"), interstitial: sumOf(rows, "ad_interstitial"), rewarded: sumOf(rows, "ad_rewarded")
  };
  const adKrw = Math.round(ads.banner / 1000 * c.banner + ads.interstitial / 1000 * c.interstitial + ads.rewarded / 1000 * c.rewarded);
  return { iapKrw, iapCount, byProduct, ads, adKrw, ecpm: c, total: iapKrw + adKrw };
}

/* ---------- v1.5.4 과금 전환율 · ARPU / ARPPU ---------- */
function tsDay(v) {
  if (!v) return "";
  if (typeof v === "number") return todayKey(new Date(v));
  if (typeof v === "string") return /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : "";
  if (v instanceof Date) return todayKey(v);
  if (typeof v === "object") {
    if (typeof v.seconds === "number") return todayKey(new Date(v.seconds * 1000));
    if (typeof v.toDate === "function") return todayKey(v.toDate());
  }
  return "";
}
function purchasesIn(period) {
  return (state.purchases || []).filter((p) => {
    const d = tsDay(p.at) || tsDay(p.createdAt);
    return d && d >= period.from && d <= period.to;
  });
}
function conversionOf(rows, period) {
  const users = state.users || [];
  const buys = purchasesIn(period);
  const payers = new Set(buys.map((b) => String(b.uid || "")).filter(Boolean));
  const iapKrw = sumOf(rows, "iap_krw"), iapCount = sumOf(rows, "iap_count");
  const userCount = users.length;
  /* purchases 문서를 못 읽는 권한이면 결제 건수를 결제자 수의 대용으로 쓴다(표에 명시) */
  const payerCount = payers.size || iapCount;
  const exact = payers.size > 0;
  return {
    users: userCount, payers: payerCount, exact, purchases: buys.length,
    iapKrw, iapCount,
    convRate: pct(payerCount, Math.max(1, userCount)),
    arpu: Math.round(iapKrw / Math.max(1, userCount)),
    arppu: Math.round(iapKrw / Math.max(1, payerCount))
  };
}

/* ---------- v1.5.4 재방문율(D+1/D+7) · DAU ---------- */
function userSeen(u) {
  const first = tsDay(u.firstSeen) || tsDay(u.createdAt) || tsDay(u.updatedAt) || tsDay(u.at);
  const last = tsDay(u.lastSeen) || tsDay(u.updatedAt) || tsDay(u.at) || first;
  return { first, last, activeDays: num(u.activeDays, 0) };
}
function retentionOf(period, rows) {
  const users = state.users || [];
  const known = users.map(userSeen).filter((u) => u.first && u.last);
  const cohort = (n) => known.filter((u) => u.first <= shiftDay(period.to, -n));
  const kept = (n) => cohort(n).filter((u) => daysBetween(u.first, u.last) >= n);
  const d1c = cohort(1), d7c = cohort(7);
  const days = Math.max(1, period.days);
  const opens = sumOf(rows, "app_open");
  return {
    users: users.length, known: known.length,
    dau: Math.round(opens / days),
    d1: pct(kept(1).length, d1c.length || 1), d1n: kept(1).length, d1base: d1c.length,
    d7: pct(kept(7).length, d7c.length || 1), d7n: kept(7).length, d7base: d7c.length,
    noSeen: users.length - known.length
  };
}

/* ---------- v1.7.6 실시간 동시 접속 · 누적 설치(첫 실행) · 미접속 14개 구간 ---------- */
function tsMs(v) {
  if (!v) return 0;
  if (typeof v === "number") return v;
  if (typeof v === "string") { const t = Date.parse(v); return isNaN(t) ? 0 : t; }
  if (v instanceof Date) return v.getTime();
  if (typeof v === "object") {
    if (typeof v.toMillis === "function") return v.toMillis();
    if (typeof v.toDate === "function") return v.toDate().getTime();
    if (typeof v.seconds === "number") return v.seconds * 1000 + Math.floor(num(v.nanoseconds, 0) / 1e6);
  }
  return 0;
}
/** 현재 동시 접속 — presence 문서 중 최근 3분 이내 lastSeen 만 센다(now 는 검사용) */
function presenceOnline(now) {
  const t = now === undefined ? Date.now() : now;
  return (state.presence || []).filter((p) => {
    const ms = tsMs(p && p.lastSeen);
    return ms > 0 && ms <= t + 60000 && (t - ms) <= PRESENCE_WINDOW_MS;
  }).length;
}
/** 누적 설치(첫 실행) — stats_daily.first_install 전체 합산(기간과 무관) */
function installTotal() {
  return sumOf(state.statsDays || [], "first_install");
}
/** 실시간 presence 감시 — 관리자 읽기 규칙(isReader)으로 전체 presence 를 듣는다 */
function startPresenceWatch() {
  if (state.presenceUnsub) return;
  try {
    state.presenceUnsub = onSnapshot(collection(db, "presence"), (snap) => {
      const now = Date.now();
      state.presence = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      /* 페이지를 닫을 때 지우지 못한 오래된 문서(하루 이상)는 관리자 화면을 열 때 정리 */
      snap.docs.forEach((d) => {
        const ms = tsMs((d.data() || {}).lastSeen);
        if (ms > 0 && now - ms > 24 * 3600 * 1000) deleteDoc(d.ref).catch(() => {});
      });
      refreshLiveCards();
    }, (e) => console.warn("presence 감시 실패", e && e.message));
    if (!state.presenceTimer) state.presenceTimer = setInterval(refreshLiveCards, 30000);
  } catch (e) { console.warn("presence 감시 시작 실패", e && e.message); }
}
function stopPresenceWatch() {
  if (state.presenceUnsub) { try { state.presenceUnsub(); } catch (e) {} state.presenceUnsub = null; }
  if (state.presenceTimer) { clearInterval(state.presenceTimer); state.presenceTimer = null; }
  state.presence = [];
}
/** 화면을 통째로 다시 그리지 않고 동시 접속 숫자만 갱신 */
function refreshLiveCards() {
  const n = presenceOnline();
  $$("[data-live=\"online\"]").forEach((el) => { el.textContent = n.toLocaleString(); });
}

/* ---------- v1.7.6 미접속 14개 구간 (#8257) ----------
   users.lastSeen 기준 경과일을 10일 이상부터 1년 이상까지 14개 구간으로 센다. */
const DORMANT_BUCKETS = [
  { key: "d10", label: "10일 이상", sub: "10~19일", min: 10, max: 19 },
  { key: "d20", label: "20일 이상", sub: "20~29일", min: 20, max: 29 },
  { key: "m1", label: "1개월 이상", sub: "30~59일", min: 30, max: 59 },
  { key: "m2", label: "2개월 이상", sub: "60~89일", min: 60, max: 89 },
  { key: "m3", label: "3개월 이상", sub: "90~119일", min: 90, max: 119 },
  { key: "m4", label: "4개월 이상", sub: "120~149일", min: 120, max: 149 },
  { key: "m5", label: "5개월 이상", sub: "150~179일", min: 150, max: 179 },
  { key: "m6", label: "6개월 이상", sub: "180~209일", min: 180, max: 209 },
  { key: "m7", label: "7개월 이상", sub: "210~239일", min: 210, max: 239 },
  { key: "m8", label: "8개월 이상", sub: "240~269일", min: 240, max: 269 },
  { key: "m9", label: "9개월 이상", sub: "270~299일", min: 270, max: 299 },
  { key: "m10", label: "10개월 이상", sub: "300~329일", min: 300, max: 329 },
  { key: "m11", label: "11개월 이상", sub: "330~364일", min: 330, max: 364 },
  { key: "y1", label: "1년 이상", sub: "365일 이상", min: 365, max: 99999 }
];
function dormantOf(users, today) {
  const base = today || todayKey();
  const buckets = DORMANT_BUCKETS.map((b) => ({ ...b, count: 0 }));
  let known = 0, noSeen = 0, total = 0;
  (users || []).forEach((u) => {
    const seen = userSeen(u || {});
    const day = tsDay((u || {}).lastSeen) || seen.last || "";
    if (!day) { noSeen += 1; return; }
    known += 1;
    const days = daysBetween(day, base);
    const b = buckets.find((x) => days >= x.min && days <= x.max);
    if (b) { b.count += 1; total += 1; }
  });
  return { date: base, buckets, known, noSeen, total, users: (users || []).length };
}

/* ---------- v1.5.4 스테이지별 클리어율 ---------- */
function stageStats() {
  const list = (state.statsStages || []).map((s) => {
    const level = num(s.level, num(String(s.id || "").replace(/\D/g, ""), 0));
    const start = num(s.start, num(s.stage_start, 0));
    const clear = num(s.complete, num(s.stage_complete, 0));
    const timeout = num(s.timeout, num(s.stage_timeout, 0));
    return { level, start, clear, timeout, clearRate: pct(clear, Math.max(1, start)), timeoutRate: pct(timeout, Math.max(1, start)) };
  }).filter((s) => s.level > 0 && s.start > 0).sort((a, b) => a.level - b.level);
  return list;
}
function stageTotals(rows) {
  const start = sumOf(rows, "stage_start"), clear = sumOf(rows, "stage_complete"), timeout = sumOf(rows, "stage_timeout");
  return { start, clear, timeout, clearRate: pct(clear, Math.max(1, start)), timeoutRate: pct(timeout, Math.max(1, start)) };
}

/* ---------- v1.5.4 캐릭터 성장 · 아이템 소비 ---------- */
function growthStats(rows) {
  const lvl = {
    coin: sumOf(rows, "char_level_coin"), cash: sumOf(rows, "char_level_cash"), ad: sumOf(rows, "char_level_ad")
  };
  const tr = { dup: sumOf(rows, "char_transcend_dup"), ticket: sumOf(rows, "char_transcend_ticket") };
  const chest = {
    normal: sumOf(rows, "chest_normal"), rare: sumOf(rows, "chest_rare"), epic: sumOf(rows, "chest_epic"),
    legend: sumOf(rows, "chest_legend"), myth: sumOf(rows, "chest_myth")
  };
  const chestAll = Object.keys(chest).reduce((n, k) => n + chest[k], 0);
  return {
    lvl, lvlAll: lvl.coin + lvl.cash + lvl.ad, tr, trAll: tr.dup + tr.ticket, chest,
    chestAll, drift: sumOf(rows, "char_drop"), adHint: sumOf(rows, "hint_ad"), freeHint: sumOf(rows, "hint_free")
  };
}

/* ---------- v1.5.4 앱 삭제(app_remove) ---------- */
function appRemoveOf(rows, period) {
  const total = sumOf(rows, "app_remove");
  const opens = sumOf(rows, "app_open");
  return { total, opens, rate: pct(total, Math.max(1, opens)), perDay: Math.round(total / Math.max(1, period.days)) };
}

function renderAnalytics() {
  /* 유저 문서는 전환율·리텐션 카드에 필요하다 — 로그인했을 때 한 번만 당겨 온다 */
  if (state.user && !state.usersLoaded && !state.usersLoading && !state.usersTried) {
    state.usersTried = true;
    state.usersLoading = true;
    loadUsers().then(() => { state.usersLoading = false; }).catch(() => { state.usersLoading = false; });
  }
  const period = analyticsPeriod();
  const rows = statsIn(period);
  const unit = period.unit;
  const buckets = groupStats(rows, unit);
  const f = funnelOf(rows);
  const base = Math.max(1, f[0].value);
  const bars = f.map((x, i) => {
    const rel = pct(x.value, base);
    const prev = i ? f[i - 1].value : null;
    const step = prev ? pct(x.value, prev) : 100;
    return `<div style="margin-top:10px">
      <div class="rowline"><div class="grow" style="font-size:12.5px;font-weight:800">${esc(x.label)}</div>
        <span class="chip">${x.value.toLocaleString()}</span>
        <span class="chip ${step >= 70 ? "green" : step >= 40 ? "amber" : "red"}">${prev ? "직전 단계 " + step + "%" : "기준"}</span>
      </div>
      <div style="height:12px;border-radius:6px;background:#EEF1F6;margin-top:6px;overflow:hidden">
        <i style="display:block;height:100%;border-radius:6px;background:var(--blue);width:${rel}%"></i>
      </div>
    </div>`;
  }).join("");

  const sums = rows.reduce((acc, r) => {
    Object.keys(r).forEach((k) => { if (typeof r[k] === "number") acc[k] = (acc[k] || 0) + r[k]; });
    return acc;
  }, {});
  const hintFree = num(sums.hint_free), hintAd = num(sums.hint_ad);
  const hintTotal = hintFree + hintAd;
  const rev = revenueOf(rows);
  const conv = conversionOf(rows, period);
  const ret = retentionOf(period, rows);
  const growth = growthStats(rows);
  const appRemove = appRemoveOf(rows, period);
  const stages = stageStats();
  const stageSum = stageTotals(rows);
  /* v1.7.6 — 현재 동시 접속 · 누적 설치(첫 실행) · 미접속 14개 구간 */
  const onlineNow = presenceOnline();
  const installs = installTotal();
  const dormant = dormantOf(state.users || []);

  /* ── 기간·단위 선택기 ── */
  const unitBtns = Object.keys(UNIT_LABEL).map((u) =>
    `<button class="btn sm ${unit === u ? "primary" : "ghost"}" data-act="an:unit" data-v="${u}">${UNIT_LABEL[u]}</button>`).join(" ");
  const presetBtns = PERIOD_PRESETS.map((p) => {
    const on = String(period.preset) === String(p);
    const label = p === "all" ? "전체" : p + "일";
    return `<button class="btn sm ${on ? "primary" : "ghost"}" data-act="an:preset" data-v="${p}">${label}</button>`;
  }).join(" ");
  const picker = `<div class="formrow" style="margin-top:12px">
      <label class="fld"><span>시작일</span><input type="date" id="anFrom" value="${esc(period.from)}"></label>
      <label class="fld"><span>종료일</span><input type="date" id="anTo" value="${esc(period.to)}"></label>
      <div class="btns" style="align-items:flex-end"><button class="btn primary" data-act="an:apply">기간 적용</button></div>
    </div>`;

  /* ── 원장(단위별) 표 ── */
  const ledgerRows = buckets.slice().reverse().map((b) => {
    const rv = revenueOf(b.rows);
    return `<tr>
      <td class="id">${esc(b.label)}</td>
      <td>${num(b.sums.app_open).toLocaleString()}</td>
      <td>${num(b.sums.quiz_start).toLocaleString()}</td>
      <td>${num(b.sums.set_complete).toLocaleString()}</td>
      <td>${num(b.sums.iap_count)}건 · ₩${rv.iapKrw.toLocaleString()}</td>
      <td>${rv.ads.banner} / ${rv.ads.interstitial} / ${rv.ads.rewarded}</td>
      <td>${num(b.sums.app_remove)}</td>
    </tr>`;
  }).join("");

  const prodRows = rev.byProduct.map((x) => `<tr><td>${esc(x.name)}</td><td class="id">${esc(x.id)}</td><td>${x.n}건</td></tr>`).join("");

  const stageRows = stages.length ? stages.map((s) => `<tr>
      <td class="id">${s.level}단계</td>
      <td>${s.start.toLocaleString()}</td>
      <td>${s.clear.toLocaleString()}</td>
      <td><span class="chip ${s.clearRate >= 70 ? "green" : s.clearRate >= 40 ? "amber" : "red"}">${s.clearRate}%</span></td>
      <td><span class="chip ${s.timeoutRate >= 30 ? "red" : s.timeoutRate >= 15 ? "amber" : ""}">${s.timeoutRate}%</span></td>
    </tr>`).join("") : "";

  const chestBar = [["노멀", growth.chest.normal], ["희귀", growth.chest.rare], ["에픽", growth.chest.epic],
    ["전설", growth.chest.legend], ["초월", growth.chest.myth]].map(([k, v]) =>
    `<span class="chip">${k} ${v}</span>`).join(" ");

  return `
  <div class="card">
    <h2>기간 · 단위 <span class="chip">${esc(period.label)} · ${period.days}일</span></h2>
    <div class="desc">일별·월별·연도별로 보고 싶은 단위를 고르고, 프리셋(7·14·30일·전체)이나 직접 시작일~종료일을 정하면 아래 모든 카드와 표가 <b>같은 기준</b>으로 다시 계산됩니다.</div>
    <div class="btns" style="margin-top:12px;gap:6px">${unitBtns}</div>
    <div class="btns" style="margin-top:8px;gap:6px">${presetBtns}</div>
    ${picker}
  </div>

  <div class="grid c2" style="margin-top:12px">
    <div class="stat blue"><div class="k">현재 동시 접속</div><div class="v"><span data-live="online">${onlineNow}</span>명</div><div class="s">최근 3분 이내 접속 · presence(2분 하트비트)</div></div>
    <div class="stat green"><div class="k">누적 설치(첫 실행)</div><div class="v">${installs.toLocaleString()}명</div><div class="s">stats_daily.first_install 합산(전체 기간) · <a href="${PLAY_CONSOLE}" target="_blank" rel="noopener">Play Console 바로가기 ↗</a></div></div>
  </div>

  <div class="card">
    <h2>미접속 사용자 14개 구간 <span class="chip">users.lastSeen · 기준일 ${esc(dormant.date)}</span></h2>
    <div class="desc">마지막 접속일(lastSeen)이 오늘(${esc(dormant.date)})보다 <b>10일 이상</b> 지난 로그인 사용자를 14개 구간으로 셉니다. 10일 미만은 빠지고, 10일 이상 미접속은 모두 <b>${dormant.total.toLocaleString()}명</b>입니다. (날짜 기록 있는 사용자 ${dormant.known.toLocaleString()}명 중${dormant.noSeen ? " · 기록 없음 " + dormant.noSeen + "명" : ""})</div>
    <div class="grid c4" style="margin-top:12px">
      ${dormant.buckets.map((b) => `<div class="stat${b.count > 0 ? " amber" : ""}"><div class="k">${esc(b.label)}</div><div class="v">${b.count.toLocaleString()}명</div><div class="s">${esc(b.sub)}</div></div>`).join("")}
    </div>
  </div>

  <div class="grid c3" style="margin-top:12px">
    <div class="stat green"><div class="k">결제 매출</div><div class="v">₩${rev.iapKrw.toLocaleString()}</div><div class="s">${esc(period.label)} · ${rev.iapCount}건</div></div>
    <div class="stat blue"><div class="k">광고 예상 수익</div><div class="v">₩${rev.adKrw.toLocaleString()}</div><div class="s">배너 ${rev.ads.banner} · 전면 ${rev.ads.interstitial} · 보상형 ${rev.ads.rewarded}</div></div>
    <div class="stat amber"><div class="k">합계(예상)</div><div class="v">₩${rev.total.toLocaleString()}</div><div class="s">실제 정산은 AdMob·스토어 콘솔 기준</div></div>
  </div>

  <div class="grid c3" style="margin-top:12px">
    <div class="stat blue"><div class="k">과금 전환율</div><div class="v">${conv.convRate}%</div><div class="s">결제자 ${conv.payers} / 사용자 ${conv.users}${conv.exact ? "" : " (결제 건수 기준)"}</div></div>
    <div class="stat green"><div class="k">ARPU</div><div class="v">₩${conv.arpu.toLocaleString()}</div><div class="s">사용자 1인당 평균 매출</div></div>
    <div class="stat amber"><div class="k">ARPPU</div><div class="v">₩${conv.arppu.toLocaleString()}</div><div class="s">결제자 1인당 평균 매출</div></div>
  </div>

  <div class="grid c3" style="margin-top:12px">
    <div class="stat blue"><div class="k">DAU(일 평균)</div><div class="v">${ret.dau.toLocaleString()}</div><div class="s">앱 열기 ${num(sums.app_open).toLocaleString()} ÷ ${period.days}일</div></div>
    <div class="stat green"><div class="k">D+1 재방문율</div><div class="v">${ret.d1}%</div><div class="s">${ret.d1n} / ${ret.d1base}명 (첫 방문 다음 날)</div></div>
    <div class="stat amber"><div class="k">D+7 재방문율</div><div class="v">${ret.d7}%</div><div class="s">${ret.d7n} / ${ret.d7base}명 (7일 뒤)</div></div>
  </div>
  <div class="card" style="margin-top:12px">
    <h2>재방문율 기준 <span class="chip">users.firstSeen · lastSeen · activeDays</span></h2>
    <div class="desc">로그인 사용자 ${ret.users}명 중 방문 기록이 있는 ${ret.known}명을 기준으로 계산합니다. 첫 방문일(firstSeen)과 마지막 방문일(lastSeen)의 차이가 1일·7일 이상이면 재방문으로 봅니다. 기록이 없는 사용자 ${ret.noSeen}명은 분모에서 빠집니다.</div>
  </div>

  <div class="card">
    <h2>결제 매출 상세 <span class="chip">stats_daily.iap_*</span></h2>
    <div class="desc">선택한 기간의 상품별 결제 건수입니다(스토어 등록 전에는 테스트 결제). 과금 전환율·ARPU·ARPPU도 같은 기간 기준이에요.</div>
    <div class="tblwrap" style="margin-top:10px"><table class="tbl">
      <thead><tr><th>상품</th><th>ID</th><th>건수</th></tr></thead>
      <tbody>${prodRows || '<tr><td colspan="3" class="muted">아직 결제 기록이 없어요</td></tr>'}</tbody>
    </table></div>
  </div>

  <div class="card">
    <h2>광고 수익 단가(eCPM) <span class="chip">config/app.revenue.ecpm</span></h2>
    <div class="desc">광고 종류별로 <b>1,000회 노출당 원화 단가</b>를 정하면 위 예상 수익이 다시 계산됩니다. 실제 정산 금액은 AdMob 콘솔에서 확인하세요.</div>
    <div class="formrow" style="margin-top:12px">
      <label class="fld"><span>배너 (₩/1,000회)</span><input type="number" id="ecpmBanner" min="0" value="${rev.ecpm.banner}"></label>
      <label class="fld"><span>전면 (₩/1,000회)</span><input type="number" id="ecpmInter" min="0" value="${rev.ecpm.interstitial}"></label>
      <label class="fld"><span>보상형 (₩/1,000회)</span><input type="number" id="ecpmReward" min="0" value="${rev.ecpm.rewarded}"></label>
    </div>
    <div class="btns" style="margin-top:10px"><button class="btn primary" data-act="rev:save">단가 저장</button></div>
  </div>

  <div class="card">
    <h2>이탈 퍼널 <span class="chip">${esc(period.label)} · stats_daily</span></h2>
    <div class="desc">앱을 연 사람이 홈 → 1번 → 10번 → 세트 완료까지 어디서 빠지는지 봅니다. 선택한 기간의 일일 카운터를 합산한 값이에요.</div>
    <div style="margin-top:12px">${rows.length ? bars : '<div class="emptybox"><div class="t">아직 쌓인 지표가 없어요</div><div class="s">앱을 설치해 플레이하면 stats_daily 에 하루 단위로 쌓입니다</div></div>'}</div>
  </div>

  <div class="grid c3" style="margin-top:12px">
    <div class="stat blue"><div class="k">앱 열기</div><div class="v">${num(sums.app_open).toLocaleString()}</div><div class="s">${esc(period.label)} 합계</div></div>
    <div class="stat green"><div class="k">세트 완료</div><div class="v">${num(sums.set_complete).toLocaleString()}</div><div class="s">완주한 10문제 세트</div></div>
    <div class="stat amber"><div class="k">포기(모르겠어요)</div><div class="v">${num(sums.giveup).toLocaleString()}</div><div class="s">정답률 ${pct(num(sums.correct), Math.max(1, num(sums.answer)))}%</div></div>
  </div>

  <div class="card">
    <h2>스테이지별 클리어율 · 이탈 지점 <span class="chip">stats_stages · stage_*</span></h2>
    <div class="desc">레벨별로 <b>도전(stage_start)</b> 대비 <b>클리어(stage_complete)</b> 와 <b>시간 초과(stage_timeout)</b> 비율입니다. 시간 초과가 높은 레벨은 제한시간이 빡빡하다는 뜻이에요.</div>
    <div class="wrap" style="margin-top:10px">
      <span class="chip">도전 ${stageSum.start.toLocaleString()}</span>
      <span class="chip green">클리어율 ${stageSum.clearRate}%</span>
      <span class="chip amber">시간 초과 ${stageSum.timeoutRate}%</span>
    </div>
    <div class="tblwrap" style="margin-top:10px"><table class="tbl">
      <thead><tr><th>스테이지</th><th>도전</th><th>클리어</th><th>클리어율</th><th>시간 초과율</th></tr></thead>
      <tbody>${stageRows || '<tr><td colspan="5"><div class="emptybox"><div class="t">레벨별 기록이 아직 없어요</div><div class="s">stage_start · stage_complete · stage_timeout 이벤트가 stats_stages 에 쌓이면 레벨별로 보여 줍니다 (v1.5.4 앱 업데이트 후부터 기록)</div></div></td></tr>'}</tbody>
    </table></div>
  </div>

  <div class="card">
    <h2>캐릭터 성장 · 아이템 소비 <span class="chip">char_* · chest_*</span></h2>
    <div class="desc">캐릭터 레벨업(코인·현금·광고)과 초월(합성·초월권), 상자 개봉 등급, 상품 판매 비중을 한눈에 봅니다.</div>
    <div class="grid c2" style="margin-top:12px">
      <div class="stat green"><div class="k">캐릭터 레벨업</div><div class="v">${growth.lvlAll.toLocaleString()}</div><div class="s">코인 ${growth.lvl.coin} · 현금 ${growth.lvl.cash} · 광고 ${growth.lvl.ad}</div></div>
      <div class="stat amber"><div class="k">초월</div><div class="v">${growth.trAll.toLocaleString()}</div><div class="s">합성 ${growth.tr.dup} · 초월권 ${growth.tr.ticket}</div></div>
    </div>
    <div class="wrap" style="margin-top:10px">
      <span class="chip">상자 개봉 ${growth.chestAll}</span>${chestBar}
      <span class="chip">캐릭터 드랍 ${growth.drift}</span>
      <span class="chip blue">무료 힌트 ${growth.freeHint} · 광고 힌트 ${growth.adHint}</span>
    </div>
    <div class="tblwrap" style="margin-top:10px"><table class="tbl">
      <thead><tr><th>상품</th><th>ID</th><th>건수</th></tr></thead>
      <tbody>${prodRows || '<tr><td colspan="3" class="muted">아직 결제 기록이 없어요</td></tr>'}</tbody>
    </table></div>
  </div>

  <div class="card">
    <h2>앱 삭제 <span class="chip">app_remove</span></h2>
    <div class="desc"><b>앱 삭제는 Play 스토어·Firebase Analytics 의 <code>app_remove</code> 집계 기준</b>입니다. 앱이 스스로 삭제 이벤트를 보낼 수는 없어서, Firebase Analytics(또는 Play Console) 수치를 여기에 직접 넣어 함께 봅니다.</div>
    <div class="grid c3" style="margin-top:12px">
      <div class="stat amber"><div class="k">앱 삭제(기간 합)</div><div class="v">${appRemove.total.toLocaleString()}</div><div class="s">${esc(period.label)}</div></div>
      <div class="stat blue"><div class="k">하루 평균 삭제</div><div class="v">${appRemove.perDay.toLocaleString()}</div><div class="s">앱 열기 ${appRemove.opens.toLocaleString()}회 대비</div></div>
      <div class="stat green"><div class="k">삭제율</div><div class="v">${appRemove.rate}%</div><div class="s">삭제 ÷ 앱 열기(같은 기간)</div></div>
    </div>
    <div class="formrow" style="margin-top:12px">
      <label class="fld"><span>오늘 삭제 수 입력</span><input type="number" id="anRemove" min="0" value="${state.analytics && state.analytics.appRemove !== "" ? state.analytics.appRemove : ""}" placeholder="예: 12"><div class="hint">Firebase Analytics → 이벤트 → app_remove 수치를 옮겨 적으면 위 카드·추이에 반영됩니다.</div></label>
      <div class="btns" style="align-items:flex-end"><button class="btn primary" data-act="an:saveRemove">오늘 값 저장</button></div>
    </div>
    <div class="btns" style="margin-top:10px;gap:6px">
      <a class="btn ghost sm" href="https://console.firebase.google.com/project/choseong-quiz/analytics/overview" target="_blank" rel="noopener">Firebase Analytics</a>
      <a class="btn ghost sm" href="https://play.google.com/console/u/0/developers/7202593524567951156/app-list" target="_blank" rel="noopener">Play Console</a>
    </div>
    <div class="desc" style="margin-top:8px">Firebase: <code>Analytics → 이벤트 → app_remove</code> · Play Console: <code>앱 → 통계 → 설치 제거</code></div>
  </div>

  <div class="card">
    <h2>힌트 사용 — 무료 vs 광고 <span class="chip">${hintTotal}회</span></h2>
    <div class="desc">무료 힌트와 보상형 광고 힌트의 비율입니다. 광고 힌트 비중이 높을수록 수익화가 돌아가고 있다는 뜻이에요.</div>
    <div style="display:flex;height:16px;border-radius:8px;overflow:hidden;background:#EEF1F6;margin-top:12px">
      <i style="display:block;height:100%;background:var(--blue);width:${pct(hintFree, Math.max(1, hintTotal))}%"></i>
      <i style="display:block;height:100%;background:var(--amber);width:${pct(hintAd, Math.max(1, hintTotal))}%"></i>
    </div>
    <div class="wrap" style="margin-top:10px">
      <span class="chip blue">무료 힌트 ${hintFree} (${pct(hintFree, Math.max(1, hintTotal))}%)</span>
      <span class="chip amber">광고 힌트 ${hintAd} (${pct(hintAd, Math.max(1, hintTotal))}%)</span>
      <span class="chip">전면 광고 ${num(sums.ad_interstitial)} · 보상형 ${num(sums.ad_rewarded)}</span>
    </div>
  </div>

  <div class="card">
    <h2>문항별 오답률 · 포기율 <span class="chip">stats_questions</span></h2>
    <div class="desc">오답률이 높은 문항부터 보여 줍니다. 문제가 어렵거나 정답이 애매한 문항을 찾는 데 쓰세요.</div>
    <div class="tblwrap" style="margin-top:12px"><table class="tbl">
      <thead><tr><th>#</th><th>ID</th><th>문항</th><th>노출</th><th>오답률</th><th>포기율</th></tr></thead>
      <tbody>${rankQuestions().slice(0, 8).map((r, i) => `<tr>
      <td class="id">${i + 1}</td>
      <td class="id">${esc(r.id)}</td>
      <td><div class="q">${esc((questionIndex().get(r.id) || {}).question || "")}</div></td>
      <td>${r.shown}</td>
      <td><span class="chip ${r.wrongRate >= 50 ? "red" : r.wrongRate >= 30 ? "amber" : ""}">${r.wrongRate}%</span></td>
      <td>${r.giveupRate}%</td>
    </tr>`).join("") || '<tr><td colspan="6"><div class="emptybox"><div class="t">문항별 지표가 아직 없어요</div><div class="s">앱에서 문제를 풀면 stats_questions 에 쌓입니다</div></div></td></tr>'}</tbody>
    </table></div>
  </div>

  <div class="card">
    <h2>${UNIT_LABEL[unit]} 원장 <span class="chip">stats_daily</span></h2>
    <div class="desc">${esc(period.label)} 을(를) ${UNIT_LABEL[unit]} 단위로 묶은 표입니다. 위 카드와 같은 기간·같은 기준이에요.</div>
    <div class="tblwrap" style="margin-top:12px"><table class="tbl">
      <thead><tr><th>${UNIT_LABEL[unit]}</th><th>앱 열기</th><th>시작</th><th>세트 완료</th><th>결제</th><th>광고(배너/전면/보상형)</th><th>앱 삭제</th></tr></thead>
      <tbody>${ledgerRows || `<tr><td colspan="7"><div class="emptybox"><div class="t">기록 없음</div><div class="s">${esc(period.label)} 에 쌓인 stats_daily 가 없어요</div></div></td></tr>`}</tbody>
    </table></div>
  </div>`;
}

/* ---------- v1.5.4 기간·단위 조작 ---------- */
function analyticsSetUnit(unit) {
  state.analytics.unit = ["day", "month", "year"].indexOf(unit) >= 0 ? unit : "day";
  render();
}
function analyticsSetPreset(p) {
  const v = p === "all" ? "all" : Math.max(1, Number(p) || 14);
  state.analytics.preset = v;
  state.analytics.from = "";
  state.analytics.to = "";
  render();
}
function analyticsApplyRange() {
  const from = String(($("#anFrom") || {}).value || "");
  const to = String(($("#anTo") || {}).value || "");
  if (!from || !to) { toast("시작일과 종료일을 모두 골라 주세요", "bad"); return; }
  state.analytics.from = from;
  state.analytics.to = to;
  state.analytics.preset = "";
  render();
  toast("기간을 적용했어요 · " + from + " ~ " + to, "ok");
}
async function saveAppRemove() {
  if (!guardWrite()) return;
  const el = $("#anRemove");
  const n = Math.max(0, Number(el && el.value) || 0);
  const day = todayKey();
  try {
    await setDoc(doc(db, "stats_daily", day), { date: day, app_remove: n }, { merge: true });
    state.analytics.appRemove = n;
    await logAudit({ action: "stats.app_remove", target: "stats_daily", docPath: `stats_daily/${day}`, label: `앱 삭제 ${n}건 입력(${day})`, before: {}, after: { app_remove: n } });
    toast("오늘 앱 삭제 수를 저장했어요", "ok");
    await loadStats();
    render();
  } catch (e) {
    toast("저장하지 못했어요: " + (e.message || e), "bad");
  }
}

/* ============================================================
   8. 광고·아이템 / 9. 공지
   ============================================================ */
function sw(name, on, label) {
  return `<label class="switch"><input type="checkbox" name="${name}" ${on ? "checked" : ""}><span class="tg"><i></i></span><span class="lb">${esc(label)}</span></label>`;
}

function renderConfig() {
  const c = state.config;
  return `
  <div class="card">
    <h2>광고 <span class="chip">config/app</span></h2>
    <div class="desc">앱을 다시 켜면(또는 다음 실행 때) 반영됩니다. 꺼 두면 그 자리는 비워집니다. 광고 단위 ID는 <b>배포·점검</b> 메뉴에서 바꿉니다.</div>
    <div class="wrap" style="margin-top:14px;gap:22px">
      ${sw("banner", c.ads.banner, "배너 광고")}
      ${sw("interstitial", c.ads.interstitial, "전면 광고")}
      ${sw("rewarded", c.ads.rewarded, "보상형 광고(힌트·지난 문제)")}
    </div>
    <div class="formrow" style="margin-top:14px">
      <label class="fld"><span>전면 광고 노출 간격 (판 수)</span><input type="number" name="interstitialInterval" min="0" max="20" value="${Number(c.ads.interstitialInterval) || 0}"><div class="hint">A/B 테스트가 켜져 있으면 그룹별 값이 우선합니다. 0이면 띄우지 않아요.</div></label>
    </div>
    <div class="btns" style="margin-top:12px"><button class="btn primary" data-act="config:save">광고 설정 저장</button></div>
  </div>

  <div class="card">
    <h2>아이템 · 힌트 <span class="chip">config/app</span></h2>
    <div class="formrow" style="margin-top:14px">
      <label class="fld"><span>1일 광고 힌트 횟수</span><input type="number" name="dailyRewardCount" min="0" max="50" value="${Number(c.hints.dailyRewardCount) || 0}"><div class="hint">하루에 보상형 광고로 받을 수 있는 힌트 수</div></label>
      <label class="fld"><span>광고 1회당 힌트</span><input type="number" name="rewardPerAd" min="1" max="5" value="${Number(c.hints.rewardPerAd) || 1}"></label>
    </div>
    <div class="btns" style="margin-top:12px"><button class="btn primary" data-act="config:save">아이템 설정 저장</button></div>
  </div>

  <div class="card">
    <h2>버전 안내 <span class="chip">config/app</span></h2>
    <div class="desc">강제/권장 업데이트 정책은 <b>배포·점검</b> 메뉴에서 한 곳에 모아 관리합니다.</div>
    <div class="formrow" style="margin-top:14px">
      <label class="fld"><span>최신 버전</span><input type="text" name="latest" value="${esc(c.version.latest || "")}" placeholder="1.4.2"></label>
      <label class="fld"><span>최소 지원 버전</span><input type="text" name="min" value="${esc(c.version.min || "")}" placeholder="1.0.0"></label>
    </div>
    <label class="fld"><span>스토어 주소</span><input type="text" name="storeUrl" value="${esc(c.version.storeUrl || "")}" placeholder="https://play.google.com/store/apps/details?id=com.jclab.choseongquiz"></label>
    <div class="btns" style="margin-top:16px"><button class="btn primary" data-act="config:save">버전 안내 저장</button></div>
  </div>`;
}

function renderNotice() {
  const n = state.config.notice;
  return `
  <div class="card">
    <h2>앱 실행 시 공지 팝업 <span class="chip">config/app</span></h2>
    <div class="desc">켜 두면 앱을 열 때 한 번 팝업이 뜹니다. 버전을 바꾸면 같은 공지를 다시 보여 줍니다.</div>
    <div style="margin-top:14px">${sw("on", n.on, "공지 팝업 사용")}</div>
    <label class="fld"><span>제목</span><input type="text" name="title" value="${esc(n.title || "")}" placeholder="초성상식 1.3.2 업데이트 안내"></label>
    <label class="fld"><span>본문</span><textarea name="body" rows="5" placeholder="새로운 기능과 고친 점을 적어 주세요.">${esc(n.body || "")}</textarea></label>
    <div class="formrow">
      <label class="fld"><span>적용 버전</span><input type="text" name="version" value="${esc(n.version || "")}" placeholder="1.4.2"></label>
    </div>
    <div class="btns" style="margin-top:16px">
      <button class="btn primary" data-act="notice:save">공지 저장</button>
      <button class="btn" data-act="notice:off">팝업 끄기</button>
    </div>
    <div class="sep"></div>
    <div class="hint">인앱 공지는 앱이 Firestore를 읽는 순간 바로 뜨므로, 푸시 없이도 전체 사용자에게 알릴 수 있어요.</div>
  </div>

  <div class="card">
    <h2>1:1 대결 혼잡 안내 <span class="chip">config/app.pvp</span></h2>
    <div class="desc">Firestore 무료 한도 초과·접속 장애로 온라인 대결이 막힐 때 앱이 보여 주는 안내 문구입니다. 혼자 풀기(오늘의 10문제·스테이지)는 그대로 동작합니다.</div>
    <label class="fld"><span>제목</span><input type="text" name="busyTitle" value="${esc((state.config.pvp && state.config.pvp.busyTitle) || "")}" placeholder="현재 접속자가 많아 온라인 대결이 잠시 대기 중이에요"></label>
    <label class="fld"><span>본문</span><textarea name="busyBody" rows="3" placeholder="혼자 푸는 스테이지·오늘의 10문제는 바로 이용하실 수 있어요">${esc((state.config.pvp && state.config.pvp.busyBody) || "")}</textarea></label>
    <div class="btns" style="margin-top:14px">
      <button class="btn primary" data-act="pvp:save">대기 안내 저장</button>
    </div>
  </div>`;
}
function bindNoticeForm() { /* 저장 시점에 읽는다 */ }

/* ============================================================
   11-b. PvP 매칭·AI 조절
   ============================================================ */
function renderPvp() {
  const c = state.config.pvp || {};
  return `
  <div class="card">
    <h2>AI 매칭 · 난이도 <span class="chip">config/app.pvp</span></h2>
    <div class="desc">실제 상대를 기다리는 시간과 AI(고스트) 상대의 속도·정답률, 레벨 매칭 범위를 정합니다. 앱은 다음 실행 때 이 값을 읽어 바로 적용합니다.</div>
    <div class="formrow" style="margin-top:14px">
      <label class="fld"><span>AI 매칭 대기(초)</span><input type="number" name="waitSec" min="1" max="30" value="${Math.max(1, Math.round(num(c.waitMs, 5000) / 1000))}"><div class="hint">이 시간 안에 실제 상대가 없으면 AI와 시작</div></label>
      <label class="fld"><span>레벨 매칭 범위 (±)</span><input type="number" name="levelRange" min="1" max="10" value="${num(c.levelRange, 2)}"></label>
    </div>
    <div class="formrow">
      <label class="fld"><span>AI 정답 속도(배율)</span><input type="number" step="0.1" name="aiSpeed" min="0.2" max="3" value="${num(c.aiSpeed, 1)}"><div class="hint">1 = 보통, 작을수록 빠름</div></label>
      <label class="fld"><span>AI 정답률(%)</span><input type="number" name="aiAccuracy" min="10" max="95" value="${num(c.aiAccuracy, 55)}"></label>
    </div>
    <div class="btns" style="margin-top:14px"><button class="btn primary" data-act="pvp:save">AI 설정 저장</button></div>
  </div>

  <div class="card">
    <h2>혼잡·한도 초과 안내 문구</h2>
    <div class="desc">Firestore 무료 한도 초과·접속 장애 때 앱이 보여 주는 문구입니다. 혼자 풀기는 그대로 동작합니다.</div>
    <label class="fld"><span>제목</span><input type="text" name="busyTitle" value="${esc(c.busyTitle || "")}" placeholder="현재 접속자가 많아 온라인 대결이 잠시 대기 중이에요"></label>
    <label class="fld"><span>본문</span><textarea name="busyBody" rows="3" placeholder="혼자 푸는 스테이지·오늘의 10문제는 바로 이용하실 수 있어요">${esc(c.busyBody || "")}</textarea></label>
    <div class="btns" style="margin-top:14px"><button class="btn primary" data-act="pvp:save">안내 문구 저장</button></div>
  </div>`;
}

async function savePvp() {
  if (!guardWrite()) return;
  const view = $("#view");
  const val = (n) => { const el = view.querySelector(`[name="${n}"]`); return el ? String(el.value).trim() : ""; };
  const before = clone(state.config.pvp || {});
  const pvp = {
    waitMs: Math.max(1, Math.min(30, Number(val("waitSec")) || 5)) * 1000,
    levelRange: Math.max(1, Math.min(10, Number(val("levelRange")) || 2)),
    aiSpeed: Math.max(0.2, Math.min(3, Number(val("aiSpeed")) || 1)),
    aiAccuracy: Math.max(10, Math.min(95, Number(val("aiAccuracy")) || 55)),
    busyTitle: val("busyTitle") || before.busyTitle || "현재 접속자가 많아 온라인 대결이 잠시 대기 중이에요",
    busyBody: val("busyBody") || before.busyBody || "혼자 푸는 스테이지·오늘의 10문제는 바로 이용하실 수 있어요"
  };
  try {
    await setDoc(doc(db, "config", "app"), { pvp, updatedAt: serverTimestamp(), updatedBy: state.user.email }, { merge: true });
    state.config.pvp = pvp;
    await logAudit({ action: "pvp.config", target: "config/app", docPath: "config/app", label: `PvP 설정 · 대기 ${pvp.waitMs / 1000}s · AI ${pvp.aiAccuracy}%`, before, after: pvp });
    toast("PvP 설정을 저장했어요", "ok");
    render();
  } catch (e) { toast("저장하지 못했어요: " + (e.message || e), "bad"); }
}

/* ============================================================
   11-c. 유저 CS — 코인·힌트·프리미엄 지급 / 닉네임 초기화 / 차단
   ============================================================ */
async function loadUsers() {
  try {
    /* v1.7.6 — 미접속 14개 구간 집계에도 같은 목록을 쓰므로 전체 users 를 읽는다(전에는 100명 제한) */
    const snap = await getDocs(collection(db, "users"));
    state.users = snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
    state.usersLoaded = true;
  } catch (e) {
    state.users = [];
    toast("유저 목록을 읽지 못했어요: " + (e.message || e), "bad");
  }
  render();
}

function renderUsers() {
  const q = String(state.userQuery || "").toLowerCase().trim();
  const list = (state.users || []).filter((u) =>
    !q || String(u.nick || "").toLowerCase().includes(q)
      || String(u.uid || "").toLowerCase().includes(q)
      || String(u.email || "").toLowerCase().includes(q));
  const rows = list.map((u) => `
    <tr>
      <td class="id">${esc(String(u.uid || "").slice(0, 10))}</td>
      <td>${esc(u.nick || "—")}</td>
      <td class="muted">${esc(u.email || "—")}</td>
      <td>${esc(num(u.level, 1))}</td>
      <td>${esc(num(u.coins, 0))}</td>
      <td>${esc(num(u.rating, 1000))}</td>
      <td>${u.blocked ? '<span class="chip red">차단</span>' : '<span class="chip green">정상</span>'}</td>
      <td><div class="btns">
        <button class="btn ghost sm" data-act="users:grant" data-id="${esc(u.uid)}" data-kind="coins">코인+100</button>
        <button class="btn ghost sm" data-act="users:grant" data-id="${esc(u.uid)}" data-kind="syll">음절+3</button>
        <button class="btn ghost sm" data-act="users:grant" data-id="${esc(u.uid)}" data-kind="remove">오답+3</button>
        <button class="btn ghost sm" data-act="users:grant" data-id="${esc(u.uid)}" data-kind="pass">프리미엄</button>
        <button class="btn ghost sm" data-act="users:grant" data-id="${esc(u.uid)}" data-kind="ads">광고제거</button>
        <button class="btn ghost sm" data-act="users:gmail" data-id="${esc(u.uid)}">Gmail</button>
        <button class="btn ghost sm" data-act="users:reset" data-id="${esc(u.uid)}">닉네임 초기화</button>
        <button class="btn ghost sm" data-act="users:block" data-id="${esc(u.uid)}" data-blocked="${u.blocked ? "1" : "0"}">${u.blocked ? "차단 해제" : "이용 차단"}</button>
      </div></td>
    </tr>`).join("");
  return `
  <div class="card">
    <h2>유저 CS·지급 <span class="chip">users</span></h2>
    <div class="desc">지급 버튼은 계정에 조용히 넣지 않고, <b>그 사용자의 게임 내 편지함으로 운영자 편지 + 선물</b>을 보냅니다. 사용자가 편지함에서 상자를 열어 받습니다.</div>
    <div class="formrow" style="margin-top:12px">
      <label class="fld"><span>검색</span><input type="text" name="userq" value="${esc(state.userQuery || "")}" placeholder="닉네임 · UID · 구글 이메일"><div class="hint">엔터를 누르면 필터됩니다</div></label>
    </div>
    <div class="btns" style="margin-top:10px"><button class="btn" data-act="users:reload">목록 새로고침</button>
      <button class="btn ghost" data-act="users:search">검색</button>
      <button class="btn ghost" data-act="users:letters">편지·선물 보내기</button></div>
    <div class="tblwrap" style="margin-top:14px"><table class="table">
      <thead><tr><th>UID</th><th>닉네임</th><th>구글 이메일</th><th>레벨</th><th>코인</th><th>레이팅</th><th>상태</th><th>지급·제재</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="8" class="muted">유저가 없어요 (로그인한 사용자만 표시됩니다)</td></tr>'}</tbody>
    </table></div>
    <div class="hint" style="margin-top:10px">차단된 사용자는 앱에서 "이용이 제한되었습니다" 화면을 보고 혼자 풀기도 할 수 없습니다. 해제하면 바로 다시 이용할 수 있어요.</div>
  </div>`;
}

const GRANT_PRESETS = {
  coins: { title: "운영자 선물이 도착했어요", coins: 100, chest: "rare", body: "그동안 초성상식과 함께해 주셔서 고마워요.\n작은 선물을 보냅니다. 편지함에서 상자를 열어 받아 주세요." },
  syll: { title: "음절 공개권 선물", items: { syll: 3 }, chest: "normal", body: "막히는 문제가 있을 때 쓸 수 있도록 음절 공개권 3장을 보냈어요." },
  remove: { title: "오답 제거권 선물", items: { remove: 3 }, chest: "normal", body: "4지선다에서 헷갈릴 때 쓸 수 있도록 오답 절반 제거권 3장을 보냈어요." },
  pass: { title: "퀴즈 패스 프리미엄 선물", passPremium: true, chest: "legend", body: "퀴즈 패스 프리미엄을 선물로 드려요. 이제 프리미엄 보상도 받을 수 있어요." },
  ads: { title: "광고 제거 선물", removeAds: true, chest: "epic", body: "광고 없이 더 편하게 플레이하실 수 있도록 광고 제거를 선물로 드려요." }
};

async function grantUser(uid, kind) {
  if (!guardWrite()) return;
  const u = (state.users || []).find((x) => x.uid === uid);
  if (!u) return;
  const preset = GRANT_PRESETS[kind] || GRANT_PRESETS.coins;
  /* 계정 상태(패스·광고 제거)는 문서에도 반영하고, 보상은 편지로 보낸다 */
  const patch = {};
  if (preset.passPremium) patch.passPremium = true;
  if (preset.removeAds) patch.removeAds = true;
  try {
    if (Object.keys(patch).length) {
      await setDoc(doc(db, "users", uid), { ...patch, updatedAt: serverTimestamp() }, { merge: true });
    }
    const letter = await addLetter({
      title: preset.title,
      body: preset.body + "\n\n— 제이씨랩 운영팀",
      target: { type: "uid", uid, nick: u.nick || "", email: u.email || "" },
      reward: { coins: preset.coins || 0, items: preset.items || {}, chest: preset.chest || null },
      gmailTo: u.email || ""
    });
    await logAudit({ action: "user.grant_letter", target: "users", docPath: `users/${uid}`, label: `편지·선물 ${kind} → ${u.nick || uid}`, before: { coins: u.coins, items: u.items }, after: { letter: letter.id } });
    toast("편지함으로 선물을 보냈어요", "ok");
    await loadUsers();
  } catch (e) { toast("보내지 못했어요: " + (e.message || e), "bad"); }
}

async function resetUserNick(uid) {
  if (!guardWrite()) return;
  const u = (state.users || []).find((x) => x.uid === uid);
  try {
    await setDoc(doc(db, "users", uid), { nick: "이용자", updatedAt: serverTimestamp() }, { merge: true });
    await addLetter({
      title: "닉네임이 초기화되었어요",
      body: "운영 정책에 따라 닉네임이 '이용자'로 변경되었습니다.\n설정 → 프로필에서 새 닉네임으로 바꿔 주세요.",
      target: { type: "uid", uid, nick: (u && u.nick) || "", email: (u && u.email) || "" },
      reward: { coins: 0, items: {}, chest: null },
      gmailTo: (u && u.email) || ""
    });
    await logAudit({ action: "user.nick_reset", target: "users", docPath: `users/${uid}`, label: "닉네임 초기화 + 안내 편지", before: {}, after: { nick: "이용자" } });
    toast("닉네임을 초기화하고 안내 편지를 보냈어요", "ok");
    await loadUsers();
  } catch (e) { toast("변경하지 못했어요", "bad"); }
}

async function blockUser(uid, blocked) {
  if (!guardWrite()) return;
  try {
    await setDoc(doc(db, "users", uid), { blocked: blocked, updatedAt: serverTimestamp() }, { merge: true });
    await logAudit({ action: blocked ? "user.block" : "user.unblock", target: "users", docPath: `users/${uid}`, label: blocked ? "이용 차단" : "차단 해제", before: {}, after: { blocked } });
    toast(blocked ? "이용을 차단했어요" : "차단을 해제했어요", "ok");
    await loadUsers();
  } catch (e) { toast("변경하지 못했어요", "bad"); }
}


/* ============================================================
   11-e. 편지·선물 발송 (config/app.letters)
   ------------------------------------------------------------
   대상: 전체 · 특정 사용자(닉네임/UID) · 특정 레벨 이상 · 특정 구글 이메일
   보상: 코인 · 아이템 · 보물상자 등급  → 앱 편지함에서 상자 개봉 연출로 받는다
   Gmail: 같은 내용을 안내 메일 작성 창으로 바로 열 수 있다
   ============================================================ */
const LETTER_ITEMS = [
  { k: "syll", label: "음절 공개권" },
  { k: "remove", label: "오답 제거권" },
  { k: "meaning", label: "뜻 힌트권" },
  { k: "time", label: "시간 +5초" },
  { k: "double", label: "점수 2배" },
  { k: "shield", label: "출석 보호권" },
  { k: "key", label: "상자 열쇠" },
  { k: "summon", label: "캐릭터 소환권" },
  { k: "revive", label: "부활권" }
];
const CHEST_KEYS = [
  { k: "", label: "상자 없음" },
  { k: "normal", label: "노멀 상자" },
  { k: "rare", label: "희귀 상자" },
  { k: "epic", label: "에픽 상자" },
  { k: "legend", label: "전설 상자" },
  { k: "myth", label: "초월 상자" }
];

function letters() {
  const list = (state.config && Array.isArray(state.config.letters)) ? state.config.letters : [];
  return list.slice().sort((a, b) => num(b.at, 0) - num(a.at, 0));
}

function targetLabel(t) {
  const x = t || { type: "all" };
  if (!x.type || x.type === "all") return "전체 사용자";
  if (x.type === "uid") return "UID " + String(x.uid || "").slice(0, 10) + (x.nick ? " (" + x.nick + ")" : "");
  if (x.type === "nick") return "닉네임 " + (x.nick || "");
  if (x.type === "level") return "Lv." + num(x.level, 1) + " 이상";
  if (x.type === "email") return "이메일 " + (x.email || "");
  return "—";
}
function rewardLabelOf(r) {
  const parts = [];
  if (num((r || {}).coins)) parts.push("코인 " + num(r.coins));
  Object.keys((r || {}).items || {}).forEach((k) => {
    const it = LETTER_ITEMS.find((x) => x.k === k);
    if (num(r.items[k])) parts.push((it ? it.label : k) + " " + num(r.items[k]));
  });
  if ((r || {}).chest) {
    const c = CHEST_KEYS.find((x) => x.k === r.chest);
    parts.push(c ? c.label : r.chest);
  }
  return parts.join(" · ") || "선물 없음";
}

function renderLetters() {
  const list = letters();
  const rows = list.map((l) => `
    <tr>
      <td><div class="q">${esc(l.title || "")}</div><div class="id">${esc(targetLabel(l.target))}</div></td>
      <td>${esc(rewardLabelOf(l.reward))}</td>
      <td class="muted">${esc((l.body || "").slice(0, 40))}</td>
      <td class="muted">${fmtTime(l.at)}</td>
      <td><div class="btns">
        <button class="btn ghost sm" data-act="letters:gmail" data-id="${esc(l.id)}">Gmail</button>
        <button class="btn ghost sm" data-act="letters:del" data-id="${esc(l.id)}">삭제</button>
      </div></td>
    </tr>`).join("");
  const itemChecks = LETTER_ITEMS.map((it) => `
    <label class="fld" style="min-width:120px"><span>${esc(it.label)}</span>
      <input type="number" id="ltItem_${it.k}" min="0" max="99" value="0"></label>`).join("");
  return `
  <div class="card">
    <h2>편지·선물 발송 <span class="chip">config/app.letters</span></h2>
    <div class="desc">게임 편지함으로 운영자 편지를 보내고, 선물 상자를 함께 넣습니다. 사용자가 편지함에서 <b>선물 열기</b>를 누르면 상자 개봉 연출과 함께 보상이 지급됩니다.</div>
    <div class="formrow" style="margin-top:12px">
      <label class="fld"><span>받는 대상</span>
        <select id="ltTarget">
          <option value="all">전체 사용자</option>
          <option value="uid">특정 사용자 (UID)</option>
          <option value="nick">특정 사용자 (닉네임)</option>
          <option value="level">특정 레벨 이상</option>
          <option value="email">특정 구글 이메일</option>
        </select></label>
      <label class="fld"><span>UID / 닉네임 / 이메일</span><input type="text" id="ltWho" placeholder="대상 값(전체면 비움)"></label>
      <label class="fld"><span>레벨 기준</span>
        <input type="number" id="ltLevel" min="1" max="99" value="" placeholder="예: 5">
        <i class="fldnote">비워 두면 모든 레벨에 발송</i></label>
    </div>
    <div class="formrow">
      <label class="fld"><span>제목</span><input type="text" id="ltTitle" placeholder="운영자 선물이 도착했어요" maxlength="60"></label>
      <label class="fld"><span>보내는 사람</span><input type="text" id="ltFrom" value="운영자" maxlength="20"></label>
    </div>
    <label class="fld"><span>본문</span><textarea id="ltBody" rows="4" placeholder="안내 문구를 적어 주세요"></textarea></label>
    <div class="formrow">
      <label class="fld"><span>코인</span><input type="number" id="ltCoins" min="0" max="100000" value="" placeholder="0"></label>
      <label class="fld"><span>선물 상자</span>
        <select id="ltChest">${CHEST_KEYS.map((c) => `<option value="${c.k}">${c.label}</option>`).join("")}</select></label>
    </div>
    <div class="wrap" style="gap:10px;margin-top:6px">${itemChecks}</div>

    <div class="sendzone">
      <div class="sendbox app">
        <div class="sb-h"><span class="sb-badge app">앱</span><b>게임 편지함으로 보내기</b></div>
        <div class="sb-d">앱을 여는 사용자의 <b>편지함</b>에 바로 도착합니다. 아래 선물(코인·아이템·상자)은 편지에서 <b>선물 열기</b>를 눌러 받아요.</div>
        <div class="btns"><button class="btn primary" data-act="letters:send">편지함으로 발송</button></div>
      </div>
      <div class="sendbox mail">
        <div class="sb-h"><span class="sb-badge mail">메일</span><b>구글 이메일로 안내 메일</b></div>
        <div class="sb-d">Gmail <b>작성 창</b>을 열어 운영자가 직접 보냅니다. 앱 편지함과는 별개라 위 선물은 함께 가지 않아요.</div>
        <label class="fld"><span>안내 메일 받는 구글 이메일(선택)</span><input type="text" id="ltEmail" placeholder="user@gmail.com"></label>
        <div class="btns"><button class="btn" data-act="letters:gmailNew">Gmail 작성 창 열기</button></div>
      </div>
    </div>
    <div class="hint" style="margin-top:8px">편지함 발송은 저장되는 즉시 앱에 반영되고, Gmail은 작성 창에서 확인을 눌러야 실제로 발송됩니다.</div>
  </div>

  <div class="tblwrap" style="margin-top:12px">
    <table class="tbl">
      <thead><tr><th>편지</th><th>선물</th><th>본문</th><th>보낸 때</th><th></th></tr></thead>
      <tbody>${rows || '<tr><td colspan="5"><div class="emptybox"><div class="t">아직 보낸 편지가 없어요</div><div class="s">위에서 첫 편지를 보내 보세요</div></div></td></tr>'}</tbody>
    </table>
  </div>`;
}

/** 편지 한 통을 config/app.letters 에 추가한다(최근 200통 유지) */
async function addLetter(data) {
  const list = letters();
  const id = "lt_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6);
  const row = {
    id,
    title: String(data.title || "운영자 편지").slice(0, 60),
    body: String(data.body || "").slice(0, 2000),
    from: String(data.from || "운영자").slice(0, 20),
    at: Date.now(),
    target: data.target || { type: "all" },
    active: true
  };
  /* #5721 — 선물이 없으면 reward 필드를 아예 넣지 않는다(빈 상자 오픈 방지) */
  const rw = data.reward || {};
  const giftItems = Object.keys(rw.items || {}).some((k) => Number(rw.items[k]) > 0);
  if (Number(rw.coins) > 0 || giftItems || rw.chest) row.reward = rw;
  const next = [row].concat(list).slice(0, 200);
  await setDoc(doc(db, "config", "app"), { letters: next, updatedAt: serverTimestamp(), updatedBy: state.user.email }, { merge: true });
  state.config.letters = next;
  return row;
}

/** 폼 값 → 발송 대상. #5579 — 레벨 기준이 비어 있으면 막지 않고 모든 레벨(Lv.1 이상)에게 보낸다. */
function letterTarget(type, who, levelRaw) {
  const t = { type: type || "all" };
  if (t.type === "uid") t.uid = who;
  else if (t.type === "nick") t.nick = who;
  else if (t.type === "email") t.email = who;
  else if (t.type === "level") {
    const raw = String(levelRaw == null ? "" : levelRaw).trim();
    t.level = raw === "" ? 1 : Math.max(1, Number(raw) || 1);
  }
  return t;
}

async function sendLetterFromForm() {
  if (!guardWrite()) return;
  const view = $("#view");
  const type = String(view.querySelector("#ltTarget").value || "all");
  const who = String(view.querySelector("#ltWho").value || "").trim();
  const title = String(view.querySelector("#ltTitle").value || "").trim();
  const body = String(view.querySelector("#ltBody").value || "").trim();
  if (!title) { toast("제목을 입력해 주세요", "bad"); return; }
  const target = letterTarget(type, who, view.querySelector("#ltLevel").value);
  if ((type === "uid" || type === "nick" || type === "email") && !who) { toast("대상 값을 입력해 주세요", "bad"); return; }
  /* UID 대상이면 이메일·닉네임도 함께 담아 둔다 */
  if (type === "uid") {
    const u = (state.users || []).find((x) => x.uid === who);
    if (u) { target.nick = u.nick || ""; target.email = u.email || ""; }
  }
  const items = {};
  LETTER_ITEMS.forEach((it) => {
    const el = view.querySelector("#ltItem_" + it.k);
    const n = Math.max(0, Number(el && el.value) || 0);
    if (n) items[it.k] = n;
  });
  const reward = {
    coins: Math.max(0, Number(view.querySelector("#ltCoins").value) || 0),
    items,
    chest: String(view.querySelector("#ltChest").value || "") || null
  };
  try {
    const row = await addLetter({ title, body, from: String(view.querySelector("#ltFrom").value || "운영자"), target, reward });
    await logAudit({ action: "letter.send", target: "config/app", docPath: "config/app", label: `편지 발송 → ${targetLabel(target)}`, before: {}, after: { id: row.id, title: row.title } });
    toast("편지함으로 보냈어요", "ok");
    render();
  } catch (e) { toast("보내지 못했어요: " + (e.message || e), "bad"); }
}

function gmailComposeUrl(to, subject, body) {
  const q = new URLSearchParams({ view: "cm", fs: "1", to: to || "", su: subject || "", body: body || "" });
  return "https://mail.google.com/mail/?" + q.toString();
}
function openGmail(to, subject, body) {
  if (!to) { toast("받는 사람 이메일이 없어요", "bad"); return; }
  window.open(gmailComposeUrl(to, subject, body), "_blank", "noopener");
}

async function deleteLetter(id) {
  if (!guardWrite()) return;
  const list = letters().filter((l) => l.id !== id);
  try {
    await setDoc(doc(db, "config", "app"), { letters: list, updatedAt: serverTimestamp(), updatedBy: state.user.email }, { merge: true });
    state.config.letters = list;
    await logAudit({ action: "letter.delete", target: "config/app", docPath: "config/app", label: "편지 삭제 " + id, before: {}, after: { id } });
    toast("편지를 삭제했어요", "ok");
    render();
  } catch (e) { toast("삭제하지 못했어요", "bad"); }
}

/* ============================================================
   11-d. 상점·가격 실시간 제어
   ============================================================ */
const SHOP_BASE = [
  { id: "removeads", name: "강제 광고 제거 패스", desc: "5판마다 나오는 전면 광고를 끕니다", coin: 0, krw: 1500, cashOnly: true, badge: "패스" },
  { id: "pass", name: "퀴즈 패스 프리미엄", desc: "프리미엄 보상 10단계 해금", coin: 0, krw: 3500, cashOnly: true, badge: "패스" },
  { id: "syll1", name: "음절 공개권 1개", desc: "정답 한 글자를 공개해요", coin: 250, krw: 900, ad: "syll" },
  { id: "syll5", name: "음절 공개권 5개", desc: "정답 한 글자를 공개해요", coin: 900, krw: 1100, ad: "syll" },
  { id: "remove5", name: "오답 절반 제거권 5개", desc: "4지선다 오답 2개를 지워요", coin: 900, krw: 1100, ad: "remove" },
  { id: "meaning5", name: "뜻 힌트권 5개", desc: "해설을 먼저 볼 수 있어요", coin: 800, krw: 1000 },
  { id: "time5", name: "시간 +5초 연장 5개", desc: "1:1 대결에서 시간을 늘려요", coin: 750, krw: 1000 },
  { id: "double3", name: "점수 2배 3개", desc: "1:1 대결 한 판 점수를 2배로", coin: 900, krw: 1000 },
  { id: "shield2", name: "연속 출석 보호권 2개", desc: "하루 걸러도 출석이 이어져요", coin: 650, krw: 900 },
  { id: "theme-paper", name: "테마 · 종이와 먹", desc: "담백한 종이 질감 스킨", coin: 3000, krw: 1500 },
  { id: "summon_ticket", name: "희귀 이상 소환권 1개", desc: "희귀·에픽·전설·초월 캐릭터 소환", coin: 300, krw: 1900, badge: "소환" },
  { id: "char_epic", name: "에픽 캐릭터 소환", desc: "에픽 등급 캐릭터 1종 즉시 해금", coin: 0, krw: 2900, cashOnly: true },
  { id: "char_legend", name: "전설 캐릭터 소환", desc: "전설 등급 캐릭터 1종 즉시 해금", coin: 0, krw: 5900, cashOnly: true },
  { id: "char_myth", name: "초월 캐릭터 소환", desc: "초월 등급 캐릭터 1종 즉시 해금", coin: 0, krw: 9900, cashOnly: true },
  /* v1.5.4 — 초월권 5종과 캐릭터 레벨업(현금) */
  { id: "ticket1", name: "1성 초월권", desc: "1성 → 2성 초월", coin: 800, krw: 2900, badge: "초월" },
  { id: "ticket2", name: "2성 초월권", desc: "2성 → 3성 초월", coin: 1200, krw: 3900, badge: "초월" },
  { id: "ticket3", name: "3성 초월권", desc: "3성 → 4성 초월", coin: 1700, krw: 4900, badge: "초월" },
  { id: "ticket4", name: "4성 초월권", desc: "4성 → 5성 초월", coin: 2300, krw: 5900, badge: "초월" },
  { id: "ticket5", name: "5성 초월권", desc: "5성 → 6성 초월", coin: 3000, krw: 7900, badge: "초월" },
  { id: "char_levelup", name: "캐릭터 레벨업(현금)", desc: "캐릭터를 바로 1레벨 올려요", coin: 0, krw: 1200, cashOnly: true }
];

function shopRows() {
  const cfg = Array.isArray(state.config.shop) && state.config.shop.length ? state.config.shop : [];
  const map = {};
  cfg.forEach((x) => { if (x && x.id) map[x.id] = x; });
  return SHOP_BASE.map((b, i) => {
    const r = map[b.id] || {};
    const legacyCoin = typeof r.coinPrice === "number" ? r.coinPrice : (typeof r.price === "number" && (r.currency === "coin") ? r.price : null);
    const legacyKrw = typeof r.price === "number" && (r.currency === "krw" || !r.currency) ? r.price : null;
    return {
      id: b.id, name: r.name || b.name, desc: r.desc || b.desc,
      coin: typeof r.coin === "number" ? r.coin : (legacyCoin !== null ? legacyCoin : b.coin),
      krw: typeof r.krw === "number" ? r.krw : (legacyKrw !== null && legacyKrw > 100 ? legacyKrw : b.krw),
      cashOnly: r.cashOnly != null ? !!r.cashOnly : !!b.cashOnly,
      ad: r.ad || b.ad || "",
      badge: r.badge || b.badge || "", order: typeof r.order === "number" ? r.order : i + 1,
      active: r.active !== false
    };
  }).sort((a, b) => a.order - b.order);
}

function renderShopConfig() {
  const rows = shopRows().map((r, i) => `
    <tr data-id="${r.id}">
      <td class="id">${esc(r.id)}</td>
      <td><input type="text" class="mini-in" data-f="name" value="${esc(r.name)}"></td>
      <td><input type="number" class="mini-in" data-f="coin" value="${num(r.coin, 0)}" ${r.cashOnly ? "disabled" : ""}></td>
      <td><input type="number" class="mini-in" data-f="krw" value="${num(r.krw, 0)}"></td>
      <td>${r.cashOnly ? '<span class="chip blue">현금 전용</span>' : (r.ad ? '<span class="chip green">광고 가능</span>' : '<span class="chip">코인·현금</span>')}</td>
      <td><input type="text" class="mini-in" data-f="badge" value="${esc(r.badge)}" placeholder="할인"></td>
      <td><input type="number" class="mini-in" data-f="order" value="${num(r.order, i + 1)}"></td>
      <td><input type="checkbox" data-f="active" ${r.active ? "checked" : ""}></td>
    </tr>`).join("");
  return `
  <div class="card">
    <h2>상점·가격 <span class="chip">config/app.shop</span></h2>
    <div class="desc">코인 가격과 현금(원화) 가격을 <b>함께</b> 조정합니다. 패스와 에픽·전설·초월 캐릭터는 현금 전용(코인 칸 잠김)이고, 나머지 아이템은 코인·현금 둘 다 팔 수 있어요. 음절·오답 아이템은 앱에서 보상형 광고로도 1개씩 받습니다.</div>
    <table class="table" style="margin-top:12px">
      <thead><tr><th>상품 ID</th><th>이름</th><th>코인</th><th>현금(₩)</th><th>결제 방식</th><th>배지</th><th>순서</th><th>판매</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="btns" style="margin-top:14px"><button class="btn primary" data-act="shopcfg:save">상점 설정 저장</button>
      <button class="btn ghost" data-act="shopcfg:reset">기본값으로</button></div>
  </div>`;
}

async function saveShopConfig() {
  if (!guardWrite()) return;
  const rows = $$("#view tr[data-id]");
  const shop = [];
  rows.forEach((tr) => {
    const get = (f) => tr.querySelector(`[data-f="${f}"]`);
    shop.push({
      id: tr.dataset.id,
      name: String(get("name").value || "").trim(),
      coin: Math.max(0, Number(get("coin").value) || 0),
      krw: Math.max(0, Number(get("krw").value) || 0),
      cashOnly: !!get("coin").disabled,
      badge: String(get("badge").value || "").trim(),
      order: Number(get("order").value) || 99,
      active: !!get("active").checked
    });
  });
  const before = clone(state.config.shop || []);
  try {
    await setDoc(doc(db, "config", "app"), { shop, updatedAt: serverTimestamp(), updatedBy: state.user.email }, { merge: true });
    state.config.shop = shop;
    await logAudit({ action: "shop.update", target: "config/app", docPath: "config/app", label: `상점 ${shop.filter(s => s.active).length}종 판매`, before, after: shop });
    toast("상점 설정을 저장했어요", "ok");
    render();
  } catch (e) { toast("저장하지 못했어요: " + (e.message || e), "bad"); }
}

async function saveRevenue() {
  if (!guardWrite()) return;
  const view = $("#view");
  const ecpm = {
    banner: Math.max(0, Number(view.querySelector("#ecpmBanner").value) || 0),
    interstitial: Math.max(0, Number(view.querySelector("#ecpmInter").value) || 0),
    rewarded: Math.max(0, Number(view.querySelector("#ecpmReward").value) || 0)
  };
  const before = clone((state.config && state.config.revenue) || {});
  try {
    await setDoc(doc(db, "config", "app"), { revenue: { ecpm }, updatedAt: serverTimestamp(), updatedBy: state.user.email }, { merge: true });
    state.config.revenue = { ecpm };
    await logAudit({ action: "config.revenue", target: "config/app", docPath: "config/app", label: `광고 단가 배너 ${ecpm.banner} · 전면 ${ecpm.interstitial} · 보상형 ${ecpm.rewarded}`, before, after: { ecpm } });
    toast("광고 단가를 저장했어요", "ok");
    render();
  } catch (e) { toast("저장하지 못했어요: " + (e.message || e), "bad"); }
}

/* ============================================================
   10. 오류 제보함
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
   11. 푸시·CRM
   ============================================================ */
const SEGMENTS = {
  all: { label: "전체", topic: "all_users", desc: "모든 사용자" },
  inactive: { label: "3일 이상 미접속", topic: "inactive_users", desc: "복귀 유도 캠페인" },
  today_incomplete: { label: "오늘 미완료", topic: "daily_quiz", desc: "오늘의 10문제를 아직 안 끝낸 사용자" }
};

function renderPush() {
  const c = state.crm;
  const rows = state.campaigns.map((x) => `<tr>
      <td><div class="q">${esc(x.title || "")}</div>${x.titleB ? `<div class="id">B: ${esc(x.titleB)}</div>` : ""}</td>
      <td>${esc(x.body || "")}</td>
      <td><span class="chip blue">${esc((SEGMENTS[x.segment] || {}).label || x.segment || "전체")}</span></td>
      <td class="muted">${esc(x.scheduledAt || "즉시")}</td>
      <td><span class="chip ${x.status === "sent" ? "green" : x.status === "scheduled" ? "amber" : ""}">${esc(x.status || "준비")}</span></td>
      <td class="muted">${fmtTime(x.createdAt)}</td>
    </tr>`).join("");

  return `
  <div class="card">
    <h2>푸시 캠페인 <span class="chip">Firebase Cloud Messaging</span></h2>
    <div class="desc">예약 시각·세그먼트·A/B 제목까지 여기서 설계하고 <b>push_campaigns</b>에 이력을 남깁니다. Spark(무료) 플랜에서는 서버 키를 앱/웹에 둘 수 없어, 실제 발송은 콘솔 캠페인에서 대상 토픽을 골라 게시합니다(Payload 복사 제공).</div>
    <div class="formrow" style="margin-top:14px">
      <label class="fld"><span>제목 A</span><input type="text" id="crmTitleA" value="${esc(c.titleA)}" placeholder="오늘의 10문제가 도착했어요"></label>
      <label class="fld"><span>제목 B (A/B, 선택)</span><input type="text" id="crmTitleB" value="${esc(c.titleB)}" placeholder="3분이면 끝나요, 지금 풀어 볼까요?"></label>
    </div>
    <label class="fld"><span>본문</span><textarea id="crmBody" rows="3" placeholder="지금 열고 3분이면 끝나요. 연속 출석도 이어가세요!">${esc(c.body)}</textarea></label>
    <div class="formrow">
      <label class="fld"><span>세그먼트</span>
        <select id="crmSegment">
          ${Object.entries(SEGMENTS).map(([k, v]) => `<option value="${k}" ${c.segment === k ? "selected" : ""}>${v.label} — ${v.desc}</option>`).join("")}
        </select>
      </label>
      <label class="fld"><span>예약 시각(선택)</span><input type="datetime-local" id="crmWhen" value="${esc(c.when)}">
        <div class="hint">비우면 즉시 발송용 캠페인으로 저장됩니다.</div></label>
    </div>
    <div style="margin-top:12px">
      <label class="switch"><input type="checkbox" id="crmAb" ${c.ab ? "checked" : ""}><span class="tg"><i></i></span><span class="lb">제목 A/B 테스트 사용</span></label>
    </div>
    <div class="btns" style="margin-top:14px">
      <button class="btn primary" data-act="push:build">Payload 만들고 예약 저장</button>
      <a class="btn" href="${CONSOLE}/messaging" target="_blank" rel="noopener">FCM 콘솔 열기 ↗</a>
    </div>
    <div id="pushOut" style="margin-top:14px"></div>
  </div>

  <div class="card">
    <h2>캠페인 이력 <span class="chip">push_campaigns</span></h2>
    <div class="tblwrap" style="margin-top:10px"><table class="tbl">
      <thead><tr><th>제목</th><th>본문</th><th>세그먼트</th><th>예약</th><th>상태</th><th>만든 시각</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="6"><div class="emptybox"><div class="t">아직 만든 캠페인이 없어요</div></div></td></tr>'}</tbody></table></div>
  </div>`;
}
function bindCrmForm() { /* 저장 시점에 읽는다 */ }

async function buildPush() {
  if (!guardWrite()) return;
  const titleA = $("#crmTitleA").value.trim();
  const titleB = $("#crmTitleB").value.trim();
  const body = $("#crmBody").value.trim();
  const segment = $("#crmSegment").value;
  const when = $("#crmWhen").value;
  const ab = $("#crmAb").checked;
  if (!titleA || !body) { toast("제목과 본문을 입력해 주세요", "bad"); return; }
  if (ab && !titleB) { toast("A/B 테스트를 쓰려면 제목 B도 필요해요", "bad"); return; }
  const seg = SEGMENTS[segment] || SEGMENTS.all;
  state.crm = { titleA, titleB, body, segment, when, ab, topic: seg.topic };

  const payload = {
    message: {
      topic: seg.topic,
      notification: { title: ab ? `{{${titleA}|${titleB}}}` : titleA, body },
      data: { title: titleA, body, segment, type: segment === "today_incomplete" ? "daily" : "notice" },
      android: { priority: "high", notification: { channel_id: "choseong_notice" } }
    }
  };
  $("#pushOut").innerHTML = `
    <div class="card" style="background:var(--surf2);border-color:var(--line)">
      <div style="font-size:13px;font-weight:800">FCM HTTP v1 Payload (복사해서 쓰세요)</div>
      <textarea id="pushJson" rows="10" class="mono" style="margin-top:8px">${esc(JSON.stringify(payload, null, 2))}</textarea>
      <div class="btns" style="margin-top:10px">
        <button class="btn sm" data-act="push:copy">Payload 복사</button>
        <a class="btn sm" href="${CONSOLE}/messaging" target="_blank" rel="noopener">콘솔에서 캠페인 만들기 ↗</a>
      </div>
      <div class="hint">콘솔 → Cloud Messaging → 새 캠페인 → 알림 → 제목/본문 → <b>대상: 토픽 ${esc(seg.topic)}</b> → 게시. A/B 문구는 콘솔의 A/B 테스트 실험에서 나눠 쓰세요.</div>
    </div>`;
  try {
    await addDoc(collection(db, "push_campaigns"), {
      title: titleA, titleB: ab ? titleB : "", body,
      topic: seg.topic, segment,
      scheduledAt: when || "",
      status: when ? "scheduled" : "prepared",
      channel: "choseong_notice",
      createdAt: serverTimestamp(), createdBy: state.user.email
    });
    await logAudit({
      action: "push.create", target: "push_campaigns", docPath: "",
      label: `푸시 ${seg.label} · ${titleA}`,
      before: null, after: { titleA, titleB: ab ? titleB : "", segment, when }, undoable: false
    });
    await loadCampaigns();
    toast(when ? "예약 캠페인으로 저장했어요" : "Payload를 만들고 이력을 저장했어요", "ok");
    render();
  } catch (e) {
    toast("이력 저장 실패: " + (e.message || e), "bad");
  }
}

/* ============================================================
   12. 보안·권한·백업
   ============================================================ */
function renderSystem() {
  const rows = state.admins.map((a) => {
    const email = (a.email || a.id || "").toLowerCase();
    const role = a.role || "viewer";
    return `<tr>
      <td class="id">${esc(email)}</td>
      <td>${ROLE_LABEL[role] || role}</td>
      <td>${a.virtual ? '<span class="chip green">기본 계정</span>' : fmtTime(a.updatedAt)}</td>
      <td>
        <select data-role-for="${esc(email)}" ${!can("super_admin") ? "disabled" : ""}>
          ${ROLES.map((r) => `<option value="${r}" ${role === r ? "selected" : ""}>${ROLE_LABEL[r]}</option>`).join("")}
        </select>
      </td>
      <td><button class="btn sm" data-act="role:save" data-email="${esc(email)}" ${!can("super_admin") ? "disabled" : ""}>저장</button></td>
    </tr>`;
  }).join("");

  return `
  <div class="card">
    <h2>권한 분리 (RBAC) <span class="chip">admin_users</span></h2>
    <div class="desc">
      <b>총괄 관리자</b>는 모든 메뉴(권한·백업 포함), <b>편집자</b>는 콘텐츠·설정 변경, <b>조회자</b>는 읽기만 할 수 있습니다.
      Firestore 보안 규칙도 같은 역할을 검사하므로, 역할이 없는 계정은 로그인해도 쓰기가 막힙니다.
    </div>
    <div class="tblwrap" style="margin-top:12px"><table class="tbl">
      <thead><tr><th>이메일</th><th>현재 역할</th><th>변경 시각</th><th>역할 변경</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    <div class="formrow" style="margin-top:12px">
      <label class="fld"><span>관리자 추가 (이메일)</span><input type="text" id="newAdminEmail" placeholder="someone@example.com"></label>
      <label class="fld"><span>역할</span><select id="newAdminRole">${ROLES.map((r) => `<option value="${r}" ${r === "editor" ? "selected" : ""}>${ROLE_LABEL[r]}</option>`).join("")}</select></label>
    </div>
    <div class="btns" style="margin-top:10px"><button class="btn primary" data-act="role:add">관리자 추가</button></div>
  </div>

  <div class="card">
    <h2>전체 DB 백업 · 복구 <span class="chip">JSON</span></h2>
    <div class="desc">config · questions · reports · push_campaigns · audit_logs · admin_users · stats_daily · stats_questions 를 한 파일로 내려받고, 같은 파일로 되돌립니다.</div>
    <div class="btns" style="margin-top:12px">
      <button class="btn primary" data-act="backup:download">전체 DB JSON 다운로드</button>
      <button class="btn" data-act="backup:preview">미리보기(건수)</button>
      <label class="btn ghost" style="margin:0">파일 선택<input type="file" id="restoreFile" accept=".json" hidden></label>
    </div>
    <label class="fld" style="margin-top:12px"><span>복구할 JSON 붙여넣기</span>
      <textarea id="restoreText" rows="6" class="mono" placeholder='{"collections":{"questions":{...}}}'>${esc(state.backup.text || "")}</textarea>
    </label>
    <div class="btns" style="margin-top:10px">
      <button class="btn danger" data-act="backup:restore">이 백업으로 복구</button>
      <span class="hint" style="margin:0">복구는 문서 단위로 덮어쓰며, 복구 전 상태가 감사 로그에 남습니다.</span>
    </div>
    <div id="backupOut" style="margin-top:12px">${state.backup.info || ""}</div>
  </div>

  <div class="card">
    <h2>보안 규칙 점검 <span class="chip">firestore.rules</span></h2>
    <div class="desc">저장소의 <span class="mono">firestore.rules</span> 파일이 콘솔에 게시된 규칙과 같아야 합니다.</div>
    <div class="wrap" style="margin-top:10px">
      <a class="btn sm" href="${CONSOLE}/firestore/rules" target="_blank" rel="noopener">콘솔에서 규칙 보기 ↗</a>
      <span class="chip">app: config·questions·stats 읽기/쓰기 제한</span>
      <span class="chip">admin: 역할별 쓰기</span>
    </div>
  </div>`;
}

const BACKUP_COLS = ["config", "questions", "reports", "push_campaigns", "audit_logs", "admin_users", "stats_daily", "stats_questions"];

async function buildBackup() {
  const out = { project: PROJECT, exportedAt: new Date().toISOString(), collections: {} };
  for (const col of BACKUP_COLS) {
    try {
      const snap = await getDocs(collection(db, col));
      out.collections[col] = {};
      snap.forEach((d) => { out.collections[col][d.id] = packValue(d.data()); });
    } catch (e) {
      out.collections[col] = { __error: e.message };
    }
  }
  return out;
}

async function downloadBackup() {
  const data = await buildBackup();
  const text = JSON.stringify(data, null, 1);
  const counts = Object.entries(data.collections).map(([k, v]) => `${k}:${Object.keys(v || {}).length}`).join(" · ");
  state.backup.text = text.slice(0, 200000);
  state.backup.info = `<div class="card" style="background:var(--surf2)"><div style="font-weight:800">백업 ${Math.round(text.length / 1024)}KB · ${fmtTime(new Date())}</div><div class="hint">${esc(counts)}</div></div>`;
  try {
    const blob = new Blob([text], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `choseong-quiz-backup-${todayKey()}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    toast("백업 파일을 내려받았어요", "ok");
  } catch (e) {
    toast("다운로드가 막혀 있어요 — 미리보기의 내용을 복사해 주세요", "bad");
  }
  await logAudit({ action: "backup.download", target: "/*", docPath: "", label: "전체 DB 백업 다운로드", before: null, after: { bytes: text.length }, undoable: false });
  render();
  $("#backupOut").innerHTML = state.backup.info;
}

function backupPreview() {
  const data = buildBackupSync();
  const counts = Object.entries(data.collections).map(([k, v]) => `<span class="chip">${esc(k)} ${Object.keys(v || {}).length}</span>`).join("");
  const html = `<div class="card" style="background:var(--surf2)"><div class="wrap">${counts}</div></div>`;
  state.backup.info = html;
  const box = $("#backupOut");
  if (box) box.innerHTML = html;
  else toast("미리보기는 보안·백업 메뉴에서 볼 수 있어요");
}
function buildBackupSync() {
  return {
    project: PROJECT,
    exportedAt: new Date().toISOString(),
    collections: {
      config: { app: packValue(state.config), daily_schedule: { dates: packValue(state.schedule) } },
      questions: Object.fromEntries(state.questions.filter((q) => q._remote).map((q) => [q.id, packValue(q)])),
      reports: Object.fromEntries(state.reports.map((r) => [r.id, packValue(r)])),
      push_campaigns: Object.fromEntries(state.campaigns.map((c) => [c.id, packValue(c)])),
      audit_logs: Object.fromEntries(state.audit.slice(0, 60).map((a) => [a.id, packValue(a)])),
      admin_users: Object.fromEntries(state.admins.map((a) => [a.id, packValue(a)])),
      stats_daily: Object.fromEntries(state.statsDays.map((s) => [s.id, packValue(s)])),
      stats_questions: Object.fromEntries(state.statsQuestions.map((s) => [s.id, packValue(s)]))
    }
  };
}

async function restoreBackup() {
  if (!guardWrite()) return;
  const raw = String($("#restoreText").value || "").trim();
  if (!raw) { toast("복구할 JSON을 붙여넣거나 파일을 골라 주세요", "bad"); return; }
  let data;
  try { data = JSON.parse(raw); } catch (e) { toast("JSON을 읽지 못했어요: " + e.message, "bad"); return; }
  const cols = data.collections || data;
  const names = Object.keys(cols).filter((k) => BACKUP_COLS.includes(k));
  if (!names.length) { toast("복구할 컬렉션이 없어요", "bad"); return; }
  const summary = names.map((n) => `${n} ${Object.keys(cols[n] || {}).length}`).join(" · ");
  if (!confirm(`다음 백업으로 복구할까요?\n${summary}\n\n같은 문서는 덮어씁니다.`)) return;
  let written = 0;
  try {
    for (const col of names) {
      const entries = Object.entries(cols[col] || {});
      for (let i = 0; i < entries.length; i += 400) {
        const batch = writeBatch(db);
        entries.slice(i, i + 400).forEach(([id, val]) => {
          if (val && val.__error) return;
          batch.set(doc(db, col, id), unpackValue(val));
        });
        await batch.commit();
        written += Math.min(400, entries.length - i);
      }
    }
    await logAudit({ action: "backup.restore", target: "/*", docPath: "", label: `백업 복구 ${written}문서`, before: null, after: { summary }, undoable: false });
    await bootData(true);
    toast(`${written}문서를 복구했어요`, "ok");
  } catch (e) {
    toast("복구하지 못했어요: " + (e.message || e), "bad");
  }
}

/* ---------- Timestamp 패킹 ---------- */
function packValue(v) {
  if (v == null) return v;
  if (typeof v.toDate === "function" && typeof v.seconds === "number") return { __ts: v.toDate().getTime() };
  if (Array.isArray(v)) return v.map(packValue);
  if (typeof v === "object") {
    const o = {};
    Object.keys(v).forEach((k) => { o[k] = packValue(v[k]); });
    return o;
  }
  return v;
}
function unpackValue(v) {
  if (v == null) return v;
  if (Array.isArray(v)) return v.map(unpackValue);
  if (typeof v === "object") {
    if (typeof v.__ts === "number") return Timestamp.fromMillis(v.__ts);
    const o = {};
    Object.keys(v).forEach((k) => { o[k] = unpackValue(v[k]); });
    return o;
  }
  return v;
}

/* ---------- 설정 문서 시드 ---------- */
async function seedConfig() {
  if (!guardWrite()) return;
  try {
    await setDoc(doc(db, "config", "app"), { ...defaultConfig(), updatedAt: serverTimestamp(), updatedBy: state.user.email }, { merge: true });
    const sch = await getDoc(doc(db, "config", "daily_schedule"));
    if (!sch.exists()) {
      await setDoc(doc(db, "config", "daily_schedule"), { dates: {}, updatedAt: serverTimestamp(), updatedBy: state.user.email }, { merge: true });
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
  if (!guardWrite()) return;
  const view = $("#view");
  const numOf = (n) => {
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
  const before = clone(state.config);
  const patch = {
    ads: {
      banner: chk("banner"),
      interstitial: chk("interstitial"),
      rewarded: chk("rewarded"),
      interstitialInterval: Math.max(0, numOf("interstitialInterval"))
    },
    hints: {
      dailyRewardCount: Math.max(0, numOf("dailyRewardCount")),
      rewardPerAd: Math.max(1, numOf("rewardPerAd"))
    },
    version: { latest: txt("latest"), min: txt("min"), storeUrl: txt("storeUrl") }
  };
  try {
    await setDoc(doc(db, "config", "app"), { ...patch, updatedAt: serverTimestamp(), updatedBy: state.user.email }, { merge: true });
    state.config = deepMerge(state.config, patch);
    state.configExists = true;
    await logAudit({ action: "config.ads", target: "config/app", docPath: "config/app", label: "광고·아이템·버전 설정 저장", before, after: state.config });
    toast("설정을 저장했어요", "ok");
  } catch (e) {
    toast("저장하지 못했어요: " + (e.message || e), "bad");
  }
}

async function saveNotice() {
  if (!guardWrite()) return;
  const view = $("#view");
  const get = (n) => view.querySelector(`[name="${n}"]`);
  const notice = {
    on: !!get("on").checked,
    title: String(get("title").value || "").trim(),
    body: String(get("body").value || "").trim(),
    version: String(get("version").value || "").trim()
  };
  if (notice.on && (!notice.title || !notice.body)) { toast("공지를 켜려면 제목과 본문이 필요해요", "bad"); return; }
  const before = clone(state.config.notice);
  try {
    await setDoc(doc(db, "config", "app"), { notice, updatedAt: serverTimestamp(), updatedBy: state.user.email }, { merge: true });
    state.config.notice = notice;
    await logAudit({ action: "notice.update", target: "config/app", docPath: "config/app", label: `공지 ${notice.on ? "ON" : "OFF"} · ${notice.title}`, before, after: notice });
    toast("공지를 저장했어요", "ok");
    render();
  } catch (e) {
    toast("저장하지 못했어요: " + (e.message || e), "bad");
  }
}

async function savePvpNotice() {
  if (!guardWrite()) return;
  const view = $("#view");
  const get = (n) => view.querySelector(`[name="${n}"]`);
  const pvp = {
    busyTitle: String((get("busyTitle") || {}).value || "").trim(),
    busyBody: String((get("busyBody") || {}).value || "").trim()
  };
  if (!pvp.busyTitle) { toast("대기 안내 제목을 적어 주세요", "bad"); return; }
  const before = clone(state.config.pvp || {});
  try {
    await setDoc(doc(db, "config", "app"), { pvp, updatedAt: serverTimestamp(), updatedBy: state.user.email }, { merge: true });
    state.config.pvp = pvp;
    await logAudit({ action: "pvp.notice", target: "config/app", docPath: "config/app", label: `PvP 대기 안내 · ${pvp.busyTitle}`, before, after: pvp });
    toast("PvP 대기 안내를 저장했어요", "ok");
    render();
  } catch (e) {
    toast("저장하지 못했어요: " + (e.message || e), "bad");
  }
}

async function resolveReport(id) {
  if (!guardWrite()) return;
  try {
    await setDoc(doc(db, "reports", id), { status: "done", resolvedAt: serverTimestamp(), resolvedBy: state.user.email }, { merge: true });
    await loadReports();
    render();
    toast("수정완료로 표시했어요", "ok");
  } catch (e) {
    toast("변경하지 못했어요: " + (e.message || e), "bad");
  }
}

async function saveRole(email) {
  if (!can("super_admin")) { toast("총괄 관리자만 역할을 바꿀 수 있어요", "bad"); return; }
  const sel = $$("[data-role-for]").find((x) => x.dataset.roleFor === email);
  const role = sel ? sel.value : "viewer";
  if (!ROLES.includes(role)) return;
  try {
    await setDoc(doc(db, "admin_users", email), { email, role, updatedAt: serverTimestamp(), updatedBy: state.user.email }, { merge: true });
    await loadAdmins();
    await logAudit({ action: "admin.role", target: email, docPath: "admin_users/" + email, label: `${email} → ${ROLE_LABEL[role]}`, before: null, after: { role }, undoable: false });
    toast("역할을 저장했어요", "ok");
    render();
  } catch (e) {
    toast("저장하지 못했어요: " + (e.message || e), "bad");
  }
}

async function addAdmin() {
  if (!can("super_admin")) { toast("총괄 관리자만 추가할 수 있어요", "bad"); return; }
  const email = String($("#newAdminEmail").value || "").trim().toLowerCase();
  const role = $("#newAdminRole").value;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast("이메일 형식을 확인해 주세요", "bad"); return; }
  try {
    await setDoc(doc(db, "admin_users", email), { email, role, updatedAt: serverTimestamp(), updatedBy: state.user.email }, { merge: true });
    await loadAdmins();
    await logAudit({ action: "admin.add", target: email, docPath: "admin_users/" + email, label: `${email} 추가(${ROLE_LABEL[role]})`, before: null, after: { role }, undoable: false });
    toast("관리자를 추가했어요", "ok");
    render();
  } catch (e) {
    toast("추가하지 못했어요: " + (e.message || e), "bad");
  }
}

/* ============================================================
   이벤트 위임
   ============================================================ */
document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-act]");
  if (!el) return;
  const act = el.dataset.act;

  /* 문서(초성상식 기획 · 개발 히스토리 · 릴리즈 히스토리) — 좌측 목차 클릭 → 우측 해당 위치로 스크롤 */
  if (act === "doc:jump") {
    e.preventDefault();
    const sec = document.getElementById(el.dataset.target || "");
    if (!sec) return;
    const topbar = $(".topbar");
    const off = (topbar ? topbar.getBoundingClientRect().height : 0) + 14;
    window.scrollTo({ top: Math.max(0, sec.getBoundingClientRect().top + window.scrollY - off), behavior: "smooth" });
    $$(".doctoc-i").forEach((b) => b.classList.toggle("on", b === el));
    return;
  }

  if (act === "dash:quiz") return go("quiz");
  if (act === "dash:content") return go("content");
  if (act === "dash:daily") return go("daily");
  if (act === "dash:reports") return go("reports");
  if (act === "dash:push") return go("push");
  if (act === "dash:config") return go("config");
  if (act === "dash:ops") return go("ops");
  if (act === "dash:analytics") return go("analytics");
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
      choices: null, hints: [], explanation: "", explanationFull: "", tags: [], status: "draft", addedAt: todayKey()
    };
    state.quiz.dirty = false;
    return render();
  }
  if (act === "quiz:save") { e.preventDefault(); return saveQuiz(); }
  if (act === "quiz:disable") { e.preventDefault(); const q = state.quiz.editing; return toggleStatus(q.id, statusOf(q) === "hidden" ? "published" : "hidden"); }
  if (act === "quiz:cancel") { e.preventDefault(); state.quiz.editing = null; state.quiz.dirty = false; return render(); }
  if (act === "quiz:seed") { e.preventDefault(); return seedBundle(); }
  if (act === "quiz:more") { state.quiz.limit += 40; return render(); }

  /* 콘텐츠 검수 */
  if (act === "content:status") { e.preventDefault(); return toggleStatus(el.dataset.id, el.dataset.status); }
  if (act === "content:go") return go("content");

  /* 감사·롤백 */
  if (act === "audit:restore") return restoreAudit(el.dataset.id);
  if (act === "audit:diff") return showDiff(el.dataset.id);
  if (act === "audit:close") { const box = $("#diffBox"); if (box) box.remove(); return; }

  /* 데일리 */
  if (act === "daily:add") {
    const d = state.daily;
    if (d.selected.length >= 10) { toast("10문제까지 고를 수 있어요"); return; }
    if (d.selected.indexOf(el.dataset.id) < 0) d.selected.push(el.dataset.id);
    return render();
  }
  if (act === "daily:remove") { state.daily.selected.splice(Number(el.dataset.i), 1); return render(); }
  if (act === "daily:save") return saveDaily();
  if (act === "daily:clear") { state.daily.selected = []; return render(); }
  if (act === "daily:auto") {
    const pool = state.questions.filter((q) => q.status === "published").slice();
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

  /* 배포·점검 */
  if (act === "ops:save") return saveOps("maintenance");
  if (act === "ops:version") return saveOps("version");
  if (act === "ops:flags") return saveOps("flags");
  if (act === "ops:ads") return saveOps("ads");

  /* 설정·공지 */
  if (act === "config:save") return saveConfig();
  if (act === "notice:save") return saveNotice();
  if (act === "pvp:save") {
    if ($("#view").querySelector('[name="waitSec"]')) return savePvp();
    return savePvpNotice();
  }
  if (act === "users:reload") return loadUsers();
  if (act === "users:search") { state.userQuery = String(($('#view [name="userq"]') || {}).value || ""); return render(); }
  if (act === "users:grant") return grantUser(el.dataset.id, el.dataset.kind);
  if (act === "users:gmail") {
    const u = (state.users || []).find((x) => x.uid === el.dataset.id);
    if (!u) return;
    return openGmail(u.email || "", "[제이씨랩] 초성상식 안내", (u.nick || "이용자") + "님 안녕하세요.\n\n");
  }
  if (act === "users:letters") return go("letters");
  if (act === "letters:send") return sendLetterFromForm();
  if (act === "rev:save") return saveRevenue();
  /* v1.5.4 이탈·수익화 — 단위·기간 */
  if (act === "an:unit") return analyticsSetUnit(el.dataset.v);
  if (act === "an:preset") return analyticsSetPreset(el.dataset.v);
  if (act === "an:apply") return analyticsApplyRange();
  if (act === "an:saveRemove") return saveAppRemove();
  if (act === "letters:del") return deleteLetter(el.dataset.id);
  if (act === "letters:gmail") {
    const l = letters().find((x) => x.id === el.dataset.id);
    if (!l) return;
    const to = (l.target && l.target.email) || "";
    return openGmail(to, "[제이씨랩] " + (l.title || ""), String(l.body || "").replace(/<br>/g, "\n"));
  }
  if (act === "letters:gmailNew") {
    const view = $("#view");
    const to = String(view.querySelector("#ltEmail").value || "").trim();
    const title = String(view.querySelector("#ltTitle").value || "").trim();
    const body = String(view.querySelector("#ltBody").value || "").trim();
    return openGmail(to, "[제이씨랩] " + (title || "초성상식 안내"), body);
  }
  if (act === "users:reset") return resetUserNick(el.dataset.id);
  if (act === "users:block") return blockUser(el.dataset.id, el.dataset.blocked !== "1");
  if (act === "shopcfg:save") return saveShopConfig();
  if (act === "shopcfg:reset") { state.config.shop = []; return render(); }
  if (act === "notice:off") {
    if (!guardWrite()) return;
    try {
      const before = clone(state.config.notice);
      await setDoc(doc(db, "config", "app"), { notice: { on: false }, updatedAt: serverTimestamp() }, { merge: true });
      state.config.notice.on = false;
      await logAudit({ action: "notice.update", target: "config/app", docPath: "config/app", label: "공지 팝업 끄기", before, after: { ...before, on: false } });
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

  /* 대량 업로드 */
  if (act === "bulk:parse") {
    const text = $("#bulkText").value;
    const parsed = parseBulk(text);
    if (parsed.errors.length) { toast(parsed.errors[0], "bad"); return; }
    if (!parsed.rows.length) { toast("읽은 행이 없어요", "bad"); return; }
    state.bulk.raw = text;
    state.bulk.status = $("#bulkStatus").value;
    state.bulk.results = analyzeBulk(parsed.rows, state.bulk.status);
    const bad = state.bulk.results.filter((r) => r.level === "bad").length;
    const ok = state.bulk.results.filter((r) => r.level === "ok").length;
    toast(`${parsed.rows.length}행 검사 완료 · 등록 가능 ${ok} · 제외 ${bad + (state.bulk.results.length - ok - bad)}`, ok ? "ok" : "bad");
    state.bulk.parsed = parsed;
    return render();
  }
  if (act === "bulk:sample") {
    const text = 'id,category,question,answer,answerMode,difficulty,choices,explanation,tags\nHIS-9001,역사,조선을 건국한 인물은 누구인가요?,이성계,choseong,2,,1392년 조선을 세웠다.,조선\nSCI-9001,과학·자연,물의 화학식은 무엇인가요?,H2O,choice,1,CO2|H2O|O2|NaCl,수소 두 개와 산소 한 개로 이루어진다.,화학';
    const box = $("#bulkText");
    if (box) box.value = text;
    return;
  }
  if (act === "bulk:register") return bulkRegister();

  /* 백업 */
  if (act === "backup:download") return downloadBackup();
  if (act === "backup:preview") return backupPreview();
  if (act === "backup:restore") return restoreBackup();
  if (act === "role:save") return saveRole(el.dataset.email);
  if (act === "role:add") return addAdmin();
});

document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.id === "qSearch") { state.quiz.search = t.value; state.quiz.limit = 40; renderListOnly(); }
  if (t.id === "dailySearch") {
    state.daily.pick = t.value;
    render();
    setTimeout(() => { const s = $("#dailySearch"); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }, 0);
  }
  if (t.id === "dailyDate") { state.daily.date = t.value; state.daily.selected = (state.schedule[t.value] || []).slice(0, 10); render(); }
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "qCat") { state.quiz.category = t.value; render(); }
  if (t.id === "qLevel") { state.quiz.level = t.value; render(); }
  if (t.id === "qStatus") { state.quiz.status = t.value; render(); }
  if (t.id === "qRemote") { state.quiz.onlyRemote = t.checked; render(); }
  if (t.id === "dailyDate") { state.daily.date = t.value; state.daily.selected = (state.schedule[t.value] || []).slice(0, 10); render(); }
  if (t.id === "bulkFile" && t.files && t.files[0]) {
    const f = t.files[0];
    const reader = new FileReader();
    reader.onload = () => {
      const box = $("#bulkText");
      if (box) box.value = String(reader.result || "");
      toast(`${f.name} 읽었어요 · 검사하기를 눌러 주세요`, "ok");
    };
    reader.readAsText(f);
  }
  if (t.id === "bulkStatus") { state.bulk.status = t.value; }
  if (t.id === "restoreFile" && t.files && t.files[0]) {
    const reader = new FileReader();
    reader.onload = () => {
      const box = $("#restoreText");
      if (box) box.value = String(reader.result || "");
      toast("백업 파일을 읽었어요 · 복구 버튼을 눌러 주세요", "ok");
    };
    reader.readAsText(t.files[0]);
  }
});

/* ============================================================
   문서 — 초성상식 기획 · 개발 히스토리 · 릴리즈 히스토리
   ------------------------------------------------------------
   · 데이터는 js/docs-data.js (DOCS_DATA) 한 곳에만 있다.
   · 좌측 목차(.doctoc) + 우측 본문(.docbody) 2단.
     목차 클릭 → 해당 섹션으로 스크롤 + 활성 표시, 스크롤에 따라 활성 항목이 따라온다.
   · 좁은 화면(<=900px)에서는 목차가 위쪽 가로 스크롤 칩 줄로 바뀐다.
   ============================================================ */
function docId(v) {
  return String(v == null ? "" : v).toLowerCase().replace(/^v/, "").replace(/[^0-9a-z]+/g, "-").replace(/^-+|-+$/g, "");
}
function docInline(s) {
  return esc(String(s == null ? "" : s))
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replace(/`(.+?)`/g, "<code>$1</code>");
}
function docBlocks(blocks) {
  return (blocks || []).map((b) => {
    if (!b) return "";
    if (b.h) return `<h3 class="doc-h">${docInline(b.h)}</h3>`;
    if (b.p) return `<p class="doc-p">${docInline(b.p)}</p>`;
    if (b.list) return `<ul class="doc-list">${b.list.map((x) => `<li>${docInline(x)}</li>`).join("")}</ul>`;
    if (b.kv) return `<div class="doc-kv">${b.kv.map((r) => `<div class="doc-kv-row"><div class="doc-kv-k">${docInline(r[0])}</div><div class="doc-kv-v">${docInline(r[1])}</div></div>`).join("")}</div>`;
    if (b.table) {
      const head = (b.table.head || []).map((h) => `<th>${docInline(h)}</th>`).join("");
      const rows = (b.table.rows || []).map((r) => `<tr>${r.map((c) => `<td>${docInline(c)}</td>`).join("")}</tr>`).join("");
      return `<div class="tblwrap doc-tbl"><table class="tbl"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
    }
    if (b.note) return `<div class="doc-note">${docInline(b.note)}</div>`;
    return "";
  }).join("");
}
function docShell({ eyebrow, title, intro, toc, body }) {
  return `
  <div class="doc-head card">
    <div class="doc-eyebrow">${esc(eyebrow || "")}</div>
    <h2>${esc(title || "")}</h2>
    <p class="desc">${docInline(intro || "")}</p>
  </div>
  <div class="docwrap">
    <nav class="doctoc" aria-label="목차">
      <div class="doctoc-t">목차</div>
      <div class="doctoc-list">
        ${toc.map((t, i) => `<button type="button" class="doctoc-i${i === 0 ? " on" : ""}" data-act="doc:jump" data-target="${esc(t.id)}" title="${esc(t.label || "")}">${t.badge ? `<span class="doctoc-n">${esc(t.badge)}</span>` : ""}<span class="doctoc-l">${esc(t.label || "")}</span></button>`).join("")}
      </div>
    </nav>
    <div class="docbody">${body}</div>
  </div>`;
}
function docVersionSection(id, v) {
  return `<section class="card docsec" id="${esc(id)}" data-docsec>
    <div class="docsec-h"><span class="docsec-ver">${esc(v.version || v.ver || "")}</span><h2>${esc(v.title || "")}</h2></div>
    <div class="docsec-meta">${esc(v.date || "")}${v.kind ? " · " + esc(v.kind) : ""}</div>
    ${docBlocks([{ list: v.changes || [] }])}
  </section>`;
}

function renderPlan() {
  const D = (DOCS_DATA && DOCS_DATA.plan) || { sections: [] };
  const secs = D.sections || [];
  const body = secs.map((s) => `
    <section class="card docsec" id="${esc(s.id)}" data-docsec>
      <div class="docsec-h">${s.num ? `<span class="docsec-num">${esc(s.num)}</span>` : ""}<h2>${esc(s.title || "")}</h2></div>
      ${s.lead ? `<p class="docsec-lead">${docInline(s.lead)}</p>` : ""}
      ${docBlocks(s.blocks)}
    </section>`).join("");
  const toc = secs.map((s) => ({ id: s.id, badge: s.num, label: s.title }));
  return docShell({ eyebrow: `PLANNING · 최종 갱신 ${DOCS_DATA.updatedAt || ""}`, title: "초성상식 기획", intro: D.intro, toc, body });
}

function renderDevHistory() {
  const D = (DOCS_DATA && DOCS_DATA.dev) || { items: [] };
  const items = D.items || [];
  const body = items.map((v) => docVersionSection("dev-" + docId(v.version), v)).join("");
  const toc = items.map((v) => ({ id: "dev-" + docId(v.version), badge: v.version, label: v.short || v.title || "" }));
  return docShell({ eyebrow: `DEV HISTORY · 스토어 출시 전 · 최종 갱신 ${DOCS_DATA.updatedAt || ""}`, title: "개발 히스토리", intro: D.intro, toc, body });
}

function renderReleaseHistory() {
  const D = (DOCS_DATA && DOCS_DATA.release) || { versions: [] };
  const versions = D.versions || [];
  const toc = [
    { id: "rel-notice", label: "출시 안내" },
    { id: "rel-rules", label: "버전 규칙" }
  ];
  if (versions.length) versions.forEach((v) => toc.push({ id: "rel-" + docId(v.version), badge: v.version, label: v.short || v.title || "" }));
  else toc.push({ id: "rel-list", label: "릴리즈 내역" });

  const notice = `<section class="card docsec" id="rel-notice" data-docsec>
    <div class="docsec-h"><h2>출시 안내</h2></div>
    ${D.pending ? `<div class="doc-pending"><div class="t">${esc(D.pendingTitle || "스토어 출시 전입니다")}</div><div class="s">${docInline(D.pendingBody || "")}</div></div>` : `<p class="doc-p">${docInline(D.intro || "")}</p>`}
  </section>`;

  const rules = `<section class="card docsec" id="rel-rules" data-docsec>
    <div class="docsec-h"><h2>버전 규칙</h2></div>
    <p class="doc-p">${docInline(D.rulesLead || "")}</p>
    ${docBlocks([{ list: D.rules || [] }, ...(D.rulesTable ? [{ table: D.rulesTable }] : [])])}
  </section>`;

  const list = versions.length
    ? versions.map((v) => docVersionSection("rel-" + docId(v.version), v)).join("")
    : `<section class="card docsec" id="rel-list" data-docsec>
        <div class="docsec-h"><h2>릴리즈 내역</h2></div>
        <div class="emptybox"><div class="t">아직 스토어 배포 전입니다</div><div class="s">1.0.0 첫 배포가 끝나면 이곳에 1.0.0부터 버전별 수정 내역이 쌓입니다.</div></div>
      </section>`;

  return docShell({ eyebrow: `RELEASE HISTORY · 최종 갱신 ${DOCS_DATA.updatedAt || ""}`, title: "릴리즈 히스토리", intro: D.intro, toc, body: notice + rules + list });
}

/* 좌측 목차 활성 표시 — 스크롤에 따라 지금 보고 있는 섹션을 따라간다 */
function bindDocView() {
  const wrap = $("#view .docwrap");
  if (!wrap) return;
  const items = $$(".doctoc-i", wrap);
  const secs = $$("[data-docsec]", wrap);
  if (!items.length || !secs.length) return;
  const setOn = (id) => items.forEach((b) => b.classList.toggle("on", b.dataset.target === id));
  let ticking = false;
  const spy = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      if (!document.body.contains(wrap)) return;
      const topbar = $(".topbar");
      const off = (topbar ? topbar.getBoundingClientRect().height : 0) + 24;
      let cur = secs[0].id;
      secs.forEach((s) => { if (s.getBoundingClientRect().top <= off + 2) cur = s.id; });
      if ((window.innerHeight + window.scrollY) >= (document.documentElement.scrollHeight - 4)) cur = secs[secs.length - 1].id;
      setOn(cur);
    });
  };
  window.__docSpy = spy;
  window.addEventListener("scroll", spy, { passive: true });
  spy();
}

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
      <td>${statusChip(q.status)}${q._remote ? ' <span class="chip green">원격</span>' : ' <span class="chip">번들</span>'}</td>
      <td><button class="btn sm" data-act="quiz:edit" data-id="${esc(q.id)}">수정</button></td>
    </tr>`).join("") || '<tr><td colspan="6"><div class="emptybox"><div class="t">조건에 맞는 문항이 없어요</div></div></td></tr>';
}

/* 시작 */
if (!Q) console.warn("question-tools.js 없음 — 초성 자동 생성/검증을 쓸 수 없습니다.");
if (!V) console.warn("variants.js 없음 — 무한 변형 미리보기를 쓸 수 없습니다.");
window.__choseongAdmin = {
  state, go, bootData, can,
  docs: DOCS_DATA,
  test: {
    docId, docInline, docBlocks,
    parseBulk, analyzeBulk, funnelOf, rankQuestions, buildBackupSync, packValue, unpackValue,
    statusOf, similarity, normText, deepMerge, defaultConfig, statsRange, letterTarget,
    /* v1.5.4 — 기간·단위(일별·월별·연도별) · 전환율 · 리텐션 · 스테이지 · 성장 · 앱 삭제 */
    analyticsPeriod, statsIn, groupStats, bucketOf, bucketLabel, shiftDay, daysBetween,
    conversionOf, retentionOf, userSeen, stageStats, stageTotals, growthStats, appRemoveOf,
    revenueOf, purchasesIn, tsDay,
    /* v1.7.6 — 실시간 동시 접속 · 누적 설치 · 미접속 14개 구간 */
    tsMs, presenceOnline, installTotal, dormantOf, DORMANT_BUCKETS, PRESENCE_WINDOW_MS, PLAY_CONSOLE
  }
};
