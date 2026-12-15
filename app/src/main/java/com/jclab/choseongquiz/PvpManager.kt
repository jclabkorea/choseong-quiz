package com.jclab.choseongquiz

import android.content.Context
import android.util.Log
import com.google.firebase.Timestamp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.ListenerRegistration
import com.google.firebase.firestore.SetOptions
import org.json.JSONArray
import org.json.JSONObject
import java.util.Date

/**
 * PvpManager — 온라인 1:1 대결을 Firestore 실시간 리스너로 연결한다.
 *
 * 계약
 *   pvp_queue/{uid}                       { uid, level, nick, rating, at, matchId }
 *   pvp_matches/{matchId}                 { a, b, aLevel, bLevel, aNick, bNick, questions:[id x5], state, createdAt }
 *   pvp_matches/{matchId}/players/{uid}   { uid, score, progress, done, result, ratingAfter, at }
 *
 * 흐름
 *   1. 대기열에 내 문서를 쓰고 matchId == "" 인 대기열을 구독한다(복합 인덱스가 필요 없게 한 조건만).
 *   2. 스냅샷에서 나와 레벨 차 ±2 이내의 상대를 찾으면, uid 사전순으로 작은 쪽이 매치 문서를 만든다(경합 방지).
 *   3. 두 사람 모두 matchId 를 자기 대기열 문서에 적고 매치 문서·상대 플레이어 문서를 구독한다.
 *   4. 문제를 풀 때마다 내 점수/진행을 players/{uid} 에 쓰고, 상대 값은 리스너로 받아 JS 로 올린다.
 *
 * JS 로는 window.ChoseongNative.onPvpMatched / onPvpOpponent / onPvpError 로만 알린다.
 * 실패(한도 초과·오프라인·미로그인)는 모두 onPvpError 로 넘겨 JS 가 AI 상대로 대체하게 한다.
 */
class PvpManager(private val context: Context, private val emit: (String, String) -> Unit) {

    companion object {
        private const val TAG = "PvpManager"
        private const val LEVEL_RANGE = 2          // ±2 레벨
        private const val QUESTION_COUNT = 5
    }

    private val db: FirebaseFirestore? = runCatching { FirebaseFirestore.getInstance() }.getOrNull()

    private var queueReg: ListenerRegistration? = null
    private var matchReg: ListenerRegistration? = null
    private var oppReg: ListenerRegistration? = null

    private var uid: String = ""
    private var level: Int = 1
    private var nick: String = ""
    private var rating: Int = 1000
    private var candidates: List<String> = emptyList()
    private var matchId: String = ""
    private var emitted = false
    private var oppUid: String = ""

    /* ---------- 대기열 ---------- */
    /** 전체 랜덤 매칭 — matchId 가 빈 대기열에서 상대를 찾는다. */
    fun join(level: Int, nick: String, rating: Int, idsJson: String) =
        joinScope("", level, nick, rating, idsJson)

    /** 친구 방 만들기 — 같은 초대 코드를 쓴 사람끼리만 만난다(matchId = "room:CODE"). */
    fun createRoom(code: String, level: Int, nick: String, rating: Int, idsJson: String) =
        joinScope(roomScope(code), level, nick, rating, idsJson)

    /** 친구 코드로 입장 — 방장이 만든 scope 에 내 대기열 문서를 올린다. */
    fun joinRoom(code: String, level: Int, nick: String, rating: Int, idsJson: String) =
        joinScope(roomScope(code), level, nick, rating, idsJson)

    private fun roomScope(code: String): String =
        "room:" + code.uppercase().replace(Regex("[^A-Z0-9]"), "").take(6)

    private fun joinScope(scope: String, level: Int, nick: String, rating: Int, idsJson: String) {
        leave()
        val user = runCatching { FirebaseAuth.getInstance().currentUser }.getOrNull()
        if (user == null) { emit("error", "auth-required"); return }
        val store = db ?: run { emit("error", "unavailable"); return }

        this.uid = user.uid
        this.level = if (level < 1) 1 else level
        this.nick = nick.take(20).ifBlank { user.displayName ?: "이용자" }
        this.rating = rating
        this.matchId = ""
        this.emitted = false
        this.oppUid = ""
        this.candidates = parseIds(idsJson)

        val mine = hashMapOf(
            "uid" to uid,
            "level" to this.level,
            "nick" to this.nick,
            "rating" to rating,
            "matchId" to scope,
            "at" to FieldValue.serverTimestamp()
        )
        store.collection("pvp_queue").document(uid).set(mine)
            .addOnFailureListener { e -> fail(e) }

        queueReg = store.collection("pvp_queue")
            .whereEqualTo("matchId", scope)
            .addSnapshotListener { snap, error ->
                if (error != null) { fail(error); return@addSnapshotListener }
                if (snap == null || matchId.isNotEmpty()) return@addSnapshotListener
                val others = snap.documents
                    .filter { it.id != uid }
                    .mapNotNull { d ->
                        val lv = (d.getLong("level") ?: 1L).toInt()
                        val at = (d.get("at") as? Timestamp)?.seconds ?: 0L
                        Pair(d.id, Triple(lv, at, d.getString("nick") ?: "상대"))
                    }
                    .filter { (_, t) -> Math.abs(t.first - this.level) <= LEVEL_RANGE }
                    .sortedBy { (_, t) -> t.second }

                val other = others.firstOrNull() ?: return@addSnapshotListener
                val otherUid = other.first
                val otherLevel = other.second.first
                val otherNick = other.second.third
                pair(otherUid, otherLevel, otherNick, store)
            }
    }

