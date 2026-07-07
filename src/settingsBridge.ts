// settingsBridge.ts — lets index.js's module-level button listeners
// (outside the React tree) tell the mounted App component to show the
// settings screen, without needing ref plumbing. Also carries which mode
// to open in: plain settings editing, or the pre-insert confirmation
// popup (with an Insert button) shown before "New Header Page" runs.

export type OpenSettingsOptions = {
  mode: 'settings' | 'confirmInsert';
  /** Only used in confirmInsert mode — runs the actual header insertion. */
  onInsert?: () => Promise<void>;
};

type Listener = (opts: OpenSettingsOptions) => void;

let openListeners: Listener[] = [];

export function onOpenSettings(fn: Listener): () => void {
  openListeners.push(fn);
  return () => {
    openListeners = openListeners.filter(l => l !== fn);
  };
}

export function openSettings(opts: OpenSettingsOptions): void {
  openListeners.forEach(fn => fn(opts));
}
