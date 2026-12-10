package com.heicto.app.convert

import android.content.ContentResolver
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.os.Build
import androidx.exifinterface.media.ExifInterface
import com.heicto.app.model.ConvertOptions
import com.heicto.app.model.OutputFormat
import com.heicto.app.model.SourceImage
import java.io.File
import java.io.IOException

/**
 * Converts one HEIC/HEIF photo to JPG, PNG or WebP entirely on the device.
 *
 * Quality rules:
 * - The photo is decoded at its original resolution: no downscaling, ever.
 * - PNG, and WebP on Android 11+, are written losslessly.
 * - JPG (and WebP before Android 11) use the chosen quality, 100 by default.
 * - EXIF data (date, camera, optionally GPS) is copied across.
 */
class HeicConverter(private val resolver: ContentResolver) {

    class ConversionException(message: String, cause: Throwable? = null) :
        IOException(message, cause)

    /** Converts [source] into [outFile]. Returns the size of the written file. */
    fun convert(source: SourceImage, options: ConvertOptions, outFile: File): Long {
        val bitmap = decode(source)
        try {
            outFile.parentFile?.mkdirs()
            val written = outFile.outputStream().buffered().use { out ->
                compress(bitmap, options, out)
            }
            if (!written) throw ConversionException("Couldn't write ${options.format.label}")
        } finally {
            bitmap.recycle()
        }

        if (options.keepExif) {
            // Metadata is a nice-to-have: never fail the photo because of it.
            runCatching { copyExif(source, outFile, options) }
        }
        return outFile.length()
    }

    private fun decode(source: SourceImage): Bitmap {
        val bitmap = try {
            val src = ImageDecoder.createSource(resolver, source.uri)
            ImageDecoder.decodeBitmap(src) { decoder, _, _ ->
                // Software bitmap so it can be compressed; full size, no sampling.
                decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                decoder.memorySizePolicy = ImageDecoder.MEMORY_POLICY_DEFAULT
            }
        } catch (e: OutOfMemoryError) {
            throw ConversionException("Photo too large for this phone's memory", e)
        } catch (e: ImageDecoder.DecodeException) {
            throw ConversionException("Couldn't read this file", e)
        } catch (e: IOException) {
            throw ConversionException("Couldn't open this file", e)
        } catch (e: SecurityException) {
            throw ConversionException("No permission to read this file", e)
        }

        // HDR / 10-bit photos may decode to wide formats the encoders can't take.
        // Convert to 8-bit, keeping the colour space (e.g. Display P3).
        if (bitmap.config != Bitmap.Config.ARGB_8888) {
            val copy = try {
                bitmap.copy(Bitmap.Config.ARGB_8888, false)
            } catch (e: OutOfMemoryError) {
                null
            }
            bitmap.recycle()
            return copy ?: throw ConversionException("Photo too large for this phone's memory")
        }
        return bitmap
    }

