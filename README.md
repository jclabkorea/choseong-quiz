# 초성상식 (Choseong Quiz) v1.1.0

초성 퀴즈와 4지선다로 매일 10문제를 푸는 상식 게임입니다.
**웹 게임 한 벌**이 `app/src/main/assets/www` 안에 들어 있고, 안드로이드 앱은 그 웹 게임을
WebView로 감싼 껍데기입니다. 그래서 같은 소스가 ①브라우저에서 바로 돌고 ②APK 안에서도 그대로 돕니다.

- 앱 이름: **초성상식** · 패키지: `com.jclab.choseongquiz` · 버전 **1.1.0 (versionCode 2)**
- 문제은행: **200문항** (초성형 161 · 4지선다 39), 카테고리 5종 × 40문항 — **오프라인에서도 그대로 동작**
- Firebase: Analytics · Crashlytics · Cloud Messaging(FCM) · Firestore(원격 설정/퀴즈/오류 제보)
- 관리자 사이트: <https://jclabkorea.github.io/choseong-quiz/admin/>
- 디자인: **탠터블 플랫(Tactile Flat)** — 흰 바탕 · 쿨 그레이 면 · 코발트/에메랄드/앰버 3색 · 2px 테두리 + 3~4px 입체 보더

---

![화면 미리보기](doc/screens/contact.png)

## 1. 화면 (Q01~Q10)

| 코드 | 화면 | 하는 일 |
|---|---|---|
| Q01 | 스플래시 | ㅊ·ㅅ 타일 로고, 로딩 막대, 1.2초 뒤 홈으로 |
| Q02 | 홈 | 오늘의 10문제(이어 풀기·결과 보기), 메뉴 카드, 지난 문제 배너, 이번 주 출석, 탭바, 배너 자리 |
| Q03 | 초성 풀이 | 초성 칩 + 빈칸 타일 + 음절 키캡(4×2/4×3) + 지우기 + 직접 입력 + 힌트 + 모르겠어요 |
| Q03-b | 채점·해설 시트 | 정답/오답 연출, +160점, 해설 + 전체 해설 더 보기, 다음 문제 |
| Q04 | 4지선다 | A~D 원형 키캡, 보기 선택 즉시 채점, 힌트가 오답 2개 제거 |
| Q05 | 결과 | 에메랄드 도넛 링, 점수, 10칸 O/X, 등급 경험치, 오답 다시 풀기, 공유, 홈으로 |
| Q06 | 주제별 | 전체/역사/과학·자연/사회·상식/사자성어/속담 탭, 4단계 × 5주제, 7문제 이상 통과 시 다음 단계 해제 |
| Q07 | 오답노트 | 주제 필터, 카드 펼쳐 전체 해설, 비우기, 오답 최대 10문제 다시 풀기 |
| Q08 | 등급·기록 | 새싹→전설 7단계, 최근 7일 출석, 총 푼 문제·정답률, 주제별 정답률 |
| Q09 | 설정 | 소리 · 진동 · 타이머 · 큰 글씨 · 입력 방식 · **알림 받기** · 개인정보처리방침 · **문제 오류 신고(Firestore)** · 데이터 초기화 |
| Q10 | 지난 문제 | 최근 3일 무료, 4~14일은 보상형 광고 1회, 15일 이상 미제공 |

화면 캡처는 `doc/screens/` 에 있습니다(테스트 실행 시 `tests/shots/` 에 새로 생성).

## 2. 폴더 구조

