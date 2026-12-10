package com.heicto.app.convert

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FileNamesTest {

    @Test
    fun outputNameSwapsExtension() {
        assertEquals("IMG_0042.jpg", FileNames.outputName("IMG_0042.HEIC", "jpg"))
        assertEquals("holiday.photo.png", FileNames.outputName("holiday.photo.heif", "png"))
    }

    @Test
    fun outputNameHandlesOddNames() {
        assertEquals("noext.webp", FileNames.outputName("noext", "webp"))
        assertEquals("photo.jpg", FileNames.outputName("   ", "jpg"))
        assertEquals("a_b.jpg", FileNames.outputName("a/b.heic", "jpg"))
    }

    @Test
    fun uniqueAddsCounterOnClash() {
        val taken = mutableSetOf<String>()
        assertEquals("IMG_1.jpg", FileNames.unique("IMG_1.jpg", taken))
        assertEquals("IMG_1 (1).jpg", FileNames.unique("IMG_1.jpg", taken))
        // Clashes are case-insensitive, as on most Android storage.
        assertEquals("img_1 (2).JPG", FileNames.unique("img_1.JPG", taken))
        assertEquals("other.jpg", FileNames.unique("other.jpg", taken))
    }

    @Test
    fun detectsHeicByMimeOrName() {
        assertTrue(FileNames.looksLikeHeic("x.bin", "image/heic"))
        assertTrue(FileNames.looksLikeHeic("x.bin", "image/heif-sequence"))
        assertTrue(FileNames.looksLikeHeic("IMG_1.HEIC", "application/octet-stream"))
        assertTrue(FileNames.looksLikeHeic("IMG_1.hif", null))
        assertFalse(FileNames.looksLikeHeic("IMG_1.jpg", "image/jpeg"))
        assertFalse(FileNames.looksLikeHeic(null, null))
    }

    @Test
    fun formatsSizes() {
        assertEquals("512 B", FileNames.formatSize(512))
        assertEquals("1.5 KB", FileNames.formatSize(1536))
        assertEquals("5.0 MB", FileNames.formatSize(5L * 1024 * 1024))
        assertEquals("2.00 GB", FileNames.formatSize(2L * 1024 * 1024 * 1024))
    }
}
