# 초성상식 (Choseong Quiz)

초성 퀴즈와 4지선다로 매일 10문제를 푸는 상식 게임입니다.
**웹 게임 한 벌**이 `app/src/main/assets/www` 안에 들어 있고, 안드로이드 앱은 그 웹 게임을
WebView로 감싼 껍데기입니다. 그래서 같은 소스가 ①브라우저에서 바로 돌고 ②APK 안에서도 그대로 돕니다.

- 앱 이름: **초성상식** · 패키지: `com.jclab.choseongquiz`
- 문제은행: **200문항** (초성형 161 · 4지선다 39), 카테고리 5종 × 40문항
- 외부 CDN·폰트·이미지 의존 **0** — 완전 오프라인 동작
- 디자인: **탠터블 플랫(Tactile Flat)** — 흰 바탕 · 쿨 그레이 면 · 코발트/에메랄드/앰버 3색 · 2px 테두리 + 3~4px 입체 보더

---

![화면 미리보기](docs/screens/contact.png)

## 1. 화면 (Q01~Q10)

| 코드 | 화면 | 하는 일 |
|---|---|---|
| Q01 | 스플래시 | ㅊ·ㅅ 타일 로고, 로딩 막대, 1.2초 뒤 홈으로 |
| Q02 | 홈 | 오늘의 10문제(이어 풀기·결과 보기), 지난 데일리 배너, 주제별/오답노트/등급·기록/설정, 탭바, 배너 자리 |
| Q03 | 초성 풀이 | 초성 칩 + 빈칸 타일 + 4×2 음절 키캡 + 지우기 + 직접 입력 + 힌트(무료 1회) + 모르겠어요 |
| Q03-b | 채점·해설 시트 | 정답/오답 연출, +160점, 해설 + 전체 해설 더 보기, 다음 문제 |
| Q04 | 4지선다 | A~D 원형 키캡, 보기 선택 즉시 채점, 힌트가 오답 2개 제거 |
| Q05 | 결과 | 에메랄드 도넛 링, 점수, 10칸 O/X, 등급 경험치, 오답 다시 풀기, 공유, 홈으로 |
| Q06 | 주제별 | 전체/역사/과학·자연/사회·상식/사자성어/속담 탭, 4단계 × 5주제, 7문제 이상 통과 시 다음 단계 해제 |
| Q07 | 오답노트 | 주제 필터, 카드 펼쳐 전체 해설, 비우기, 오답 최대 10문제 다시 풀기 |
| Q08 | 등급·기록 | 새싹→전설 7단계, 최근 7일 출석, 총 푼 문제·정답률, 주제별 정답률 |
| Q09 | 설정 | 소리(WebAudio) · 진동 · 타이머 · 큰 글씨 · 입력 방식 · 개인정보처리방침 · 오류 신고 · 데이터 초기화 |
| Q10 | 지난 문제 | 최근 3일 무료, 4~14일은 보상형 광고 1회, 15일 이상 미제공 |

화면 캡처는 `docs/screens/` 에 있습니다(테스트 실행 시 `tests/shots/` 에 새로 생성).

## 2. 폴더 구조

```
choseong-quiz/
├── app/src/main/
│   ├── java/com/jclab/choseongquiz/MainActivity.kt   # WebView · AndroidBridge · AdMob
│   ├── res/                                          # 테마·런처 아이콘·레이아웃
│   ├── AndroidManifest.xml
│   └── assets/www/                                   # ★ 웹 게임 전체
│       ├── index.html
│       ├── css/app.css                               # 디자인 시스템
│       ├── js/questions-data.js                       # 문제은행 번들(자동 생성)
│       ├── js/ui.js                                  # 아이콘·토스트·시트·브리지
│       ├── js/store.js                               # 저장소·세트 선택·등급·통계
│       ├── js/quiz.js                                # 풀이 세션 규칙
│       ├── js/screens.js                             # 화면 렌더러 Q01~Q10
│       ├── js/sound.js                               # WebAudio 효과음
│       ├── js/app.js                                 # 라우터·이벤트·부팅
│       └── data/questions.json                       # 문제은행 원본(검증 대상)
├── data/source/*.json                                # 사람이 쓰는 문항 원본(카테고리별)
├── tools/
│   ├── question-tools.js                             # 초성 분해·칩 생성·검증 (Node/브라우저 공용)
│   ├── build-questions.mjs                           # 원본 → questions.json + 번들
│   └── validate-questions.mjs                        # 문항 검증 CLI
├── tests/test_web.py                                 # 헤드리스 Chromium 전 흐름 테스트
├── docs/                                             # (선택) 화면 캡처 등
├── privacy.html                                      # 앱 전용 개인정보처리방침 (GitHub Pages)
├── .nojekyll
└── .github/workflows/build-apk.yml                   # 푸시하면 APK 자동 빌드
```

## 3. 웹에서 바로 실행

`file://` 로 열어도 동작하지만(스크립트만 사용), 로컬 서버를 권합니다.

```bash
cd app/src/main/assets/www
python3 -m http.server 8000
# 브라우저에서 http://localhost:8000/index.html
```

`file://` 에서는 브라우저 정책상 localStorage가 막힐 수 있어 기록이 저장되지 않습니다.
앱(WebView)에서는 `https://appassets.androidplatform.net/assets/www/index.html` 로 열리므로 문제없습니다.

## 4. 테스트

```bash
# 웹 전 흐름 (스플래시→홈→초성 풀이→채점→4지선다→결과→오답노트→주제→등급→설정→지난 문제)
python3 tests/test_web.py
python3 tests/test_web.py --shots     # tests/shots/*.png 캡처까지

# 문제은행 무결성 + 검증기 음성 테스트 + 번들 일치
python3 tests/test_data.py

# 앱(WebView) 상황 흉내: AndroidBridge·보상형 광고·하드웨어 뒤로가기
python3 tests/test_native_bridge.py

# 문제은행 검증 CLI (Node)
npm run validate
```

