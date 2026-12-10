package com.heicto.app.model

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class OutputFormatTest {

    @Test
    fun losslessDependsOnFormatAndAndroidVersion() {
        assertTrue(OutputFormat.PNG.isLossless(28))
        assertFalse(OutputFormat.JPG.isLossless(35))
        assertFalse(OutputFormat.WEBP.isLossless(29))
        assertTrue(OutputFormat.WEBP.isLossless(30))
    }

    @Test
    fun qualitySliderOnlyForLossyOutput() {
        assertTrue(OutputFormat.JPG.hasQualitySetting(35))
        assertFalse(OutputFormat.PNG.hasQualitySetting(28))
        assertTrue(OutputFormat.WEBP.hasQualitySetting(29))
        assertFalse(OutputFormat.WEBP.hasQualitySetting(30))
    }

    @Test
    fun fromNameFallsBackToJpg() {
        assertEquals(OutputFormat.PNG, OutputFormat.fromName("PNG"))
        assertEquals(OutputFormat.JPG, OutputFormat.fromName("nope"))
        assertEquals(OutputFormat.JPG, OutputFormat.fromName(null))
    }
}
