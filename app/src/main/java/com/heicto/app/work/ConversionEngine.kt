package com.heicto.app.work

import android.content.Context
import androidx.core.content.ContextCompat
import com.heicto.app.convert.FileNames
import com.heicto.app.convert.HeicConverter
import com.heicto.app.model.ConversionItem
import com.heicto.app.model.ConvertOptions
import com.heicto.app.model.ItemStatus
import com.heicto.app.model.JobState
import com.heicto.app.model.SourceImage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.runInterruptible
import java.io.File

/**
 * Runs a batch of conversions in the app process and publishes progress as [state].
 * A foreground [ConversionService] keeps the process alive while a batch runs, so the
 * user can leave the app.
 */
class ConversionEngine(private val context: Context) {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val converter = HeicConverter(context.contentResolver)
    private val _state = MutableStateFlow(JobState())
    val state: StateFlow<JobState> = _state.asStateFlow()

    private var job: Job? = null
    private var batchDir: File? = null
    private val takenNames = mutableSetOf<String>()

    /** Starts converting [sources]. Clears any previous results first. */
    fun start(sources: List<SourceImage>, options: ConvertOptions) {
        if (sources.isEmpty() || _state.value.running) return
        clearResults()
        val dir = File(convertedRoot(context), System.currentTimeMillis().toString())
        dir.mkdirs()
        batchDir = dir
        val items = sources.mapIndexed { i, s -> ConversionItem(id = i, source = s) }
        _state.value = JobState(items = items, options = options, running = true)
        launchWorkers(items.map { it.id })
    }

    /** Re-runs every failed item of the current batch. */
    fun retryFailed() {
        val current = _state.value
        if (current.running) return
        val ids = current.items.filter { it.status is ItemStatus.Failed }.map { it.id }
        if (ids.isEmpty()) return
        _state.update { s ->
            s.copy(
                running = true,
                cancelled = false,
                items = s.items.map { if (it.id in ids) it.copy(status = ItemStatus.Waiting) else it },
            )
        }
        launchWorkers(ids)
    }

    /** Stops the batch. Photos already converted are kept. */
    fun cancel() {
        val running = job ?: return
        scope.launch {
            running.cancelAndJoin()
            _state.update { s ->
                s.copy(
                    running = false,
                    cancelled = true,
                    // Anything not finished is dropped from the batch.
                    items = s.items.filter {
                        it.status is ItemStatus.Done || it.status is ItemStatus.Failed
                    },
                )
            }
        }
    }

    /** Forgets the batch and deletes its temporary files. */
    fun clearResults() {
        job?.cancel()
        job = null
        _state.value = JobState()
        takenNames.clear()
        batchDir = null
        // Move the old files aside and delete them off the main thread.
        val root = convertedRoot(context)
        if (root.exists()) {
            val trash = File(context.cacheDir, "trash-${System.nanoTime()}")
            if (root.renameTo(trash)) {
                scope.launch(Dispatchers.IO) { trash.deleteRecursively() }
            } else {
                root.deleteRecursively()
            }
        }
    }

    /** Removes temporary files left behind by an earlier run of the app. */
    fun cleanUpLeftovers() {
        if (_state.value.hasStarted) return
        scope.launch(Dispatchers.IO) {
            context.cacheDir.listFiles()
                ?.filter { it.name.startsWith("trash-") || it.name == "converted" }
                ?.forEach { it.deleteRecursively() }
        }
    }

    private fun launchWorkers(ids: List<Int>) {
        startService()
        val options = _state.value.options
        val dir = batchDir ?: return
        job = scope.launch {
            val queue = Channel<Int>(Channel.UNLIMITED)
            ids.forEach { queue.trySend(it) }
            queue.close()
            coroutineScope {
                repeat(parallelism()) {
                    launch(Dispatchers.IO) {
                        for (id in queue) {
                            if (!isActive) break
                            convertOne(id, options, dir)
                        }
                    }
                }
            }
            _state.update { it.copy(running = false) }
        }
    }

    private suspend fun convertOne(id: Int, options: ConvertOptions, dir: File) {
        val item = _state.value.items.firstOrNull { it.id == id } ?: return
        setStatus(id, ItemStatus.Converting)
        val name = synchronized(takenNames) {
            FileNames.unique(
                FileNames.outputName(item.source.displayName, options.format.extension),
                takenNames,
            )
        }
        val out = File(dir, name)
        val status = try {
            val size = runInterruptible { converter.convert(item.source, options, out) }
            ItemStatus.Done(out, name, size)
        } catch (e: kotlinx.coroutines.CancellationException) {
            discard(out, name)
            setStatus(id, ItemStatus.Waiting)
            throw e
        } catch (e: Exception) {
            discard(out, name)
            ItemStatus.Failed(e.message ?: "Conversion failed")
        } catch (e: OutOfMemoryError) {
            discard(out, name)
            ItemStatus.Failed("Photo too large for this phone's memory")
        }
        setStatus(id, status)
    }

    /** Deletes a partial output and frees its name for a retry. */
    private fun discard(out: File, name: String) {
        out.delete()
        synchronized(takenNames) { takenNames.remove(name.lowercase()) }
    }

    private fun setStatus(id: Int, status: ItemStatus) {
        _state.update { s ->
            s.copy(items = s.items.map { if (it.id == id) it.copy(status = status) else it })
        }
    }

    /**
     * A 12 MP photo needs ~48 MB as a bitmap, a 48 MP one ~192 MB. Run two at a time only
     * when the heap clearly has room for that.
     */
    private fun parallelism(): Int {
        val maxHeap = Runtime.getRuntime().maxMemory()
        return if (maxHeap >= 512L * 1024 * 1024) 2 else 1
    }

    private fun startService() {
        val intent = android.content.Intent(context, ConversionService::class.java)
        runCatching { ContextCompat.startForegroundService(context, intent) }
    }

    companion object {
        fun convertedRoot(context: Context): File = File(context.cacheDir, "converted")
    }
}
