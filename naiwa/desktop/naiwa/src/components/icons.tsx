export type IconName =
  | 'plus' | 'chat' | 'settings' | 'arrow' | 'stop' | 'minus' | 'close' | 'panel' | 'maximize' | 'gallery'
  | 'search' | 'more' | 'chevron' | 'down' | 'copy' | 'check' | 'paperclip' | 'mic' | 'capture' | 'compact'
  | 'restore' | 'sun' | 'model' | 'keyboard' | 'shield' | 'info' | 'user' | 'folder' | 'warning' | 'edit' | 'retry'
  | 'projects' | 'plugins' | 'schedules' | 'extensions' | 'brain' | 'memory' | 'globe' | 'pin' | 'trash' | 'laptop' | 'cloud'
const paths: Record<IconName, string> = {
  plus: 'M12 5v14M5 12h14', chat: 'M20 11a7 7 0 0 1-7 7H6l2-3a7 7 0 1 1 12-4Z',
  settings: 'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7ZM12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6l1.5 1.5m9.8 9.8 1.5 1.5m0-12.8-1.5 1.5m-9.8 9.8-1.5 1.5',
  arrow: 'M12 19V5M6 11l6-6 6 6', stop: 'M8 8h8v8H8z', minus: 'M5 12h14', close: 'm6 6 12 12M6 18 18 6',
  panel: 'M4 5h16v14H4zM9 5v14', maximize: 'M6 6h12v12H6z', gallery: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  search: 'M20 20l-4-4m2-5a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  chevron: 'm9 6 6 6-6 6', down: 'm6 9 6 6 6-6',
  copy: 'M9 9h11v11H9zM15 6V4H4v11h2', check: 'm5 12 5 5 9-10',
  paperclip: 'm9 12 5-5a2 2 0 0 1 3 3l-7 7a3.5 3.5 0 0 1-5-5l8-8',
  mic: 'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0Zm-3 6a6 6 0 0 0 12 0m-6 6v4m-3 0h6',
  capture: 'M8 5H5v3m11-3h3v3M5 16v3h3m11-3v3h-3M8 8h8v8H8z',
  compact: 'M4 5h16v14H4zM11 10h6v6h-6',
  restore: 'M8 5h11v11M5 8h11v11H5z',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6l1.5 1.5m9.8 9.8 1.5 1.5m0-12.8-1.5 1.5m-9.8 9.8-1.5 1.5',
  model: 'M12 3v18M3 12h18m-6-6-6 12M6 6l12 12',
  keyboard: 'M3 6h18v12H3zM6 10h.01m4 0h.01m4 0h.01m4 0h.01M7 14h10',
  shield: 'M12 3 4 6v5c0 5 3 8 8 10 5-2 8-5 8-10V6zM8 12l3 3 5-6',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 8v5m0-8h.01',
  user: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 9v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2',
  folder: 'M3 6h7l2 2h9v11H3z',
  edit: 'M4 20h4L20 8l-4-4L4 16v4ZM13 7l4 4', retry: 'M5 11a7 7 0 1 1 2 6m-2-6V5m0 6h6',
  warning: 'm12 3 10 17H2zm0 7v4m0 3h.01',
  projects: 'M3 7a2 2 0 0 1 2-2h4.6l2 2H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z',
  plugins: 'M14 5a2 2 0 1 1 4 0v2h1a1 1 0 0 1 1 1v4h-2a2 2 0 1 0 0 4h2v3a1 1 0 0 1-1 1h-4v-2a2 2 0 1 0-4 0v2H5a1 1 0 0 1-1-1v-4h2a2 2 0 1 0 0-4H4V8a1 1 0 0 1 1-1h3V5a2 2 0 1 1 4 0v2h2V5Z',
  schedules: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm0 4v4l3 2',
  extensions: 'M12 3 4 7.5 12 12l8-4.5L12 3ZM4 12l8 4.5L20 12M4 16.5 12 21l8-4.5',
  brain: 'M9.5 4.5a3 3 0 0 0-3 3v.5a2.5 2.5 0 0 0-1 4.7 2.8 2.8 0 0 0 .5 4.8 3 3 0 0 0 5.5-1V5a2 2 0 0 0-2-.5Zm5 0a3 3 0 0 1 3 3v.5a2.5 2.5 0 0 1 1 4.7 2.8 2.8 0 0 1-.5 4.8 3 3 0 0 1-5.5-1V5a2 2 0 0 1 2-.5Z',
  memory: 'M6 4h12a1 1 0 0 1 1 1v15l-7-4-7 4V5a1 1 0 0 1 1-1Z',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3.6 9h16.8M3.6 15h16.8M12 3a13 13 0 0 1 0 18M12 3a13 13 0 0 0 0 18',
  pin: 'M9 4h6l-1 5 3 3v1H7v-1l3-3-1-5Zm3 9v7',
  trash: 'M4 7h16M9 7V5h6v2m-8 0 1 12h8l1-12',
  laptop: 'M5 6h14v9H5zM3 18h18',
  cloud: 'M7 18h10a4 4 0 0 0 .8-7.9A5.5 5.5 0 0 0 7.2 8.7 3.8 3.8 0 0 0 7 18Z',
}
export function Icon({ name }: { name: IconName }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>
}
