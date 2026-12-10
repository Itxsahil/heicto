package com.heicto.app.data

import android.content.Context
import com.heicto.app.model.ConvertOptions
import com.heicto.app.model.HistoryEntry
import com.heicto.app.model.OutputFormat
import com.heicto.app.model.ThemeMode
import org.json.JSONArray
import org.json.JSONObject

/** Small settings store: last-used options, theme and recent conversions. */
class Prefs(context: Context) {

    private val sp = context.getSharedPreferences("heicto", Context.MODE_PRIVATE)

    var options: ConvertOptions
        get() = ConvertOptions(
            format = OutputFormat.fromName(sp.getString(KEY_FORMAT, null)),
            quality = sp.getInt(KEY_QUALITY, 100).coerceIn(MIN_QUALITY, 100),
            keepExif = sp.getBoolean(KEY_EXIF, true),
            keepLocation = sp.getBoolean(KEY_GPS, false),
        )
        set(value) {
            sp.edit()
                .putString(KEY_FORMAT, value.format.name)
                .putInt(KEY_QUALITY, value.quality)
                .putBoolean(KEY_EXIF, value.keepExif)
                .putBoolean(KEY_GPS, value.keepLocation)
                .apply()
        }

    var theme: ThemeMode
        get() = runCatching { ThemeMode.valueOf(sp.getString(KEY_THEME, null) ?: "") }
            .getOrDefault(ThemeMode.SYSTEM)
        set(value) = sp.edit().putString(KEY_THEME, value.name).apply()

    fun history(): List<HistoryEntry> = runCatching {
        val arr = JSONArray(sp.getString(KEY_HISTORY, "[]"))
        (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            HistoryEntry(
                count = o.getInt("count"),
                format = OutputFormat.fromName(o.getString("format")),
                timeMillis = o.getLong("time"),
                destination = o.getString("dest"),
            )
        }
    }.getOrDefault(emptyList())

    fun addHistory(entry: HistoryEntry) {
        val list = listOf(entry) + history()
        val arr = JSONArray()
        list.take(MAX_HISTORY).forEach {
            arr.put(
                JSONObject()
                    .put("count", it.count)
                    .put("format", it.format.name)
                    .put("time", it.timeMillis)
                    .put("dest", it.destination)
            )
        }
        sp.edit().putString(KEY_HISTORY, arr.toString()).apply()
    }

    fun clearHistory() = sp.edit().remove(KEY_HISTORY).apply()

    companion object {
        const val MIN_QUALITY = 70
        private const val MAX_HISTORY = 20
        private const val KEY_FORMAT = "format"
        private const val KEY_QUALITY = "quality"
        private const val KEY_EXIF = "keep_exif"
        private const val KEY_GPS = "keep_gps"
        private const val KEY_THEME = "theme"
        private const val KEY_HISTORY = "history"
    }
}
