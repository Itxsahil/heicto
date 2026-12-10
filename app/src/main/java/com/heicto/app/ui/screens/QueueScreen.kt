package com.heicto.app.ui.screens

import android.os.Build
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.heicto.app.convert.FileNames
import com.heicto.app.data.Prefs
import com.heicto.app.model.ConvertOptions
import com.heicto.app.model.OutputFormat
import com.heicto.app.model.SourceImage
import kotlin.math.roundToInt

@Composable
fun QueueScreen(
    selection: List<SourceImage>,
    options: ConvertOptions,
    onBack: () -> Unit,
    onAdd: () -> Unit,
    onClear: () -> Unit,
    onRemove: (SourceImage) -> Unit,
    onOptions: ((ConvertOptions) -> ConvertOptions) -> Unit,
    onConvert: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val sdk = Build.VERSION.SDK_INT
    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        Row(
            Modifier.fillMaxWidth().padding(start = 4.dp, end = 4.dp, top = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Back")
            }
            Text(
                "${selection.size} ${if (selection.size == 1) "photo" else "photos"} selected",
                style = MaterialTheme.typography.titleLarge.copy(fontSize = 19.sp),
                modifier = Modifier.weight(1f),
            )
            FilledTonalButton(
                onClick = onAdd,
                contentPadding = PaddingValues(horizontal = 14.dp),
                modifier = Modifier.height(40.dp),
            ) {
                Icon(Icons.Outlined.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(Modifier.size(6.dp))
                Text("Add")
            }
            IconButton(onClick = onClear) {
                Icon(Icons.Outlined.DeleteOutline, contentDescription = "Clear all", tint = colors.onSurfaceVariant)
            }
        }
        val totalBytes = selection.sumOf { it.sizeBytes.coerceAtLeast(0) }
        Text(
            "${FileNames.formatSize(totalBytes)} of HEIC · tap a photo to remove it",
            style = MaterialTheme.typography.bodySmall,
            color = colors.onSurfaceVariant,
            modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 4.dp, bottom = 10.dp),
        )

        LazyVerticalGrid(
            columns = GridCells.Fixed(4),
            modifier = Modifier.weight(1f).fillMaxWidth(),
            contentPadding = PaddingValues(start = 20.dp, end = 20.dp, bottom = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            itemsIndexed(selection, key = { _, s -> s.uri.toString() }) { index, source ->
                Box(
                    Modifier
                        .aspectRatio(1f)
                        .clip(RoundedCornerShape(10.dp))
                        .clickable { onRemove(source) }
                        .semantics { contentDescription = "Remove ${source.displayName}" },
                ) {
                    Thumbnail(source.uri, index, Modifier.fillMaxSize())
                    Box(
                        Modifier
                            .align(Alignment.TopEnd)
                            .padding(5.dp)
                            .size(20.dp)
                            .clip(CircleShape)
                            .background(colors.scrim.copy(alpha = 0.45f)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            Icons.Outlined.Close,
                            contentDescription = null,
                            tint = androidx.compose.ui.graphics.Color.White,
                            modifier = Modifier.size(13.dp),
                        )
                    }
                }
            }
        }

        // Settings panel
        Surface(
            color = colors.surfaceContainer,
            shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
        ) {
            Column(
                Modifier
                    .fillMaxWidth()
                    .navigationBarsPadding()
                    .padding(start = 20.dp, end = 20.dp, top = 20.dp, bottom = 20.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    SectionTitle("Convert to")
                    SegmentedPicker(
                        options = OutputFormat.entries,
                        selected = options.format,
                        label = { it.label },
                        onSelect = { f -> onOptions { it.copy(format = f) } },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Text(
                        formatHint(options, sdk),
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.onSurfaceVariant,
                    )
                }

                val adjustable = options.format.hasQualitySetting(sdk)
                Column {
                    Row(Modifier.fillMaxWidth()) {
                        Text("Quality", fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                        Text(
                            when {
                                !adjustable -> "Lossless"
                                options.quality == 100 -> "Maximum · 100"
                                else -> options.quality.toString()
                            },
                            color = colors.primary,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                    Slider(
                        value = if (adjustable) options.quality.toFloat() else 100f,
                        onValueChange = { v -> onOptions { it.copy(quality = v.roundToInt()) } },
                        valueRange = Prefs.MIN_QUALITY.toFloat()..100f,
                        steps = 100 - Prefs.MIN_QUALITY - 1,
                        enabled = adjustable,
                        modifier = Modifier.semantics { contentDescription = "Quality" },
                    )
                }

                Column {
                    SwitchRow(
                        title = "Keep date & camera info",
                        subtitle = "EXIF metadata",
                        checked = options.keepExif,
                        onChange = { c -> onOptions { it.copy(keepExif = c) } },
                    )
                    SwitchRow(
                        title = "Keep location",
                        subtitle = "GPS, off by default for privacy",
                        checked = options.keepExif && options.keepLocation,
                        enabled = options.keepExif,
                        onChange = { c -> onOptions { it.copy(keepLocation = c) } },
                    )
                }

                PrimaryButton(
                    text = "Convert ${selection.size} to ${options.format.label}",
                    onClick = onConvert,
                    enabled = selection.isNotEmpty(),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
    }
}

private fun formatHint(options: ConvertOptions, sdk: Int): String = when (options.format) {
    OutputFormat.JPG ->
        if (options.quality >= 100) "Quality 100, full colour detail. Looks identical and opens everywhere."
        else "Quality ${options.quality}. Smaller files; a small loss of detail."
    OutputFormat.PNG -> "Lossless: every pixel kept exactly. Largest files."
    OutputFormat.WEBP ->
        if (options.format.isLossless(sdk)) "Lossless: every pixel kept, smaller than PNG."
        else "Lossless WebP needs Android 11, so this uses the quality setting."
}

@Composable
private fun SwitchRow(
    title: String,
    subtitle: String,
    checked: Boolean,
    onChange: (Boolean) -> Unit,
    enabled: Boolean = true,
) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 52.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(title, fontWeight = FontWeight.Medium)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Switch(checked = checked, onCheckedChange = onChange, enabled = enabled)
    }
}