```
choseong-quiz/
├── app/                                            # ① 안드로이드 앱
│   ├── google-services.json                        # Firebase Android 구성(콘솔에서 받은 파일)
│   ├── build.gradle.kts                            # Firebase BoM·Crashlytics·google-services·릴리스 서명
│   └── src/main/
│       ├── java/com/jclab/choseongquiz/
│       │   ├── MainActivity.kt                     # WebView · 인셋 패딩 · AndroidBridge · AdMob · 권한 안내
│       │   ├── FirebaseSync.kt                     # Firestore 원격 설정·퀴즈·오류 제보
│       │   └── ChoseongFirebaseMessagingService.kt # FCM 토픽·알림 채널
│       ├── res/                                    # 테마·아이콘·권한 안내 팝업 레이아웃
│       ├── AndroidManifest.xml                     # 최소 권한(INTERNET·NETWORK_STATE·VIBRATE·POST_NOTIFICATIONS)
│       └── assets/www/                             # ★ 웹 게임 전체
│           ├── index.html
│           ├── css/app.css                         # 디자인 시스템 (v1.1 타이포·레이아웃 보정 포함)
│           ├── js/questions-data.js                # 문제은행 번들(자동 생성)
│           ├── js/ui.js                            # 아이콘·토스트·시트·네이티브 브리지
│           ├── js/store.js                         # 저장소·세트 선택·등급·통계·원격 문항 병합
│           ├── js/remote.js                        # Firebase 원격 설정(광고·공지·데일리 편성)
│           ├── js/quiz.js                          # 풀이 세션 규칙
│           ├── js/screens.js                       # 화면 렌더러 Q01~Q10
│           ├── js/sound.js                         # WebAudio 효과음
│           ├── js/app.js                           # 라우터·이벤트·부팅·오류 신고 시트
│           └── data/questions.json                 # 문제은행 원본(검증 대상)
├── admin/                                          # ② 관리자 사이트 (GitHub Pages)
│   ├── index.html · admin.css · admin.js
├── doc/                                            # ③ 기획·벤치마킹 문서 (doc/index.html = 화면설계서)
│   ├── index.html                                  # https://jclabkorea.github.io/choseong-quiz/doc/
│   ├── 기획서-2-출퇴근-상식초성퀴즈.md
│   ├── 벤치마킹-퀴즈앱-50선-디자인분석.md
│   ├── screens/*.png                               # 화면 캡처
│   └── ci-build-apk.yml                            # 워크플로 사본(권한 없을 때 붙여넣기용)
├── privacy/                                        # ④ 개인정보처리방침 (privacy/index.html)
├── privacy.html                                    # 예전 링크 → privacy/ 로 리다이렉트
├── data/source/*.json                              # 사람이 쓰는 문항 원본(카테고리별)
├── tools/
│   ├── question-tools.js                           # 초성 분해·칩 생성·검증 (Node/브라우저/관리자 공용)
│   ├── build-questions.mjs                         # 원본 → questions.json + 번들
│   └── validate-questions.mjs                      # 문항 검증 CLI
├── tests/                                          # test_web.py · test_admin.py · test_data.py · test_native_bridge.py
├── releases/                                       # 직접 다운로드용 APK
├── build.gradle.kts · settings.gradle.kts · gradle/ · gradlew   # 루트 Gradle 빌드 (:app)
└── .github/workflows/build-apk.yml                 # 푸시하면 APK 자동 빌드
```

### GitHub Pages 주소
| 무엇 | 주소 |
|---|---|
| 웹 게임(개발 확인용) | `https://jclabkorea.github.io/choseong-quiz/app/src/main/assets/www/index.html` |
| 관리자 | `https://jclabkorea.github.io/choseong-quiz/admin/` |
| 기획·화면설계서 | `https://jclabkorea.github.io/choseong-quiz/doc/` |
| 개인정보처리방침 | `https://jclabkorea.github.io/choseong-quiz/privacy/` (예전 `privacy.html` 은 리다이렉트) |
| APK 직접 다운로드 | `https://jclabkorea.github.io/choseong-quiz/releases/choseong-quiz-1.1.0-release.apk` |

## 3. Firebase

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
config/app              { ads:{banner,interstitial,rewarded,interstitialInterval},
                          hints:{dailyRewardCount,rewardPerAd},
                          notice:{on,title,body,version},
                          version:{latest,min,storeUrl} }
