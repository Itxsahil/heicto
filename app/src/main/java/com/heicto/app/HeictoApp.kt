package com.heicto.app

import android.app.Application
import com.heicto.app.data.Prefs
import com.heicto.app.work.ConversionEngine
import com.heicto.app.work.ConversionService

class HeictoApp : Application() {

    lateinit var engine: ConversionEngine
        private set
    lateinit var prefs: Prefs
        private set

    override fun onCreate() {
        super.onCreate()
        prefs = Prefs(this)
        engine = ConversionEngine(this)
        engine.cleanUpLeftovers()
        ConversionService.createChannel(this)
    }
}
