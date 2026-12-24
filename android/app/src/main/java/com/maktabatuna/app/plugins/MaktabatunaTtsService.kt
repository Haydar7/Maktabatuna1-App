package com.maktabatuna.app.plugins

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import com.maktabatuna.app.MainActivity
import com.maktabatuna.app.R

/**
 * Foreground mediaPlayback service keeping the app process alive with:
 * - Native MediaSession (lock screen, Bluetooth, and headset media buttons)
 * - Notification.MediaStyle with monochrome small icon
 * - Audio focus handling & transient duck/loss pause safety
 * - Bounded partial WakeLock while actively playing
 * - Safe lifecycle cleanup on pause, stop, and task removal
 *
 * NOTE: Audio synthesis (tiny-voca-arabic + CATT ONNX) runs in the WebView.
 * This service prevents background throttling during active listening and
 * dispatches native transport controls back to JS via MaktabatunaTTSPlugin.
 */
class MaktabatunaTtsService : Service() {

    companion object {
        const val CHANNEL_ID = "maktabatuna_tts_channel"
        const val NOTIFICATION_ID = 4107

        const val ACTION_UPDATE = "com.maktabatuna.app.tts.UPDATE"
        const val ACTION_STOP = "com.maktabatuna.app.tts.STOP"
        const val ACTION_CMD = "com.maktabatuna.app.tts.CMD"

        const val EXTRA_TITLE = "title"
        const val EXTRA_SUBTITLE = "subtitle"
        const val EXTRA_PLAYING = "playing"
        const val EXTRA_PAUSED = "paused"
        const val EXTRA_POSITION = "position"
        const val EXTRA_TOTAL = "total"
        const val EXTRA_COMMAND = "cmd"

        @Volatile
        var commandListener: ((String) -> Unit)? = null

        @Volatile
        var isServiceRunning: Boolean = false

        @Volatile
        var isActivelyPlaying: Boolean = false

        /** Read-only observer hook for non-TTS subsystems (e.g. OcrResourceCoordinator). */
        @Volatile
        var playbackStateListener: ((isRunning: Boolean, isPlaying: Boolean) -> Unit)? = null
    }

    private var wakeLock: PowerManager.WakeLock? = null
    private var audioManager: AudioManager? = null
    private var focusRequest: AudioFocusRequest? = null
    private var mediaSession: MediaSession? = null
    private var hasFocus = false
    private var isForeground = false