config/daily_schedule   { dates:{ "YYYY-MM-DD":[문항ID …] } }
questions/{id}          { id, category, answerMode, question, answer, prompt, chips, choices, … , active }
reports/{autoId}        { questionId, questionText, category, answer, message, contact, appVersion, status:'open' }
push_campaigns/{id}     { title, body, topic, status, createdAt }
```

보안 규칙(콘솔에 게시됨): 관리자(`jclabkorea@gmail.com`, 로그인 상태)만 쓰기,
앱은 `config`·`questions` 읽기, `reports`는 생성만(상태값 `open`, 2000자 제한), 그 외 경로는 전부 차단.

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function isAdmin() {
      return request.auth != null && request.auth.token.email == 'jclabkorea@gmail.com';
    }
    match /config/{d}        { allow read: if true;  allow write: if isAdmin(); }
    match /questions/{d}     { allow read: if true;  allow write: if isAdmin(); }
    match /reports/{d}       { allow create: if request.resource.data.message is string
                                 && request.resource.data.message.size() <= 2000
                                 && request.resource.data.status == 'open';
                               allow read, update, delete: if isAdmin(); }
    match /push_campaigns/{d}{ allow read, write: if isAdmin(); }
    match /admins/{d}        { allow read: if isAdmin(); allow write: if false; }
    match /{document=**}     { allow read, write: if false; }
  }
}
```

## 4. 관리자 사이트 (`admin/`)

`https://jclabkorea.github.io/choseong-quiz/admin/` — Google 로그인 후 사용합니다(관리자 이메일만 통과).

1. **대시보드** — 전체 문항 수(번들+원격), 미처리 제보, 푸시 이력, 데일리 편성 수, Analytics/Crashlytics/Firestore/FCM 콘솔 바로가기
2. **퀴즈 관리** — 번들 200문항 불러오기·검색·주제 필터·원격만 보기, **새 문항(초성 자동 추출 + 칩 자동 생성 + 규칙 검증)**, 수정, 비활성화, 번들 200문항을 Firestore로 일괄 업로드
3. **데일리 편성** — 날짜별 '오늘의 10문제' 직접 지정(검색해서 담기/빼기, 자동 채우기) → `config/daily_schedule`
4. **광고·아이템** — 배너·전면·보상형 ON/OFF, 전면 광고 노출 간격, 1일 광고 힌트 횟수, 버전 안내 → `config/app`
5. **공지·업데이트** — 앱 실행 시 뜨는 공지 제목/본문/버전 ON/OFF
6. **오류 제보함** — 앱에서 보낸 제보 목록, **문제 수정**으로 바로 편집, **완료**로 상태 변경
7. **푸시 발송** — 제목/본문/토픽(`all_users`, `daily_quiz`) → `push_campaigns` 이력 저장 + **FCM HTTP v1 Payload 복사** + 콘솔 캠페인 바로가기

> Spark 플랜에서는 서버 키를 앱/웹에 둘 수 없어, 관리자 페이지는 **Payload를 만들어 주고** 실제 발송은
> Firebase 콘솔 → Cloud Messaging → 새 캠페인(대상: 토픽)에서 합니다. 이력은 Firestore에 남습니다.

## 5. 테스트

```bash
# 웹 전 흐름 (스플래시→홈→초성 풀이→채점→4지선다→결과→오답노트→주제→등급→설정→지난 문제)
python3 tests/test_web.py
python3 tests/test_web.py --shots     # tests/shots/*.png 캡처까지

# 관리자 사이트 정적 검증 (파일 200 · 로그인 화면 · 초성/칩 로직 · 번들 문항 읽기 · 콘솔 오류 0)
python3 tests/test_admin.py

# 문제은행 무결성 + 검증기 음성 테스트 + 번들 일치
python3 tests/test_data.py

# 앱(WebView) 상황 흉내: AndroidBridge·보상형 광고·하드웨어 뒤로가기
python3 tests/test_native_bridge.py

# 문제은행 검증 CLI (Node)
npm run validate
```

Playwright(Chromium)를 씁니다. `pip install playwright && playwright install chromium` 필요.

