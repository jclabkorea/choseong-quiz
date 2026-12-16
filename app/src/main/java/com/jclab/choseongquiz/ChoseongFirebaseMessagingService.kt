package com.jclab.choseongquiz

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * ChoseongFirebaseMessagingService — 오늘의 퀴즈·공지 푸시.
 *
 *  · onNewToken : 알림을 선택한 기기만 토픽을 다시 구독한다.
 *  · onMessageReceived : 알림 채널(choseong_notice)을 만들고 알림을 띄운다. 탭하면 MainActivity 로 간다.
 *
 * 앱이 꺼져 있을 때 오는 "알림 메시지"는 FCM SDK가 매니페스트의
 * default_notification_channel_id(choseong_notice) 로 직접 표시하므로, 여기서는
 * 앱이 켜져 있을 때(포그라운드)와 데이터 메시지를 처리한다.
 */
class ChoseongFirebaseMessagingService : FirebaseMessagingService() {

    companion object {
        const val CHANNEL_ID = "choseong_notice"
        const val TOPIC_ALL = "all_users"
        const val TOPIC_DAILY = "daily_quiz"
        private const val PREFS = "choseong_remote"
        private const val KEY_TOPICS = "topics_subscribed"

        fun topicsEnabled(context: Context): Boolean =
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_TOPICS, false)

        fun systemEnabled(context: Context): Boolean {
            if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            return manager.getNotificationChannel(CHANNEL_ID)?.importance != NotificationManager.IMPORTANCE_NONE
        }

        /** 알림 채널은 앱을 켜 둔 상태에서도 필요하므로 한 번만 만들어 둔다. */
        fun ensureChannel(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val mgr = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (mgr.getNotificationChannel(CHANNEL_ID) != null) return
            val channel = NotificationChannel(
                CHANNEL_ID,
                context.getString(R.string.notification_channel_name),
                NotificationManager.IMPORTANCE_DEFAULT
            ).apply {
                description = context.getString(R.string.notification_channel_desc)
                setShowBadge(true)
            }
            mgr.createNotificationChannel(channel)
        }

        /** all_users / daily_quiz 토픽 구독(중복 호출해도 안전하다). */
        fun subscribeTopics(context: Context) {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            prefs.edit().putBoolean(KEY_TOPICS, true).apply()
            val messaging = runCatching { com.google.firebase.messaging.FirebaseMessaging.getInstance() }.getOrNull() ?: return
            messaging.subscribeToTopic(TOPIC_ALL)
            messaging.subscribeToTopic(TOPIC_DAILY)
        }

        /** 설정에서 알림을 끌 때 토픽 구독을 해제한다(권한 자체는 OS가 관리). */
        fun unsubscribeTopics(context: Context) {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            prefs.edit().putBoolean(KEY_TOPICS, false).apply()
            val messaging = runCatching { com.google.firebase.messaging.FirebaseMessaging.getInstance() }.getOrNull() ?: return
            messaging.unsubscribeFromTopic(TOPIC_ALL)
            messaging.unsubscribeFromTopic(TOPIC_DAILY)
        }
    }

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        ensureChannel(this)
        if (topicsEnabled(this) && systemEnabled(this)) subscribeTopics(this)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)
        if (!topicsEnabled(this) || !systemEnabled(this)) return
        ensureChannel(this)

        val data = message.data
        val title = message.notification?.title
            ?: data["title"]
            ?: getString(R.string.notification_default_title)
        val body = message.notification?.body
            ?: data["body"]
            ?: return

        val open = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val pending = PendingIntent.getActivity(
            this, 0, open,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(pending)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .build()

        // Android 13+ 는 POST_NOTIFICATIONS 권한이 있어야 표시된다(없으면 조용히 넘어감).
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            androidx.core.content.ContextCompat.checkSelfPermission(
                this, android.Manifest.permission.POST_NOTIFICATIONS
            ) == android.content.pm.PackageManager.PERMISSION_GRANTED
        ) {
            runCatching {
                NotificationManagerCompat.from(this).notify((System.currentTimeMillis() % 100000).toInt(), notification)
            }
        }
    }
}
