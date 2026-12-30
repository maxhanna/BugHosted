export type SystemCandidate = { label: string; core?: Core };

export type CoreDescriptor = {
  core: Core;
  label: string;
  exts?: string[];
  maybeExts?: string[];
  hints?: RegExp[];
};

export type VPadItem =
  | {
    type: 'button';
    text: string;
    id?: string;
    location: 'left' | 'right' | 'center' | 'top';
    left?: number;
    right?: number;
    top?: number;
    fontSize?: number;
    bold?: boolean;
    block?: boolean;
    input_value: number;
  }
  | {
    type: 'dpad';
    location: 'left' | 'right' | 'center' | 'top';
    left?: string;
    right?: string;
    joystickInput?: boolean;
    inputValues: [number, number, number, number];
  }
  | {
    type: 'zone';
    location: 'left' | 'right' | 'center' | 'top';
    left?: string;
    right?: string;
    top?: string;
    joystickInput: true;
    color?: string;
    inputValues: [number, number, number, number];
  };

export type System =
  | 'nes' | 'gb' | 'gbc' | 'gba'
  | 'snes'
  | 'genesis'
  | 'nds' | 'ndsi'
  | 'psp'
  | 'saturn'
  | 'sega_cd'
  | 'dreamcast'
  | 'wonderswan' | 'wonderswan_color'
  | 'virtual_boy'
  | 'gamegear'
  | 'sega_master_system'
  | '3do'
  | 'n64'
  | 'ps1' | 'ps2' | 'ps3' | 'ps4' | 'ps5'
  | 'gamecube'
  | 'wii' | 'wiiu'
  | 'xbox' | 'xbox_360' | 'xbox_one' | 'xbox_series_x'
  | 'coleco' | 'colecovision'
  | 'dos' | 'dosbox'
  | 'atari_2600' | 'atari_5200' | 'atari_7800' | 'atari_lynx' | 'atari_jaguar' | 'atari'
  | 'c64' | 'c128' | 'amiga' | 'pet' | 'plus4' | 'vic20'
  | 'arcade';

export type Core =
  | 'fceumm'
  | 'gambatte'
  | 'mgba'
  | 'genesis_plus_gx'
  | 'snes9x'
  | 'picodrive'
  | 'mupen64plus_next'
  | 'parallel_n64'
  | 'mednafen_psx'
  | 'mednafen_psx_hw'
  | 'pcsx_rearmed'
  | 'duckstation'
  | 'melonds'
  | 'melonDS'
  | 'nds'
  | 'psp'
  | 'ppsspp'
  | 'dolphin'
  | 'flycast'
  | 'dreamcast'
  | 'naomi'
  | 'prosystem'
  | 'opera'
  | '3do'
  | 'genesis'
  | 'megadrive'
  | 'blastem' | 'segaMS' | 'smsplus'
  | 'pcsx2'
  | 'ps2'
  | 'lrps2'
  | 'gamecube'
  | 'gc'
  | 'wii'
  | 'gba'
  | 'gbc'
  | 'gbx'
  | 'gb'
  | 'yabause' | 'beetle_saturn' | 'kronos_saturn'
  | 'segaSaturn'
  | 'sega_saturn'
  | 'fbneo'
  | 'mame2003_plus'
  | 'sega_saturn'
  | 'fbneo'
  | 'desmume' | 'desmume2015'
  | 'mednafen_vb'
  | 'stella2014'
  | 'handy'
  | 'virtualjaguar'
  | 'gearcoleco'
  | 'puae'
  | 'dosbox'
  | 'vitaquake3'
  | 'vice_x64';

export interface BuildOpts {
  useJoystick: boolean;
  showControls?: boolean;
  twoButtonMode?: boolean;
  buttonSize?: number;
  genesisSix?: boolean;
}

export const MIN_STATE_SIZE: Record<string, number> = {
  // Light cores
  'fceumm': 8 * 1024,
  'gambatte': 8 * 1024,
  'mgba': 32 * 1024,
  'genesis_plus_gx': 16 * 1024,
  'snes9x': 64 * 1024,
  'picodrive': 16 * 1024,

  // Heavy cores – use conservative minimums
  'mupen64plus_next': 16 * 1024 * 1024,
  'mednafen_psx_hw': 1 * 1024 * 1024,
  'pcsx_rearmed': 1 * 1024 * 1024,
  'duckstation': 1 * 1024 * 1024,
  'melonds': 512 * 1024,
};

