Pod::Spec.new do |s|
  s.name           = 'WaqtiClock'
  s.version        = '1.0.0'
  s.summary        = 'Sleep-inclusive uptime clock for offline punches'
  s.description    = 'A monotonic clock that keeps counting while the phone sleeps, and an identifier of the current boot.'
  s.license        = 'UNLICENSED'
  s.author         = 'Waqti'
  s.homepage       = 'https://waqti.tn'
  s.platforms      = {
    :ios => '16.4'
  }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
