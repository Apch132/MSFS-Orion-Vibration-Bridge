/** Locale codes supported by the launcher. */
export type LocaleCode = 'en' | 'fr' | 'de'

export type MessageTree = {
  app: {
    title: string
    subtitle: string
    dragHint: string
  }
  window: {
    minimize: string
    minimizeToTray: string
    maximize: string
    restore: string
    close: string
  }
  bridge: {
    start: string
    stop: string
    autoStart: string
    autoStartTitle: string
    startTitle: string
    unavailableTitle: string
    runningFooter: string
    idleFooter: string
    errorPrefix: string
  }
  sim: {
    title: string
    disconnected: string
    connecting: string
    connected: string
    error: string
  }
  hid: {
    disconnected: string
    connected: string
    error: string
  }
  panels: {
    railLabel: string
    config: string
    flight: string
    show: string
    hide: string
    allHiddenTitle: string
    allHiddenHint: string
    resize: string
    resizeHint: string
  }
  config: {
    helpLead: string
    helpBody: string
    helpGear: string
    helpTouchdown: string
    helpStall: string
    helpCeiling: string
    helpScale: string
    profileAircraft: string
    profileHelicopter: string
    aircraftNone: string
    aircraftLimit: string
    aircraftGeneral: string
    aircraftOwn: string
    aircraftCreate: string
    aircraftRemove: string
    aircraftRemoveConfirm: string
    theme: string
    themeCockpit: string
    themeA350: string
    themeDark: string
    themeLight: string
    themeSystem: string
    language: string
    languageEn: string
    languageFr: string
    languageDe: string
    resetHint: string
    reset: string
    enableEffect: string
    masterHint: string
    ceilingHint: string
    deviceConnected: string
    deviceDisconnected: string
    testDevice: string
    testingDevice: string
  }
  effects: {
    master: string
    engine: string
    afterburner: string
    gear: string
    flaps: string
    stall: string
    gForce: string
    speedBrake: string
    touchdown: string
    groundRoll: string
    transonic: string
    highSpeed: string
    apu: string
    surfaceBumps: string
    braking: string
    skid: string
    softGround: string
    tailStrike: string
    reverseThrust: string
    takeoffThrust: string
  }
  save: {
    saved: string
    saving: string
    error: string
  }
  flight: {
    aircraft: string
    name: string
    category: string
    type: string
    engines: string
    flightData: string
    aircraftState: string
    controls: string
    hardware: string
    simulator: string
    hardwareLive: string
    hardwareUnavailable: string
    hardwareStale: string
    simulatorLive: string
    simulatorUnavailable: string
    hardwareJoystick: string
    hardwareThrottle: string
    hardwareThrottleLeft: string
    hardwareThrottleRight: string
    hardwareRoll: string
    hardwarePitch: string
    hardwareYaw: string
    hardwareAssignAuto: string
    hardwareAssignNone: string
    hardwareInvert: string
    hardwareConfig: string
    hardwareDetect: string
    hardwareDetectWait: string
    hidAxisX: string
    hidAxisY: string
    hardwareMappingNote: string
    axesDisconnected: string
    axesConnected: string
    axesError: string
    enginesCard: string
    events: string
    phase: string
    helicopter: string
    airplane: string
    onGround: string
    airborne: string
    reverseStick: string
    windConvention: string
    eng: string
    na: string
    idle: string
    off: string
    on: string
  }
  events: {
    takeoff: string
    gear_up: string
    flaps_retracted: string
    mach_1: string
    landing: string
    touchdown: string
  }
  /** Pages of the A350 display. */
  monitor: {
    vibration: string
    calculatedVibration: string
    calculatedHint: string
    effects: string
    flight: string
    setup: string
    throttleLeft: string
    throttleRight: string
    joystick: string
    active: string
    none: string
    groupEngines: string
    groupGround: string
    groupAir: string
    flaps: string
    speedBrake: string
    throttles: string
  }
  hud: {
    aria: string
    windFrom: string
  }
}