export const FAQ_ITEMS: { question: string; answerHtml: string; expanded: boolean }[] = [
  {
    question: 'My controller is connected but doesn\'t work — what should I do?',
    answerHtml:
      `Unpair all controllers from the PC, then pair and test one controller at a time.\n      Multiple paired controllers or leftover Bluetooth pairings can cause input routing conflicts.\n      Try restarting the browser after pairing.\n      If using a virtual gamepad, confirm the correct mapping in the on-screen controls.\n      If using regular gamepads, try re-mapping controls by clicking on the "Remap Controls" button\n      when a rom is loaded, or press the controller button in the emulator to bring up the controls mapping screen.`,
    expanded: false
  },
  {
    question: 'I don\'t hear any audio from the game.',
    answerHtml: `Check that the browser tab isn't muted, confirm the correct audio output device is selected in your OS, and ensure the emulator volume (in the menu) is not set to zero. Some browsers require user gesture before audio will play — try clicking the page first.`,
    expanded: false
  },
  {
    question: 'Save states aren\'t persisting between sessions.',
    answerHtml: `Make sure you're logged in and autosave is enabled. Manual saves are available via the "Manual Save" button which calls the emulator save API. Network interruptions or very large save files (PS1/N64) can delay or prevent uploads.`,
    expanded: false
  },
  {
    question: 'The game runs slowly or stutters.',
    answerHtml: `Close other heavy apps/tabs, enable hardware acceleration in your browser, and try reducing the emulator rendering size. On low-end devices, disabling on-screen controls or switching to simpler touch layouts can help.`,
    expanded: false
  },
  {
    question: 'What systems and games are supported?',
    answerHtml: `Available systems include:<ul>\n        <li><strong>Nintendo</strong>: Game Boy Advance, Famicom / NES, Virtual Boy, Game Boy, SNES, DS, N64</li>\n        <li><strong>Sega</strong>: Master System, Mega Drive / Genesis, Game Gear, Saturn, 32X, CD</li>\n        <li><strong>Atari</strong>: 2600, 5200, 7800, Lynx, Jaguar</li>\n        <li><strong>Commodore</strong>: Commodore 64, Commodore 128, Amiga, PET, Plus/4, VIC-20</li>\n        <li><strong>Other</strong>: PlayStation, PlayStation 2 (TabStationToo), PlayStation Portable (PSP), Arcade (MAME/3DO/MAME2003/ColecoVision)</li>\n      </ul>\n      The emulator supports a wide set of systems.`,
    expanded: false
  },
  {
    question: 'Can I play PlayStation 2 games?',
    answerHtml: `Yes — PlayStation 2 games run on TabStationToo (PCSX2 in WebAssembly). It loads the SCPH70008.bin BIOS automatically. Supported disc formats are .iso, .bin, .img, .chd, .cso, .zso and .gz. Choose PlayStation 2 in the system picker when you load a PS2 disc image. Press F1 to save a state (it also uploads to your account when logged in); F3 loads the newest local state. Memory cards are not supported in the browser build yet. For controls: arrows = D-pad, W/A/S/D = left stick, T/F/G/H = right stick, I = Triangle, J = Square, K = Cross, L = Circle, Q/E = L1/R1, 1/3 = L2/R2, 2/4 = L3/R3, Enter = Start, Backspace = Select. Gamepads are mapped automatically.`,
    expanded: false
  },
  {
    question: 'How do I play ROMs directly from a folder on my computer?',
    answerHtml: `Open the emulator menu, go to <strong>Local ROM Folder</strong>, and click <strong>Choose Folder</strong>. Pick a folder that contains ROMs, then click Refresh. Press ▶️ next to a ROM to play it straight from disk without uploading. No login is needed. Chrome or Edge supports this feature.`,
    expanded: false
  },
  {
    question: 'What does the "Autosave" button do?',
    answerHtml: `Toggles automatic periodic saving of the emulator state. (default 3 minutes; increased for large cores like N64/PS1).`,
    expanded: false
  },
  {
    question: 'What does "Enter Fullscreen" do?',
    answerHtml: `This hides the surrounding UI for a native fullscreen experience.`,
    expanded: false
  },
  {
    question: 'What does "Stop Emulator & Return to ROM Selection" do?',
    answerHtml: `Stops the running emulator, cleans up resources, and returns you to the ROM selection UI so you can choose another game. This calls the component's stop/cleanup logic (stopEmulator()).`,
    expanded: false
  },
  {
    question: 'What are the two "Reset Game" buttons?',
    answerHtml: `There are two reset options: "Reset Game (No Save)" restarts the ROM without saving the current state (useful for quick restarts). "Reset Game (Keep Save)" restarts but preserves the current persistent save file so your profile progress remains intact.`,
    expanded: false
  },
  {
    question: 'What does "Manual Save" do?',
    answerHtml: `Triggers an immediate save of the current emulator state to the server. Use this before closing if you don\'t rely on autosave.`,
    expanded: false
  },
  {
    question: 'What does the "Upload Rom(s)" control do?',
    answerHtml: `Uploads selected ROM files to the server (uploads go to the Roms directory).`,
    expanded: false
  },
  {
    question: 'What is "Enable/Disable Joystick" on mobile?',
    answerHtml: `Toggles the touch input mode between a D-pad and an analog joystick-like "zone" layout. The component builds different on-screen layouts depending on this flag (useJoystick) and other settings like two-button mode or Genesis six-button handling.`,
    expanded: false
  },
  {
    question: 'What are the "Fast" and "Slow" speed buttons?',
    answerHtml: `Small on-screen buttons are provided for temporary speed toggles.`,
    expanded: false
  },
  {
    question: 'How are save sizes and autosave intervals handled?',
    answerHtml: `The component enforces a minimum state size per core and adjusts autosave interval time: default is 3 minutes; for large-save cores like N64/PS1 it increases to 10 minutes to reduce upload frequency and prevent timeouts.`,
    expanded: false
  },
  {
    question: 'How can I auto-load a preset ROM via URL?',
    answerHtml: `You can pass query parameters when navigating to /Emulator: use <strong>?rom=FILE_NAME&amp;romId=ID</strong>. The component checks for these and will attempt to load them automatically if provided.`,
    expanded: false
  },
  {
    question: 'Can I load ROMs from zip files?',
    answerHtml: `Currently, loading ROMs directly from .zip files is not supported. Please extract your ROM files before uploading or selecting them. Support for zip files may be added in the future.`,
    expanded: false
  },
  {
    question: 'Why did my folder access drop after a browser restart, and what does "Allow on every visit" do?',
    answerHtml:
      `<strong>Why access drops:</strong> your browser keeps two separate things: the <em>folder location</em> (which folder you picked) and the <em>permission</em> to read and write it. The app remembers the location in browser storage, but the browser treats the permission as a temporary session grant — by design, it expires when you close the last tab of the site. So after a restart, the emulator still knows the folder but can't touch it until you confirm again.
      <br/><br/><strong>What you'll see:</strong> an amber "Folder access was lost" banner with two options: <em>Reconnect</em> (re-requests permission without re-picking the folder) and <em>Choose Folder</em> (opens the picker already inside the same folder, so it's a single confirm). Copies that were saved to browser storage while the folder was unreachable are moved into the folder automatically once access is restored.
      <br/><br/><strong>How "Allow on every visit" prevents it:</strong> Chrome and Edge (version 122 and newer) show a three-way prompt the first time you reconnect after a restart:
      <ul>
        <li><strong>Allow this time</strong> — session-only; the next restart drops access again.</li>
        <li><strong>Allow on every visit</strong> — persistent; access survives restarts until you revoke it from the site's permission settings (the icon next to the address bar).</li>
        <li><strong>Don't allow</strong> — the folder stays unlinked until you pick it again.</li>
      </ul>
      Choose <em>Allow on every visit</em> once, and offline boot, folder saves, and .state files keep working across restarts with no further prompts.
      <br/><br/>Note: real-folder storage requires a Chromium browser (Chrome, Edge, Android Chrome). On Firefox and Safari, copies are kept in browser storage instead, which never needs this permission.`,
    expanded: false
  }
];