세 스크립트 모두 Playwright(Chromium)를 씁니다. `pip install playwright && playwright install chromium` 필요.

### 마지막 검증 결과 (2026-12-14)
| 항목 | 결과 |
|---|---|
| 문제은행 | 200문항 · 초성 161(80.5%) · 4지선다 39 · 검증 오류 0 · 경고 0 |
| 초성-정답 일치 / 칩 포함 | 161건 / 161건 전부 통과 |
| 웹 전 흐름 | 64/64 통과 (콘솔 오류 0) |
| 앱 모드(브리지·광고·뒤로가기) | 15/15 통과 |
| 문제은행 무결성 | 11/11 통과 |
| APK 빌드(로컬) | BUILD SUCCESSFUL · app-debug.apk 6.8MB |
| APK 빌드(GitHub Actions) | success · 아티팩트 `choseong-quiz-debug-apk` |

## 5. APK 빌드

### GitHub Actions (권장)
`main` 에 푸시하거나 Actions 탭에서 **Run workflow** 를 누르면
`choseong-quiz-debug-apk` 아티팩트로 `app-debug.apk` 가 올라옵니다.

> **처음 한 번만** 저장소에 워크플로 파일이 있어야 합니다.
> Pickle의 GitHub 연결에 `Workflows` 쓰기 권한이 없으면 `.github/workflows/build-apk.yml` 이
> 자동으로 올라가지 않습니다. 그때는 `docs/ci-build-apk.yml` 내용을 GitHub 웹 편집기에서
> `.github/workflows/build-apk.yml` 로 붙여 넣거나, 연결 권한에서 Workflows를 켜면 됩니다.

### 로컬
JDK 17 + Android SDK가 필요합니다.

```bash
./gradlew assembleDebug
# 결과: app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

## 6. 실제 광고 ID로 바꾸기

지금은 **Google 공식 테스트 ID** 가 들어 있어 승인 전에도 광고가 뜨고 크래시가 없습니다.
실제 ID는 **`app/src/main/res/values/strings.xml` 한 파일**만 고치면 됩니다.

```xml
<string name="admob_app_id">ca-app-pub-XXXXXXXXXXXXXXXX~YYYYYYYYYY</string>
<string name="ad_banner">ca-app-pub-XXXXXXXXXXXXXXXX/1111111111</string>
<string name="ad_interstitial">ca-app-pub-XXXXXXXXXXXXXXXX/2222222222</string>
<string name="ad_rewarded">ca-app-pub-XXXXXXXXXXXXXXXX/3333333333</string>
```

1. AdMob 콘솔에서 앱 등록 → 앱 ID 발급
2. 광고 단위 3개(배너·전면·보상형) 생성
3. 위 4줄 교체 → 다시 빌드

## 7. 문제 추가·수정

문항은 **`data/source/*.json`** 에 사람이 쓰고, 파생 값(초성·글자수·칩·힌트 순서)은 스크립트가 계산합니다.
`questions.json` 을 손으로 고치지 마세요.

```bash
# 1) data/source/his.json 등에 문항 추가 (id, difficulty, question, answer, hints, explanation, explanationFull, tags)
# 2) 파생 값 생성 + 번들
npm run build:questions
# 3) 검증
npm run validate
```

원본 형식(초성형):

```json
{
  "id": "HIS-0041",
  "difficulty": 3,
  "question": "질문 (정답 단어가 그대로 들어가면 안 됩니다)",
  "answer": "훈민정음",
  "hints": ["힌트 한 줄"],
  "explanation": "짧은 해설(20자 이상)",
  "explanationFull": "배경까지 담은 긴 해설(60자 이상)",
  "tags": ["세종", "한글"]
}
```

4지선다는 `answer` 와 함께 `choices` 4개를 넣으면 자동으로 4지선다 문항이 됩니다.

### 검증 규칙 (오류 0건이어야 배포)
- 초성형 `prompt` == `answer` 의 유니코드 초성 (쌍자음 포함)
- 초성형 `chips` 는 8칸(정답 ≤4글자) 또는 12칸(5글자 이상)이고 **정답 음절이 중복 개수까지 모두 포함**
- `question` 에 정답이 그대로 노출되면 오류
- 4지선다: 보기 4개·정답 포함·중복 없음
- 카테고리 접두(HIS/SCI/SOC/IDM/PRV)와 id 일치, 초성형 비중 75~85%

## 8. 개인정보처리방침 · GitHub Pages

- 앱이 여는 주소: `https://jclabkorea.github.io/choseong-quiz/privacy.html`
- 저장소 루트의 `privacy.html` + `.nojekyll` 로 GitHub Pages에서 바로 서빙됩니다.
- Pages 설정: **Settings → Pages → Source: Deploy from a branch → Branch: `main` / `/ (root)`**

## 9. 알려진 제약

- 앱은 **세로 고정**입니다(가로 레이아웃 미지원).
- 배너 광고는 앱에서 **탭바 아래 실제 AdMob 뷰**로 표시됩니다. 웹 미리보기에서는 탭바 위에 자리 표시자만 있습니다.
- 광고 제거 결제, 계정·동기화는 v1.1 예정입니다(설정에 "준비 중"으로 표시).
- 기록은 기기 안에만 저장되므로 앱을 지우거나 기기를 바꾸면 초기화됩니다.

## 10. 문의

제이씨랩 (JC Lab) · 박종철 · jclabkorea@gmail.com
