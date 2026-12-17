package com.jclab.choseongquiz

import android.content.Context
import android.util.Log
import com.google.firebase.Timestamp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.SetOptions
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * FirebaseSync — Firestore 원격 설정/퀴즈/오류제보/통계 연결.
 *
 * 앱은 네트워크가 없어도 번들된 200문항으로 그대로 동작해야 하므로,
 *  · 읽기: 실패하면 조용히 기본값(번들)으로 넘어가고, 마지막 성공 결과를 SharedPreferences에 캐시해 둔다.
 *  · 퀴즈: updatedAt 기준 증분 동기화 — 마지막으로 받은 updatedAt 이후 문서만 다시 읽어
 *          캐시에 병합한다(첫 실행은 전체). 관리자 사이트가 고친 문항이 다음 실행 때 바로 반영된다.
 *  · 쓰기: 오류 제보와 경량 통계(stats_daily / stats_questions increment)만.
 *
 * 문서 구조(관리자 사이트 admin/ 과 1:1로 맞춰 둔 계약)
 *   config/app            { ads:{banner,interstitial,rewarded,interstitialInterval,
 *                                bannerUnitId,interstitialUnitId,rewardedUnitId},
 *                           hints:{dailyRewardCount,rewardPerAd},
 *                           notice:{on,title,body,version},
 *                           version:{latestCode,minCode,storeUrl},  // 앱 versionCode(정수)와 비교
 *                           maintenance:{enabled,message,until},
 *                           flags:{directInput,bigText,infiniteVariation,abTest:{on,everyA,everyB}},
 *                           updatedAt }
 *   config/daily_schedule { dates:{ "YYYY-MM-DD":[문항 id...] }, updatedAt }
 *   questions/{id}        { id, category, answerMode, question, answer, ... , status, active, updatedAt }
 *   reports/{autoId}      { questionId, questionText, category, message, contact, appVersion, status:'open', createdAt }
 *   stats_daily/{yyyy-mm-dd}   { date, app_open, home_view, quiz_start, answer, correct, wrong,
 *                                giveup, hint_free, hint_ad, set_complete, q1_done, q10_done,
 *                                ad_interstitial, ad_rewarded }
 *   stats_questions/{id}  { id, shown, correct, wrong, giveup, hint_free, hint_ad, updatedAt }
 *   push_campaigns/{id}   { title, titleB, body, topic, segment, scheduledAt, createdAt }  (관리자 전용)
 */
object FirebaseSync {

    private const val TAG = "FirebaseSync"
    private const val PREFS = "choseong_remote"
    private const val KEY_PAYLOAD = "payload"
    private const val KEY_SYNC_MS = "questions_sync_ms"

    /** 관리자 계정 — Firestore 보안 규칙의 쓰기 허용 대상과 같은 값이어야 한다. */
    const val ADMIN_EMAIL = "jclabkorea@gmail.com"

    private fun defaultConfig(): JSONObject = JSONObject(
        """
        {
          "ads": { "banner": true, "interstitial": false, "rewarded": true, "interstitialInterval": 0,
                   "bannerUnitId": "", "interstitialUnitId": "", "rewardedUnitId": "" },
          "hints": { "dailyRewardCount": 5, "rewardPerAd": 1 },
          "notice": { "on": false, "title": "", "body": "", "version": "" },
          "pvp": { "busyTitle": "현재 접속자가 많아 온라인 대결이 잠시 대기 중이에요",
                   "busyBody": "혼자 푸는 스테이지·오늘의 10문제는 바로 이용하실 수 있어요" },
          "version": { "latestCode": 0, "minCode": 0, "storeUrl": "" },
          "maintenance": { "enabled": false, "message": "", "until": "" },
          "flags": { "directInput": true, "bigText": true, "infiniteVariation": true,
                     "abTest": { "on": true, "everyA": 2, "everyB": 4 } }
        }
        """.trimIndent()
    )

    private fun emptyPayload(): JSONObject = JSONObject().apply {
        put("config", defaultConfig())
        put("schedule", JSONObject())
        put("questions", JSONArray())
    }

