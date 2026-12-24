package com.maktabatuna.app.ocr

import android.content.Context
import android.net.Uri
import android.os.Process
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.util.concurrent.Executors

/**
 * Single unified native OCR job scheduler & queue manager (Architecture v2.0).
 *
 * Key guarantees:
 * - Bounded priority queue (P0..P3) with fair anti-starvation aging.
 * - P3 background library indexing is DISABLED by default.
 * - Deduplication key is strictly SHA-256(bookKey, pageNo, pageHash, modelVersion, profileId).
 * - `subscriberId` (e.g. search queryToken or active page token) is tracked as a subscriber set;
 *   unsubscribing cancels the job ONLY when zero subscribers remain.
 * - Independent per-page fault isolation with bounded retry for transient errors only.
 * - Persistent job records in `maktabatuna_ocr.db` with crash recovery on startup.
 * - Dedicated single-thread background inference executor (NEVER touches Main Thread).
 */
class OcrJobManager(
    context: Context,
    @Volatile private var config: OcrEngineConfig,
    private val modelManager: OcrModelManager,
    private val database: OcrDatabase,
    private val resourceCoordinator: OcrResourceCoordinator,
    private val pipeline: OcrPipeline
) {
    data class QueueEvent(
        val dedupKey: String,
        val status: OcrJobStatus,
        val pauseReason: OcrPauseReason,
        val stage: Int = 0,
        val stageLabel: String = "",
        val output: OcrPageOutput? = null,
        val errorMessage: String? = null,
        val bookKey: String = "",
        val pageNo: Int = -1
    )

    data class QueueSummary(
        val activeCount: Int,
        val queuedCount: Int,
        val runningCount: Int,
        val pausedCount: Int,
        val runningBookKey: String?,
        val runningPageNo: Int
    )

    private val appContext = context.applicationContext
    private val inferExecutor = Executors.newSingleThreadExecutor { runnable ->
        Thread({
            Process.setThreadPriority(Process.THREAD_PRIORITY_BACKGROUND)
            runnable.run()
        }, "mkt-ocr-infer").apply { isDaemon = true }
    }
    private val inferDispatcher: CoroutineDispatcher = inferExecutor.asCoroutineDispatcher()
    private val scope = CoroutineScope(SupervisorJob() + inferDispatcher)

    private val stateMutex = Mutex()
    private val activeJobs = LinkedHashMap<String, OcrJobRecord>()
    private var runningDedupKey: String? = null
    private var runningCoroutine: Job? = null
    private var workerLoopJob: Job? = null
    private var idleWatchJob: Job? = null

    @Volatile private var started = false
    @Volatile var eventListener: ((QueueEvent) -> Unit)? = null

    fun start() {
        if (started) return
        started = true
        resourceCoordinator.start { decision -> onResourceChange(decision) }

        scope.launch {
            // Recover interrupted jobs from prior process termination
            val recovered = database.recoverInterruptedJobs()
            stateMutex.withLock {
                for (rec in recovered) {
                    if (rec.priority == OcrPriority.P3_BACKGROUND_ALL && !config.p3BackgroundEnabled) {
                        continue
                    }
                    if (activeJobs.size < config.maxQueueSize) {
                        activeJobs[rec.dedupKey] = rec
                    }
                }
            }
            ensureWorkerRunning()
            startIdleWatchdog()
        }
    }

    fun updateConfig(newConfig: OcrEngineConfig) {
        config = newConfig
    }

    /**
     * Enqueues or merges a page request. Returns the canonical dedupKey (or null if queue is full
     * or P3 is disabled). When `forceReprocess` is true, bypasses the existing-result short-circuit
     * while Shadow-then-Swap preserves any manual user edit.
     */
    suspend fun enqueue(request: OcrJobRequest, forceReprocess: Boolean = false): String? {
        if (request.priority == OcrPriority.P3_BACKGROUND_ALL && !config.p3BackgroundEnabled) {
            return null
        }

        val modelVersion = modelManager.loadDefaultSpecFromAssets().let { res ->
            when (res) {
                is StageResult.Ok -> config.modelSpec?.modelVersion ?: res.value.modelVersion
                is StageResult.Err -> config.modelSpec?.modelVersion ?: "unknown"
            }
        }
        val effectiveHash = if (forceReprocess) "${request.pageHash}#re:${System.currentTimeMillis()}" else request.pageHash
        val identity = PageIdentity(
            bookKey = request.sourceRef.bookKey,
            pageNo = request.pageNo,
            pageHash = effectiveHash,
            modelVersion = modelVersion,
            profileId = request.profile.profileId
        )
        val key = identity.dedupKey

        // Short-circuit if an active verified OCR result already exists for this exact identity.
        if (!forceReprocess && database.hasActiveResult(identity)) {
            eventListener?.invoke(
                QueueEvent(
                    dedupKey = key,
                    status = OcrJobStatus.SUCCEEDED,
                    pauseReason = OcrPauseReason.NONE,
                    bookKey = identity.bookKey,
                    pageNo = identity.pageNo
                )
            )
            return key
        }

        val now = System.currentTimeMillis()
        stateMutex.withLock {
            val existing = activeJobs[key]
            if (existing != null) {
                val mergedSubs = existing.subscribers + request.subscriberId
                val boostedPrio = if (request.priority.rank < existing.priority.rank) request.priority else existing.priority
                val merged = existing.copy(
                    subscribers = mergedSubs,
                    priority = boostedPrio,
                    updatedAt = now
                )
                activeJobs[key] = merged
                database.upsertJob(merged)
                return key
            }

            if (activeJobs.size >= config.maxQueueSize) {
                // Evict only lowest-priority non-running job if an urgent P0/P1 arrives
                val evict = if (request.priority.rank <= OcrPriority.P1_SEARCH.rank) {
                    activeJobs.values
                        .filter { it.dedupKey != runningDedupKey && it.priority.rank > request.priority.rank }
                        .maxByOrNull { it.priority.rank }
                } else null
                if (evict != null) {
                    activeJobs.remove(evict.dedupKey)
                } else {
                    return null
                }
            }

            val record = OcrJobRecord(
                dedupKey = key,
                bookKey = identity.bookKey,
                pageNo = identity.pageNo,
                pageHash = identity.pageHash,
                modelVersion = identity.modelVersion,
                profileId = identity.profileId,
                sourceUri = request.sourceRef.sourceUri.toString(),
                sourceType = request.sourceRef.sourceType,
                priority = request.priority,
                status = OcrJobStatus.QUEUED,
                pauseReason = OcrPauseReason.NONE,
                attemptCount = 0,
                maxAttempts = config.maxTransientRetries,
                subscribers = setOf(request.subscriberId),
                errorCode = OcrErrorCode.NONE,
                errorMessage = null,
                createdAt = now,
                updatedAt = now
            )
            activeJobs[key] = record
            database.upsertJob(record)
            eventListener?.invoke(
                QueueEvent(
                    dedupKey = key,
                    status = OcrJobStatus.QUEUED,
                    pauseReason = OcrPauseReason.NONE,
                    bookKey = identity.bookKey,
                    pageNo = identity.pageNo
                )
            )
        }

        ensureWorkerRunning()
        return key
    }

    /**
     * Unsubscribes a consumer (e.g. an obsolete search queryToken).
     * Cancels the shared job ONLY if no other subscribers still need this page.
     */
    suspend fun unsubscribe(dedupKey: String, subscriberId: String) {
        val shouldCancelRunning = stateMutex.withLock {
            val rec = activeJobs[dedupKey] ?: return@withLock false
            val remaining = rec.subscribers - subscriberId
            if (remaining.isNotEmpty()) {
                val updated = rec.copy(subscribers = remaining, updatedAt = System.currentTimeMillis())
                activeJobs[dedupKey] = updated
                database.upsertJob(updated)
                false
            } else {
                activeJobs.remove(dedupKey)
                val cancelled = rec.copy(
                    subscribers = emptySet(),
                    status = OcrJobStatus.CANCELLED,
                    updatedAt = System.currentTimeMillis()
                )
                database.upsertJob(cancelled)
                eventListener?.invoke(
                    QueueEvent(dedupKey, OcrJobStatus.CANCELLED, OcrPauseReason.NONE, bookKey = rec.bookKey, pageNo = rec.pageNo)
                )
                runningDedupKey == dedupKey
            }
        }
        if (shouldCancelRunning) {
            runningCoroutine?.cancel()
        }
    }

    /**
     * Atomically unsubscribes a consumer (e.g., cancelled search queryToken) across ALL active jobs
     * without killing jobs still held by another subscriber.
     */
    suspend fun cancelSubscriber(subscriberId: String): Int {
        var removedCount = 0
        val shouldCancelRunning = stateMutex.withLock {
            var cancelRunning = false
            val keys = activeJobs.keys.toList()
            val now = System.currentTimeMillis()
            for (k in keys) {
                val rec = activeJobs[k] ?: continue
                if (!rec.subscribers.contains(subscriberId)) continue
                val remaining = rec.subscribers - subscriberId
                if (remaining.isNotEmpty()) {
                    val updated = rec.copy(subscribers = remaining, updatedAt = now)
                    activeJobs[k] = updated
                    database.upsertJob(updated)
                } else {
                    activeJobs.remove(k)
                    removedCount++
                    val cancelled = rec.copy(
                        subscribers = emptySet(),
                        status = OcrJobStatus.CANCELLED,
                        updatedAt = now
                    )
                    database.upsertJob(cancelled)
                    eventListener?.invoke(
                        QueueEvent(k, OcrJobStatus.CANCELLED, OcrPauseReason.NONE, bookKey = rec.bookKey, pageNo = rec.pageNo)
                    )
                    if (runningDedupKey == k) cancelRunning = true
                }
            }
            cancelRunning
        }
        if (shouldCancelRunning) {
            runningCoroutine?.cancel()
        }
        return removedCount
    }

    suspend fun cancelBook(bookKey: String): Int {
        var removed = 0
        val shouldCancelRunning = stateMutex.withLock {
            var cancelRunning = false
            val keys = activeJobs.values.filter { it.bookKey == bookKey }.map { it.dedupKey }
            val now = System.currentTimeMillis()
            for (k in keys) {
                val rec = activeJobs.remove(k) ?: continue
                removed++
                val cancelled = rec.copy(subscribers = emptySet(), status = OcrJobStatus.CANCELLED, updatedAt = now)
                database.upsertJob(cancelled)
                eventListener?.invoke(
                    QueueEvent(k, OcrJobStatus.CANCELLED, OcrPauseReason.NONE, bookKey = rec.bookKey, pageNo = rec.pageNo)
                )
                if (runningDedupKey == k) cancelRunning = true
            }
            cancelRunning
        }
        if (shouldCancelRunning) {
            runningCoroutine?.cancel()
        }
        return removed
    }

    /**
     * Cancels queued/paused low-priority jobs (P2/P3) without touching active user reading (P0) or search (P1).
     */
    suspend fun cancelLowPriority(): Int {
        var removed = 0
        val shouldCancelRunning = stateMutex.withLock {
            var cancelRunning = false
            val keys = activeJobs.values
                .filter { it.priority.rank >= OcrPriority.P2_USER_BOOK.rank }
                .map { it.dedupKey }
            val now = System.currentTimeMillis()
            for (k in keys) {
                val rec = activeJobs.remove(k) ?: continue
                removed++
                val cancelled = rec.copy(subscribers = emptySet(), status = OcrJobStatus.CANCELLED, updatedAt = now)
                database.upsertJob(cancelled)
                eventListener?.invoke(
                    QueueEvent(k, OcrJobStatus.CANCELLED, OcrPauseReason.NONE, bookKey = rec.bookKey, pageNo = rec.pageNo)
                )
                if (runningDedupKey == k) cancelRunning = true
            }
            cancelRunning
        }
        if (shouldCancelRunning) {
            runningCoroutine?.cancel()
        }
        return removed
    }

    /**
     * Re-queues failed OCR jobs from maktabatuna_ocr.db with reset attempt counts.
     */
    suspend fun retryFailedJobs(): Int {
        val requeued = database.requeueFailedJobs()
        if (requeued.isEmpty()) return 0
        stateMutex.withLock {
            for (rec in requeued) {
                if (rec.priority == OcrPriority.P3_BACKGROUND_ALL && !config.p3BackgroundEnabled) continue
                if (activeJobs.size < config.maxQueueSize && !activeJobs.containsKey(rec.dedupKey)) {
                    activeJobs[rec.dedupKey] = rec
                    eventListener?.invoke(
                        QueueEvent(
                            dedupKey = rec.dedupKey,
                            status = OcrJobStatus.QUEUED,
                            pauseReason = OcrPauseReason.NONE,
                            bookKey = rec.bookKey,
                            pageNo = rec.pageNo
                        )
                    )
                }
            }
        }
        ensureWorkerRunning()
        return requeued.size
    }

    suspend fun reprocessPages(
        sourceRef: PageSourceRef,
        pageNos: List<Int>,
        profile: OcrProcessingProfile,
        priority: OcrPriority,
        subscriberId: String
    ): List<String> {
        val enqueued = ArrayList<String>(pageNos.size)
        for (pno in pageNos) {
            if (pno < 1) continue
            val key = enqueue(
                OcrJobRequest(
                    sourceRef = sourceRef,
                    pageNo = pno,
                    pageHash = "src:${sourceRef.expectedSizeBytes}:${sourceRef.expectedFingerprint ?: "none"}:p$pno",
                    priority = priority,
                    profile = profile,
                    subscriberId = subscriberId
                ),
                forceReprocess = true
            )
            if (key != null) enqueued.add(key)
        }
        return enqueued
    }

    fun pauseAllByUser() {
        resourceCoordinator.setUserPaused(true)
        modelManager.markPaused()
    }

    fun resumeFromUserPause() {
        resourceCoordinator.setUserPaused(false)
        modelManager.markReadyIfLoaded()
        ensureWorkerRunning()
    }

    fun onTrimMemory(level: Int) {
        val decision = resourceCoordinator.onTrimMemory(level)
        if (decision.shouldReleaseIdleSessions) {
            runningCoroutine?.cancel()
            modelManager.releaseAll()
        }
    }

    suspend fun queueSnapshot(): List<OcrJobRecord> = stateMutex.withLock {
        activeJobs.values.toList()
    }

    suspend fun getQueueSummary(): QueueSummary = stateMutex.withLock {
        val runningRec = runningDedupKey?.let { activeJobs[it] }
        QueueSummary(
            activeCount = activeJobs.size,
            queuedCount = activeJobs.values.count { it.status == OcrJobStatus.QUEUED },
            runningCount = if (runningDedupKey != null) 1 else 0,
            pausedCount = activeJobs.values.count { it.status == OcrJobStatus.PAUSED },
            runningBookKey = runningRec?.bookKey,
            runningPageNo = runningRec?.pageNo ?: -1
        )
    }

    fun shutdown() {
        started = false
        resourceCoordinator.stop()
        idleWatchJob?.cancel()
        workerLoopJob?.cancel()
        runningCoroutine?.cancel()
        modelManager.releaseAll()
        scope.cancel()
        inferExecutor.shutdownNow()
    }

    private fun onResourceChange(decision: ResourceDecision) {
        if (decision.shouldReleaseIdleSessions) {
            runningCoroutine?.cancel()
            modelManager.releaseAll()
            return
        }
        if (decision.canRun) {
            modelManager.markReadyIfLoaded()
            ensureWorkerRunning()
        } else {
            modelManager.markPaused()
            runningCoroutine?.cancel()
        }
    }

    private fun startIdleWatchdog() {
        if (idleWatchJob?.isActive == true) return
        idleWatchJob = scope.launch {
            while (started) {
                delay(15_000L)
                val busy = stateMutex.withLock { runningDedupKey != null || activeJobs.isNotEmpty() }
                if (!busy) {
                    modelManager.releaseIfIdle(config.idleUnloadMs)
                }
            }
        }
    }

    private fun ensureWorkerRunning() {
        if (!started || workerLoopJob?.isActive == true) return
        workerLoopJob = scope.launch {
            while (started) {
                val decision = resourceCoordinator.evaluate()
                if (!decision.canRun) {
                    markWaitingJobsPaused(decision.pauseReason)
                    delay(400L)
                    continue
                }

                val next = pickNextFairJob(decision.allowP2P3)
                if (next == null) {
                    delay(200L)
                    val stillEmpty = stateMutex.withLock { activeJobs.isEmpty() }
                    if (stillEmpty) break
                    continue
                }

                executeSingleJob(next)
            }
        }
    }

    /**
     * Picks the highest-priority runnable job with anti-starvation aging:
     * any waiting job older than `starvationAgeMs` receives an effective priority boost of 1 rank.
     */
    private suspend fun pickNextFairJob(allowP2P3: Boolean): OcrJobRecord? = stateMutex.withLock {
        val now = System.currentTimeMillis()
        val eligible = activeJobs.values.filter { rec ->
            when {
                rec.status == OcrJobStatus.CANCELLED || rec.status == OcrJobStatus.SUCCEEDED -> false
                rec.priority == OcrPriority.P3_BACKGROUND_ALL && !config.p3BackgroundEnabled -> false
                !allowP2P3 && rec.priority.rank >= OcrPriority.P2_USER_BOOK.rank -> false
                else -> true
            }
        }
        eligible.minWithOrNull(
            compareBy<OcrJobRecord> {
                val aged = (now - it.createdAt) >= config.starvationAgeMs
                if (aged && it.priority.rank > 0) it.priority.rank - 1 else it.priority.rank
            }.thenBy { it.createdAt }
        )
    }

    private suspend fun markWaitingJobsPaused(reason: OcrPauseReason) {
        stateMutex.withLock {
            val now = System.currentTimeMillis()
            for ((k, v) in activeJobs) {
                if (v.status == OcrJobStatus.QUEUED) {
                    val paused = v.copy(status = OcrJobStatus.PAUSED, pauseReason = reason, updatedAt = now)
                    activeJobs[k] = paused
                    database.upsertJob(paused)
                    eventListener?.invoke(QueueEvent(k, OcrJobStatus.PAUSED, reason))
                }
            }
        }
    }

    private suspend fun executeSingleJob(initial: OcrJobRecord) {
        val now = System.currentTimeMillis()
        val running = initial.copy(
            status = OcrJobStatus.RUNNING,
            pauseReason = OcrPauseReason.NONE,
            attemptCount = initial.attemptCount + 1,
            updatedAt = now
        )
        stateMutex.withLock {
            if (!activeJobs.containsKey(initial.dedupKey)) return
            activeJobs[initial.dedupKey] = running
            runningDedupKey = initial.dedupKey
            database.upsertJob(running)
        }
        eventListener?.invoke(
            QueueEvent(running.dedupKey, OcrJobStatus.RUNNING, OcrPauseReason.NONE, bookKey = running.bookKey, pageNo = running.pageNo)
        )

        // Carry persisted expected size & content fingerprint across restarts so silent source swaps are detected.
        val storedSrc = database.getSource(running.bookKey)
        val sourceRef = PageSourceRef(
            bookKey = running.bookKey,
            sourceUri = Uri.parse(running.sourceUri),
            sourceType = running.sourceType,
            expectedSizeBytes = storedSrc?.sizeBytes ?: -1L,
            expectedFingerprint = storedSrc?.contentFingerprint
        )
        val profile = OcrProcessingProfile.byId(running.profileId)

        var result: StageResult<OcrPageOutput>? = null
        val job = scope.launch {
            PageSourceFactory.open(appContext, sourceRef).use { source ->
                result = pipeline.processPage(source, running.pageNo, profile, config) { stage, label ->
                    eventListener?.invoke(
                        QueueEvent(
                            dedupKey = running.dedupKey,
                            status = OcrJobStatus.RUNNING,
                            pauseReason = OcrPauseReason.NONE,
                            stage = stage,
                            stageLabel = label,
                            bookKey = running.bookKey,
                            pageNo = running.pageNo
                        )
                    )
                }
            }
        }
        runningCoroutine = job
        try {
            job.join()
        } finally {
            stateMutex.withLock {
                if (runningDedupKey == running.dedupKey) runningDedupKey = null
            }
            runningCoroutine = null
        }

        val finishedAt = System.currentTimeMillis()
        stateMutex.withLock {
            val current = activeJobs[running.dedupKey] ?: return
            when (val r = result) {
                is StageResult.Ok -> {
                    activeJobs.remove(running.dedupKey)
                    val done = current.copy(
                        status = OcrJobStatus.SUCCEEDED,
                        pauseReason = OcrPauseReason.NONE,
                        errorCode = OcrErrorCode.NONE,
                        errorMessage = null,
                        updatedAt = finishedAt
                    )
                    database.upsertJob(done)
                    eventListener?.invoke(
                        QueueEvent(
                            dedupKey = done.dedupKey,
                            status = OcrJobStatus.SUCCEEDED,
                            pauseReason = OcrPauseReason.NONE,
                            stage = 12,
                            stageLabel = "اكتمل",
                            output = r.value,
                            bookKey = done.bookKey,
                            pageNo = done.pageNo
                        )
                    )
                }
                is StageResult.Err -> {
                    val canRetry = r.code.retryable && current.attemptCount < current.maxAttempts
                    if (canRetry) {
                        val retry = current.copy(
                            status = OcrJobStatus.QUEUED,
                            pauseReason = OcrPauseReason.NONE,
                            errorCode = r.code,
                            errorMessage = r.message,
                            updatedAt = finishedAt
                        )
                        activeJobs[running.dedupKey] = retry
                        database.upsertJob(retry)
                        eventListener?.invoke(
                            QueueEvent(
                                dedupKey = retry.dedupKey,
                                status = OcrJobStatus.QUEUED,
                                pauseReason = OcrPauseReason.NONE,
                                errorMessage = r.message,
                                bookKey = retry.bookKey,
                                pageNo = retry.pageNo
                            )
                        )
                    } else {
                        activeJobs.remove(running.dedupKey)
                        val failed = current.copy(
                            status = OcrJobStatus.FAILED,
                            pauseReason = when (r.code) {
                                OcrErrorCode.SOURCE_PERMISSION_LOST -> OcrPauseReason.SOURCE_PERMISSION_LOST
                                OcrErrorCode.SOURCE_CHANGED -> OcrPauseReason.SOURCE_CHANGED
                                OcrErrorCode.MODEL_INTEGRITY_FAILED,
                                OcrErrorCode.MODEL_LOAD_FAILED -> OcrPauseReason.MODEL_ERROR
                                else -> OcrPauseReason.NONE
                            },
                            errorCode = r.code,
                            errorMessage = r.message,
                            updatedAt = finishedAt
                        )
                        database.upsertJob(failed)
                        eventListener?.invoke(
                            QueueEvent(
                                dedupKey = failed.dedupKey,
                                status = OcrJobStatus.FAILED,
                                pauseReason = failed.pauseReason,
                                errorMessage = r.message,
                                bookKey = failed.bookKey,
                                pageNo = failed.pageNo
                            )
                        )
                    }
                }
                null -> {
                    val decision = resourceCoordinator.evaluate()
                    if (!decision.canRun) {
                        val paused = current.copy(
                            status = OcrJobStatus.PAUSED,
                            pauseReason = decision.pauseReason,
                            updatedAt = finishedAt
                        )
                        activeJobs[running.dedupKey] = paused
                        database.upsertJob(paused)
                        eventListener?.invoke(
                            QueueEvent(
                                dedupKey = paused.dedupKey,
                                status = OcrJobStatus.PAUSED,
                                pauseReason = decision.pauseReason,
                                bookKey = paused.bookKey,
                                pageNo = paused.pageNo
                            )
                        )
                    } else {
                        activeJobs.remove(running.dedupKey)
                        val cancelled = current.copy(status = OcrJobStatus.CANCELLED, updatedAt = finishedAt)
                        database.upsertJob(cancelled)
                        eventListener?.invoke(
                            QueueEvent(
                                dedupKey = cancelled.dedupKey,
                                status = OcrJobStatus.CANCELLED,
                                pauseReason = OcrPauseReason.NONE,
                                bookKey = cancelled.bookKey,
                                pageNo = cancelled.pageNo
                            )
                        )
                    }
                }
            }
        }
    }
}
