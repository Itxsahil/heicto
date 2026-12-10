package com.heicto.app.convert

/** Pure filename helpers, kept free of Android types so they can be unit tested. */
object FileNames {

    private val illegal = Regex("[\\\\/:*?\"<>|\\u0000-\\u001F]")

    /** "IMG_0042.HEIC" -> "IMG_0042". Falls back to "photo" for empty names. */
    fun baseName(displayName: String): String {
        val clean = displayName.trim().replace(illegal, "_")
        val dot = clean.lastIndexOf('.')
        val base = if (dot > 0) clean.substring(0, dot) else clean
        return base.trim().trimEnd('.').ifEmpty { "photo" }
    }

    /** "IMG_0042.HEIC" + "jpg" -> "IMG_0042.jpg" */
    fun outputName(displayName: String, extension: String): String =
        "${baseName(displayName)}.$extension"

    /**
     * Returns [name], or "name (1).ext", "name (2).ext"… so that it does not clash with
     * anything in [taken] (case-insensitive, as most Android storage is). Adds the result
     * to [taken].
     */
    fun unique(name: String, taken: MutableSet<String>): String {
        if (taken.add(name.lowercase())) return name
        val dot = name.lastIndexOf('.')
        val stem = if (dot > 0) name.substring(0, dot) else name
        val ext = if (dot > 0) name.substring(dot) else ""
        var i = 1
        while (true) {
            val candidate = "$stem ($i)$ext"
            if (taken.add(candidate.lowercase())) return candidate
            i++
        }
    }

    /** True for names that look like HEIC/HEIF photos. */
    fun looksLikeHeic(displayName: String?, mimeType: String?): Boolean {
        val mime = mimeType?.lowercase().orEmpty()
        if (mime.startsWith("image/heic") || mime.startsWith("image/heif")) return true
        val name = displayName?.lowercase().orEmpty()
        return name.endsWith(".heic") || name.endsWith(".heif") || name.endsWith(".hif")
    }

    /** 1536 -> "1.5 KB", 5_242_880 -> "5.0 MB" */
    fun formatSize(bytes: Long): String {
        if (bytes < 1024) return "$bytes B"
        val kb = bytes / 1024.0
        if (kb < 1024) return String.format(java.util.Locale.US, "%.1f KB", kb)
        val mb = kb / 1024.0
        if (mb < 1024) return String.format(java.util.Locale.US, "%.1f MB", mb)
        return String.format(java.util.Locale.US, "%.2f GB", mb / 1024.0)
    }
}
