package com.jclab.choseongquiz

import android.content.Context
import android.util.Log
import com.google.firebase.Timestamp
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
 *                           version:{latest,min,storeUrl},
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
          "ads": { "banner": true, "interstitial": true, "rewarded": true, "interstitialInterval": 2,
                   "bannerUnitId": "", "interstitialUnitId": "", "rewardedUnitId": "" },
          "hints": { "dailyRewardCount": 5, "rewardPerAd": 1 },
          "notice": { "on": false, "title": "", "body": "", "version": "" },
          "version": { "latest": "1.2.0", "min": "1.0.0", "storeUrl": "" },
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
    fun load(context: Context, onReady: (JSONObject) -> Unit) {
        val appContext = context.applicationContext
        val prefs = appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val db = runCatching { FirebaseFirestore.getInstance() }.getOrNull()
        val cachedPayload = cached(appContext)
        if (db == null) {
            onReady(cachedPayload ?: emptyPayload())
            return
        }

        val payload = emptyPayload()
        var remaining = 3
        val lock = Any()
        var delivered = false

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
            .addOnFailureListener { e -> Log.w(TAG, "config/app 읽기 실패: ${e.message}") }
            .addOnCompleteListener { finish() }

        db.document("config/daily_schedule").get()
            .addOnSuccessListener { snap ->
                val dates = snap.get("dates")
                if (dates is Map<*, *>) {
                    payload.put("schedule", JSONObject(dates as Map<*, *>))
                }
            }
            .addOnFailureListener { e -> Log.w(TAG, "daily_schedule 읽기 실패: ${e.message}") }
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
            .addOnFailureListener { e -> Log.w(TAG, "questions 읽기 실패: ${e.message}") }
            .addOnCompleteListener { finish() }
    }

    /** 기본값 위에 문서 값을 얕게 덮어쓴다(중첩 한 단계까지). */
    private fun mergeInto(target: JSONObject, source: Map<String, Any?>) {
        source.forEach { (key, value) ->
            if (value is Map<*, *>) {
                val child = target.optJSONObject(key) ?: JSONObject()
                mergeInto(child, value as Map<String, Any?>)
                target.put(key, child)
            } else if (value != null) {
                target.put(key, value)
            }
        }
    }

    /** 문제 오류 제보 → reports (앱 클라이언트는 '생성'만 가능). */
    fun submitReport(context: Context, data: JSONObject, onResult: (Boolean, String?) -> Unit) {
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
        "ad_interstitial", "ad_rewarded"
    )

    private fun dayKey(): String =
        SimpleDateFormat("yyyy-MM-dd", Locale.KOREA).format(Date())

    /**
     * 웹의 Remote.stat(name, params) → 하루 단위 카운터 증가.
     *   stats_daily/{yyyy-mm-dd} : 이벤트 카운트(퍼널·수익화 지표)
     *   stats_questions/{id}    : 문항별 노출/정답/오답/포기 (오답률·포기율 랭킹)
     * 보안 규칙이 허용한 필드만 쓴다. 실패해도 게임에는 영향이 없다.
     */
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
            "set_complete", "q1_done", "q10_done", "ad_interstitial", "ad_rewarded" -> daily[key] = inc
            else -> if (DAILY_FIELDS.contains(key)) daily[key] = inc else return
        }

        runCatching {
            db.collection("stats_daily").document(day)
                .set(daily, SetOptions.merge())
        }.onFailure { Log.w(TAG, "stats_daily 쓰기 실패: ${it.message}") }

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