export const GENESIS_6BUTTON = new Set([
  "street-fighter-2-special-champion-edition",
  "super-street-fighter-2",
  "mortal-kombat-2",
  "mortal-kombat-3",
  "ultimate-mk3",
  "eternal-champions",
  "samurai-shodown",
  "weaponlord",
  "fatal-fury-2",
  "fatal-fury-special",
  "art-of-fighting",
  "comix-zone",
  "splatterhouse-3",
  "ranger-x"
]);

export const GENESIS_FORCE_THREE = new Set<string>([
  "forgotten-worlds",
  "golden-axe-ii",
  "ms-pac-man"
]);

// Speed-oriented PPSSPP overrides. Values/valid ranges follow the libretro
// PPSSPP core options (see libretro/docs ppsspp.md); anything that only trades
// stutter or image quality for fake smoothness is left at the core default.
export const PSP_DEFAULT_OPTIONS: Record<string, string> = {
  'rewindEnabled': 'disabled',
  'vsync': 'disabled',
  'ppsspp_cpu_core': 'JIT',
  'ppsspp_fast_memory': 'enabled',
  'ppsspp_locked_cpu_speed': 'off', // never force a clock: costs CPU, not saves it
  'ppsspp_internal_resolution': '480x272',
  'ppsspp_software_rendering': 'disabled',
  'ppsspp_lazy_texture_caching': 'enabled',
  'ppsspp_gpu_hardware_transform': 'enabled',
  'ppsspp_frameskip': '0', // no fixed frameskip: it halves the visible frame rate
  'ppsspp_auto_frameskip': 'disabled', // auto-frameskip causes the stuttering
  'ppsspp_spline_quality': '0',
  'ppsspp_texture_anisotropic_filtering': 'disabled',
  'ppsspp_skip_gpu_readbacks': 'enabled',
  'ppsspp_texture_scaling_level': '0', // 0 = CPU texture upscaling off (biggest win)
  'ppsspp_texture_filtering': 'auto',
};

