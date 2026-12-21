package tn.waqti.clock

import android.os.SystemClock
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * A clock the user cannot set, for punches made offline.
 *
 * uptimeMs: SystemClock.elapsedRealtime(), milliseconds since boot, counting
 *           the time spent in deep sleep (SystemClock.uptimeMillis() does not).
 * bootId:   Settings.Global.BOOT_COUNT, which grows at every boot. Empty when
 *           it cannot be read: JavaScript then sends no elapsed time and the
 *           server falls back to the phone's wall clock.
 */
class WaqtiClockModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("WaqtiClock")

    Function("now") {
      return@Function mapOf(
        "uptimeMs" to SystemClock.elapsedRealtime().toDouble(),
        "bootId" to bootId()
      )
    }
  }

  private fun bootId(): String {
    return try {
      val resolver = appContext.reactContext?.contentResolver ?: return ""
      "boot-" + Settings.Global.getInt(resolver, Settings.Global.BOOT_COUNT).toString()
    } catch (e: Throwable) {
      ""
    }
  }
}
