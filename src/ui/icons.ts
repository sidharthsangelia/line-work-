const svg = (body: string, size = 26) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS = {
  loco: svg('<rect x="5" y="11" width="22" height="11" rx="3" fill="currentColor" stroke="none"/><path d="M8 26h16" opacity=".5"/>'),
  express: svg(
    '<rect x="4" y="11" width="22" height="11" rx="3" fill="currentColor" stroke="none"/><path d="M28 9l-3 7h4l-4 8" stroke-width="1.8"/>',
  ),
  car: svg('<rect x="5" y="11" width="22" height="11" rx="3"/><path d="M11 16.5h10" opacity=".6"/>'),
  interchange: svg('<circle cx="16" cy="16" r="11"/><circle cx="16" cy="16" r="5.5"/>'),
  tunnel: svg('<path d="M4 24h24"/><path d="M8 24v-6a8 8 0 0 1 16 0v6"/><path d="M12 24v-5a4 4 0 0 1 8 0v5" opacity=".55"/>'),
  bridge: svg('<path d="M3 21h26"/><path d="M5 21c4-9 18-9 22 0"/><path d="M10 21v-5M16 21v-7M22 21v-5" opacity=".6"/><path d="M3 26c3-1.5 5 1.5 8 0s5 1.5 8 0 5 1.5 8 0" opacity=".45"/>'),
  line: svg('<path d="M5 22l7-7h8l7-7" stroke-width="3.4"/><circle cx="5" cy="22" r="2.6" fill="currentColor"/><circle cx="27" cy="8" r="2.6" fill="currentColor"/>'),
  pause: svg('<path d="M12 9v14M20 9v14" stroke-width="3"/>', 20),
  play: svg('<path d="M11 8l13 8-13 8z" fill="currentColor"/>', 20),
  fast: svg('<path d="M6 8l10 8-10 8zM16 8l10 8-10 8z" fill="currentColor"/>', 20),
  sound: svg('<path d="M6 13h4l6-5v16l-6-5H6z" fill="currentColor"/><path d="M21 12a6 6 0 0 1 0 8M24 9a10 10 0 0 1 0 14"/>', 20),
  mute: svg('<path d="M6 13h4l6-5v16l-6-5H6z" fill="currentColor"/><path d="M21 13l6 6M27 13l-6 6"/>', 20),
  music: svg('<path d="M12 22V8l13-3v14" /><circle cx="9" cy="22" r="3" fill="currentColor"/><circle cx="22" cy="19" r="3" fill="currentColor"/>', 20),
  musicOff: svg('<path d="M12 22V8l13-3v14" opacity=".45"/><circle cx="9" cy="22" r="3" fill="currentColor" opacity=".45"/><circle cx="22" cy="19" r="3" fill="currentColor" opacity=".45"/><path d="M5 5l22 22"/>', 20),
  menu: svg('<path d="M7 10h18M7 16h18M7 22h18"/>', 20),
  passenger: svg('<circle cx="16" cy="10" r="4.5" fill="currentColor" stroke="none"/><path d="M8 27c0-6 3.5-9 8-9s8 3 8 9" fill="currentColor" stroke="none"/>', 22),
};
