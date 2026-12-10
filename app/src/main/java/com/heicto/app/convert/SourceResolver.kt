package com.heicto.app.convert

import android.content.ContentResolver
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import com.heicto.app.model.SourceImage

/** Turns picked URIs (files, a folder, shared items) into [SourceImage]s. */
class SourceResolver(private val resolver: ContentResolver) {

    fun describe(uri: Uri): SourceImage {
        var name: String? = null
        var size = -1L
        runCatching {
            resolver.query(
                uri,
                arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE),
                null, null, null,
            )?.use { c ->
                if (c.moveToFirst()) {
                    val n = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    val s = c.getColumnIndex(OpenableColumns.SIZE)
                    if (n >= 0 && !c.isNull(n)) name = c.getString(n)
                    if (s >= 0 && !c.isNull(s)) size = c.getLong(s)
                }
            }
        }
        val fallback = uri.lastPathSegment?.substringAfterLast('/')?.takeIf { it.isNotBlank() }
        return SourceImage(uri, name ?: fallback ?: "photo.heic", size)
    }

    /**
     * Every HEIC/HEIF photo inside the folder [treeUri] picked with OpenDocumentTree,
     * including sub-folders (up to [maxDepth] levels deep).
     */
    fun listHeicInTree(treeUri: Uri, maxDepth: Int = 4): List<SourceImage> {
        val rootId = DocumentsContract.getTreeDocumentId(treeUri)
        val out = mutableListOf<SourceImage>()
        walk(treeUri, rootId, 0, maxDepth, out)
        return out.sortedBy { it.displayName.lowercase() }
    }

    private fun walk(
        treeUri: Uri,
        parentId: String,
        depth: Int,
        maxDepth: Int,
        out: MutableList<SourceImage>,
    ) {
        val children = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentId)
        val projection = arrayOf(
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_SIZE,
        )
        val subFolders = mutableListOf<String>()
        resolver.query(children, projection, null, null, null)?.use { c ->
            while (c.moveToNext()) {
                val id = c.getString(0) ?: continue
                val name = c.getString(1)
                val mime = c.getString(2)
                val size = if (c.isNull(3)) -1L else c.getLong(3)
                if (mime == DocumentsContract.Document.MIME_TYPE_DIR) {
                    subFolders += id
                } else if (FileNames.looksLikeHeic(name, mime)) {
                    val uri = DocumentsContract.buildDocumentUriUsingTree(treeUri, id)
                    out += SourceImage(uri, name ?: "photo.heic", size)
                }
            }
        }
        if (depth < maxDepth) {
            subFolders.forEach { walk(treeUri, it, depth + 1, maxDepth, out) }
        }
    }
}