### 마지막 검증 결과 (2026-12-14, v1.1.0)
| 항목 | 결과 |
|---|---|
| 문제은행 | 200문항 · 초성 161(80.5%) · 4지선다 39 · 검증 오류 0 |
| 웹 전 흐름 | 64/64 통과 (콘솔 오류 0) |
| 관리자 정적 검증 | 22/22 통과 (콘솔 오류 0) |
| 앱 모드(브리지·광고·뒤로가기) | 15/15 통과 |
| 문제은행 무결성 | 11/11 통과 |
| APK(디버그) | BUILD SUCCESSFUL · `choseong-quiz-1.1.0-debug.apk` 13.3MB |
| APK(릴리스 서명) | BUILD SUCCESSFUL · `choseong-quiz-1.1.0-release.apk` 10.2MB · apksigner 검증 통과 |

## 6. APK 빌드 · 서명

### 디버그
```bash
./gradlew assembleDebug      # app/build/outputs/apk/debug/app-debug.apk
```

### 릴리스(서명)
키스토어와 비밀번호는 **저장소 밖**에 두고, `keystore.properties`(git 제외) 또는 환경변수로 넘깁니다.
아무것도 없으면 서명 없이 빌드되어 CI가 깨지지 않습니다.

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

### Firebase App Distribution
1. Firebase 콘솔 → 출시 및 모니터링 → **App Distribution**
2. APK 업로드 → 테스터 추가(`jclabkorea@gmail.com`) → 배포
3. 테스터는 메일의 초대 링크 또는 **Firebase App Tester** 앱에서 설치

## 7. 실제 광고 ID로 바꾸기

지금은 **Google 공식 테스트 ID** 가 들어 있어 승인 전에도 광고가 뜨고 크래시가 없습니다.
실제 ID는 **`app/src/main/res/values/strings.xml` 한 파일**만 고치면 됩니다.

```xml
<string name="admob_app_id">ca-app-pub-XXXXXXXXXXXXXXXX~YYYYYYYYYY</string>
<string name="ad_banner">ca-app-pub-XXXXXXXXXXXXXXXX/1111111111</string>
<string name="ad_interstitial">ca-app-pub-XXXXXXXXXXXXXXXX/2222222222</string>
<string name="ad_rewarded">ca-app-pub-XXXXXXXXXXXXXXXX/3333333333</string>
```

## 8. 문제 추가·수정

문항 원본은 **`data/source/*.json`** 에 사람이 쓰고, 파생 값(초성·글자수·칩·힌트 순서)은 스크립트가 계산합니다.
앱 배포 없이 고치려면 **관리자 사이트 → 퀴즈 관리**에서 수정하세요(Firestore `questions`).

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

## 9. 앱 권한 (플레이 스토어 리젝 방지)

| 권한 | 구분 | 쓰는 곳 |
|---|---|---|
| `INTERNET` / `ACCESS_NETWORK_STATE` | 필수 | Firebase(원격 설정·분석·푸시), AdMob |
| `VIBRATE` | 필수 | 정답·오답 진동 |
| `POST_NOTIFICATIONS` | **선택**(Android 13+) | 오늘의 10문제·공지 푸시 |

- 최초 실행 1회 **"앱 접근 권한 안내"** 팝업: 필수 권한 없음 / 선택 권한 알림 — `SharedPreferences` `perm_guide_shown`
- `알림 받기`를 누르거나 설정 스위치를 켜면 `ActivityResultContracts.RequestPermission`으로 시스템 팝업
- 위치·카메라·연락처·저장소 권한은 요청하지 않습니다

## 10. 알려진 제약

- 앱은 **세로 고정**입니다(가로 레이아웃 미지원).
- 배너 광고는 앱에서 **탭바 아래 실제 AdMob 뷰**로 표시됩니다. 웹 미리보기에서는 자리 표시자만 있습니다.
- 광고 제거 결제, 계정·동기화는 아직 없습니다(설정에 "준비 중").
- 학습 기록은 기기 안에만 저장되므로 앱을 지우거나 기기를 바꾸면 초기화됩니다.

## 11. 문의

제이씨랩 (JC Lab) · 박종철 · jclabkorea@gmail.com
