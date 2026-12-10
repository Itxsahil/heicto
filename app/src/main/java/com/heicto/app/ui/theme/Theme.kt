package com.heicto.app.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import com.heicto.app.model.ThemeMode

private val LightColors = lightColorScheme(
    primary = Color(0xFF2563EB),
    onPrimary = Color(0xFFFFFFFF),
    primaryContainer = Color(0xFFE8EFFE),
    onPrimaryContainer = Color(0xFF1E3A8A),
    secondary = Color(0xFF2563EB),
    onSecondary = Color(0xFFFFFFFF),
    secondaryContainer = Color(0xFFE8EFFE),
    onSecondaryContainer = Color(0xFF1E3A8A),
    background = Color(0xFFFFFFFF),
    onBackground = Color(0xFF111827),
    surface = Color(0xFFFFFFFF),
    onSurface = Color(0xFF111827),
    surfaceVariant = Color(0xFFE4E8EF),
    onSurfaceVariant = Color(0xFF5B6474),
    surfaceContainerLowest = Color(0xFFFFFFFF),
    surfaceContainerLow = Color(0xFFF5F7FB),
    surfaceContainer = Color(0xFFF3F5F9),
    surfaceContainerHigh = Color(0xFFEDF0F5),
    surfaceContainerHighest = Color(0xFFE4E8EF),
    outline = Color(0xFFC9D0DB),
    outlineVariant = Color(0xFFDDE2EA),
    error = Color(0xFFB42318),
    onError = Color(0xFFFFFFFF),
    errorContainer = Color(0xFFFDECEA),
    onErrorContainer = Color(0xFF7A1A12),
)

private val DarkColors = darkColorScheme(
    primary = Color(0xFF7AA7FF),
    onPrimary = Color(0xFF0B1220),
    primaryContainer = Color(0xFF1C2A47),
    onPrimaryContainer = Color(0xFFD6E3FF),
    secondary = Color(0xFF7AA7FF),
    onSecondary = Color(0xFF0B1220),
    secondaryContainer = Color(0xFF1C2A47),
    onSecondaryContainer = Color(0xFFD6E3FF),
    background = Color(0xFF0F1115),
    onBackground = Color(0xFFF2F4F8),
    surface = Color(0xFF0F1115),
    onSurface = Color(0xFFF2F4F8),
    surfaceVariant = Color(0xFF232833),
    onSurfaceVariant = Color(0xFFA2AAB8),
    surfaceContainerLowest = Color(0xFF0B0D10),
    surfaceContainerLow = Color(0xFF15181E),
    surfaceContainer = Color(0xFF181B22),
    surfaceContainerHigh = Color(0xFF1F232B),
    surfaceContainerHighest = Color(0xFF2A303C),
    outline = Color(0xFF3A4152),
    outlineVariant = Color(0xFF2C3240),
    error = Color(0xFFFF8A80),
    onError = Color(0xFF3A0B07),
    errorContainer = Color(0xFF3A1F1F),
    onErrorContainer = Color(0xFFFFDAD6),
)

/** Colours Material 3 has no slot for. */
@Immutable
data class ExtraColors(
    val success: Color,
    val successContainer: Color,
    val tiles: List<Color>,
)

private val LightExtra = ExtraColors(
    success = Color(0xFF15803D),
    successContainer = Color(0xFFE7F6EC),
    tiles = listOf(Color(0xFFDCE6FA), Color(0xFFE6E9EF), Color(0xFFDDF0EA), Color(0xFFF4E6DC)),
)

private val DarkExtra = ExtraColors(
    success = Color(0xFF4ADE80),
    successContainer = Color(0xFF143222),
    tiles = listOf(Color(0xFF22304A), Color(0xFF2A2F3D), Color(0xFF1F3A3A), Color(0xFF3A2E2A)),
)

val LocalExtraColors = staticCompositionLocalOf { LightExtra }

private val AppTypography = Typography().run {
    copy(
        headlineSmall = headlineSmall.copy(fontWeight = FontWeight.Bold, fontSize = 24.sp),
        titleLarge = titleLarge.copy(fontWeight = FontWeight.Bold, fontSize = 22.sp),
        titleMedium = titleMedium.copy(fontWeight = FontWeight.SemiBold, fontSize = 17.sp),
        labelLarge = labelLarge.copy(fontWeight = FontWeight.SemiBold, fontSize = 16.sp),
    )
}

val SectionLabel = TextStyle(fontSize = 13.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 0.5.sp)

@Composable
fun isDarkTheme(mode: ThemeMode): Boolean = when (mode) {
    ThemeMode.SYSTEM -> isSystemInDarkTheme()
    ThemeMode.LIGHT -> false
    ThemeMode.DARK -> true
}

@Composable
fun HeictoTheme(dark: Boolean, content: @Composable () -> Unit) {
    val colors: ColorScheme = if (dark) DarkColors else LightColors
    CompositionLocalProvider(LocalExtraColors provides if (dark) DarkExtra else LightExtra) {
        MaterialTheme(colorScheme = colors, typography = AppTypography, content = content)
    }
}