/**
 * Per-ROM PPSSPP compatibility patches. The core boots with its own defaults
 * (EmulatorJS only fills in keys the player has not saved), and a few titles
 * need different values to get past their first loading screen. Entries are
 * matched on the ROM name, so only the listed game changes; every other PSP
 * title keeps the core defaults and the player's own settings.
 *
 * Keys and accepted values come from the PPSSPP libretro core option table
 * (libretro_core_options.h), not guessed.
 */
export interface PspRomCompat {
  /** ROM display name, without extension. */
  match: RegExp;
  options: Record<string, string>;
  /** Why the game needs these instead of the core defaults. */
  reason: string;
}

export const PSP_ROM_COMPAT: PspRomCompat[] = [
  {
    // GTA: Vice City Stories crashes on its first loading screen with the
    // core's speed defaults. Fast Memory skips the memory-access validation
    // the streaming loader relies on (PPSSPP's own crash guide lists it first
    // among settings that break games), and its menus/loading screens are
    // drawn through framebuffer effects that the readback/buffer hacks drop.
    match: /\bvice[\s._-]*city[\s._-]*stories\b|\bvcs\b/i,
    reason: 'crashes on the first loading screen',
    options: {
      'ppsspp_fast_memory': 'disabled',
      'ppsspp_ignore_bad_memory_access': 'enabled',
      'ppsspp_skip_gpu_readbacks': 'disabled',
      'ppsspp_skip_buffer_effects': 'disabled',
      // The game checks the Memory Stick before it loads the city.
      'ppsspp_memstick_inserted': 'enabled',
    },
  },
];