    private fun parseIds(json: String): List<String> {
        return runCatching {
            val arr = JSONArray(json)
            (0 until arr.length()).mapNotNull { arr.optString(it).takeIf { s -> s.isNotBlank() } }
        }.getOrDefault(emptyList())
    }

    /** 두 사람의 uid 를 사전순으로 정렬한 값이 매치 문서 id — 양쪽이 같은 id 를 계산한다. */
    private fun pair(otherUid: String, otherLevel: Int, otherNick: String, store: FirebaseFirestore) {
        if (uid.isEmpty() || otherUid.isEmpty()) return
        val a = if (uid < otherUid) uid else otherUid
        val b = if (uid < otherUid) otherUid else uid
        val id = a + "_" + b
        if (matchId == id) return
        matchId = id

        store.collection("pvp_queue").document(uid)
            .set(hashMapOf("matchId" to id), SetOptions.merge())
            .addOnFailureListener { e -> fail(e) }

        if (uid == a) {
            /* 사전순으로 앞인 쪽이 매치 문서를 만든다(이미 있으면 그대로 쓴다) */
            val doc = store.collection("pvp_matches").document(id)
            doc.get().addOnSuccessListener { snap ->
                if (snap.exists()) { listenMatch(store, id); return@addOnSuccessListener }
                val questions = candidates.shuffled().take(QUESTION_COUNT)
                if (questions.size < QUESTION_COUNT) { emit("error", "no-questions"); return@addOnSuccessListener }
                val aLevel = if (uid == a) level else otherLevel
                val bLevel = if (uid == a) otherLevel else level
                val aNick = if (uid == a) nick else otherNick
                val bNick = if (uid == a) otherNick else nick
                doc.set(hashMapOf(
                    "a" to a, "b" to b,
                    "aLevel" to aLevel, "bLevel" to bLevel,
                    "aNick" to aNick, "bNick" to bNick,
                    "questions" to questions,
                    "state" to "playing",
                    "createdAt" to FieldValue.serverTimestamp()
                )).addOnSuccessListener { listenMatch(store, id) }
                    .addOnFailureListener { e -> fail(e) }
            }.addOnFailureListener { e -> fail(e) }
        } else {
            listenMatch(store, id)
        }
    }

    private fun listenMatch(store: FirebaseFirestore, id: String) {
        if (matchReg != null) return
        matchReg = store.collection("pvp_matches").document(id)
            .addSnapshotListener { snap, error ->
                if (error != null) { fail(error); return@addSnapshotListener }
                if (snap == null || !snap.exists()) return@addSnapshotListener
                val isA = snap.getString("a") == uid
                oppUid = (if (isA) snap.getString("b") else snap.getString("a")) ?: ""
                if (!emitted) {
                    emitted = true
                    val qs = snap.get("questions") as? List<*>
                    val arr = JSONArray()
                    qs?.forEach { if (it != null) arr.put(it.toString()) }
                    val oppLevel = (if (isA) snap.getLong("bLevel") else snap.getLong("aLevel"))?.toInt() ?: level
                    val oppNick = (if (isA) snap.getString("bNick") else snap.getString("aNick")) ?: "상대"
                    val opp = JSONObject().apply {
                        put("nick", oppNick)
                        put("level", oppLevel)
                        put("rating", rating)
                    }
                    val out = JSONObject().apply {
                        put("matchId", id)
                        put("ghost", false)
                        put("opponent", opp)
                        put("questions", arr)
                    }
                    emit("matched", out.toString())
                    listenOpponent(store, id, oppUid)
                }
            }
    }

    private fun listenOpponent(store: FirebaseFirestore, id: String, opp: String) {
        if (opp.isEmpty() || oppReg != null) return
        oppReg = store.collection("pvp_matches").document(id)
            .collection("players").document(opp)
            .addSnapshotListener { snap, error ->
                if (error != null) { fail(error); return@addSnapshotListener }
                if (snap == null || !snap.exists()) return@addSnapshotListener
                val out = JSONObject().apply {
                    put("score", (snap.getLong("score") ?: 0L).toInt())
                    put("progress", (snap.getLong("progress") ?: 0L).toInt())
                    put("done", snap.getBoolean("done") ?: false)
                }
                emit("opponent", out.toString())
            }
    }

    /* ---------- 내 점수 ---------- */
    fun submit(matchId: String, score: Int, progress: Int, done: Boolean) {
        val store = db ?: return
        val id = matchId.ifEmpty { this.matchId }
        if (id.isEmpty() || uid.isEmpty()) return
        val doc = hashMapOf<String, Any>(
            "uid" to uid,
            "score" to score,
            "progress" to progress,
            "done" to done,
            "at" to FieldValue.serverTimestamp()
        )
        store.collection("pvp_matches").document(id)
            .collection("players").document(uid)
            .set(doc, SetOptions.merge())
            .addOnFailureListener { e -> Log.w(TAG, "점수 쓰기 실패: ${e.message}") }
    }

    /* ---------- 정리 ---------- */
    fun leave() {
        queueReg?.remove(); queueReg = null
        matchReg?.remove(); matchReg = null
        oppReg?.remove(); oppReg = null
        val store = db
        if (store != null && uid.isNotEmpty()) {
            runCatching { store.collection("pvp_queue").document(uid).delete() }
        }
        uid = ""
        matchId = ""
        oppUid = ""
        emitted = false
    }

    private fun fail(e: Exception) {
        val code = when (e) {
            is com.google.firebase.firestore.FirebaseFirestoreException -> e.code.name.lowercase()
            else -> "unavailable"
        }
        Log.w(TAG, "PvP 실패($code): ${e.message}")
        emit("error", code)
    }
}
