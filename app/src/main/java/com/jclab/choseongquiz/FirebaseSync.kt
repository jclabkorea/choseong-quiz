package com.jclab.choseongquiz

import android.content.Context
import android.util.Log
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Source
import org.json.JSONArray
import org.json.JSONObject

/**
 * FirebaseSync — Firestore 원격 설정/퀴즈/오류제보 연결.
 *
 * 앱은 네트워크가 없어도 번들된 200문항으로 그대로 동작해야 하므로,
 *  · 읽기: 실패하면 조용히 기본값(번들)으로 넘어가고, 마지막 성공 결과를 SharedPreferences에 캐시해 둔다.
 *  · 쓰기: 오류 제보만. 실패하면 웹에 실패를 돌려주고 메일 안내로 대체한다.
 *
 * 문서 구조(관리자 사이트 admin/ 과 1:1로 맞춰 둔 계약)
 *   config/app            { ads:{banner,interstitial,rewarded,interstitialInterval},
 *                           hints:{dailyRewardCount,rewardPerAd},
 *                           notice:{on,title,body,version}, updatedAt }
 *   config/daily_schedule { dates:{ "YYYY-MM-DD":[문항 id...] }, updatedAt }
 *   questions/{id}        { id, category, answerMode, question, answer, ... , active }
 *   reports/{autoId}      { questionId, questionText, category, message, contact, appVersion, status:'open', createdAt }
 *   push_campaigns/{id}   { title, body, topic, createdAt }  (관리자 전용 이력)
 */
object FirebaseSync {

    private const val TAG = "FirebaseSync"
    private const val PREFS = "choseong_remote"
    private const val KEY_PAYLOAD = "payload"

    /** 관리자 계정 — Firestore 보안 규칙의 쓰기 허용 대상과 같은 값이어야 한다. */
    const val ADMIN_EMAIL = "jclabkorea@gmail.com"

    private fun defaultConfig(): JSONObject = JSONObject(
        """
        {
          "ads": { "banner": true, "interstitial": true, "rewarded": true, "interstitialInterval": 2 },
          "hints": { "dailyRewardCount": 5, "rewardPerAd": 1 },
          "notice": { "on": false, "title": "", "body": "", "version": "" },
          "version": { "latest": "1.1.0", "min": "1.0.0", "storeUrl": "" }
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

    /**
     * config/app · config/daily_schedule · questions 를 비동기로 읽어 하나의 JSON으로 묶어 돌려준다.
     * 콜백은 항상 한 번 호출된다(실패해도 기본값 payload).
     */
    fun load(context: Context, onReady: (JSONObject) -> Unit) {
        val appContext = context.applicationContext
        val db = runCatching { FirebaseFirestore.getInstance() }.getOrNull()
        if (db == null) {
            onReady(cached(appContext) ?: emptyPayload())
            return
        }

        val payload = emptyPayload()
        var remaining = 3
        val lock = Any()
        var delivered = false

        fun finish() {
            synchronized(lock) {
                remaining -= 1
                if (remaining > 0 || delivered) return
                delivered = true
                appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                    .edit().putString(KEY_PAYLOAD, payload.toString()).apply()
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

        db.collection("questions").limit(500).get()
            .addOnSuccessListener { snap ->
                val arr = JSONArray()
                snap.documents.forEach { doc ->
                    val data = doc.data ?: return@forEach
                    if (data["active"] == false) return@forEach
                    val o = JSONObject()
                    data.forEach { (k, v) -> o.put(k, v) }
                    if (!o.has("id")) o.put("id", doc.id)
                    arr.put(o)
                }
                payload.put("questions", arr)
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
            "createdAt" to com.google.firebase.firestore.FieldValue.serverTimestamp()
        )
        db.collection("reports").add(doc)
            .addOnSuccessListener { ref -> onResult(true, ref.id) }
            .addOnFailureListener { e -> onResult(false, e.message) }
    }
}
