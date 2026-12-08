package ru.aeroclub.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.platform.LocalConfiguration

/**
 * KD-PILOT shared Compose design system.
 *
 * Colors are carried over from the approved Android design specification.
 * Typography family and geometric values remain subject to visual calibration
 * against the original screen boards before any screen is declared accepted.
 */
object KdPilotColors {
    val Background = Color(0xFFF5F7FA)
    val Surface = Color(0xFFFFFFFF)
    val Primary = Color(0xFF0066FF)
    val PrimaryDark = Color(0xFF0052CC)
    val TextPrimary = Color(0xFF1F2937)
    val TextBody = Color(0xFF374151)
    val TextSecondary = Color(0xFF9CA3AF)
    val Success = Color(0xFF00C853)
    val Danger = Color(0xFFFF3B30)
    val Divider = Color(0xFFE5E7EB)
    val White = Color(0xFFFFFFFF)
}

object KdPilotSpacing {
    // Foundation rhythm. Confirm/adjust per component against the source boards.
    val XSmall: Dp = 4.dp
    val Small: Dp = 8.dp
    val Medium: Dp = 12.dp
    val Large: Dp = 16.dp
    val XLarge: Dp = 24.dp
    val XXLarge: Dp = 32.dp
    val CardPadding: Dp = 16.dp
    val SectionGap: Dp = 20.dp
}

object KdPilotCorners {
    // Semantic shape tokens; exact radii are screen/component-specific in the source.
    val Control = RoundedCornerShape(12.dp)
    val Card = RoundedCornerShape(16.dp)
    val Panel = RoundedCornerShape(20.dp)
    val Pill = CircleShape
}

private val KdPilotLightColors = lightColorScheme(
    primary = KdPilotColors.Primary,
    onPrimary = KdPilotColors.White,
    secondary = KdPilotColors.Success,
    onSecondary = KdPilotColors.TextPrimary,
    background = KdPilotColors.Background,
    onBackground = KdPilotColors.TextPrimary,
    surface = KdPilotColors.Surface,
    onSurface = KdPilotColors.TextPrimary,
    surfaceVariant = KdPilotColors.Background,
    onSurfaceVariant = KdPilotColors.TextBody,
    outline = KdPilotColors.Divider,
    error = KdPilotColors.Danger,
    onError = KdPilotColors.White
)

private val LocalKdPilotRootFontSize = staticCompositionLocalOf { 16f }

/**
 * Root text context scales from the available screen width, while Android's
 * fontScale/accessibility scaling remains active because all styles use sp.
 * Baseline is 16sp at 393dp and is clamped to 14–18sp.
 */
@Composable
fun KdPilotTheme(content: @Composable () -> Unit) {
    val widthDp = LocalConfiguration.current.screenWidthDp.toFloat()
    val rootFontSize = (16f * widthDp / 393f).coerceIn(14f, 18f)
    CompositionLocalProvider(LocalKdPilotRootFontSize provides rootFontSize) {
        MaterialTheme(
            colorScheme = KdPilotLightColors,
            typography = kdPilotTypography(rootFontSize),
            shapes = Shapes(
                extraSmall = KdPilotCorners.Control,
                small = KdPilotCorners.Control,
                medium = KdPilotCorners.Card,
                large = KdPilotCorners.Panel,
                extraLarge = KdPilotCorners.Panel
            ),
            content = content
        )
    }
}

private fun kdPilotTypography(root: Float): Typography {
    // Ratios mirror the recorded 28/20/18/16/14/12 hierarchy.
    // Font family is intentionally isolated here pending licensed font comparison.
    fun style(ratio: Float, weight: FontWeight, lineRatio: Float = 1.25f) = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = weight,
        fontSize = (root * ratio).sp,
        lineHeight = (root * ratio * lineRatio).sp,
        color = KdPilotColors.TextPrimary
    )
    return Typography(
        displayLarge = style(1.75f, FontWeight.Bold, 1.12f),
        headlineMedium = style(1.25f, FontWeight.SemiBold, 1.2f),
        titleLarge = style(1.125f, FontWeight.SemiBold, 1.22f),
        bodyLarge = style(1f, FontWeight.Normal, 1.35f),
        bodyMedium = style(0.875f, FontWeight.Normal, 1.35f),
        labelLarge = style(1f, FontWeight.SemiBold, 1.2f),
        labelMedium = style(0.875f, FontWeight.Medium, 1.2f),
        labelSmall = style(0.75f, FontWeight.Normal, 1.2f)
    )
}

@Composable
fun KdPilotCard(
    modifier: Modifier = Modifier,
    contentPadding: Dp = KdPilotSpacing.CardPadding,
    content: @Composable ColumnScope.() -> Unit
) {
    Surface(
        modifier = modifier,
        shape = KdPilotCorners.Card,
        color = KdPilotColors.Surface,
        contentColor = KdPilotColors.TextPrimary,
        border = BorderStroke(1.dp, KdPilotColors.Divider),
        tonalElevation = 0.dp,
        shadowElevation = 1.dp
    ) {
        Column(modifier = Modifier.padding(contentPadding), content = content)
    }
}

@Composable
fun KdPilotPrimaryButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    content: @Composable RowScope.() -> Unit
) {
    Button(
        onClick = onClick,
        modifier = modifier,
        enabled = enabled,
        shape = KdPilotCorners.Control,
        colors = ButtonDefaults.buttonColors(
            containerColor = KdPilotColors.Primary,
            contentColor = KdPilotColors.White,
            disabledContainerColor = KdPilotColors.Divider,
            disabledContentColor = KdPilotColors.TextSecondary
        ),
        contentPadding = PaddingValues(horizontal = 18.dp, vertical = 12.dp),
        content = content
    )
}

@Composable
fun KdPilotStatusPill(
    text: String,
    color: Color = KdPilotColors.Success,
    modifier: Modifier = Modifier
) {
    Surface(
        modifier = modifier,
        shape = KdPilotCorners.Pill,
        color = color.copy(alpha = 0.12f),
        contentColor = color
    ) {
        Text(
            text = text,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
            style = MaterialTheme.typography.labelMedium,
            color = color
        )
    }
}