    /** 마지막으로 성공한 원격 설정(오프라인일 때 즉시 사용). */
    fun cached(context: Context): JSONObject? {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_PAYLOAD, null)
            ?: return null
        return runCatching { JSONObject(raw) }.getOrNull()
    }

    private fun copyToJson(value: Map<*, *>): JSONObject {
        val o = JSONObject()
        value.forEach { (k, v) ->
            if (k == null) return@forEach
            val key = k.toString()
            if (key == "updatedAt" || key == "createdAt") return@forEach   // Timestamp 는 JSON 으로 넘기지 않는다
            when (v) {
                is Map<*, *> -> o.put(key, copyToJson(v))
                is List<*> -> {
                    val arr = JSONArray()
                    v.forEach { item -> if (item != null) arr.put(item) }
                    o.put(key, arr)
                }
                null -> {}
                else -> o.put(key, v)
            }
        }
        return o
    }

    /**
     * config/app · config/daily_schedule · questions 를 비동기로 읽어 하나의 JSON으로 묶어 돌려준다.
     * questions 는 updatedAt 증분 동기화 후 로컬 캐시와 병합한다.
     * 콜백은 항상 한 번 호출된다(실패해도 캐시 또는 기본값 payload).
     */
    fun load(context: Context, onStatus: (Boolean, String) -> Unit = { _, _ -> }, onReady: (JSONObject) -> Unit) {
        val appContext = context.applicationContext
        val prefs = appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val db = runCatching { FirebaseFirestore.getInstance() }.getOrNull()
        val cachedPayload = cached(appContext)
        if (db == null) {
            onStatus(false, "unavailable")
            onReady(cachedPayload ?: emptyPayload())
            return
        }

        val payload = emptyPayload()
        var remaining = 3
        val lock = Any()
        var delivered = false
        var errorCode: String? = null

        /* 캐시된 문항을 먼저 담아 두고, 새로 받은 것만 덮어쓴다 */
        val questionsById = LinkedHashMap<String, JSONObject>()
        cachedPayload?.optJSONArray("questions")?.let { arr ->
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val id = o.optString("id")
                if (id.isNotEmpty()) questionsById[id] = o
            }
        }
        var lastSync = prefs.getLong(KEY_SYNC_MS, 0L)

        fun finish() {
            synchronized(lock) {
                remaining -= 1
                if (remaining > 0 || delivered) return
                delivered = true
                val arr = JSONArray()
                questionsById.values.forEach { arr.put(it) }
                payload.put("questions", arr)
                prefs.edit()
                    .putString(KEY_PAYLOAD, payload.toString())
                    .putLong(KEY_SYNC_MS, lastSync)
                    .apply()
                onStatus(errorCode == null, errorCode ?: "")
                onReady(payload)
            }
        }

        db.document("config/app").get()
            .addOnSuccessListener { snap ->
                if (snap.exists()) {
                    val merged = defaultConfig()
                    mergeInto(merged, snap.data ?: emptyMap())
                    payload.put("config", merged)
                }
            }
            .addOnFailureListener { e ->
                errorCode = codeOf(e)
                Log.w(TAG, "config/app 읽기 실패: ${e.message}")
            }
            .addOnCompleteListener { finish() }

        db.document("config/daily_schedule").get()
            .addOnSuccessListener { snap ->
                val dates = snap.get("dates")
                if (dates is Map<*, *>) {
                    payload.put("schedule", JSONObject(dates as Map<*, *>))
                }
            }
            .addOnFailureListener { e ->
                errorCode = codeOf(e)
                Log.w(TAG, "daily_schedule 읽기 실패: ${e.message}")
            }
            .addOnCompleteListener { finish() }

        val query = if (lastSync > 0L) {
            db.collection("questions")
                .whereGreaterThan("updatedAt", Timestamp(Date(lastSync)))
                .limit(500)
        } else {
            db.collection("questions").limit(500)
        }
        query.get()
            .addOnSuccessListener { snap ->
                var maxMs = lastSync
                snap.documents.forEach { doc ->
                    val data = doc.data ?: return@forEach
                    val ts = data["updatedAt"] as? Timestamp
                    if (ts != null) {
                        val ms = ts.seconds * 1000L + ts.nanoseconds / 1_000_000L
                        if (ms > maxMs) maxMs = ms
                    }
                    val o = copyToJson(data)
                    if (!o.has("id")) o.put("id", doc.id)
                    if (data["active"] == false) questionsById.remove(doc.id)
                    else questionsById[doc.id] = o
                }
                lastSync = maxMs
            }
            .addOnFailureListener { e ->
                errorCode = codeOf(e)
                Log.w(TAG, "questions 읽기 실패: ${e.message}")
            }
            .addOnCompleteListener { finish() }
    }

    /** Firestore 오류 코드 — resource-exhausted(무료 한도) / unavailable(접속 장애) 등을 JS 에 그대로 알린다. */
    private fun codeOf(e: Exception): String = when (e) {
        is com.google.firebase.firestore.FirebaseFirestoreException -> e.code.name.lowercase()
        else -> "unavailable"
    }

    /** 기본값 위에 문서 값을 얕게 덮어쓴다(중첩 한 단계까지). */
    private fun mergeInto(target: JSONObject, source: Map<String, Any?>) {
        source.forEach { (key, value) ->
            if (value is Map<*, *>) {
                val child = target.optJSONObject(key) ?: JSONObject()
                @Suppress("UNCHECKED_CAST")
                mergeInto(child, value as Map<String, Any?>)
                target.put(key, child)
            } else if (value != null) {
                /* #5535 — Firestore 배열(config/app.letters 등)은 JSONArray 로 바꿔 넣어야
                   웹의 Remote.applyConfig 가 Array.isArray(cfg.letters) 로 읽는다. */
                target.put(key, toJsonValue(value))
            }
        }
    }

    /** Firestore 값(List·Map·Timestamp 등)을 org.json 이 그대로 직렬화할 수 있는 값으로 재귀 변환 */
    private fun toJsonValue(value: Any?): Any? = when (value) {
        null -> JSONObject.NULL
        is Map<*, *> -> JSONObject().also { obj ->
            value.forEach { (k, v) -> if (k != null) obj.put(k.toString(), toJsonValue(v)) }
        }
        is List<*> -> JSONArray().also { arr -> value.forEach { arr.put(toJsonValue(it)) } }
        is Array<*> -> JSONArray().also { arr -> value.forEach { arr.put(toJsonValue(it)) } }
        is com.google.firebase.Timestamp -> value.toDate().time
        is java.util.Date -> value.time
        else -> value
    }

    /**
     * v1.8.5 — org.json.JSONObject/JSONArray 는 Firestore Android 의 set() 이 그대로 받지 못한다.
     * 중첩 값(chars·shards·dailyStageBest·charStats·shopOffer 등)을 Map/List 로 바꿔 써야
     * 실제로 users/{uid} 에 저장되고, 다른 기기·재설치 뒤에도 내려온다.
     */
    private fun toFire(value: Any?): Any = when (value) {
        is JSONObject -> HashMap<String, Any>().also { map ->
            val keys = value.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                val v = value.opt(k)
                if (v != null && v != JSONObject.NULL) map[k] = toFire(v)
            }
        }
        is JSONArray -> ArrayList<Any>().also { list ->
            for (i in 0 until value.length()) {
                val v = value.opt(i)
                if (v != null && v != JSONObject.NULL) list.add(toFire(v))
            }
        }
        null -> JSONObject.NULL
        else -> value
    }

    /* ── users/{uid} 동기화 (로그인 사용자) ────────────────────── */

    /**
     * 로그인한 사용자의 닉네임·레벨·XP·레이팅·전적을 users/{uid} 에 merge 로 쓴다.
     * 실패해도 로컬 기록은 그대로이므로 게임에는 영향이 없다.
     */
    fun upsertUser(context: Context, data: JSONObject) {
        val user = runCatching { FirebaseAuth.getInstance().currentUser }.getOrNull() ?: return
        val db = runCatching { FirebaseFirestore.getInstance() }.getOrNull() ?: return
        val uid = user.uid
        val doc = hashMapOf<String, Any>(
            "uid" to uid,
            "nick" to data.optString("nick", user.displayName ?: "이용자").take(20),
            "email" to data.optString("email", user.email ?: ""),
            "level" to data.optInt("level", 1),
            "xp" to data.optInt("xp", 0),
            "rating" to data.optInt("rating", 1000),
            "wins" to data.optInt("wins", 0),
            "losses" to data.optInt("losses", 0),
            "draws" to data.optInt("draws", 0),
            "solved" to data.optInt("solved", 0),
            "answered" to data.optInt("total", 0),
            "coins" to data.optInt("coins", 0),
            "trophies" to data.optInt("trophies", 0),
            "removeAds" to data.optBoolean("removeAds", false),
            "passPremium" to data.optBoolean("passPremium", false),
            /* v1.5.4 — 재방문율(D+1·D+7)용 방문 기록 */
            "firstSeen" to data.optString("firstSeen", ""),
            "lastSeen" to data.optString("lastSeen", ""),
            "activeDays" to data.optInt("activeDays", 1),
            /* v1.5.4 #6017 — 캐릭터 성장·조각 진행률 (JSONObject → Map 변환해 저장) */
            "chars" to toFire(data.optJSONObject("chars") ?: JSONObject()),
            "shards" to toFire(data.optJSONObject("shards") ?: JSONObject()),
            /* v1.6.3 — 이름·전적·레벨별 게임 진행도 (웹 payload 와 같은 키, 규칙 hasOnly 와도 같다) */
            "dailyStage" to data.optInt("dailyStage", 0),
            "updatedAt" to FieldValue.serverTimestamp()
        )
        data.optJSONObject("charNames")?.let { if (it.length() > 0) doc["charNames"] = toFire(it) }
        data.optJSONObject("charStats")?.let { if (it.length() > 0) doc["charStats"] = toFire(it) }
        data.optJSONObject("dailyStageBest")?.let { if (it.length() > 0) doc["dailyStageBest"] = toFire(it) }
        /* v1.8.5 — 오늘의 캐릭터 조각 상태(소진·광고 진행도). 규칙 hasOnly 목록에도 shopOffer 를 둔다. */
        data.optJSONObject("shopOffer")?.let { if (it.length() > 0) doc["shopOffer"] = toFire(it) }
        /* v1.8.7 — 날짜별 지난 결과(최근 40일). 규칙 hasOnly 목록에도 results 를 둔다. */
        data.optJSONObject("results")?.let { if (it.length() > 0) doc["results"] = toFire(it) }
        /* v1.6.4 #7040-1 — 편지 읽음·수령·삭제를 계정(users/{uid}.letters)에 남긴다.
           전에는 이 값을 아예 보내지 않아 기기마다 선물을 다시 받을 수 있었다. */
        data.optJSONObject("letters")?.let { if (it.length() > 0) doc["letters"] = letterMap(it) }
        upsertLeaderboard(uid, data)
        val items = data.optJSONObject("items")
        if (items != null) {
            val inv = hashMapOf<String, Any>()
            listOf("syll", "remove", "meaning", "time", "double", "shield").forEach { k ->
                if (items.has(k)) inv[k] = items.optInt(k, 0)
            }
            if (inv.isNotEmpty()) doc["items"] = inv
        }
        val ref = db.collection("users").document(uid)
        runCatching {
            ref.set(doc, SetOptions.merge())
                .addOnFailureListener { e ->
                    Log.w(TAG, "users 쓰기 실패: ${e.message}")
                    /* v1.8.7 — 콘솔 규칙이 아직 새 필드(shopOffer·results)를 모르면 hasOnly 때문에
                       문서 쓰기 전체가 거부된다. 그때는 핵심 필드만 다시 써서 진행도 동기화를 지킨다. */
                    val core = HashMap(doc)
                    core.remove("shopOffer")
                    core.remove("results")
                    core.remove("letters")
                    ref.set(core, SetOptions.merge())
                        .addOnFailureListener { e2 -> Log.w(TAG, "users 핵심 필드 쓰기 실패: ${e2.message}") }
                }
        }.onFailure { Log.w(TAG, "users 쓰기 실패: ${it.message}") }
    }

    /** 본인 users/{uid} 읽기 — 차단 여부·지급된 아이템을 앱에 반영한다.
     *  v1.8.5 — 문서가 아직 없는 새 사용자는 빈 JSONObject() 를 돌려준다(실패 null 과 구분).
     *  그래야 웹 Sync 가 '클라우드 확인 완료'로 표시하고 새 계정의 첫 기록을 올릴 수 있다. */
    fun loadUserState(context: Context, onResult: (JSONObject?) -> Unit) {
        val user = runCatching { FirebaseAuth.getInstance().currentUser }.getOrNull()
        if (user == null) { onResult(null); return }
        val db = runCatching { FirebaseFirestore.getInstance() }.getOrNull()
        if (db == null) { onResult(null); return }
        db.collection("users").document(user.uid).get()
            .addOnSuccessListener { snap ->
                onResult(if (snap.exists()) copyToJson(snap.data ?: HashMap<String, Any>()) else JSONObject())
            }
            .addOnFailureListener { onResult(null) }
    }

    /**
     * 편지 상태 맵 정리 — firestore.rules `users.letters` 와 같은 모양만 남긴다.
     *   letters[편지id] = { read, claimed, deleted, at, claimedAt, deletedAt }
     * Firestore 필드 이름에 쓸 수 없는 id('.' '~' '/' '[' ']' '*' '`', '__' 시작)는 버리고,
     * 항목은 200개까지만 보낸다(웹 Store.lettersState() 와 같은 규칙).
     */
    private fun letterMap(src: JSONObject): HashMap<String, Any> {
        val out = HashMap<String, Any>()
        val ids = src.keys()
        while (ids.hasNext() && out.size < 200) {
            val id = ids.next()
            if (id.isEmpty() || id.length > 60) continue
            if (id.startsWith("__") || id.any { it in ".~/[]*`" }) continue
            val st = src.optJSONObject(id) ?: continue
            val one = HashMap<String, Any>()
            if (st.optBoolean("read", false)) one["read"] = true
            if (st.optBoolean("claimed", false)) one["claimed"] = true
            if (st.optBoolean("deleted", false)) one["deleted"] = true
            listOf("at", "claimedAt", "deletedAt").forEach { k ->
                val v = st.optLong(k, 0L)
                if (v > 0L) one[k] = v
            }
            if (one.isNotEmpty()) out[id] = one
        }
        return out
    }

    /** 문제 오류 제보 → reports (앱 클라이언트는 '생성'만 가능). */    fun submitReport(context: Context, data: JSONObject, onResult: (Boolean, String?) -> Unit) {
        val db = runCatching { FirebaseFirestore.getInstance() }.getOrNull()
        if (db == null) {
            onResult(false, "Firebase를 사용할 수 없습니다")
            return
        }
        val doc = hashMapOf<String, Any?>(
            "questionId" to data.optString("questionId", ""),
            "questionText" to data.optString("questionText", ""),
            "category" to data.optString("category", ""),
            "answer" to data.optString("answer", ""),
            "message" to data.optString("message", "").take(2000),
            "contact" to data.optString("contact", ""),
            "appVersion" to data.optString("appVersion", BuildConfig.VERSION_NAME),
            "platform" to "android",
            "status" to "open",
            "createdAt" to FieldValue.serverTimestamp()
        )
        db.collection("reports").add(doc)
            .addOnSuccessListener { ref -> onResult(true, ref.id) }
            .addOnFailureListener { e -> onResult(false, e.message) }
    }

    /* ── 경량 통계 ─────────────────────────────────────────────── */

    private val DAILY_FIELDS = setOf(
        "app_open", "home_view", "quiz_start", "answer", "correct", "wrong", "giveup",
        "hint_free", "hint_ad", "set_complete", "q1_done", "q10_done",
        "ad_banner", "ad_interstitial", "ad_rewarded",
        /* v1.7.6 — 누적 설치(첫 실행) — 기기당 최초 1회 */
        "first_install"
    )

    /** 상점 상품 ID — stats_daily 에 상품별 결제 건수(iap_<id>)를 남길 때 쓴다(규칙 허용 목록과 같아야 함). */
    private val IAP_PRODUCTS = setOf(
        "removeads", "pass", "syll1", "syll5", "remove5", "meaning5",
        "time5", "double3", "shield2", "theme-paper", "summon_ticket",
        "char_epic", "char_legend", "char_myth",
        /* v1.5.4 — 초월권 5종 · 현금 레벨업 */
        "ticket1", "ticket2", "ticket3", "ticket4", "ticket5", "char_levelup",
        /* v1.7.3 #7951 — 올인원 광고 스킵 패스 */
        "skipallads"
    )

    private fun dayKey(): String =
        SimpleDateFormat("yyyy-MM-dd", Locale.KOREA).format(Date())

    /**
     * 웹의 Remote.stat(name, params) → 하루 단위 카운터 증가.
     *   stats_daily/{yyyy-mm-dd} : 이벤트 카운트(퍼널·수익화 지표)
     *   stats_questions/{id}    : 문항별 노출/정답/오답/포기 (오답률·포기율 랭킹)
     * 보안 규칙이 허용한 필드만 쓴다. 실패해도 게임에는 영향이 없다.
     */
    /* ============================================================
       v1.5.0 — 전체 랭킹 (leaderboard/{uid})
       ------------------------------------------------------------
       users/{uid} 는 본인·관리자만 읽을 수 있으므로, 순위 공개용으로
       닉네임·레벨·레이팅·상식력·트로피만 담은 공개 문서를 따로 둔다.
       규칙(firestore.rules): 읽기 전체 공개, 쓰기는 본인만.
       ============================================================ */
    fun upsertLeaderboard(uid: String, data: JSONObject) {
        if (uid.isBlank()) return
        val db = runCatching { FirebaseFirestore.getInstance() }.getOrNull() ?: return
        val doc = hashMapOf<String, Any>(
            "uid" to uid,
            "nick" to data.optString("nick", "이용자").take(20),
            "level" to data.optInt("level", 1),
            "rating" to data.optInt("rating", 1000),
            "score" to data.optInt("score", 0),
            "trophies" to data.optInt("trophies", 0),
            "wins" to data.optInt("wins", 0),
            "updatedAt" to FieldValue.serverTimestamp()
        )
        runCatching {
            db.collection("leaderboard").document(uid)
                .set(doc, SetOptions.merge())
                .addOnFailureListener { e -> Log.w(TAG, "leaderboard 쓰기 실패: ${e.message}") }
        }
    }

    /** 상위 50명 — sort: rating | score | trophies. 결과는 JSON 배열 문자열. */
    fun fetchLeaderboard(sort: String, limit: Long, cb: (String) -> Unit) {
        val db = runCatching { FirebaseFirestore.getInstance() }.getOrNull()
        if (db == null) { cb(""); return }
        val field = when (sort) {
            "score" -> "score"
            "trophies" -> "trophies"
            else -> "rating"
        }
        runCatching {
            db.collection("leaderboard")
                .orderBy(field, com.google.firebase.firestore.Query.Direction.DESCENDING)
                .limit(if (limit in 1..100) limit else 50)
                .get()
                .addOnSuccessListener { snap ->
                    val arr = JSONArray()
                    snap.documents.forEach { d ->
                        val o = JSONObject()
                        o.put("uid", d.getString("uid") ?: d.id)
                        o.put("nick", d.getString("nick") ?: "이용자")
                        o.put("level", (d.getLong("level") ?: 1L).toInt())
                        o.put("rating", (d.getLong("rating") ?: 1000L).toInt())
                        o.put("score", (d.getLong("score") ?: 0L).toInt())
                        o.put("trophies", (d.getLong("trophies") ?: 0L).toInt())
                        arr.put(o)
                    }
                    cb(arr.toString())
                }
                .addOnFailureListener { e ->
                    Log.w(TAG, "leaderboard 읽기 실패: ${e.message}")
                    cb("")
                }
        }.onFailure { cb("") }
    }

    fun logStat(context: Context, name: String?, params: JSONObject?) {
        val key = (name ?: "").trim()
        if (key.isEmpty()) return
        val data = params ?: JSONObject()
        val db = runCatching { FirebaseFirestore.getInstance() }.getOrNull() ?: return
        val inc = FieldValue.increment(1)
        val day = dayKey()
        val daily = hashMapOf<String, Any>("date" to day)

        when (key) {
            "answer" -> {
                daily["answer"] = inc
                if (data.optInt("ok", 0) == 1) daily["correct"] = inc
                else if (data.optString("how") == "giveup") daily["giveup"] = inc
                else daily["wrong"] = inc
            }
            "giveup" -> daily["giveup"] = inc
            "correct" -> daily["correct"] = inc
            "wrong" -> daily["wrong"] = inc
            "hint_free", "hint_ad", "quiz_start", "home_view", "app_open",
            "set_complete", "q1_done", "q10_done", "ad_banner", "ad_interstitial", "ad_rewarded",
            /* v1.5.4 — 스테이지 이탈 · 캐릭터 성장/초월 · 상자 등급 · 캐릭터 드랍 · 앱 삭제 */
            "stage_start", "stage_complete", "stage_timeout",
            "char_level_coin", "char_level_cash", "char_level_ad",
            "char_transcend_dup", "char_transcend_ticket", "char_drop",
            "chest_normal", "chest_rare", "chest_epic", "chest_legend", "chest_myth",
            "app_remove" -> daily[key] = inc
            /* v1.5.1 — 현금 결제(테스트 결제 포함). 건수 + 금액 + 상품별 건수를 한 문서에 남긴다. */
            "iap" -> {
                daily["iap_count"] = inc
                val krw = data.optInt("krw", 0).coerceIn(0, 1_000_000).toLong()
                if (krw > 0) daily["iap_krw"] = FieldValue.increment(krw)
                val pid = data.optString("product")
                if (IAP_PRODUCTS.contains(pid)) daily["iap_" + pid] = inc
            }
            else -> if (DAILY_FIELDS.contains(key)) daily[key] = inc else return
        }

        runCatching {
            db.collection("stats_daily").document(day)
                .set(daily, SetOptions.merge())
        }.onFailure { Log.w(TAG, "stats_daily 쓰기 실패: ${it.message}") }

        /* v1.5.4 — 레벨별 클리어율(stats_stages/{level}) : 도전 · 클리어 · 시간 초과 */
        if (key == "stage_start" || key == "stage_complete" || key == "stage_timeout") {
            val lv = data.optInt("level", 0)
            if (lv in 1..999) {
                val field = when (key) {
                    "stage_start" -> "start"
                    "stage_complete" -> "complete"
                    else -> "timeout"
                }
                val row = hashMapOf<String, Any>("level" to lv, "at" to Timestamp.now(), field to inc)
                runCatching {
                    db.collection("stats_stages").document(lv.toString())
                        .set(row, SetOptions.merge())
                }.onFailure { Log.w(TAG, "stats_stages 쓰기 실패: ${it.message}") }
            }
        }

        /* 매출 상세 로그 — purchases(관리자만 읽기). 규칙 게시 전에는 조용히 실패한다. */
        if (key == "iap") {
            val row = hashMapOf<String, Any>(
                "product" to data.optString("product").take(32),
                "krw" to data.optInt("krw", 0).coerceIn(0, 1_000_000),
                "platform" to data.optString("platform").take(12),
                "at" to Timestamp.now()
            )
            val uid = runCatching { FirebaseAuth.getInstance().currentUser?.uid }.getOrNull()
            if (!uid.isNullOrBlank()) row["uid"] = uid
            runCatching { db.collection("purchases").add(row) }
                .onFailure { Log.w(TAG, "purchases 쓰기 실패: ${it.message}") }
        }

        if (key == "answer") {
            val qid = data.optString("qid")
            if (qid.isNotEmpty() && qid.length <= 40) {
                val qd = hashMapOf<String, Any>("id" to qid, "shown" to inc)
                if (data.optInt("ok", 0) == 1) qd["correct"] = inc
                else if (data.optString("how") == "giveup") qd["giveup"] = inc
                else qd["wrong"] = inc
                if (data.optInt("hint", 0) == 1) qd["hint_free"] = inc
                runCatching {
                    db.collection("stats_questions").document(qid)
                        .set(qd, SetOptions.merge())
                }.onFailure { Log.w(TAG, "stats_questions 쓰기 실패: ${it.message}") }
            }
        }
    }
}
