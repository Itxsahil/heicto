package com.heicto.app.model

import android.net.Uri
import java.io.File

/** Output formats the converter can write. */
enum class OutputFormat(
    val label: String,
    val extension: String,
    val mimeType: String,
) {
    JPG("JPG", "jpg", "image/jpeg"),
    PNG("PNG", "png", "image/png"),
    WEBP("WebP", "webp", "image/webp");

    /**
     * True when the output keeps every decoded pixel exactly.
     * WebP is lossless only where Android has the lossless encoder (Android 11+).
     */
    fun isLossless(sdkInt: Int): Boolean = when (this) {
        JPG -> false
        PNG -> true
        WEBP -> sdkInt >= 30
    }

    /** Whether a quality slider means anything for this format on this device. */
    fun hasQualitySetting(sdkInt: Int): Boolean = !isLossless(sdkInt)

    companion object {
        fun fromName(name: String?): OutputFormat =
            entries.firstOrNull { it.name == name } ?: JPG
    }
}

data class ConvertOptions(
    val format: OutputFormat = OutputFormat.JPG,
    /** 70..100, used by JPG (and WebP before Android 11). */
    val quality: Int = 100,
    val keepExif: Boolean = true,
    val keepLocation: Boolean = false,
)

/** A photo the user picked. */
data class SourceImage(
    val uri: Uri,
    val displayName: String,
    val sizeBytes: Long,
)

sealed interface ItemStatus {
    data object Waiting : ItemStatus
    data object Converting : ItemStatus
    data class Done(val file: File, val outputName: String, val sizeBytes: Long) : ItemStatus
    data class Failed(val reason: String) : ItemStatus
}

data class ConversionItem(
    val id: Int,
    val source: SourceImage,
    val status: ItemStatus = ItemStatus.Waiting,
)

/** Snapshot of the current (or last) batch. */
data class JobState(
    val items: List<ConversionItem> = emptyList(),
    val options: ConvertOptions = ConvertOptions(),
    val running: Boolean = false,
    val cancelled: Boolean = false,
) {
    val total: Int get() = items.size
    val doneCount: Int get() = items.count { it.status is ItemStatus.Done }
    val failedCount: Int get() = items.count { it.status is ItemStatus.Failed }
    val finishedCount: Int get() = doneCount + failedCount
    val activeCount: Int get() = items.count { it.status is ItemStatus.Converting }
    val progress: Float get() = if (total == 0) 0f else finishedCount.toFloat() / total
    val outputBytes: Long
        get() = items.sumOf { (it.status as? ItemStatus.Done)?.sizeBytes ?: 0L }
    val hasStarted: Boolean get() = items.isNotEmpty()
}

/** One line in "Recent conversions" on the home screen. */
data class HistoryEntry(
    val count: Int,
    val format: OutputFormat,
    val timeMillis: Long,
    val destination: String,
)

enum class ThemeMode { SYSTEM, LIGHT, DARK }