    private fun compress(bitmap: Bitmap, options: ConvertOptions, out: java.io.OutputStream): Boolean {
        val quality = options.quality.coerceIn(1, 100)
        return when (options.format) {
            OutputFormat.JPG -> {
                // JPEG has no alpha; HEIC photos are opaque, so this is a no-op in practice.
                bitmap.setHasAlpha(false)
                bitmap.compress(Bitmap.CompressFormat.JPEG, quality, out)
            }
            OutputFormat.PNG -> bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
            OutputFormat.WEBP -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                // For lossless WebP "quality" is encoder effort, not fidelity: 75 is a good
                // speed/size balance and the pixels are identical either way.
                bitmap.compress(Bitmap.CompressFormat.WEBP_LOSSLESS, 75, out)
            } else {
                @Suppress("DEPRECATION")
                bitmap.compress(Bitmap.CompressFormat.WEBP, quality, out)
            }
        }
    }

    private fun copyExif(source: SourceImage, outFile: File, options: ConvertOptions) {
        // A file descriptor is seekable, which HEIF parsing prefers; fall back to a stream.
        val input = runCatching {
            resolver.openFileDescriptor(source.uri, "r")?.use { ExifInterface(it.fileDescriptor) }
        }.getOrNull()
            ?: resolver.openInputStream(source.uri)?.use { ExifInterface(it) }
            ?: return
        val output = ExifInterface(outFile)
        var copied = 0
        for (tag in COPY_TAGS) {
            input.getAttribute(tag)?.let { output.setAttribute(tag, it); copied++ }
        }
        if (options.keepLocation) {
            for (tag in GPS_TAGS) {
                input.getAttribute(tag)?.let { output.setAttribute(tag, it); copied++ }
            }
        }
        // ImageDecoder already rotated the pixels, so the new file must not rotate again.
        output.setAttribute(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL.toString())
        output.setAttribute(ExifInterface.TAG_SOFTWARE, "HEICto")
        if (copied > 0) output.saveAttributes()
    }

    private companion object {
        val COPY_TAGS = listOf(
            ExifInterface.TAG_DATETIME,
            ExifInterface.TAG_DATETIME_ORIGINAL,
            ExifInterface.TAG_DATETIME_DIGITIZED,
            ExifInterface.TAG_OFFSET_TIME,
            ExifInterface.TAG_OFFSET_TIME_ORIGINAL,
            ExifInterface.TAG_OFFSET_TIME_DIGITIZED,
            ExifInterface.TAG_SUBSEC_TIME,
            ExifInterface.TAG_SUBSEC_TIME_ORIGINAL,
            ExifInterface.TAG_SUBSEC_TIME_DIGITIZED,
            ExifInterface.TAG_MAKE,
            ExifInterface.TAG_MODEL,
            ExifInterface.TAG_LENS_MAKE,
            ExifInterface.TAG_LENS_MODEL,
            ExifInterface.TAG_F_NUMBER,
            ExifInterface.TAG_EXPOSURE_TIME,
            ExifInterface.TAG_EXPOSURE_BIAS_VALUE,
            ExifInterface.TAG_EXPOSURE_PROGRAM,
            ExifInterface.TAG_PHOTOGRAPHIC_SENSITIVITY,
            ExifInterface.TAG_FOCAL_LENGTH,
            ExifInterface.TAG_FOCAL_LENGTH_IN_35MM_FILM,
            ExifInterface.TAG_APERTURE_VALUE,
            ExifInterface.TAG_SHUTTER_SPEED_VALUE,
            ExifInterface.TAG_BRIGHTNESS_VALUE,
            ExifInterface.TAG_METERING_MODE,
            ExifInterface.TAG_FLASH,
            ExifInterface.TAG_WHITE_BALANCE,
            ExifInterface.TAG_SCENE_CAPTURE_TYPE,
            ExifInterface.TAG_ARTIST,
            ExifInterface.TAG_COPYRIGHT,
            ExifInterface.TAG_IMAGE_DESCRIPTION,
        )
        val GPS_TAGS = listOf(
            ExifInterface.TAG_GPS_LATITUDE,
            ExifInterface.TAG_GPS_LATITUDE_REF,
            ExifInterface.TAG_GPS_LONGITUDE,
            ExifInterface.TAG_GPS_LONGITUDE_REF,
            ExifInterface.TAG_GPS_ALTITUDE,
            ExifInterface.TAG_GPS_ALTITUDE_REF,
            ExifInterface.TAG_GPS_TIMESTAMP,
            ExifInterface.TAG_GPS_DATESTAMP,
            ExifInterface.TAG_GPS_IMG_DIRECTION,
            ExifInterface.TAG_GPS_IMG_DIRECTION_REF,
            ExifInterface.TAG_GPS_SPEED,
            ExifInterface.TAG_GPS_SPEED_REF,
        )
    }
}
