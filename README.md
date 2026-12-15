# 초성상식 (Choseong Quiz) v1.5.5

초성 퀴즈와 4지선다로 매일 10문제를 푸는 상식 게임입니다.
**웹 게임 한 벌**이 `app/src/main/assets/www` 안에 들어 있고, 안드로이드 앱은 그 웹 게임을
WebView로 감싼 껍데기입니다. 그래서 같은 소스가 ①브라우저에서 바로 돌고 ②APK 안에서도 그대로 돕니다.

- 앱 이름: **초성상식** · 패키지: `com.jclab.choseongquiz` · 스토어 버전 **1.0.0 (versionCode 1)** · 화면 표기 **v1.5.5**
- 문제은행: **1,000문항** (초성형 763 · 4지선다 237) — 1~10레벨 × 주제 5종 × 20문항, **오프라인에서도 그대로 동작** + 확장 팩 **200문항**(Lv.11~12) 백그라운드 프리페치
- **절대 마르지 않는 무한 출제**: 신규 문항 → 유형 자동 교차 변형(초성 ↔ 4지선다), 스테이지는 1, 2, 3, … 끝없이
- Firebase: Analytics · Crashlytics · Cloud Messaging(FCM) · Firestore(원격 설정/퀴즈/오류 제보/통계)
- **v1.5.5 홈 퀵메뉴·여백 · 캐릭터 도감 분리 · 캐릭터 이름/전적 · 레벨업 밸런스 (APK 재빌드 없음)** — 박종철 님 실기기 피드백(#6067)과 추가 지시(#6079·#6104·#6113·#6128·#6139·#6147)를 웹 에셋만 고쳐 반영했습니다. ①**홈 왼쪽 위 퀵메뉴 6종**: 아래 타일의 `퀴즈 패스`를 위로 올리고 `캐릭터`를 더해 `편지함·가방·출석보상·퀴즈패스·상점·캐릭터` 6개를 **2열×3줄 컴팩트 그리드**(38×40px, 간격 6px, `left:12px`)로 묶었습니다. 세로로 벌어져 프로필 `Lv.` 배지·지도에 붙어 보이던 간격을 없애고(`top:16px`), 아이콘을 16px로 줄여 `443`·`D1`·`Lv.1` 배지가 **버튼 바깥 모서리**에 걸치게 해 가방 그림을 가리지 않습니다. 아래 타일은 **`단어 도감 · 오답노트 · 내 등급` 3칸**(`repeat(3,1fr)`). ②**겹침 정리**: `게임 시작` 버튼(3D 립 5px)과 아래 3칸 사이를 **18px**(보이는 간격 13px)로, 아래 타일 줄도 **14px** 띄워 배지(`top:-7px`)까지 겹치지 않게 했습니다. 홈 무스크롤은 412×915·412×855(배너)·412×800·412×749·360×780·360×680 실측에서 유지(`scrollHeight == clientHeight`). ③**새 화면 `캐릭터 도감`(#6079)**: 프로필에 있던 40종 그리드를 독립 화면으로 옮기고 등급(노멀·희귀·에픽·전설·초월)별 구역·해금 수·**보유/미보유·조각 진행률·★성급·Lv**를 한눈에 보여 줍니다. 칸을 누르면 상세 시트에서 장착·성장 이동·조각 완성. 프로필에는 계정·전적 지표·**내 캐릭터 요약 + `캐릭터 성장`·`캐릭터 도감` 바로가기**만 남겼습니다. ④**#6113 갱신 버그**: 예전 프로필 셀이 `unlockLevel > level`로만 잠금을 판정해 소환·조각으로 해금했거나 레벨업한 값이 묻히던 문제를, 도감의 모든 칸이 `Store.charState(id)`의 최신 `unlocked·star·lv·shards`를 직접 읽게 바꿔 고쳤습니다(`render()`·재진입 모두 즉시 반영). ⑤**#6128 캐릭터 이름**: `S.charNames` + `Store.setCharName()`을 추가하고 `Store.charState(id).name`이 지은 이름을 돌려주게 했습니다. 캐릭터 성장 이름 옆 **연필 버튼 → 시트 입력**(최대 8자, 빈 칸이면 기본 이름 복원), 도감·프로필·장착 토스트에 모두 반영. ⑥**#6139·#6147 캐릭터별 전적**: `S.charStats`에 판수·정답·최고 콤보·1:1 전적·누적 코인·최고 점수와 **레벨별(판수·클리어·정답률)·주제별(판수·정답률·주력 주제)** 기록을 누적하고, 캐릭터 성장에 **6지표 그리드 + 레벨별·주제별·1:1 3줄 카드**로 표시합니다(퀴즈 완료·PvP 완료 시 장착 캐릭터에 자동 적립). ⑦**#6104 레벨업 밸런스**: 코인 비용을 `20+8×Lv` → **`100+50L+3L²`**(Lv.1 153 · Lv.10 900 · Lv.20 2,300 · Lv.40 6,900 · Lv.60 13,900 · Lv.80 23,300)로 올려 고레벨일수록 코인 부담이 커지게 했습니다(₩1,200 현금·하루 5회 광고의 가치 유지). ⑧**곁다리 수정**: 프로필 티어 칩이 클래스명 불일치(`.pfr-tier` vs `.pf-tier`)로 스타일 없이 보이던 것을 바로잡았습니다. ⑨**동기화**: `users` 동기화 payload에 `charNames`·`charStats`를(값이 있을 때만) 싣고 `firestore.rules`의 `users` `hasOnly` 목록에 두 필드를 추가했습니다 — **콘솔에서 `firestore.rules`를 한 번 게시해야** 두 값이 DB에 저장됩니다(게시 전에도 이름·전적은 기기에 저장됨). 웹 자산 쿼리는 바뀐 `app.css`·`home-game.css`·`screens`·`app`·`store`·`quiz`·`pvp`·`auth`만 `?v=1.5.5`(문제 팩 태그 `APP_VERSION_TAG`는 1.5.1 유지). 검증: `test_web` 219/219 · `test_play` 447/447 · `test_gameplay` 350/350 · `test_design` 72/72 통과.
- **v1.5.4 캐릭터 성장(1~6성) · 스테이지 시간제한 · 드랍 · XP 곡선 (APK 재빌드 없음)** — 박종철 님 요청(#5609·#5619·#5644·#5649·#5664·#5669·#5679)과 버그·추가 지시(#5721·#5730·#5741·#5747·#5762)를 웹 에셋만 고쳐 반영했습니다. ①**캐릭터 1~6성·레벨 1~100**: 등급별 시작→최대 성급(노멀 1→1 · 희귀 1→3 · 에픽 1→4 · 전설 2→5 · 초월 3→6), 성급별 레벨 상한 20/40/60/80/100/100(6성은 100 유지 + **6성 진급 보너스** 점수 +10%p·코인 +10%p·+2초). 모든 캐릭터가 **점수% · 코인% · +시간(초)** 3축을 가지며 레벨 1당 점수 +0.4%p·코인 +0.3%p, 성급 1당 점수 +5%p·코인 +4%p·+1초, 25레벨마다 +1초가 함께 오릅니다. ②**레벨업 3수단**: 포인트(코인, `20+8×Lv`) · 현금 **₩1,200**(테스트 결제 모달 + `stats_daily.iap_*`·`purchases` 기록) · **보상형 광고 하루 5회**(`오늘 N/5회`, `Native.showRewardedAd`). ③**초월 2수단**: 같은 캐릭터 **중복 2개 합성**(소환 중복은 코인 환급 대신 `dups`로 적립, 최대 성급 뒤에만 환급) 또는 **1~5성 초월권**(상점 5종, 코인·현금 모두, 가방에 보유 수량). 새 화면 **`캐릭터 성장`** — 홈 지도 캐릭터 옆 `★N Lv.N` 칩·프로필·상점에서 들어가고, 3축 능력치·레벨업·초월·보유 캐릭터 목록을 한 화면에 담았습니다. ④**스테이지 시간제한**: 1레벨은 없음, 2레벨 25초 → 30레벨 9초까지 단축. 실제 시간 = **기본 + 장착 캐릭터 +시간 + `시간 +5초` 아이템**, 퀴즈 상단에 **카운트다운 바 + 숫자**, 퀴즈 중 `시간 +5초` 버튼, 초과 시 자동 오답. ⑤**캐릭터 드랍**: 스테이지 7문제 이상 클리어·보물상자 오픈 때 성급별 확률표(1~3Lv 1성 20% … 20Lv+ 전부 100%)로 1종 지급, 높은 성급 우선 판정, 신규/성급 진급/중복 +1 처리와 결과·상자 연출 표시. ⑥**프로필 XP 곡선 완만화 + 결과 게이지**: 필요 XP를 `220 + 70(n-1) + 6(n-1)²`로 올려(Lv.1→2 220 XP) 한두 판에 쑥쑥 오르지 않게 하고(업데이트 때 **기존 레벨은 잃지 않도록** 이전 곡선의 레벨을 한 번만 보정 — `Store.levelFloor`), 결과 화면에 **`+N XP`·게이지 상승 애니메이션(오르기 전%→오른 뒤%)·레벨업 배지**를 넣었습니다. ⑦**#5721 버그**: 코인 0·아이템 없음·상자 없음으로 보낸 편지의 빈 `reward` 객체를 선물로 오인해 빈 상자가 열리던 문제를 `Store.letterHasGift()`(코인·아이템 합·상자 중 하나라도 있을 때만 선물)로 고쳤습니다. ⑧**#5819 수정**: 선물 없는 편지의 `확인` 버튼이 `data-act="close"`(핸들러 없음)라 아무 반응이 없던 문제를 `sheet:close`로 바꾸고 `case 'close'` 폴백도 추가. **#5730 편지 삭제**: 읽은 편지(선물은 수령 후)만 상세 시트 `삭제`·목록 상단 `읽은 편지 비우기`로 정리(`S.letters[id].deleted`, 로그인 동기화 포함). ⑨**어드민 이탈·수익화(#5741·#5747·#5762)**: **일별/월별/연도별** 단위 + 기간 프리셋(7·14·30일·전체) + 직접 시작~종료일 선택으로 매출(원·건수)·광고 예상 수익·이탈 퍼널·원장 표를 같은 기준으로 다시 계산하고, **과금 전환율·ARPU/ARPPU · DAU/D+1·D+7 재방문율 · 스테이지별 클리어율·시간초과율(`stats_stages`) · 캐릭터 성장/초월/상자/상품 비중 · 앱 삭제(`app_remove`) 카드**(Firebase·Play Console 바로가기, "Play/Firebase app_remove 기준" 안내)를 추가했습니다. `firestore.rules`에 `stats_stages`·새 통계 필드·`users` 방문 기록 필드를 넣고(깨져 있던 `\n` 문자열도 복구), Kotlin 통계/유저 필드는 소스에 반영해 다음 APK 빌드에 적용됩니다. 웹 자산 쿼리는 바뀐 파일만 `?v=1.5.4`(문제 팩 태그 `APP_VERSION_TAG`는 1.5.1 유지). 검증: `test_web` 182/182 · `test_play` 445/445 · `test_gameplay` 328/328 · `test_design` 70/70 · `test_admin` 108/108 · `test_native_bridge` 28/28 · 문항 검증 1,000 통과.
- **v1.5.4 후속 UI 정리(#5836·#5867·#5877·#5887·#5896·#5914·#5962·#5819)** — ①**홈**: `1:1 대결 패스 · 전체 랭킹 · 지난 문제` **3칸을 같은 높이·같은 기준선**으로 나란히 두고, 스테이지 맵 왼쪽 세로에 **편지함·가방·출석보상·상점 4개 퀵아이콘**(배지 포함)을 옮겼으며, 아래 타일은 `단어 도감 · 오답노트 · 내 등급 · 퀴즈 패스` **4칸 한 줄**로 줄여 412×800·360×680까지 **무스크롤 유지**. `역사 · CHAPTER 1` 팻말과 보물상자 목제 라벨은 삭제. 상단 HUD 경험치 바는 13px로 키우고 살짝 내려 캐릭터 액자와 균형을 맞췄습니다. ②**게임 모드**: 세로 길이와 무관하게 **고정 gap으로 위에서부터 쌓이게** 바꿔 폰 앱·모바일 웹·PC 웹이 같은 비율로 보이고, `주제를 골라 주세요`·`전체 단계`를 없애 **주제 칩을 누르면 바로 그 주제 단계가 시작**되며, 아래 `대결 패스·전체 랭킹·지난 문제` 3버튼과 오늘 기록 줄은 뺐습니다(5가지 시작 전용). ③**상단 여백**: 모든 서브 화면 `.nav`의 `padding-top`을 2px·높이 44px로 줄이고 `env(safe-area-inset-top)` 중복 패딩을 제거해 타이틀 위 빈 공백을 없앴습니다. ④**#5819**: 선물 없는 편지의 `확인` 버튼이 `data-act="close"`(핸들러 없음)라 반응이 없던 문제를 `sheet:close`로 바꾸고 `case 'close'` 폴백도 추가. ⑤**네이티브**: `activity_main.xml`·`MainActivity.kt`의 상태표시줄·내비게이션 바·웹뷰 배경을 게임 배경 `#FDF8F0`으로 맞춰 상단 흰 띠를 없앴습니다(APK 재빌드에 반영).
- **v1.5.4 게임 모드 3구분(#5986) · 상자 캐릭터 조각 시스템(#6017)** — ①게임 모드 화면을 **① 레벨별 게임(살구색 큰 카드) · ② 주제별 게임(버터빛 카드) · ③ 1:1 대결(민트 카드)** 세 패널로 나누고 각 머리말에 ①②③ 번호 칩을 달아 한눈에 구분되게 했습니다. ②보물상자에서는 캐릭터 완성본이 아니라 **조각**이 나옵니다 — 상자 등급·프로필 레벨 기준 확률표로 캐릭터를 고른 뒤 **그 판 정답 수만큼(7~8점 1조각 · 9점 2조각 · 10점 3조각)** 지급하고, `S.shards[charId]`에 쌓아 **노멀 10 · 희귀 20 · 에픽 30 · 전설 40 · 초월 50조각**을 채우면 캐릭터가 완성됩니다(보유 중이면 중복 +1로 합성 재료). 진행률은 **캐릭터 성장 화면 `조각 모으는 중` 목록**·상자 개봉 연출·결과 화면·캐릭터 도감에 `N / 필요조각`으로 표시하고, 조각은 로그인 동기화(`users.shards`·`users.chars`)로 기기를 이어서 유지합니다.
- **v1.5.3 웹 자산 개편 (APK 재빌드 없음)** — 박종철 님 #5456·#5483·#5509·#5525·#5535·#5571·#5579·#5587·#5627 지적을 웹(에셋)만 고쳐 반영했습니다. ①**홈 무스크롤 개편**: 주제 칩 줄·1:1 VS 배너·지난 문제 줄을 걷어내고 상단 HUD(캐릭터 액자·Lv·XP·연속 불꽃·코인·설정) → 일러스트 스테이지 맵 + 캐릭터 탑승 → 보물상자 4칸 → 대형 `게임 시작`(5가지 모드) → `1:1 대결 패스 · 전체 랭킹` 두 칸 → 하단 8타일(4열 × 2줄)만 남겼습니다. 412×800·412×915·360×780·360×680 실측에서 홈 `scrollHeight <= clientHeight`(스크롤 0)이고, 지도 높이는 남는 공간을 flex 로 받아 화면마다 자연스럽게 늘어납니다. ②**새 화면 `게임 모드`**: `게임 시작`을 누르면 ①레벨별 게임(누르면 5주제 골고루 10문제 바로 시작) ②주제별 게임(역사·과학·자연·사회·상식·사자성어·속담 칩 → 그 주제 단계 바로 시작 + 전체 단계) ③온라인 대결 ④AI와 1:1 ⑤친구와 1:1 이 한 화면에 있고, 아래에 `1:1 대결 패스`·`전체 랭킹`·`지난 문제` 보조 진입과 오늘 기록 한 줄을 두었습니다. ③**편지 미수신 해결(#5483·#5535)**: 편지함 진입·새로고침·앱 시작 시 `WebAuth.refreshLetters` 로 `config/app.letters` 를 **직접** 읽습니다(안드로이드 WebView 도 https 출처라 동작 — `WebAuth.canRead()` 추가). 네이티브 브리지는 웹 SDK를 못 쓸 때만 쓰고, `FirebaseSync.mergeInto` 에도 `List → JSONArray` 재귀 변환(`toJsonValue`)을 넣어 두었습니다(소스 일관성, 이번 APK 재빌드 없음). 이메일 대상 비교는 양쪽 `trim().toLowerCase()`, `identityEmail()` 은 `S.email → Auth → WebAuth` 순으로 확인하고, **프로필에 로그인한 구글 이메일**(비로그인 `게스트(미로그인)`)을 표시합니다. ④**가방 정리(#5525)**: 보유 수량 1개 이상인 아이템만 보이고, 0개면 `가방이 비어 있어요` + `상점 가기` 안내. 함께 `addItem` 이 처음 생기는 종류(열쇠·소환권)도 0에서 더하도록 고쳤습니다. ⑤**상단 내비 중앙 정렬·여백(#5509·#5627)**: `.nav` 를 `grid-template-columns: minmax(34px,1fr) auto minmax(34px,1fr)` 로 바꿔 좌우 요소 너비와 무관하게 모든 화면(설정·프로필·가방·상점)의 제목이 정확히 화면 중앙에 오고, 상단 `padding-top` 과 첫 그룹 여백을 줄였습니다. ⑥**어드민 편지·선물 폼(#5571·#5579·#5587)**: 보내는 사람 기본 `운영자`, 레벨 기준 기본 빈 칸(비우면 모든 레벨 발송 + 힌트), 코인 기본 빈 칸(`placeholder 0`), 선물 상자 기본 `상자 없음`, `게임 편지함으로 보내기`와 `Gmail 작성 창 열기`를 서로 다른 설명·스타일의 두 영역으로 분리. 웹 자산 쿼리는 바뀐 `home-game.css`·`screens.js`·`app.js` 만 `?v=1.5.3` 로 올렸고 문제 팩 태그(`APP_VERSION_TAG`)는 1.5.1 그대로입니다. 검증: `npm run validate`(문항 1,000 — Node 없는 환경이라 `tests/tools/build_in_chromium.py --check-only` 로 동일 로직 실행), `test_web` 181/181 · `test_play` 439/439 · `test_gameplay` 212/212 · `test_design` 68/68 · `test_admin` 74/74 · `test_native_bridge` 28/28 통과.
- **v1.5.2 웹 자산 핫픽스 (APK 재빌드 없음)** — 박종철 님 지적(2026-12-15 "주제별 게임시작 — 이렇게 명확해야해")으로 홈 상단 주제 줄 위에 나무 팻말 **`주제별 게임시작`** 라벨 + 오른쪽 `한 주제만 골라 시작` 안내를 붙였습니다. 메인 `게임 시작`(5개 주제 골고루)과 역할이 한눈에 갈리도록 한 것이고, 라벨이 들어간 만큼 스테이지 맵 높이를 220→198px로 줄여 **홈 전체 세로 높이는 그대로**(412×915 1008px · 360×780 1007px, 수정 전과 동일)로 맞춰 `1:1 대결 패스 · 전체 댓킹`이 배너 쪽으로 더 밀리지 않습니다. 웹(에셋)만 바뀌어 `?v=1.5.2`로 `home-game.css`·`screens.js`만 캐시를 올렸고, 문제 팩 태그(`APP_VERSION_TAG`)는 1.5.1 그대로입니다. `tests/test_web.py`에도 라벨·칩 5개·라벨이 칩 줄 위에 있는지 검사를 넣었습니다.
- **v1.5.1 편지함·가방·희귀 소환·웹 로그인 (SDK 37)** — ①**Android SDK 37**(Android 17) 상향: `compileSdk=37`·`targetSdk=37`, AGP 8.13.2 · Gradle 8.14.3로 릴리스 APK 빌드 성공(스토어 요구 35 만료 대응). ②**1,000문항**: 1~10레벨 레벨당 100문항, 각 레벨 안에 역사·과학·자연·사회·상식·사자성어·속담 20문항씩(초성·정답·보기·힌트·해설·중복 전수 검증 통과) + **11~12레벨 확장 팩 200문항**(9·10레벨 문항을 유형 반전해 생성, `tools/build-packs.mjs`)을 10레벨 완주·11레벨 진입 시 백그라운드로 받아 무한 진행. ③**게임 내 편지함+가방**: 홈 타일에 편지함·가방, 편지에서 `선물 열기`를 누르면 v1.5.0 보물상자 개봉 연출 그대로 재생 후 코인·아이템·소환권이 가방/재화로 지급(아이템별 바로 쓰기·부족하면 상점으로). ④**어드민 편지·선물 발송**: 대상 4종(전체·특정 사용자 UID/닉네임·특정 레벨 이상·특정 구글 이메일), 제목·본문·코인·아이템·상자 등급 선택, 지급 버튼(코인+100·음절+3·오답+3·프리미엄·광고제거)도 조용한 지급 대신 **편지+선물**로 발송, 닉네임 초기화는 안내 편지 동봉, **Gmail 작성 창**(받는 사람·제목·본문 자동 채움) 버튼. ⑤**상점 희귀 이상 소환**: 희귀 60%·에픽 28%·전설 9%·초월 3%(확률 표시·30회 전설 보장·10회 에픽 보장), 이미 보유한 캐릭터는 코인 환급. ⑥**반응형 루트 페이지** `https://jclabkorea.github.io/choseong-quiz` — 404 대신 PC(중앙 게임 프레임 460px)·태블릿·모바일에서 바로 실행, **웹 구글 로그인**(팝업 → 리다이렉트 폴백)으로 레벨·XP·트로피·편지함·도감이 기기 간에 이어짐. ⑦**상점 이중 결제**: 패스=현금 전용, 소모품=코인·현금 모두, 에픽·전설·초월 캐릭터=현금 전용, 음절·오답 아이템 카드에 **`📺 광고 보고 1개 받기`** 보상형 광고. ⑧**어드민 수익 지표**: 결제 매출(총액·건수·상품별, `stats_daily.iap_*`+`purchases`)과 광고 예상 수익(배너·전면·보상형 × 관리자 설정 eCPM) 카드, 상점 가격은 코인·현금 동시 편집. ⑨**버전 팝업 문구 제어**: 어드민 `배포·점검`에서 강제/선택 업데이트 설명과 제목·내용을 저장하면 앱 팝업이 그 문구를 그대로 표시. ⑩**뒤로가기 동선 수정**: 퀴즈 중 상점에 다녀오면 상단 `<`와 기기 백버튼 모두 **진행 중인 같은 문제로 복귀**(화면 이동 시 열린 바텀시트 자동 닫힘). ⑪**릴리스 노트**: 스토어 출시 기준으로 `versionCode 1 / versionName 1.0.0`에 맞췄으므로, 기존 **1.5.0(12) 앱이 설치돼 있으면 삭제 후 설치**해야 합니다(버전 번호가 낮아 덮어쓰기가 안 됨).
- **v1.4.3 일반 퀴즈·결과 개편 + 전 화면 터치·빈 공간 감사** — 일반 퀴즈(`오늘의 10문제`·`주제별`·`오답 복습`·4지선다)를 1:1 대결과 같은 게임판으로 다시 짰습니다. 상단 HUD(나가기 44px·내 캐릭터·Lv·판 이름·문제 수·콤보)와 10칸 진행 막대(정답 민트·오답 살구·현재 노랑)를 넣고, 화면을 6개 구간으로 나눠 높이를 균등 배분해 가운데 한 덩어리 빈 공간을 없앴습니다(412×915 공백 70px×5, 360×780 46px×5 실측). 정답 칸 74×84·초성 타일 52px·음절 타일 64px·도구 48px로 키우고, 정답 컨페티·`+160점` 칩·오답 흔들림·캐릭터 점프를 넣었습니다. 결과 화면은 캐릭터 표정(별 2개↑ 점프·1개 둥실·0개 시무룩, 만점 왕관)·별점 팝 연출·레벨/XP 진행 카드·레벨업 안내를 더하고 `홈으로`·`한판 더`를 54px 버튼 2개로, `오답 다시 풀기`·`공유하기`를 48px 보조 버튼으로 바꿨습니다(작은 글씨 링크가 겹쳐 `한판 더`가 눌리던 문제 해결). 전 화면 자동 감사(`tests/test_play.py`)를 새로 넣어 **모든 화면에서 120px 넘는 세로 공백 0건 · 버튼 높이 40px(주요 48px) 미만 0건**을 상시 검사합니다.
- **v1.4.2 1:1 대결 개편** — 상단을 나·상대 카드 2장(각자 마스코트·점수·자기 색 게이지)으로 나누고, 가운데에 원형 타이머 링(5초 이하 펄스·0초에 링 팝+판 흔들림+시간 종료 배너)을 넣었습니다. 5문제 라운드 스트립, 선착순 정답 배너·컨페티·점수 플로팅·캐릭터 점프, 문제/초성/정답 칸 사이 여백 균등 배분, 정답 칸·키패드 확대, 대결 중 아이템 버튼(시간+5초·점수 2배·힌트) 추가. 결과 화면은 나/상대 마스코트(승자 왕관·패자 시무룩)·승패 엠블럼·5라운드 승패 스트립·레이팅/정답/XP·레벨 진행 바·전적으로 재구성하고 `홈으로`·`한판 더`를 52px 버튼 2개로 나란히 배치했습니다.
- **v1.4.1 인트로 정리** — 인트로(스플래시)의 `ㅊ`·`ㅅ` 타일을 감싸던 앱아이콘 모양 둥근 네모 박스를 없애고, 두 타일을 마스코트·타이틀·진행 바와 같은 가로 중심축에 정확히 맞췄습니다(412·378·360 뷰포트 실측 중심 오차 0px). 박스가 없어진 만큼 타일을 29×33 → 34×38px로 조금 키우고 위아래 여백을 다시 잡았습니다. 점검·이용제한 화면의 로고도 같은 모양으로 통일했습니다.
- **v1.4.0 담백한 파스텔 전면 개편** — 크림 `#FDF8F0` 바탕 · 순백 카드 · 민트 `#8FC3B4`(정답·완료) · 살구 `#F0A987`(CTA·현재 단계·콤보), 1.5~2px 보더 + 타일 3px 바닥선. 하단 금융앱형 탭바를 없애고 **상단 HUD + 스테이지 길 + 오늘의 10문제 + 보조 버튼** 구조로 바꿨습니다.
- **v1.4.0 구글 로그인** — Firebase Auth + 네이티브 GoogleSignIn. 로그인 없이 `둘러보기`도 가능하고, 로그인하면 `users/{uid}` 에 레벨·XP·레이팅·코인·아이템·패스가 동기화됩니다.
- **v1.4.0 레벨·난이도 5단계** — 200문항을 규칙 기반으로 난이도 1~5로 분류(L1 24 · L2 37 · L3 80 · L4 30 · L5 29). 레벨이 오르면 출제 난이도 대역이 올라갑니다(Lv.1=1~2 … Lv.7+=4~5).
- **v1.4.0 온라인 1:1 대결** — Firestore 실시간 매칭(±2 레벨, 5문제, 속도 보너스, Elo 레이팅). 5초 안에 상대가 없거나 접속이 몰리면 **AI(고스트) 대결**로 이어지고, 혼자 풀기는 언제나 그대로 동작합니다.
- **v1.4.0 보상·수집** — 7일 출석(7일차 두 배) · 하루 5칸 일일 상자 · 10단계 퀴즈 패스(무료/프리미엄) · 상점(광고 제거·패스 프리미엄·힌트 3종·PvP 부스트 2종·출석 보호권·테마) · 프로필(닉네임·ID 복사·8개 지표).
- **v1.4.0 캐릭터 40종** — 레벨업마다 1종씩 해금(노멀/희귀/에픽/전설/초월 5등급, 등급별 파스텔 배경과 능력치: 점수·코인·콤보·PvP 시간). 장착한 캐릭터가 프로필 아바타·퀴즈 말풍선 왼쪽·PvP 양쪽에 표시되고 능력치가 점수·코인·XP·PvP에 실제 반영됩니다. 인트로에서는 대표 캐릭터가 통통 튀며 눈을 깜빡입니다.
- 관리자 사이트: <https://jclabkorea.github.io/choseong-quiz/admin/> — 16개 메뉴(장애 대응·배포 통제, 콘텐츠 검수, 감사·롤백, 이탈·수익화, 편지·선물, 푸시·CRM, RBAC·백업 포함)
- 디자인: **담백한 파스텔(B안)** — `#F2F4F6` 라이트 그레이 바탕 · 24px 라운드 순백 카드 · 1px 구분선과 옅은 그림자(3D 눌림 보더 없음) · 포인트는 토스 블루 `#3182F6`(눌림 `#1B64DA`)와 연한 블루 틴트 `#E8F3FF` 하나로 · 큰 `0/10` 숫자 + 10분절 회색 트랙 + 파란 CTA · 얇은 4px 진행 바 · 흰 키캡 · Pretendard 로컬 번들(오프라인 안전)

> **배포 후 남은 한 가지(수동)**: `firestore.rules`는 저장소만 갱신되어 있고 콘솔에는 아직 게시하지 않았습니다. 새 통계 필드(`iap_count`·`iap_krw`·`ad_banner`·상품별 `iap_*`)와 `purchases` 컬렉션은 게시 후에 기록됩니다. 게시 전에는 앱이 매출 로그를 조용히 건너뜁니다(게임 동작에는 영향 없음). 게시 방법: Firebase 콘솔 → Firestore → 규칙에 `firestore.rules` 내용을 붙여 넣고 **게시**, 또는 `firebase deploy --only firestore:rules`.

---

![화면 미리보기](doc/screens/contact.png)

## 1. 화면 (Q01~Q10)

| 코드 | 화면 | 하는 일 |
|---|---|---|
| Q01 | 스플래시 | 토스 블루 라운드 로고(ㅊ·ㅅ 두 타일), 얇은 로딩 막대, 1.2초 뒤 홈으로 (점검 중이면 점검 화면으로) |
| Q02 | 홈 | 날짜·연속 출석(7일 스트립), 흰 **오늘의 10문제** 카드(큰 `0/10` 숫자 + 10분절 회색 트랙 + 파란 CTA), **신규 N문항 / 전체 M문항 정복 · 무한 출제 가동 중**, 1px 구분선 메뉴 카드 4줄, 지난 문제 배너, 탭바, 배너 자리 |
| Q03 | 초성 풀이 (v1.4.3) | 상단 HUD(나가기 44px·내 캐릭터·Lv·판 이름·문제 수·콤보) + 10칸 진행 막대 + 문제 말풍선 + 초성 타일 52px + 정답 칸 74×84 + 캐릭터 안내 줄 + 음절 타일 64px + `힌트`·`모르겠어요` 48px. 구간 높이를 균등 배분해 빈 공간이 없다 |
| Q03-b | 채점·해설 시트 | 정답/오답 원형 배지, +160점 파란 알약, 정답 타일(초록)·오답 타일(빨강, 포기·시간초과는 중립 색), 해설 + 전체 해설 더 보기, 다음 문제 |
| Q03-b | 채점 완료 바 (v1.3.2) | 채점 시트를 바깥 터치·뒤로가기로 닫아도 하단에 **정답 요약 + `정답·해설 다시 보기` + `다음 문제`/`결과 보기`** 가 남는다. 키패드·힌트·모르겠어는 숨고 정답 칸·보기는 비활성 |
| Q04 | 4지선다 | A~D 흰 카드 보기(누르면 블루 틴트), 고르면 정답 초록·내 답 빨강 피드백, 힌트가 오답 1개 제거 |
| Q05 | 결과 (v1.4.3) | 캐릭터 표정(별 2개↑ 점프·1개 둥실·0개 시무룩·만점 왕관) + 별점 3칸 팝 연출 + 점수·등급 + 정답률/최장 콤보/새 단어 + **레벨·XP 진행 카드** + 새로 배운 단어·틀린 문제 + `홈으로`·`한판 더` **54px 버튼 2개** + `오답 다시 풀기`·`공유하기` 48px |
| Q06 | 주제별 | 전체/역사/과학·자연/사회·상식/사자성어/속담 탭, **끝없는 단계**(1, 2, 3, …) |
| Q07 | 오답노트 | 주제 필터, 카드 펼쳐 전체 해설, 비우기, 오답 최대 10문제 다시 풀기 |
| Q08 | 등급·기록 | 새싹→전설 7단계, 최근 7일 출석, 총 푼 문제·정답률, 주제별 정답률 |
| Q09 | 설정 | 소리 · 진동 · 타이머 · 큰 글씨 · 입력 방식 · **무한 변형** · 알림 받기 · 개인정보처리방침 · 문제 오류 신고 · 데이터 초기화 |
| Q10 | 지난 문제 | 최근 3일 무료, 4~14일은 보상형 광고 1회, 15일 이상 미제공 |
| — | 점검 화면 | `maintenance.enabled` 가 켜지면 앱 진입을 막고 안내만 표시 |
| — | 업데이트 팝업 | 최소 버전 미만이면 강제, 최신 버전 미만이면 권장 |

화면 캡처는 `doc/screens/` 에 있습니다(테스트 실행 시 `tests/shots/` 에 새로 생성).
v1.3.2 채점 완료 바: `doc/screens/q03b-graded-bar.png`(초성·포기), `doc/screens/q03b-graded-choice.png`(4지선다 오답)

### 1-b. 디자인 시스템 (v1.3.1 — 토스 블루 스타일)

| 요소 | 규칙 |
|---|---|
| 바탕 | `#F2F4F6` 라이트 그레이 — 모든 화면의 기본 바탕 |
| 카드 | 순백 `#FFFFFF` · 24px 라운드(작은 카드 16~20px) · `0 1px 3px rgba(17,24,39,.05)` 정도의 옅은 그림자만. 3D 눌림 보더는 쓰지 않는다 |
| 색 | 토스 블루 `#3182F6`(주) · `#1B64DA`(눌림) · `#E8F3FF`(틴트) · `#D3E4FE`(테두리) · 먹 `#191F28` · 본문 `#4E5968` · 보조 `#8B95A1` · 선 `#E5E8EB` · 피드백 초록 `#12B76A` / 빨강 `#F04452` |
| 버튼 | 파란 CTA 52px·14px 라운드. 보조 버튼은 `#E9EDF1` 회색 또는 흰 바탕 + 1px 선. 누르면 배경색만 바뀐다 |
| 목록 | 흰 카드 안에 1px 구분선(`#F2F4F6`)으로 나눈 행. 왼쪽 28px 선 아이콘, 오른쪽 값은 회색 또는 파란 배지, 끝에 얇은 셰브론 |
| 오늘 카드 | 큰 `0/10` 파란 숫자 · 10분절 회색 트랙(채운 칸만 파랑) · 진행 한 줄 · 파란 CTA |
| 풀이 | 상단 4px 진행 바(지난 칸 연한 파랑 · 현재 칸 파랑) · 흰 정답 보드 · 채운 칸 `#E8F3FF`/파랑 글자 · 다음 칸 파란 1.5px 링 · 흰 키캡 16px 라운드(쓴 칸 `#ECF0F3`) |
| 4지선다 | 흰 카드 62px, A~D 회색 글자칩. 정답 초록 틴트+테두리, 내 답 빨강 틴트+테두리, 힌트 제외는 회색 취소선 |
| 피드백 | 시트는 흰 바탕 26px 라운드, 채점 헤더에 초록(정답)·빨강(오답) 원형 배지 |
| 폰트 | Pretendard 400/700/900 로컬 `woff2`(한글 전체 서브셋 1.9MB, `font-display:swap`) → 없으면 시스템 한글 폰트 폴백 |
| 안전 영역 | `WindowInsets`(앱) + `env(safe-area-inset-*)`(웹) — 360×780·378×800에서 겹침·잘림 0건(자동 검증) |
| 네이티브 | 런처 아이콘 바탕 `#3182F6` · 권한 안내 팝업 버튼도 토스 블루(확인) / 연회색(취소) |

## 2. 무한 출제 엔진 (`js/store.js` + `js/variants.js`)

문항별 풀이 이력(`S.hist[qid] = {n, ok, wrong, giveup, last, mode}`)을 남기고, 세트를 만들 때 다음 순서로 고릅니다.

1. **1순위 — 신규**: 아직 한 번도 안 푼 문항(로컬 200문항 + Firestore 신규/팩). 날짜·스테이지 시드로 섞습니다.
2. **2순위 — 자동 무한 모드**: 전 문항을 한 번 이상 풀면 자동으로 켜집니다.
   - 예전에 **초성형**으로 풀었던 문항 → **4지선다형**으로 변형 (같은 주제 다른 문항 정답 3개가 오답 보기)
   - 예전에 **4지선다형**으로 풀었던 문항 → **초성형**으로 변형 (초성·음절 칩 8/12칸 기계적 생성)
   - 오답·포기 이력이 많은 문항, 오래전에 푼 문항을 먼저 섞습니다.
   - 숫자·영문 정답처럼 초성형으로 만들 수 없는 문항은 그대로 다시 냅니다.
3. 주제별 스테이지는 1 → 2 → 3 … 끝없이 이어지고, 4단계 뒤로는 같은 이름에 회차를 붙입니다.
4. 홈·결과 화면에 **신규 N문항 / 전체 M문항 정복 · 무한 출제 가동 중** 이 표시됩니다.

변형은 **결정적(deterministic)** 입니다. 같은 문항·같은 유형이면 언제나 같은 보기/칩이 나오므로,
세트가 흔들리지 않고 검증도 재현됩니다. 초성 자동 생성은 `tools/question-tools.js`,
변형은 `app/src/main/assets/www/js/variants.js` 를 앱·관리자·테스트가 함께 씁니다.

| 설정 | 위치 | 기본값 |
|---|---|---|
| 무한 유형 변형 ON/OFF (전체) | `config/app.flags.infiniteVariation` | true |
| 무한 변형 ON/OFF (사용자) | 설정 → 무한 변형 (`S.settings.variant`) | true |

## 3. 폴더 구조

```
choseong-quiz/
├── app/                                            # ① 안드로이드 앱
│   ├── google-services.json                        # Firebase Android 구성(콘솔에서 받은 파일)
│   ├── build.gradle.kts                            # versionCode 10 / versionName 1.4.2 · Firebase BoM · 릴리스 서명
│   └── src/main/
│       ├── java/com/jclab/choseongquiz/
│       │   ├── MainActivity.kt                     # WebView · 인셋 · AndroidBridge · AdMob(원격 단위 ID) · 권한 안내
│       │   ├── FirebaseSync.kt                     # Firestore 원격 설정·문항 증분 동기화·오류 제보·경량 통계
│       │   └── ChoseongFirebaseMessagingService.kt # FCM 토픽·알림 채널
│       ├── res/                                    # 테마·아이콘·권한 안내 팝업 레이아웃
│       ├── AndroidManifest.xml                     # 최소 권한(INTERNET·NETWORK_STATE·VIBRATE·POST_NOTIFICATIONS)
│       └── assets/www/                             # ★ 웹 게임 전체
│           ├── index.html
│           ├── css/app.css                         # 디자인 시스템(토스 블루 스타일)
│           ├── fonts/Pretendard-*.woff2            # 로컬 폰트 3종(오프라인 안전, 한글 전체 서브셋)
│           ├── js/questions-data.js                # 문제은행 번들(자동 생성)
│           ├── js/variants.js                      # ★ 유형 자동 변형(초성 ↔ 4지선다) — 앱/관리자/검증 공용
│           ├── js/ui.js                            # 아이콘·토스트·시트·네이티브 브리지
│           ├── js/store.js                         # 저장소·무한 출제 엔진·등급·통계·원격 문항 병합
│           ├── js/remote.js                        # 원격 설정(점검·버전·플래그/A-B·광고 단위·공지·통계)
│           ├── js/quiz.js                          # 풀이 세션 규칙
│           ├── js/screens.js                       # 화면 렌더러 Q01~Q10 · 점검·업데이트
│           ├── js/sound.js                         # WebAudio 효과음
│           ├── js/app.js                           # 라우터·이벤트·부팅·점검/업데이트 게이트
│           └── data/questions.json                 # 문제은행 원본(검증 대상)
├── admin/                                          # ② 관리자 사이트 (GitHub Pages)
│   ├── index.html · admin.css · admin.js
├── firestore.rules                                 # ★ Firestore 보안 규칙(콘솔에 게시할 원본)
├── doc/                                            # ③ 기획·벤치마킹 문서 (doc/index.html = 화면설계서)
├── privacy/                                        # ④ 개인정보처리방침
├── data/source/*.json                              # 사람이 쓰는 문항 원본(카테고리별)
├── tools/
│   ├── question-tools.js                           # 초성 분해·칩 생성·검증 (Node/브라우저/관리자 공용)
│   ├── build-questions.mjs                         # 원본 → questions.json + 번들
│   └── validate-questions.mjs                      # 문항 검증 CLI
├── tests/                                          # test_web · test_admin · test_data · test_native_bridge
├── releases/                                       # 직접 다운로드용 APK
└── .github/workflows/build-apk.yml                 # 푸시하면 APK 자동 빌드
```

### GitHub Pages 주소
| 무엇 | 주소 |
|---|---|
| 웹 게임(개발 확인용) | `https://jclabkorea.github.io/choseong-quiz/app/src/main/assets/www/index.html` |
| 관리자 | `https://jclabkorea.github.io/choseong-quiz/admin/` |
| 기획·화면설계서 | `https://jclabkorea.github.io/choseong-quiz/doc/` |
| 개인정보처리방침 | `https://jclabkorea.github.io/choseong-quiz/privacy/` |
| APK 직접 다운로드 | `https://jclabkorea.github.io/choseong-quiz/releases/choseong-quiz-1.4.2-release.apk` |

## 4. Firebase

프로젝트: **`choseong-quiz`** (Spark 무료, 프로젝트 번호 `741927787357`)

| 서비스 | 설정 |
|---|---|
| Authentication | Google + 이메일/비밀번호, 관리자 `jclabkorea@gmail.com` |
| 승인된 도메인 | `jclabkorea.github.io`, `choseong-quiz.firebaseapp.com`, `localhost` |
| Cloud Firestore | 표준 에디션 · **asia-northeast3(서울)** · 프로덕션 모드 |
| Analytics | 프로젝트 생성 시 활성화 (측정 ID `G-RGLH4SN01M`) |
| Crashlytics | SDK 포함 — 첫 실행/오류부터 콘솔에 수집 |
| Cloud Messaging | 앱이 `all_users`·`daily_quiz` 토픽 자동 구독 |
| App Distribution | 서명된 릴리스 APK 배포(테스터 `jclabkorea@gmail.com`) |

### Firestore 데이터 계약 (앱 ↔ 관리자)

```
config/app              { ads:{banner,interstitial,rewarded,interstitialInterval,
                               bannerUnitId,interstitialUnitId,rewardedUnitId},
                          hints:{dailyRewardCount,rewardPerAd},
                          notice:{on,title,body,version},
                          version:{latest,min,storeUrl},
                          maintenance:{enabled,message,until},
                          flags:{directInput,bigText,infiniteVariation,
                                 abTest:{on,everyA,everyB}},
                          updatedAt, updatedBy }
config/daily_schedule   { dates:{ "YYYY-MM-DD":[문항ID …] } }
questions/{id}          { id, category, answerMode, question, answer, prompt, chips, choices, …,
                          status:'draft|reviewed|published|hidden', active, updatedAt, updatedBy }
reports/{autoId}        { questionId, questionText, category, answer, message, contact,
                          appVersion, platform, status:'open', createdAt }
push_campaigns/{id}     { title, titleB, body, topic, segment, scheduledAt, status, createdAt, createdBy }
audit_logs/{id}         { at, by, role, action, target, docPath, label, before, after, undoable }
admin_users/{email}     { email, role:'super_admin|editor|viewer', updatedAt, updatedBy }
stats_daily/{yyyy-mm-dd}   { date, app_open, home_view, quiz_start, answer, correct, wrong,
                             giveup, hint_free, hint_ad, set_complete, q1_done, q10_done,
                             ad_interstitial, ad_rewarded }
stats_questions/{id}    { id, shown, correct, wrong, giveup, hint_free, hint_ad }
```

앱에는 **`status == 'published'`** 문항만 나갑니다(초안·검수완료·숨김은 제외).
문항 동기화는 `updatedAt` 기준 증분입니다 — 마지막으로 받은 시각 이후 문서만 다시 읽어 로컬 캐시에 병합합니다.

### 보안 규칙 (`firestore.rules`)
- 앱(비로그인): `config`·`questions` 읽기, `reports` 생성(2,000자·`status:'open'`), `stats_*` 카운터 증가만
- 관리자(로그인): `admin_users/{email}.role` 로 쓰기 범위를 나눕니다.
  - `super_admin` — 모든 쓰기 + `admin_users` 관리 (기본 `jclabkorea@gmail.com`)
  - `editor` — 콘텐츠·설정·푸시·감사 로그 쓰기
  - `viewer` — 읽기 전용
- `audit_logs` 는 추가만 가능(수정·삭제 금지), `reports`·`stats_*` 외 경로는 전부 차단

콘솔 게시: Firebase Console → Firestore → 규칙 → `firestore.rules` 내용 붙여넣기 → 게시.
(이 저장소의 `firestore.rules` 가 원본입니다.)

## 5. 관리자 사이트 (`admin/`)

`https://jclabkorea.github.io/choseong-quiz/admin/` — Google 로그인 후 사용합니다(관리자 계정만 통과).

| 메뉴 | 하는 일 |
|---|---|
| **대시보드** | 전체/운영중/검수중/원격 문항, 미처리 제보, 푸시 캠페인, 오늘 지표, 점검 경고, 최근 감사 로그, 콘솔 바로가기 |
| **퀴즈 관리** | 번들 200문항 + 원격 목록, 검색·주제·상태 필터, 새 문항(초성·칩 자동 생성 + 규칙 검증 + 변형 미리보기), 수정, 숨김/운영중 전환, 번들 일괄 업로드 |
| **콘텐츠 검수** | 검수 상태 워크플로(초안→검수완료→운영중→숨김) 대기 목록, **대량 CSV/JSON 업로드**(중복·유사 문항, 초성·칩 오류 자동 검사 후 한 번에 등록) |
| **감사·롤백** | 설정·문항 변경의 변경 전/후 스냅샷 + 작업자·시각 기록, **이 시점으로 복원** 원클릭 롤백, 전체 DB 백업 |
| **데일리 편성** | 날짜별 '오늘의 10문제' 직접 지정 → `config/daily_schedule` (비우면 무한 엔진이 채움) |
| **배포·점검** | **긴급 점검 모드**(message·until, 종료 시각 자동 해제), **최소/최신 버전**(강제·권장 업데이트), **피처 플래그**(직접 입력·큰 글씨·무한 변형), **전면 광고 A/B**(everyA/everyB), **광고 단위 ID 원격 교체** |
| **이탈·수익화** | 이탈 퍼널(홈→1번→10번→세트 완료), 문항별 오답률·포기율 랭킹, 무료 vs 광고 힌트 비율, 일자별 원장 |
| **광고·아이템** | 배너·전면·보상형 ON/OFF, 전면 노출 간격, 1일 광고 힌트 횟수, 버전 안내 |
| **공지·업데이트** | 앱 실행 시 뜨는 공지 제목/본문/버전 ON/OFF |
| **오류 제보함** | 앱에서 보낸 제보 목록, 문제 수정, 완료 처리 |
| **푸시·CRM** | 제목 A/B·본문·세그먼트(전체/3일 미접속/오늘 미완료)·예약 시각 → `push_campaigns` 이력 + FCM Payload 복사 |
| **보안·백업** | `admin_users` 역할 분리(RBAC), 관리자 추가, **전체 DB JSON 다운로드·복구** |

> Spark 플랜에서는 서버 키를 앱/웹에 둘 수 없어, 푸시는 **Payload를 만들어 주고** 실제 발송은
> Firebase 콘솔 → Cloud Messaging → 새 캠페인(대상: 토픽)에서 합니다. 이력은 Firestore에 남습니다.

## 6. 테스트

```bash
# 웹 전 흐름 + 무한 출제 + 점검/버전/A-B/플래그 + 경량 통계 + 모르겠어(포기) 완료 바
python3 tests/test_web.py
python3 tests/test_web.py --shots     # tests/shots/*.png 캡처까지

# 관리자: 정적 검증 + 12개 메뉴 + RBAC + 대량 업로드 검사 + 백업/퍼널
python3 tests/test_admin.py

# 문제은행 무결성 + 검증기 음성 테스트 + 번들 일치 + 200문항 변형 400개 규칙 검증
python3 tests/test_data.py

# 앱(WebView) 상황 흉내: AndroidBridge·보상형 광고·하드웨어 뒤로가기
python3 tests/test_native_bridge.py

# 디자인 레이아웃: 360×780·378×800 두 뷰포트 × 33개 화면 — 겹침/잘림/이탈 0건
python3 tests/test_design.py
python3 tests/test_design.py --shots   # downloads/초성상식-*.png 캡처까지

# v1.4.3 전 구간 플레이 감사: 412×915·360×780 두 뷰포트 × 46개 화면
#   레이아웃 + 거대 빈 공간(120px 초과) + 터치 높이(40px/주요 48px) + 콘솔 오류
python3 tests/test_play.py
python3 tests/test_play.py --shots     # downloads/초성상식-1.5.1-*.png 캡처까지

# v1.5.0 실제 플레이 시나리오: 보물상자 4칸·한판더 갱신·재플레이 새 문제·모드 3종·랭킹·Analytics
python3 tests/test_gameplay.py

# 문제은행 검증 CLI (Node)
npm run validate
```

Playwright(Chromium)를 씁니다. `pip install playwright && playwright install chromium` 필요.

### 마지막 검증 결과 (2026-12-15, v1.4.3)
| 항목 | 결과 |
|---|---|
| 문제은행 | 200문항 · 초성 161(80.5%) · 4지선다 39 · 검증 오류 0 |
| 난이도 분류 | 1~5 정수 · L1 24 · L2 37 · L3 80 · L4 30 · L5 29 · Lv.1 평균 답 길이 < Lv.5 |
| 무한 변형 | 200문항 × 반대 유형 변형 → 규칙 오류 0 · 결정적 · 정답 보존 |
| 전 구간 플레이 감사(신규) | **46개 화면 × 2뷰포트(412×915·360×780) = 276/276 통과** — 인트로→로그인→홈(기본·주제 단계·큰 글씨)→출석·상자·패스·상점·프로필(장착 시트)→오늘의 10문제(초성·채우는 중·힌트 시트·채점 시트·완료 바·4지선다·오답 피드백)→결과·오답 재도전·오늘 결과·단계 퀴즈·단계 결과→단어 도감(필터·펼침)·주제별·오답노트·등급·설정(신고 시트)·지난 문제→12칩·직접 입력·큰 글씨→대결 대기실·대전·대기·시간 초과·결과(승·패)→점검·차단·업데이트 강제/권장. **레이아웃 0건 · 120px 넘는 세로 공백 0건 · 터치 40px(주요 48px) 미만 0건 · 콘솔 오류 0** (`tests/test_play.py`) |
| 웹 전 흐름 | **165/165 통과** (콘솔 오류 0) — 로그인·홈·초성·4지선다·채점·결과·단어 도감·PvP(AI)·레벨/난이도·출석·상자·패스·상점·프로필·아이템·인트로 팝업 순서 포함 |
| 관리자 | **55/55 통과** (콘솔 오류 0) — 15메뉴, PvP 매칭·AI, 유저 CS, 상점·가격 화면 포함 |
| 앱 모드(브리지·광고·뒤로가기·차단) | **24/24 통과** |
| 문제은행 무결성 | 21/21 통과 |
| 디자인 레이아웃 (360×780 · 378×800) | **66/66 통과** — 33개 화면 × 2뷰포트(로그인·홈·출석·패스·상점·프로필(캐릭터 40칸)·풀이·힌트 시트·채점·4지선다·완료 바·결과·PvP 3종·점검·업데이트·12칩·직접 입력·큰 글씨), 글자 겹침·잘림·화면 밖 이탈 0 |
| `npm run validate` | ✅ 검증 통과 |
| 보안 규칙 | v1.4.0 게시 완료 — `users/{uid}` 확장 필드(코인·아이템·패스·차단) + 관리자 CS 읽기/쓰기, `pvp_queue`·`pvp_matches`(players) |
| APK(릴리스 서명) | BUILD SUCCESSFUL(2m 53s) · `choseong-quiz-1.4.3-release.apk` 13,741,538B(13.1MB) · sha256 `319c63a01c5ab35934ffb4853073a87cba6c3338aa148cdf602177eb9cdb4a42` · apksigner 검증 통과(CN=JC Lab, SHA-1 `24FA…C837` 동일 키) · versionCode 11 / versionName 1.4.3 · 번들 `assets/www` APP_VERSION 1.4.3 |
| APK(디버그, GitHub Actions) | BUILD SUCCESSFUL — run `49449409310` · pages build and deployment success — run `49449407592` (커밋 `db9a627`) |
| GitHub Pages | 웹 게임 200(APP_VERSION 1.4.3) · 관리자 200(`admin.js?v=1.4.3`) · 방침 200 · `releases/choseong-quiz-1.4.3-release.apk` 200(13,741,538B) · **Pages APK sha256 = 로컬과 동일**(319c63a0…) · 배포본에서 초성 퀴즈→결과까지 실제 플레이 확인 |
| Firebase App Distribution | **1.4.3 (11)** 업로드(2026-12-15 11:46 KST) → 테스터 `jclabkorea@gmail.com` **배포 완료** (초대함 1 · 수락됨 1 · 다운로드 0) · 출시 노트에 v1.4.3 변경 4줄 게시 |
| Firebase App Distribution (v1.5.4) | **1.0.0 (1)** 업로드(2026-12-15 18:29 KST) → 테스터 `jclabkorea@gmail.com` **배포 완료** (초대함 1 · 수락됨 1) · 출시 노트에 v1.5.4 변경 10줄 게시 · `downloads/choseong-quiz-1.5.4-release.apk`(14,160,469 bytes, V3 서명 CN=JC Lab) |

## 7. APK 빌드 · 서명

### 디버그
```bash
./gradlew assembleDebug      # app/build/outputs/apk/debug/app-debug.apk
```

### 릴리스(서명)
키스토어와 비밀번호는 **저장소 밖**에 두고, `keystore.properties`(git 제외) 또는 환경변수로 넘깁니다.

```properties
# keystore.properties  (루트 또는 그 상위 폴더, .gitignore 등록됨)
storeFile=/workspace/keystores/choseong-quiz-release.jks
storePassword=********
keyAlias=choseongquiz
keyPassword=********
```
```bash
./gradlew assembleRelease    # app/build/outputs/apk/release/app-release.apk
```

### 이 빌드 환경(2GB 메모리 한도)에서 성공한 명령
```bash
JAVA_HOME=/workspace/.cache/jdk/jdk-17.0.21.1+2 \
ANDROID_HOME=/workspace/.cache/android-sdk \
ANDROID_USER_HOME=/workspace/.android \
GRADLE_USER_HOME=/workspace/.cache/gradle \
HOME=/workspace \
./gradlew assembleRelease --no-daemon --max-workers=1 -Dorg.gradle.parallel=false \
  -Dorg.gradle.jvmargs="-Xmx760m -XX:MaxMetaspaceSize=320m -XX:ReservedCodeCacheSize=96m -XX:CompressedClassSpaceSize=96m -Xss512k"
```
(`ulimit -d` 가 2GB라 기본 `-Xmx2048m` 으로는 데몬이 죽습니다. 릴리스·디버그 모두 위 조합으로 성공.)

### Firebase App Distribution
1. Firebase 콘솔 → 출시 및 모니터링 → **App Distribution**
2. APK 업로드 → 테스터 추가(`jclabkorea@gmail.com`) → 배포
3. 테스터는 메일의 초대 링크 또는 **Firebase App Tester** 앱에서 설치

## 8. 광고 ID

기본값은 **Google 공식 테스트 ID** 입니다. 실제 ID는 두 곳에서 바꿀 수 있습니다.
1. 앱 기본값 — `app/src/main/res/values/strings.xml`
2. **앱 빌드 없이** — 관리자 → 배포·점검 → 광고 단위 ID 원격 교체 (`config/app.ads.*UnitId`)
   비어 있으면 strings.xml 기본값을 쓰고, `ca-app-pub-` 로 시작하지 않으면 무시합니다.

```xml
<string name="admob_app_id">ca-app-pub-XXXXXXXXXXXXXXXX~YYYYYYYYYY</string>
<string name="ad_banner">ca-app-pub-XXXXXXXXXXXXXXXX/1111111111</string>
<string name="ad_interstitial">ca-app-pub-XXXXXXXXXXXXXXXX/2222222222</string>
<string name="ad_rewarded">ca-app-pub-XXXXXXXXXXXXXXXX/3333333333</string>
```

## 9. 문제 추가·수정

문항 원본은 **`data/source/*.json`** 에 사람이 쓰고, 파생 값(초성·글자수·칩·힌트 순서)은 스크립트가 계산합니다.
앱 배포 없이 고치려면 **관리자 → 퀴즈 관리**(한 건) 또는 **콘텐츠 검수 → 대량 업로드**(여러 건)를 쓰세요.

```bash
# 1) data/source/his.json 등에 문항 추가
# 2) 파생 값 생성 + 번들
npm run build:questions
# 3) 검증
npm run validate
```

### 검증 규칙 (오류 0건이어야 배포)
- 초성형 `prompt` == `answer` 의 유니코드 초성 (쌍자음 포함)
- 초성형 `chips` 는 8칸(정답 ≤4글자) 또는 12칸(5글자 이상)이고 **정답 음절이 중복 개수까지 모두 포함**
- `question` 에 정답이 그대로 노출되면 오류
- 4지선다: 보기 4개·정답 포함·중복 없음
- 카테고리 접두(HIS/SCI/SOC/IDM/PRV)와 id 일치, 초성형 비중 75~85%
- 변형 문항도 같은 규칙을 통과해야 합니다 (`tests/test_data.py` 가 200문항 전부 검사)

### 대량 업로드 CSV 형식
```
id,category,question,answer,answerMode,difficulty,choices,explanation,explanationFull,tags
HIS-0301,역사,"세종대왕이 만든 글자의 이름은?",훈민정음,choseong,2,,1443년 창제.,...,조선
SCI-0301,과학·자연,물의 화학식은?,H2O,choice,1,CO2|H2O|O2|NaCl,...,...,화학
```
- `id` 를 비우면 주제 접두로 자동 번호가 붙습니다.
- `choices` 는 4지선다일 때 `보기1|보기2|보기3|보기4` (정답 포함 필수).
- 이미 있는 ID·같은 질문은 **등록 불가**, 유사 문항(질문 유사도 85% 이상 또는 같은 주제·같은 정답)은 **확인 필요**로 표시되어 기본 제외됩니다.

## 10. 앱 권한 (플레이 스토어 리젝 방지)

| 권한 | 구분 | 쓰는 곳 |
|---|---|---|
| `INTERNET` / `ACCESS_NETWORK_STATE` | 필수 | Firebase(원격 설정·분석·푸시), AdMob |
| `VIBRATE` | 필수 | 정답·오답 진동 |
| `POST_NOTIFICATIONS` | **선택**(Android 13+) | 오늘의 10문제·공지 푸시 |

- 최초 실행 1회 **"앱 접근 권한 안내"** 팝업: `취소`=앱 종료(다음 실행 때 다시 안내) / `확인`=저장 후 Android 13+ 시스템 알림 권한 요청
- 위치·카메라·연락처·저장소 권한은 요청하지 않습니다

## 11. 알려진 제약

- 앱은 **세로 고정**입니다(가로 레이아웃 미지원).
- 배너 광고는 앱에서 **탭바 아래 실제 AdMob 뷰**로 표시됩니다. 웹 미리보기에서는 자리 표시자만 있습니다.
- 광고 제거 결제, 계정·동기화는 아직 없습니다(설정에 "준비 중").
- 학습 기록은 기기 안에만 저장되므로 앱을 지우거나 기기를 바꾸면 초기화됩니다.
- 푸시 실제 발송은 Spark 플랜 제약으로 콘솔 캠페인에서 합니다(관리자는 Payload·이력·예약 정보까지 준비).

## 12. 문의

제이씨랩 (JC Lab) · 박종철 · jclabkorea@gmail.com
