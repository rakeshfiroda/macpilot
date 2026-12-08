<script setup lang="ts">
/** Line icons (24px grid, stroke 2). Decorative: always aria-hidden. Transport glyphs are solid. */
const props = defineProps<{ name: string; size?: string }>();
const SOLID = new Set(['play', 'pause-solid', 'next', 'previous', 'star-solid']);
const STAR = 'm12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1L12 2z';
const paths: Record<string, string[]> = {
  speaker: ['M11 5 6 9H2v6h4l5 4V5z', 'M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14'],
  'speaker-off': ['M11 5 6 9H2v6h4l5 4V5z', 'm23 9-6 6M17 9l6 6'],
  'speaker-low': ['M11 5 6 9H2v6h4l5 4V5z', 'M15.5 8.5a5 5 0 0 1 0 7'],
  'speaker-zero': ['M11 5 6 9H2v6h4l5 4V5z'],
  mic: [
    'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z',
    'M19 10v2a7 7 0 0 1-14 0v-2M12 19v3',
  ],
  'mic-off': [
    'm2 2 20 20',
    'M9 9v3a3 3 0 0 0 5.1 2.1M15 9.3V5a3 3 0 0 0-5.9-.7',
    'M17 16.9A7 7 0 0 1 5 12v-2m14 0v2c0 .8-.1 1.5-.4 2.2M12 19v3',
  ],
  moon: ['M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z'],
  lock: ['M5 11h14v10H5z', 'M8 11V7a4 4 0 0 1 8 0v4'],
  display: ['M3 4h18v12H3z', 'M8 20h8M12 16v4'],
  'display-off': ['M3 4h18v12H3z', 'M8 20h8M12 16v4', 'm3 4 18 12'],
  sun: [
    'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
    'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  ],
  'sun-dim': ['M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', 'M12 4v1M12 19v1M5 12h1M18 12h1'],
  cup: [
    'M17 8h1a4 4 0 0 1 0 8h-1',
    'M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V8z',
    'M6 2v2M10 2v2M14 2v2',
  ],
  battery: ['M2 7h16v10H2z', 'M22 11v2'],
  bolt: ['M13 2 3 14h9l-1 8 10-12h-9l1-8z'],
  gamepad: [
    'M6 11h4M8 9v4M15 12h.01M18 10h.01',
    'M17.32 5H6.68a4 4 0 0 0-3.978 3.59l-.876 7.88A2.7 2.7 0 0 0 4.5 19.5c1 0 1.9-.6 2.3-1.5L8 15.5h8l1.2 2.5c.4.9 1.3 1.5 2.3 1.5a2.7 2.7 0 0 0 2.674-3.03l-.876-7.88A4 4 0 0 0 17.32 5z',
  ],
  grid: ['M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z'],
  sliders: ['M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6'],
  activity: ['M22 12h-4l-3 9L9 3l-3 9H2'],
  more: [
    'M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM19 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM5 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
  ],
  star: [STAR],
  'star-solid': [STAR],
  gear: [
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    'M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  ],
  share: ['M4 12v8h16v-8', 'M12 3v13M7 8l5-5 5 5'],
  'plus-square': ['M3 3h18v18H3z', 'M12 8v8M8 12h8'],
  clock: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M12 6v6l4 2'],
  sparkles: [
    'M10 3 8.6 7.6 4 9l4.6 1.4L10 15l1.4-4.6L16 9l-4.6-1.4L10 3z',
    'M18 14l-.8 2.2L15 17l2.2.8L18 20l.8-2.2L21 17l-2.2-.8L18 14z',
  ],
  film: ['M3 4h18v16H3z', 'M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4'],
  briefcase: ['M3 7h18v13H3z', 'M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2', 'M3 13h18'],
  code: ['m8 7-5 5 5 5', 'm16 7 5 5-5 5', 'm14 4-4 16'],
  home: ['M3 11 12 3l9 8', 'M5 10v10h14V10', 'M10 20v-6h4v6'],
  clipboard: [
    'M8 4h8v3H8z',
    'M16 5h2a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h2',
  ],
  stop: ['M6 6h12v12H6z'],
  trash: ['M4 7h16', 'M10 11v6M14 11v6', 'M6 7l1 13h10l1-13', 'M9 7V4h6v3'],
  up: ['m18 15-6-6-6 6'],
  down: ['m6 9 6 6 6-6'],
  edit: ['M12 20h9', 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z'],
  wifi: [
    'M5 12.6a10 10 0 0 1 14 0',
    'M8.5 16.1a5 5 0 0 1 7 0',
    'M2 8.8a15 15 0 0 1 20 0',
    'M12 20h.01',
  ],
  phone: ['M7 2h10v20H7z', 'M11 18h2'],
  download: ['M4 17v3h16v-3', 'M12 3v12M7 10l5 5 5-5'],
  chevron: ['m9 18 6-6-6-6'],
  check: ['M20 6 9 17l-5-5'],
  x: ['M18 6 6 18M6 6l12 12'],
  plus: ['M12 5v14M5 12h14'],
  search: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3'],
  power: ['M18.4 6.6a9 9 0 1 1-12.8 0', 'M12 2v10'],
  hand: [
    'M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8a8 8 0 0 0 16 0v-3a2 2 0 0 0-4 0',
  ],
  pause: ['M6 4h4v16H6zM14 4h4v16h-4z'],
  'pause-solid': ['M6.5 4.5h3.5v15H6.5zM14 4.5h3.5v15H14z'],
  play: ['M7 4.5v15l12.5-7.5z'],
  'play-next': ['M4 6h11', 'M4 12h7', 'M4 18h7', 'M15 13l6 3.5-6 3.5z'],
  'queue-add': ['M4 6h12', 'M4 12h12', 'M4 18h8', 'M18 15v6', 'M15 18h6'],
  shuffle: ['M16 3h5v5', 'M4 20L21 3', 'M21 16v5h-5', 'M15 15l6 6', 'M4 4l5 5'],
  next: ['M4.5 5.5v13L14 12z', 'M18.5 5.5v13'],
  previous: ['M19.5 5.5v13L10 12z', 'M5.5 5.5v13'],
  repeat: [
    'm17 2 4 4-4 4',
    'M3 11V9a3 3 0 0 1 3-3h15',
    'm7 22-4-4 4-4',
    'M21 13v2a3 3 0 0 1-3 3H3',
  ],
  'repeat-one': [
    'm17 2 4 4-4 4',
    'M3 11V9a3 3 0 0 1 3-3h15',
    'm7 22-4-4 4-4',
    'M21 13v2a3 3 0 0 1-3 3H3',
    'M11 10.5l1.5-1v5',
  ],
  music: [
    'M9 18V5l12-2v13',
    'M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  ],
  globe: [
    'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z',
    'M2 12h20',
    'M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z',
  ],
  grip: ['M5 9h14M5 15h14'],
  bell: ['M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9', 'M10.3 21a1.94 1.94 0 0 0 3.4 0'],
  shield: ['M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', 'm9 12 2 2 4-4'],
  'chevron-down': ['m6 9 6 6 6-6'],
  back: ['m15 18-6-6 6-6'],
  queue: ['M4 6h12M4 12h12M4 18h8', 'M21 18V9', 'M19 18a2 2 0 1 0 0 .01'],
  eye: ['M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z', 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'],
  refresh: ['M21 12a9 9 0 1 1-2.6-6.4L21 8', 'M21 3v5h-5'],
  // Half-filled circle: Dark / Light mode.
  appearance: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 3v18', 'M12 7h3.5M12 11h4.8M12 15h4.2'],
  // Bookmark over a level: "remember the volume".
  'speaker-save': ['M4 9v6h4l5 4V5L8 9H4z', 'M17 4h4v7l-2-1.5L17 11z'],
  list: ['M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01'],
  external: [
    'M15 3h6v6',
    'M10 14 21 3',
    'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
  ],
};
const solid = computed(() => SOLID.has(props.name));
const d = computed(() => paths[props.name] ?? []);
</script>

<template>
  <svg
    viewBox="0 0 24 24"
    :class="size ?? 'size-5'"
    :fill="solid ? 'currentColor' : 'none'"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path v-for="p in d" :key="p" :d="p" />
  </svg>
</template>