    private val focusListener = AudioManager.OnAudioFocusChangeListener { change ->
        when (change) {
            AudioManager.AUDIOFOCUS_LOSS,
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
                commandListener?.invoke("pause")
            }
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
                // Keep playing gently during brief notification cues
            }
            AudioManager.AUDIOFOCUS_GAIN -> {
                // Do not auto-resume without explicit user intent
            }
        }
    }

    private var noisyReceiverRegistered = false

    private val noisyAudioReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY && isActivelyPlaying) {
                commandListener?.invoke("pause")
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        isServiceRunning = true
        isActivelyPlaying = false
        playbackStateListener?.invoke(true, false)
        audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        ensureChannel()
        initMediaSession()
        try {
            registerReceiver(noisyAudioReceiver, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY))
            noisyReceiverRegistered = true
        } catch (_: Exception) {
            noisyReceiverRegistered = false
        }
    }

    private fun initMediaSession() {
        try {
            mediaSession = MediaSession(this, "MaktabatunaTTS").apply {
                setCallback(object : MediaSession.Callback() {
                    override fun onPlay() { commandListener?.invoke("play") }
                    override fun onPause() { commandListener?.invoke("pause") }
                    override fun onSkipToNext() { commandListener?.invoke("next") }
                    override fun onSkipToPrevious() { commandListener?.invoke("prev") }
                    override fun onStop() {
                        commandListener?.invoke("stop")
                        cleanupAndStop()
                    }
                })
                isActive = true
            }
        } catch (_: Exception) {
            mediaSession = null
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_CMD -> {
                val cmd = intent.getStringExtra(EXTRA_COMMAND) ?: return START_NOT_STICKY
                commandListener?.invoke(cmd)
                if (cmd == "stop") {
                    cleanupAndStop()
                }
            }
            ACTION_STOP -> cleanupAndStop()
            ACTION_UPDATE -> {
                val title = (intent.getStringExtra(EXTRA_TITLE) ?: "مكتبتنا — قارئ صوتي").take(140)
                val subtitle = (intent.getStringExtra(EXTRA_SUBTITLE) ?: "").take(180)
                val playing = intent.getBooleanExtra(EXTRA_PLAYING, false)
                val paused = intent.getBooleanExtra(EXTRA_PAUSED, false)
                val position = intent.getIntExtra(EXTRA_POSITION, 0).coerceAtLeast(0)
                val total = intent.getIntExtra(EXTRA_TOTAL, 0).coerceAtLeast(0)

                updateMediaSessionState(title, subtitle, playing, paused, position, total)
                val notification = buildNotification(title, subtitle, playing)

                if (isActivelyPlaying != playing) {
                    isActivelyPlaying = playing
                    playbackStateListener?.invoke(isServiceRunning, playing)
                }

                if (playing) {
                    requestFocusAndWakeLock()
                    promoteToForeground(notification)
                } else {
                    releaseWakeLock()
                    releaseAudioFocus()
                    if (isForeground) {
                        // Detach from foreground while paused so notification remains dismissible
                        stopForeground(STOP_FOREGROUND_DETACH)
                        isForeground = false
                    }
                    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                    try {
                        nm.notify(NOTIFICATION_ID, notification)
                    } catch (_: SecurityException) {
                        // Notification permission denied on Android 13+; continue safely
                    }
                }
            }
        }
        return START_NOT_STICKY
    }

    private fun promoteToForeground(notification: Notification) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
            isForeground = true
        } catch (_: Exception) {
            // Gracefully absorb Android 12+ ForegroundServiceStartNotAllowedException
            isForeground = false
        }
    }

    private fun updateMediaSessionState(
        title: String,
        subtitle: String,
        playing: Boolean,
        paused: Boolean,
        position: Int,
        total: Int
    ) {
        val session = mediaSession ?: return
        try {
            val metadata = MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, subtitle.ifEmpty { "قراءة محلية دون اتصال" })
                .putString(MediaMetadata.METADATA_KEY_ALBUM, "مكتبتنا")
                .apply {
                    if (total > 0) putLong(MediaMetadata.METADATA_KEY_NUM_TRACKS, total.toLong())
                }
                .build()
            session.setMetadata(metadata)

            val pbState = when {
                playing -> PlaybackState.STATE_PLAYING
                paused -> PlaybackState.STATE_PAUSED
                else -> PlaybackState.STATE_STOPPED
            }
            val actions = PlaybackState.ACTION_PLAY or
                PlaybackState.ACTION_PAUSE or
                PlaybackState.ACTION_PLAY_PAUSE or
                PlaybackState.ACTION_SKIP_TO_NEXT or
                PlaybackState.ACTION_SKIP_TO_PREVIOUS or
                PlaybackState.ACTION_STOP
            session.setPlaybackState(
                PlaybackState.Builder()
                    .setActions(actions)
                    .setState(pbState, position.toLong(), if (playing) 1.0f else 0.0f)
                    .build()
            )
            session.isActive = playing || paused
        } catch (_: Exception) {
        }
    }

    private fun ensureChannel() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
            val ch = NotificationChannel(
                CHANNEL_ID,
                "القارئ الصوتي — مكتبتنا",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "عناصر تحكم تشغيل القراءة الصوتية للكتب العربية"
                setShowBadge(false)
            }
            nm.createNotificationChannel(ch)
        }
    }

    private fun buildNotification(title: String, subtitle: String, playing: Boolean): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentPi = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        fun action(reqCode: Int, iconRes: Int, label: String, cmd: String): Notification.Action {
            val i = Intent(this, MaktabatunaTtsService::class.java).apply {
                action = ACTION_CMD
                putExtra(EXTRA_COMMAND, cmd)
            }
            val pi = PendingIntent.getService(
                this,
                reqCode,
                i,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            return Notification.Action.Builder(
                Icon.createWithResource(this, iconRes),
                label,
                pi
            ).build()
        }

        val toggleIcon = if (playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play
        val toggleLabel = if (playing) "إيقاف مؤقت" else "تشغيل"

        val deleteIntent = Intent(this, MaktabatunaTtsService::class.java).apply {
            action = ACTION_CMD
            putExtra(EXTRA_COMMAND, "stop")
        }
        val deletePi = PendingIntent.getService(
            this,
            9,
            deleteIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_maktabatuna)
            .setContentTitle(title)
            .setContentText(subtitle.ifEmpty { "قراءة محلية دون اتصال" })
            .setContentIntent(contentPi)
            .setDeleteIntent(deletePi)
            .setOngoing(playing)
            .setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(action(1, android.R.drawable.ic_media_previous, "السابق", "prev"))
            .addAction(action(2, toggleIcon, toggleLabel, "toggle"))
            .addAction(action(3, android.R.drawable.ic_media_next, "التالي", "next"))
            .addAction(action(4, android.R.drawable.ic_menu_close_clear_cancel, "إيقاف", "stop"))

        val style = Notification.MediaStyle()
            .setShowActionsInCompactView(0, 1, 2)
        mediaSession?.sessionToken?.let { style.setMediaSession(it) }
        builder.setStyle(style)

        return builder.build()
    }

    private fun requestFocusAndWakeLock() {
        if (!hasFocus) {
            val am = audioManager ?: return
            val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
                .setOnAudioFocusChangeListener(focusListener)
                .build()
            focusRequest = req
            hasFocus = am.requestAudioFocus(req) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        }
        if (wakeLock?.isHeld != true) {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Maktabatuna:TtsPlayback").apply {
                setReferenceCounted(false)
                acquire(60 * 60 * 1000L) // bounded 1-hour safety cap
            }
        }
    }

    private fun releaseWakeLock() {
        try {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        } catch (_: Exception) {
        }
        wakeLock = null
    }

    private fun releaseAudioFocus() {
        if (!hasFocus) return
        val am = audioManager ?: return
        try {
            focusRequest?.let { am.abandonAudioFocusRequest(it) }
        } catch (_: Exception) {
        }
        hasFocus = false
    }

    private fun cleanupAndStop() {
        if (isActivelyPlaying) {
            isActivelyPlaying = false
            playbackStateListener?.invoke(isServiceRunning, false)
        }
        releaseWakeLock()
        releaseAudioFocus()
        try {
            mediaSession?.isActive = false
        } catch (_: Exception) {
        }
        if (isForeground) {
            stopForeground(STOP_FOREGROUND_REMOVE)
            isForeground = false
        } else {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.cancel(NOTIFICATION_ID)
        }
        stopSelf()
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        // WebView is torn down when task is swiped away; stop service cleanly
        commandListener?.invoke("stop")
        cleanupAndStop()
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        isServiceRunning = false
        isActivelyPlaying = false
        playbackStateListener?.invoke(false, false)
        releaseWakeLock()
        releaseAudioFocus()
        try {
            mediaSession?.release()
        } catch (_: Exception) {
        }
        if (noisyReceiverRegistered) {
            try {
                unregisterReceiver(noisyAudioReceiver)
            } catch (_: Exception) {
            }
            noisyReceiverRegistered = false
        }
        mediaSession = null
        super.onDestroy()
    }
}
