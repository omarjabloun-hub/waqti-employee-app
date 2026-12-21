import Darwin
import ExpoModulesCore

/// A clock the user cannot set, for punches made offline.
///
/// uptimeMs: mach_continuous_time(), which keeps counting while the device is
///           asleep (mach_absolute_time() and ProcessInfo.systemUptime do not).
/// bootId:   sysctl kern.bootsessionuuid, a new UUID at every boot. Empty when
///           it cannot be read: JavaScript then sends no elapsed time and the
///           server falls back to the phone's wall clock.
public class WaqtiClockModule: Module {
  public func definition() -> ModuleDefinition {
    Name("WaqtiClock")

    Function("now") { () -> [String: Any] in
      var timebase = mach_timebase_info_data_t()
      mach_timebase_info(&timebase)
      let ticks = Double(mach_continuous_time())
      let nanos = ticks * Double(timebase.numer) / Double(max(timebase.denom, 1))
      return [
        "uptimeMs": (nanos / 1_000_000).rounded(),
        "bootId": WaqtiClockModule.bootSessionId()
      ]
    }
  }

  private static func bootSessionId() -> String {
    var size = 0
    guard sysctlbyname("kern.bootsessionuuid", nil, &size, nil, 0) == 0, size > 1 else {
      return ""
    }
    var buffer = [CChar](repeating: 0, count: size)
    guard sysctlbyname("kern.bootsessionuuid", &buffer, &size, nil, 0) == 0 else {
      return ""
    }
    return String(cString: buffer)
  }
}
