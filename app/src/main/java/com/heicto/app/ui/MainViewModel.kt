package com.heicto.app.ui

import android.app.Application
import android.content.Intent
import android.net.Uri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.heicto.app.HeictoApp
import com.heicto.app.convert.SourceResolver
import com.heicto.app.export.Exporter
import com.heicto.app.export.OutputFile
import com.heicto.app.model.ConvertOptions
import com.heicto.app.model.HistoryEntry
import com.heicto.app.model.ItemStatus
import com.heicto.app.model.JobState
import com.heicto.app.model.SourceImage
import com.heicto.app.model.ThemeMode
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainViewModel(app: Application) : AndroidViewModel(app) {

    private val heicto = app as HeictoApp
    private val engine = heicto.engine
    private val prefs = heicto.prefs
    private val sources = SourceResolver(app.contentResolver)
    private val exporter = Exporter(app)

    val job: StateFlow<JobState> = engine.state

    private val _selection = MutableStateFlow<List<SourceImage>>(emptyList())
    val selection: StateFlow<List<SourceImage>> = _selection.asStateFlow()

    private val _options = MutableStateFlow(prefs.options)
    val options: StateFlow<ConvertOptions> = _options.asStateFlow()

    private val _history = MutableStateFlow(prefs.history())
    val history: StateFlow<List<HistoryEntry>> = _history.asStateFlow()

    private val _theme = MutableStateFlow(prefs.theme)
    val theme: StateFlow<ThemeMode> = _theme.asStateFlow()

    /** Ids of finished items the user un-ticked on the Done screen. */
    private val _deselected = MutableStateFlow<Set<Int>>(emptySet())
    val deselected: StateFlow<Set<Int>> = _deselected.asStateFlow()

    private val _busy = MutableStateFlow<String?>(null)
    /** Non-null while something slow runs (reading a folder, exporting). */
    val busy: StateFlow<String?> = _busy.asStateFlow()

    private val _message = MutableStateFlow<String?>(null)
    val message: StateFlow<String?> = _message.asStateFlow()

    // ---- Picking -------------------------------------------------------------------------

    fun addUris(uris: List<Uri>) {
        if (uris.isEmpty()) return
        viewModelScope.launch {
            _busy.value = "Reading photos…"
            val found = withContext(Dispatchers.IO) { uris.distinct().map { sources.describe(it) } }
            addSources(found)
            _busy.value = null
        }
    }

    fun addFolder(treeUri: Uri) {
        viewModelScope.launch {
            _busy.value = "Looking for HEIC photos…"
            val found = withContext(Dispatchers.IO) {
                runCatching { sources.listHeicInTree(treeUri) }.getOrDefault(emptyList())
            }
            _busy.value = null
            if (found.isEmpty()) {
                _message.value = "No HEIC photos found in that folder"
            } else {
                addSources(found)
            }
        }
    }

    private fun addSources(found: List<SourceImage>) {
        // A new pick after a finished batch starts a fresh batch.
        if (!engine.state.value.running && engine.state.value.hasStarted) startOver()
        _selection.update { current ->
            val known = current.map { it.uri }.toHashSet()
            current + found.filter { known.add(it.uri) }
        }
    }

    fun remove(source: SourceImage) = _selection.update { list -> list.filterNot { it.uri == source.uri } }

    fun clearSelection() {
        _selection.value = emptyList()
    }

    // ---- Options -------------------------------------------------------------------------

    fun updateOptions(transform: (ConvertOptions) -> ConvertOptions) {
        val next = transform(_options.value)
        _options.value = next
        prefs.options = next
    }

    fun setTheme(mode: ThemeMode) {
        _theme.value = mode
        prefs.theme = mode
    }

    fun clearHistory() {
        prefs.clearHistory()
        _history.value = emptyList()
    }

    // ---- Converting ----------------------------------------------------------------------

    fun convert() {
        _deselected.value = emptySet()
        engine.start(_selection.value, _options.value)
    }

    fun cancel() = engine.cancel()

    fun retryFailed() = engine.retryFailed()

    /** Leaves the Done screen: forgets results and temporary files. */
    fun startOver() {
        engine.clearResults()
        _selection.value = emptyList()
        _deselected.value = emptySet()
    }

    // ---- Done screen selection -----------------------------------------------------------

    fun toggle(id: Int) = _deselected.update { if (id in it) it - id else it + id }

    fun toggleAll() {
        val doneIds = doneItems().map { it.first }
        _deselected.update { if (it.isEmpty()) doneIds.toSet() else emptySet() }
    }

    private fun doneItems(): List<Pair<Int, OutputFile>> =
        job.value.items.mapNotNull { item ->
            (item.status as? ItemStatus.Done)?.let { item.id to OutputFile(it.file, it.outputName) }
        }

    private fun selectedOutputs(): List<OutputFile> {
        val off = _deselected.value
        return doneItems().filter { it.first !in off }.map { it.second }
    }

    // ---- Exporting -----------------------------------------------------------------------

    fun saveToGallery() = export("Saving to Gallery…", "Gallery") { files, format ->
        val n = exporter.saveToGallery(files, format)
        "Saved $n photos to Pictures/${Exporter.ALBUM}" to n
    }

    fun saveToFolder(treeUri: Uri) = export("Saving to folder…", folderLabel(treeUri)) { files, format ->
        val n = exporter.saveToFolder(treeUri, files, format)
        "Saved $n photos to ${folderLabel(treeUri)}" to n
    }

    fun saveZip(zipUri: Uri) = export("Creating ZIP…", "ZIP file") { files, _ ->
        val n = exporter.writeZip(zipUri, files)
        "Saved a ZIP with $n photos" to n
    }

    /** Builds the share-sheet intent, or null when nothing is selected. */
    fun shareIntent(): Intent? {
        val files = selectedOutputs()
        if (files.isEmpty()) {
            _message.value = "Select at least one photo"
            return null
        }
        return exporter.shareIntent(files, job.value.options.format)
    }

    private fun export(
        busyText: String,
        destination: String,
        block: (List<OutputFile>, com.heicto.app.model.OutputFormat) -> Pair<String, Int>,
    ) {
        val files = selectedOutputs()
        if (files.isEmpty()) {
            _message.value = "Select at least one photo"
            return
        }
        val format = job.value.options.format
        viewModelScope.launch {
            _busy.value = busyText
            val result = withContext(Dispatchers.IO) { runCatching { block(files, format) } }
            _busy.value = null
            result.onSuccess { (text, count) ->
                _message.value = text
                if (count > 0) {
                    prefs.addHistory(HistoryEntry(count, format, System.currentTimeMillis(), destination))
                    _history.value = prefs.history()
                }
            }.onFailure {
                _message.value = "Couldn't save: ${it.message ?: "unknown error"}"
            }
        }
    }

    private fun folderLabel(treeUri: Uri): String =
        runCatching {
            android.provider.DocumentsContract.getTreeDocumentId(treeUri)
                .substringAfter(':').ifBlank { "folder" }
        }.getOrDefault("folder")

    fun messageShown() {
        _message.value = null
    }
}
