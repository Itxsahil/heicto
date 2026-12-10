package com.heicto.app.export

import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.MediaStore
import androidx.core.content.FileProvider
import com.heicto.app.convert.FileNames
import com.heicto.app.model.OutputFormat
import java.io.File
import java.io.IOException
import java.util.zip.Deflater
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/** A converted file ready to be exported. */
data class OutputFile(val file: File, val name: String)

/**
 * Copies converted files to where the user wants them. All functions block; call them
 * from a background dispatcher. Original HEIC files are never modified.
 */
class Exporter(private val context: Context) {

    private val resolver = context.contentResolver

    /** Saves into Pictures/HEICto so the photos show up in the Gallery. */
    fun saveToGallery(files: List<OutputFile>, format: OutputFormat): Int {
        var saved = 0
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val collection = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
            for (f in files) {
                val values = ContentValues().apply {
                    put(MediaStore.Images.Media.DISPLAY_NAME, f.name)
                    put(MediaStore.Images.Media.MIME_TYPE, format.mimeType)
                    put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/$ALBUM")
                    put(MediaStore.Images.Media.IS_PENDING, 1)
                }
                val uri = resolver.insert(collection, values) ?: continue
                try {
                    copyTo(f.file, uri)
                    resolver.update(
                        uri,
                        ContentValues().apply { put(MediaStore.Images.Media.IS_PENDING, 0) },
                        null, null,
                    )
                    saved++
                } catch (e: IOException) {
                    resolver.delete(uri, null, null)
                }
            }
        } else {
            // Android 9: write the file directly (needs WRITE_EXTERNAL_STORAGE), then index it.
            @Suppress("DEPRECATION")
            val dir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), ALBUM)
            dir.mkdirs()
            val taken = (dir.list()?.toList() ?: emptyList()).map { it.lowercase() }.toMutableSet()
            val paths = mutableListOf<String>()
            for (f in files) {
                val target = File(dir, FileNames.unique(f.name, taken))
                try {
                    f.file.copyTo(target)
                    paths += target.absolutePath
                    saved++
                } catch (_: IOException) {
                }
            }
            MediaScannerConnection.scanFile(context, paths.toTypedArray(), null, null)
        }
        return saved
    }

    /** Saves into a folder the user picked with OpenDocumentTree. */
    fun saveToFolder(treeUri: Uri, files: List<OutputFile>, format: OutputFormat): Int {
        val parent = DocumentsContract.buildDocumentUriUsingTree(
            treeUri, DocumentsContract.getTreeDocumentId(treeUri),
        )
        var saved = 0
        for (f in files) {
            val doc = DocumentsContract.createDocument(resolver, parent, format.mimeType, f.name)
                ?: continue
            try {
                copyTo(f.file, doc)
                saved++
            } catch (_: IOException) {
                runCatching { DocumentsContract.deleteDocument(resolver, doc) }
            }
        }
        return saved
    }

    /** Writes all files into one ZIP at [zipUri] (from CreateDocument). */
    fun writeZip(zipUri: Uri, files: List<OutputFile>): Int {
        val out = resolver.openOutputStream(zipUri, "wt") ?: throw IOException("Can't write ZIP")
        var count = 0
        ZipOutputStream(out.buffered()).use { zip ->
            // Photos are already compressed; storing them is much faster and barely bigger.
            zip.setLevel(Deflater.NO_COMPRESSION)
            val names = mutableSetOf<String>()
            for (f in files) {
                zip.putNextEntry(ZipEntry(FileNames.unique(f.name, names)))
                f.file.inputStream().use { it.copyTo(zip) }
                zip.closeEntry()
                count++
            }
        }
        return count
    }

    /** An intent that shares the files with any app. */
    fun shareIntent(files: List<OutputFile>, format: OutputFormat): Intent {
        val authority = "${context.packageName}.fileprovider"
        val uris = ArrayList(files.map { FileProvider.getUriForFile(context, authority, it.file, it.name) })
        val send = if (uris.size == 1) {
            Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, uris[0])
        } else {
            Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris)
        }
        send.type = format.mimeType
        if (uris.isNotEmpty()) {
            val clip = ClipData.newUri(resolver, files[0].name, uris[0])
            uris.drop(1).forEach { clip.addItem(ClipData.Item(it)) }
            send.clipData = clip
        }
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        return Intent.createChooser(send, "Share ${files.size} photos")
    }

    private fun copyTo(file: File, uri: Uri) {
        val out = resolver.openOutputStream(uri, "w") ?: throw IOException("Can't open $uri")
        out.use { o -> file.inputStream().use { it.copyTo(o) } }
    }

    companion object {
        const val ALBUM = "HEICto"
    }
}