declare global {
  interface Window {
    EJS_player?: string | HTMLElement;
    EJS_core?: string;
    EJS_controlScheme?: string;
    EJS_pathtodata?: string;
    EJS_coreUrl?: string;
    EJS_biosUrl?: string;
    EJS_gameUrl?: string;
    EJS_softLoad?: boolean;
    EJS_gameID?: number;
    EJS_gameIDKey?: string;
    EJS_gameName?: string;
    EJS_gameParent?: string;
    EJS_language?: string;
    EJS_startOnLoaded?: boolean;
    EJS_fullscreenOnLoad?: boolean;
    EJS_fullscreenOnLoaded?: boolean;
    EJS_fullscreen?: boolean;
    EJS_paths?: { [key: string]: string };
    EJS_volume?: number;
    EJS_threads?: boolean;
    EJS_netplayServer?: string;
    EJS_netplayUrl?: string;
    EJS_netplayICEServers?: any;
    EJS_maxThreads?: number;
    EJS_color?: string;
    EJS_backgroundColor?: string;
    EJS_backgroundImage?: string;
    EJS_lightgun?: boolean;
    EJS_onSaveState?: (state: Uint8Array) => void;
    EJS_onLoadState?: () => void;
    __ejsLoaderInjected?: boolean;
    __EJS_ALIVE__?: boolean;
    EJS_defaultOptionsForce?: boolean;
    EJS_defaultOptions?: Record<string, string | number>;
    EJS_disableLocalStorage?: boolean;
    EJS_directKeyboardInput?: boolean;
    EJS_enableGamepads?: boolean;
    EJS_disableAltKey?: boolean;
    EJS_webrtcConfig?: any;
    EJS_iceServers?: any;
    EJS_DEBUG_XX?: boolean;
    EJS_EXPERIMENTAL_NETPLAY?: boolean;
    EJS_logCoreInfo?: boolean;
    EJS_logSaves?: boolean;
    EJS_logVideo?: boolean;
    EJS_logAudio?: boolean;
    EJS_logInput?: boolean;
    EJS_vsync?: boolean;
    EJS_VirtualGamepadSettings?: any;
    EJS_defaultControls?: any;
    EJS_GL_Options?: any;
    EJS?: any;
    EJS_emulator?: any;
    EJS_Buttons?: any;
    EJS_GameManager?: any;
    __EJS__?: any;
    EJS_externalFiles?: Record<string, string>;
    Module?: any;
    FS?: any;
    EJS_afterStart?: () => void;
    EJS_ready?: (api: any) => void;
  }
}

export class UiGamepadRouter {
  private running = false;
  private uiEnabled = false;
  private lastButtons = new Map<number, boolean[]>();
  private onInput?: (action: UiAction) => void;

  setHandler(handler?: (action: UiAction) => void) {
    this.onInput = handler;
  }

  enable() {
    if (this.running) return;
    this.uiEnabled = true;
    this.running = true;
    this.loop();
  }

  disable() {
    this.running = false;
    this.uiEnabled = false;
    this.onInput = undefined;
    this.lastButtons.clear();
  }

  private loop = () => {
    if (!this.running || !this.uiEnabled) return;

    const pads = navigator.getGamepads?.() ?? [];
    for (const pad of pads) {
      if (!pad) continue;

      const prev = this.lastButtons.get(pad.index) ?? [];

      pad.buttons.forEach((b, i) => {
        const wasPressed = !!prev[i];
        const isPressed = b.pressed;

        // Emit navigation on press
        if (!wasPressed && isPressed) {
          const action = this.mapButtonPress(i);
          if (action !== 'noop') {
            this.onInput?.(action);
          }
        }

        // Emit confirm/cancel/menu on release
        if (wasPressed && !isPressed) {
          const action = this.mapButtonRelease(i);
          if (action !== 'noop') {
            this.onInput?.(action);
          }
        }
      });

      this.lastButtons.set(
        pad.index,
        pad.buttons.map(b => b.pressed)
      );
    }

    GamepadInfoStore.updateFromPads(pads);
    requestAnimationFrame(this.loop);
  };

  private mapButtonPress(index: number): UiAction {
    switch (index) {
      case 12: return 'up';
      case 13: return 'down';
      case 14: return 'left';
      case 15: return 'right';
      case 4:  // L1
      case 6:  // L2
        return 'prevPage';
      case 5:  // R1
      case 7:  // R2
        return 'nextPage';
      default: return 'noop';
    }
  }

  private mapButtonRelease(index: number): UiAction {
    switch (index) {
      case 0: return 'confirm';
      case 1: return 'cancel';
      case 9: return 'menu';
      default: return 'noop';
    }
  }
}


export type UiAction =
  | 'up' | 'down' | 'left' | 'right'
  | 'confirm' | 'cancel' | 'menu'
  | 'prevPage' | 'nextPage'
  | 'noop';

export const GamepadInfoStore = {
  ids: [] as string[],
  names: [] as string[],
  updateFromPads(pads: (Gamepad | null | undefined)[]) {
    let changed = false;
    let idx = 0;
    for (const pad of pads) {
      if (pad && pad.connected) {
        const id = pad.id;
        const name = pad.id || pad.mapping || `Gamepad ${pad.index}`;
        if (this.ids[idx] !== id) changed = true;
        if (this.names[idx] !== name) changed = true;
        this.ids[idx] = id;
        this.names[idx] = name;
        idx++;
      }
    }
    // Truncate if fewer pads than before
    if (this.ids.length !== idx) changed = true;
    if (this.names.length !== idx) changed = true;
    this.ids.length = idx;
    this.names.length = idx; 
  }
};