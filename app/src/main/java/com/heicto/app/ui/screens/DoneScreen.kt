package com.heicto.app.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.Folder
import androidx.compose.material.icons.outlined.FolderZip
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.heicto.app.convert.FileNames
import com.heicto.app.model.ConversionItem
import com.heicto.app.model.ItemStatus
import com.heicto.app.model.JobState
import com.heicto.app.ui.theme.LocalExtraColors

@Composable
fun DoneScreen(
    job: JobState,
    deselected: Set<Int>,
    onToggle: (Int) -> Unit,
    onToggleAll: () -> Unit,
    onRetry: () -> Unit,
    onConvertMore: () -> Unit,
    onGallery: () -> Unit,
    onZip: () -> Unit,
    onFolder: () -> Unit,
    onShare: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val extra = LocalExtraColors.current
    val done = job.items.filter { it.status is ItemStatus.Done }
    val selectedCount = done.count { it.id !in deselected }

    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        Row(
            Modifier.fillMaxWidth().padding(start = 4.dp, end = 8.dp, top = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onConvertMore) {
                Icon(Icons.Outlined.Close, contentDescription = "Close")
            }
            Spacer(Modifier.weight(1f))
            TextButton(onClick = onConvertMore) {
                Text("Convert more", fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
            }
        }

        Column(
            Modifier.fillMaxWidth().padding(horizontal = 20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            IconBadge(Icons.Outlined.Check, extra.successContainer, extra.success, iconSize = 32)
            Text(
                when {
                    done.isEmpty() -> "No photos converted"
                    job.cancelled -> "Stopped · ${done.size} converted"
                    done.size == 1 -> "1 photo converted"
                    else -> "${done.size} photos converted"
                },
                style = MaterialTheme.typography.headlineSmall,
                textAlign = TextAlign.Center,
            )
            if (done.isNotEmpty()) {
                Text(
                    "${job.options.format.label} · full resolution · ${FileNames.formatSize(job.outputBytes)} in total",
                    style = MaterialTheme.typography.bodyMedium,
                    color = colors.onSurfaceVariant,
                )
            }
            if (job.failedCount > 0) {
                FilledTonalButton(
                    onClick = onRetry,
                    colors = ButtonDefaults.filledTonalButtonColors(
                        containerColor = colors.errorContainer,
                        contentColor = colors.error,
                    ),
                    contentPadding = PaddingValues(horizontal = 14.dp),
                    modifier = Modifier.height(36.dp),
                ) {
                    Icon(Icons.Outlined.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.size(6.dp))
                    Text("${job.failedCount} failed · Retry", fontSize = 13.sp)
                }
            }
        }

        if (done.isNotEmpty()) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(start = 8.dp, end = 20.dp, top = 12.dp)
                    .toggleable(
                        value = selectedCount == done.size,
                        role = Role.Checkbox,
                        onValueChange = { onToggleAll() },
                    ),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Checkbox(checked = selectedCount == done.size, onCheckedChange = null, modifier = Modifier.padding(12.dp))
                Text("Select all", fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                Text(
                    "$selectedCount of ${done.size} selected",
                    style = MaterialTheme.typography.bodyMedium,
                    color = colors.onSurfaceVariant,
                )
            }
        }

        LazyVerticalGrid(
            columns = GridCells.Fixed(4),
            modifier = Modifier.weight(1f).fillMaxWidth(),
            contentPadding = PaddingValues(start = 20.dp, end = 20.dp, bottom = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            items(done, key = { it.id }) { item ->
                ResultTile(item, selected = item.id !in deselected, onToggle = { onToggle(item.id) })
            }
        }

        if (done.isNotEmpty()) {
            Surface(
                color = colors.surfaceContainer,
                shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
            ) {
                Column(
                    Modifier.fillMaxWidth().navigationBarsPadding().padding(20.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    SectionTitle("Download $selectedCount photos")
                    PrimaryButton(
                        "Save to Gallery",
                        onGallery,
                        Modifier.fillMaxWidth(),
                        Icons.Outlined.Download,
                        enabled = selectedCount > 0,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TileButton("One ZIP", Icons.Outlined.FolderZip, onZip, selectedCount > 0, Modifier.weight(1f))
                        TileButton("To a folder", Icons.Outlined.Folder, onFolder, selectedCount > 0, Modifier.weight(1f))
                        TileButton("Share", Icons.Outlined.Share, onShare, selectedCount > 0, Modifier.weight(1f))
                    }
                    Text(
                        "Gallery saves go to Pictures/HEICto. Your original HEIC files are untouched.",
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.onSurfaceVariant,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        } else {
            Spacer(Modifier.navigationBarsPadding())
        }
    }
}

@Composable
private fun ResultTile(item: ConversionItem, selected: Boolean, onToggle: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val done = item.status as ItemStatus.Done
    Box(
        Modifier
            .aspectRatio(1f)
            .clip(RoundedCornerShape(10.dp))
            .toggleable(value = selected, role = Role.Checkbox, onValueChange = { onToggle() }),
    ) {
        Thumbnail(null, item.id, Modifier.fillMaxSize().alpha(if (selected) 1f else 0.5f), file = done.file)
        Box(
            Modifier
                .align(Alignment.TopEnd)
                .padding(6.dp)
                .size(22.dp)
                .clip(CircleShape)
                .background(if (selected) colors.primary else colors.surface.copy(alpha = 0.8f))
                .border(2.dp, colors.surface, CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            if (selected) {
                Icon(Icons.Outlined.Check, contentDescription = null, tint = colors.onPrimary, modifier = Modifier.size(14.dp))
            }
        }
    }
}

@Composable
private fun TileButton(
    text: String,
    icon: ImageVector,
    onClick: () -> Unit,
    enabled: Boolean,
    modifier: Modifier = Modifier,
) {
    OutlinedButton(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.height(72.dp),
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.5.dp, MaterialTheme.colorScheme.outlineVariant),
        colors = ButtonDefaults.outlinedButtonColors(
            containerColor = MaterialTheme.colorScheme.surface,
            contentColor = MaterialTheme.colorScheme.onSurface,
        ),
        contentPadding = PaddingValues(4.dp),
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Icon(icon, contentDescription = null, modifier = Modifier.size(22.dp))
            Text(text, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
        }
    }
}
