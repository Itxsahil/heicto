package com.heicto.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.core.content.ContextCompat
import androidx.core.content.IntentCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.heicto.app.ui.MainViewModel
import com.heicto.app.ui.screens.BusyDialog
import com.heicto.app.ui.screens.ConvertingScreen
import com.heicto.app.ui.screens.DoneScreen
import com.heicto.app.ui.screens.HomeScreen
import com.heicto.app.ui.screens.QueueScreen
import com.heicto.app.ui.screens.SettingsSheet
import com.heicto.app.ui.theme.HeictoTheme
import com.heicto.app.ui.theme.isDarkTheme
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class MainActivity : ComponentActivity() {

    private val viewModel: MainViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) handleIncoming(intent)

        setContent {
            val theme by viewModel.theme.collectAsStateWithLifecycle()
            val dark = isDarkTheme(theme)
            DisposableEffect(dark) {
                val style = if (dark) {
                    SystemBarStyle.dark(Color.TRANSPARENT)
                } else {
                    SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
                }
                enableEdgeToEdge(statusBarStyle = style, navigationBarStyle = style)
                onDispose {}
            }
            HeictoTheme(dark) {
                HeictoRoot(viewModel)
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIncoming(intent)
    }

    /** Photos shared to HEICto or opened with it from another app. */
    private fun handleIncoming(intent: Intent?) {
        intent ?: return
        val uris = mutableListOf<Uri>()
        when (intent.action) {
            Intent.ACTION_SEND ->
                IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)?.let(uris::add)
            Intent.ACTION_SEND_MULTIPLE ->
                IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)
                    ?.let(uris::addAll)
            Intent.ACTION_VIEW -> intent.data?.let(uris::add)
        }
        if (uris.isNotEmpty()) viewModel.addUris(uris)
    }
}

private val HEIC_TYPES = arrayOf("image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence")

@Composable
private fun HeictoRoot(vm: MainViewModel) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val job by vm.job.collectAsStateWithLifecycle()
    val selection by vm.selection.collectAsStateWithLifecycle()
    val options by vm.options.collectAsStateWithLifecycle()
    val history by vm.history.collectAsStateWithLifecycle()
    val theme by vm.theme.collectAsStateWithLifecycle()
    val deselected by vm.deselected.collectAsStateWithLifecycle()
    val busy by vm.busy.collectAsStateWithLifecycle()
    val message by vm.message.collectAsStateWithLifecycle()
    var showSettings by rememberSaveable { mutableStateOf(false) }
    val snackbar = remember { SnackbarHostState() }

    // ---- Pickers -------------------------------------------------------------------------
    val pickFiles = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) {
        vm.addUris(it)
    }
    val pickGallery = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia()) {
        vm.addUris(it)
    }
    val pickFolder = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        uri?.let(vm::addFolder)
    }

    // ---- Export targets ------------------------------------------------------------------
    val exportFolder = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
        uri?.let(vm::saveToFolder)
    }
    val exportZip = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/zip")) { uri ->
        uri?.let(vm::saveZip)
    }
    val storagePermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        if (ok) vm.saveToGallery()
    }
    val notificationPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        // Convert whether or not notifications were allowed.
        vm.convert()
    }

    fun startConversion() {
        val needsAsk = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        if (needsAsk) {
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            vm.convert()
        }
    }

    fun saveToGallery() {
        val needsAsk = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.WRITE_EXTERNAL_STORAGE) !=
            PackageManager.PERMISSION_GRANTED
        if (needsAsk) {
            storagePermission.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE)
        } else {
            vm.saveToGallery()
        }
    }

    LaunchedEffect(message) {
        message?.let {
            snackbar.showSnackbar(it)
            vm.messageShown()
        }
    }

    Scaffold(
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        snackbarHost = { SnackbarHost(snackbar, Modifier.navigationBarsPadding()) },
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(padding)) {
            when {
                job.running -> ConvertingScreen(job = job, onCancel = vm::cancel)

                job.hasStarted -> {
                    BackHandler { vm.startOver() }
                    DoneScreen(
                        job = job,
                        deselected = deselected,
                        onToggle = vm::toggle,
                        onToggleAll = vm::toggleAll,
                        onRetry = vm::retryFailed,
                        onConvertMore = vm::startOver,
                        onGallery = ::saveToGallery,
                        onZip = {
                            val stamp = SimpleDateFormat("yyyyMMdd_HHmm", Locale.US).format(Date())
                            exportZip.launch("HEICto_$stamp.zip")
                        },
                        onFolder = { exportFolder.launch(null) },
                        onShare = { vm.shareIntent()?.let(context::startActivity) },
                    )
                }

                selection.isNotEmpty() -> {
                    BackHandler { vm.clearSelection() }
                    QueueScreen(
                        selection = selection,
                        options = options,
                        onBack = vm::clearSelection,
                        onAdd = { pickFiles.launch(HEIC_TYPES) },
                        onClear = vm::clearSelection,
                        onRemove = vm::remove,
                        onOptions = vm::updateOptions,
                        onConvert = ::startConversion,
                    )
                }

                else -> HomeScreen(
                    history = history,
                    onChoosePhotos = { pickFiles.launch(HEIC_TYPES) },
                    onChooseFolder = { pickFolder.launch(null) },
                    onChooseGallery = {
                        pickGallery.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                    },
                    onSettings = { showSettings = true },
                )
            }
        }
    }

    busy?.let { BusyDialog(it) }

    if (showSettings) {
        SettingsSheet(
            theme = theme,
            hasHistory = history.isNotEmpty(),
            onTheme = vm::setTheme,
            onClearHistory = vm::clearHistory,
            onDismiss = { showSettings = false },
        )
    }
}