export const en: MessageTree = {
  app: {
    title: 'WINCTRL MSFS Vibration Bridge',
    subtitle: 'Desktop launcher',
    dragHint: 'Drag to move · double-click to maximize',
  },
  window: {
    minimize: 'Minimize',
    minimizeToTray: 'Minimize to system tray',
    maximize: 'Maximize',
    restore: 'Restore',
    close: 'Close',
  },
  bridge: {
    start: 'Start',
    stop: 'Stop',
    autoStart: 'AutoStart',
    autoStartTitle: 'Start the vibration bridge automatically when this launcher opens',
    startTitle: 'Start or stop the shared vibration bridge',
    unavailableTitle: 'Bridge runtime requires the Tauri desktop app',
    runningFooter: 'Bridge running — preference changes apply live',
    idleFooter: 'Preferences stored in the OS app data directory',
    errorPrefix: 'Bridge error:',
  },
  sim: {
    title: 'SimConnect status from the shared bridge runtime',
    disconnected: 'SimConnect · Disconnected',
    connecting: 'SimConnect · Connecting',
    connected: 'SimConnect · Connected',
    error: 'SimConnect · Error',
  },
  hid: {
    disconnected: 'Haptic · Disconnected',
    connected: 'Haptic · Connected',
    error: 'Haptic · Error',
  },
  panels: {
    railLabel: 'Panel visibility',
    config: 'Configuration',
    flight: 'Flight',
    show: 'Show',
    hide: 'Hide',
    allHiddenTitle: 'All panels are hidden.',
    allHiddenHint: 'Use the buttons on the left to show Configuration or Flight.',
    resize: 'Resize panels',
    resizeHint: 'Drag to resize · double-click to reset',
  },
  config: {
    helpLead: 'Sliders do not make an effect more frequent. They only set its maximum power.',
    helpBody: 'The vibration engine automatically adapts intensity to the flight situation.',
    helpGear: 'Retracting gear: light vibration.',
    helpTouchdown: 'Hard landing: much stronger vibration.',
    helpStall: 'Stall haptics activate while MSFS’s Stall Warning signal is active.',
    helpCeiling: 'Lowering a slider only limits that effect’s maximum power. Master scales every effect.',
    helpScale: 'HID scale: 0% = 0 · 50% ≈ 128 · 100% = 255',
    profileAircraft: 'Aircraft',
    profileHelicopter: 'Helicopter',
    aircraftNone: 'Load an aircraft to give it its own sliders.',
    aircraftLimit: 'Aircraft profile limit reached ({max}). Delete a profile to add another.',
    aircraftGeneral: '{name} uses the general sliders.',
    aircraftOwn: '{name} uses its own sliders.',
    aircraftCreate: 'Create own sliders',
    aircraftRemove: 'Delete own sliders',
    aircraftRemoveConfirm: 'Really delete?',
    theme: 'Theme',
    themeCockpit: 'Cockpit',
    themeA350: 'A350',
    themeDark: 'Dark',
    themeLight: 'Light',
    themeSystem: 'System',
    language: 'Language',
    languageEn: 'English',
    languageFr: 'Français',
    languageDe: 'Deutsch',
    resetHint: 'Restore all sliders (including those of single aircraft), theme, and language',
    reset: 'Reset defaults',
    enableEffect: 'Enable',
    masterHint: 'Final HID multiplier',
    ceilingHint: 'Ceiling ≈ {n} HID',
    deviceConnected: 'Connected',
    deviceDisconnected: 'Disconnected',
    testDevice: 'Test',
    testingDevice: 'Testing…',
  },
  effects: {
    master: 'Master (device)',
    engine: 'Engine',
    afterburner: 'Afterburner',
    gear: 'Gear',
    flaps: 'Flaps',
    stall: 'Stall',
    gForce: 'G-force',
    speedBrake: 'Speed Brake',
    touchdown: 'Touchdown',
    groundRoll: 'Ground roll',
    transonic: 'Transonic',
    highSpeed: 'High speed (prop/glider)',
    apu: 'APU',
    surfaceBumps: 'Surface bumps',
    braking: 'Braking',
    skid: 'Skidding',
    softGround: 'Soft ground (heavy aircraft)',
    tailStrike: 'Tail strike',
    reverseThrust: 'Reverse thrust',
    takeoffThrust: 'Take-off thrust (FLX/TOGA)',
  },
  save: {
    saved: 'Saved',
    saving: 'Saving…',
    error: 'Error',
  },
  flight: {
    aircraft: 'Aircraft',
    name: 'Name',
    category: 'Category',
    type: 'Type',
    engines: 'Engines',
    flightData: 'Flight Data',
    aircraftState: 'Aircraft State',
    controls: 'Controls',
    hardware: 'Hardware',
    simulator: 'Simulator',
    hardwareLive: 'Hardware live',
    hardwareUnavailable: 'Hardware unavailable',
    hardwareStale: 'Hardware data stale',
    simulatorLive: 'Simulator live',
    simulatorUnavailable: 'Simulator data unavailable',
    hardwareJoystick: 'Joystick',
    hardwareThrottle: 'Throttle',
    hardwareThrottleLeft: 'Throttle L',
    hardwareThrottleRight: 'Throttle R',
    hardwareRoll: 'Roll',
    hardwarePitch: 'Pitch',
    hardwareYaw: 'Yaw',
    hardwareAssignAuto: 'Automatic',
    hardwareAssignNone: 'Unassigned',
    hardwareInvert: 'Invert',
    hardwareConfig: 'Axis assignment',
    hardwareDetect: 'Detect movement',
    hardwareDetectWait: 'Move the axis…',
    hidAxisX: 'HID X',
    hidAxisY: 'HID Y',
    hardwareMappingNote:
      'Hardware values come from HID flight controllers of any manufacturer. Roll, pitch, yaw and throttle are filled automatically only when the device reports the matching Simulation Controls usage. Otherwise assign each axis manually or by moving it. Unassigned roles stay unavailable.',
    axesDisconnected: 'Axes · Unavailable',
    axesConnected: 'Axes · Live',
    axesError: 'Axes · Error',
    enginesCard: 'Engines',
    events: 'Flight Events',
    phase: 'Phase',
    helicopter: 'Helicopter',
    airplane: 'Airplane',
    onGround: 'On ground',
    airborne: 'Airborne',
    reverseStick: 'Reverse vertical axis',
    windConvention:
      'Wind arrow shows where the wind comes FROM (meteorological convention). Length scales with speed.',
    eng: 'Eng',
    na: 'N/A',
    idle: 'IDLE',
    off: 'OFF',
    on: 'ON',
  },
  events: {
    takeoff: 'Takeoff',
    gear_up: 'Gear Up',
    flaps_retracted: 'Flaps Retracted',
    mach_1: 'Mach 1',
    landing: 'Landing',
    touchdown: 'Touchdown',
  },
  monitor: {
    vibration: 'Vibration',
    calculatedVibration: 'Calculated vibration',
    calculatedHint: 'Calculated commands, not measured motor activity or confirmed HID delivery.',
    effects: 'Effects',
    flight: 'Flight',
    setup: 'Setup',
    throttleLeft: 'Throttle L',
    throttleRight: 'Throttle R',
    joystick: 'Joystick',
    active: 'Active effects',
    none: 'No vibration',
    groupEngines: 'Engines',
    groupGround: 'Ground',
    groupAir: 'Flight',
    flaps: 'Flaps',
    speedBrake: 'Spd brk',
    throttles: 'Throttles',
  },
  hud: {
    aria: 'Flight HUD',
    windFrom: 'Wind from',
  },
}
