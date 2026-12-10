package com.heicto.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.NotificationsNone
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.heicto.app.convert.FileNames
import com.heicto.app.model.ConversionItem
import com.heicto.app.model.ItemStatus
import com.heicto.app.model.JobState
import com.heicto.app.ui.theme.LocalExtraColors

@Composable
fun ConvertingScreen(job: JobState, onCancel: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val extra = LocalExtraColors.current
    val start = remember { System.currentTimeMillis() to job.finishedCount }

    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding()) {
        Text(
            "Converting to ${job.options.format.label}",
            style = MaterialTheme.typography.titleLarge.copy(fontSize = 19.sp),
            modifier = Modifier.padding(start = 20.dp, end = 20.dp, top = 20.dp, bottom = 12.dp),
        )

        Column(
            Modifier
                .padding(horizontal = 20.dp)
                .fillMaxWidth()
                .clip(RoundedCornerShape(20.dp))
                .background(colors.surfaceContainer)
                .padding(22.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(verticalAlignment = Alignment.Bottom) {
                Text(
                    buildAnnotatedString {
                        append("${job.finishedCount} ")
                        withStyle(SpanStyle(fontSize = 18.sp, fontWeight = FontWeight.Medium, color = colors.onSurfaceVariant)) {
                            append("of ${job.total}")
                        }
                    },
                    fontSize = 36.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.weight(1f),
                )
                eta(start, job)?.let {
                    Text(it, style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
                }
            }
            LinearProgressIndicator(
                progress = { job.progress },
                modifier = Modifier.fillMaxWidth().height(10.dp).clip(RoundedCornerShape(5.dp)),
                trackColor = colors.surfaceContainerHighest,
                strokeCap = StrokeCap.Round,
                gapSize = 0.dp,
                drawStopIndicator = {},
            )
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Count(job.doneCount, "done", extra.success)
                Count(job.activeCount, "converting", colors.onSurface)
                if (job.failedCount > 0) Count(job.failedCount, "failed", colors.error)
            }
        }

        Row(
            Modifier
                .padding(start = 20.dp, end = 20.dp, top = 12.dp)
                .fillMaxWidth()
                .clip(RoundedCornerShape(14.dp))
                .background(colors.primaryContainer)
                .padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Outlined.NotificationsNone, contentDescription = null, tint = colors.primary, modifier = Modifier.size(18.dp))
            Spacer(Modifier.size(10.dp))
            Text(
                "You can leave the app. We'll notify you when it's finished.",
                style = MaterialTheme.typography.bodySmall,
                color = colors.onPrimaryContainer,
            )
        }

        SectionTitle("Files", Modifier.padding(start = 20.dp, end = 20.dp, top = 20.dp, bottom = 4.dp))
        LazyColumn(
            Modifier.weight(1f).fillMaxWidth(),
            contentPadding = PaddingValues(horizontal = 20.dp),
        ) {
            items(job.items, key = { it.id }) { item ->
                FileRow(item)
                HorizontalDivider(color = colors.surfaceContainerHigh)
            }
        }

        SecondaryButton(
            "Cancel",
            onCancel,
            Modifier.fillMaxWidth().padding(start = 20.dp, end = 20.dp, top = 12.dp, bottom = 20.dp),
        )
    }
}

@Composable
private fun Count(n: Int, label: String, color: androidx.compose.ui.graphics.Color) {
    Text(
        buildAnnotatedString {
            withStyle(SpanStyle(fontWeight = FontWeight.Bold, color = color)) { append("$n") }
            append(" $label")
        },
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

@Composable
private fun FileRow(item: ConversionItem) {
    val colors = MaterialTheme.colorScheme
    val extra = LocalExtraColors.current
    Row(
        Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Thumbnail(item.source.uri, item.id, Modifier.size(40.dp))
        Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
            Text(item.source.displayName, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, maxLines = 1)
            val (meta, metaColor) = when (val s = item.status) {
                ItemStatus.Waiting -> "Waiting" to colors.onSurfaceVariant
                ItemStatus.Converting -> "Converting…" to colors.onSurfaceVariant
                is ItemStatus.Done -> "${s.outputName} · ${FileNames.formatSize(s.sizeBytes)}" to colors.onSurfaceVariant
                is ItemStatus.Failed -> s.reason to colors.error
            }
            Text(meta, fontSize = 12.sp, color = metaColor, maxLines = 1)
        }
        Box(Modifier.size(24.dp), contentAlignment = Alignment.Center) {
            when (item.status) {
                ItemStatus.Waiting -> Icon(Icons.Outlined.Schedule, "Waiting", tint = colors.outline, modifier = Modifier.size(20.dp))
                ItemStatus.Converting -> CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.5.dp)
                is ItemStatus.Done -> Icon(Icons.Outlined.Check, "Done", tint = extra.success)
                is ItemStatus.Failed -> Icon(Icons.Outlined.ErrorOutline, "Failed", tint = colors.error)
            }
        }
    }
}

/** Rough time left, from the pace since this screen opened. */
private fun eta(start: Pair<Long, Int>, job: JobState): String? {
    val doneSince = job.finishedCount - start.second
    if (doneSince < 2) return null
    val elapsed = System.currentTimeMillis() - start.first
    val remaining = job.total - job.finishedCount
    val secs = (elapsed / doneSince * remaining / 1000).coerceAtLeast(1)
    return when {
        secs < 60 -> "about $secs s left"
        else -> "about ${(secs + 30) / 60} min left"
    }
}
