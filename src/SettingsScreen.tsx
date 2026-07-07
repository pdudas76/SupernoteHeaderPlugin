/**
 * SettingsScreen.tsx — floating card UI for the header plugin, opened
 * either from the dedicated "Header Settings" sidebar button / config
 * button (mode="settings"), or automatically before "New Header Page"
 * inserts (mode="confirmInsert", with an Insert button + "don't show
 * again" checkbox) when HeaderConfig.confirmBeforeInsert is true — see
 * index.js. Edits apply immediately to the in-memory config (config.ts's
 * updateConfig) — there's no persistence API in this plugin sandbox, so
 * changes only last for the current app process (see config.ts's header
 * comment).
 */
import React, {useState, useEffect} from 'react';
import {View, Text, TextInput, TouchableOpacity, StyleSheet} from 'react-native';
import {getConfig, updateConfig} from './config';
import type {HeaderConfig, Device, ReservedSide, TimeFormat, DateFormat} from './types';

const DEVICES: Device[] = ['Manta', 'Nomad'];
const RESERVED_SIDES: ReservedSide[] = ['Left', 'Right', 'Top', 'Bottom', 'Float'];
const TIME_FORMATS: TimeFormat[] = ['24h', '12h'];
// Labels double as examples for Wednesday, July 1, 2026 — DateFormat's own
// values are used as native textEl formats, not display labels.
const DATE_FORMATS: {value: DateFormat; label: string}[] = [
  {value: 'MonthYear', label: 'JULY 2026'},
  {value: 'MonthDayYear', label: 'JULY 1, 2026'},
  {value: 'WeekdayMonthDayYearCaps', label: 'WEDNESDAY, JULY 1, 2026'},
  {value: 'WeekdayMonthDayYear', label: 'Wednesday, July 1, 2026'},
  {value: 'MM-DD-YYYY', label: '07-01-2026'},
  {value: 'MM-DD-YY', label: '07-01-26'},
  {value: 'YYYY-MM-DD', label: '2026-07-01'},
  {value: 'DD/MM/YYYY', label: '01/07/2026'},
];

function next<T>(list: T[], current: T): T {
  const i = list.indexOf(current);
  return list[(i + 1) % list.length];
}

export function SettingsScreen({mode, onInsert, onClose}: {
  mode: 'settings' | 'confirmInsert';
  onInsert?: () => Promise<void>;
  onClose: () => void;
}) {
  const [config, setConfig] = useState<HeaderConfig>(getConfig());
  const [inserting, setInserting] = useState(false);

  const set = (patch: Partial<HeaderConfig>) => {
    setConfig(updateConfig(patch));
  };

  const setChip = (i: number, patch: Partial<HeaderConfig['chips'][number]>) => {
    set({chips: config.chips.map((ch, idx) => (idx === i ? {...ch, ...patch} : ch))});
  };

  const handleInsert = async () => {
    if (!onInsert || inserting) return;
    setInserting(true);
    try {
      await onInsert();
    } finally {
      onClose();
    }
  };

  return (
    <View style={s.backdrop}>
      <View style={s.card}>
        <View style={s.titleBar}>
          <Text style={s.title}>{mode === 'confirmInsert' ? 'New Header' : 'Header Settings'}</Text>
          <TouchableOpacity onPress={onClose} style={s.closeBtn}>
            <Text style={s.closeBtnText}>✕</Text>
          </TouchableOpacity>
        </View>
        {/* Two side-by-side columns so everything fits without scrolling. */}
        <View style={s.body}>
          <View style={s.column}>
            <Section title="Header elements">
              <CycleRow
                label="Date format"
                value={DATE_FORMATS.find(f => f.value === config.dateFormat)?.label ?? config.dateFormat}
                onPress={() => {
                  const i = DATE_FORMATS.findIndex(f => f.value === config.dateFormat);
                  set({dateFormat: DATE_FORMATS[(i + 1) % DATE_FORMATS.length].value});
                }}
              />
              <CycleRow label="Time format" value={config.timeFormat} onPress={() => set({timeFormat: next(TIME_FORMATS, config.timeFormat)})} />
              <ToggleRow label="Show time" value={config.showTime} onChange={v => set({showTime: v})} />
              <NumberRow
                label="Top bar font size"
                value={config.topBarFontSize}
                min={12} max={48}
                onChange={v => set({topBarFontSize: v})}
              />
              <ToggleRow label="Clock" value={config.showClock} onChange={v => set({showClock: v})} />
              <ToggleRow label="Weather" value={config.showWeather} onChange={v => set({showWeather: v})} />
              <ToggleRow label="Location" value={config.showLocation} onChange={v => set({showLocation: v})} />
              <TextRow
                label="Manual location"
                value={config.manualLocation}
                placeholder="City or ZIP (blank = auto)"
                onChange={v => set({manualLocation: v})}
              />
            </Section>

            <Section title="Clock">
              <NumberRow
                label="Clock frame thickness"
                value={config.clockFrameWidth}
                min={1} max={10}
                onChange={v => set({clockFrameWidth: v})}
              />
              <NumberRow
                label="Clock hands thickness"
                value={config.clockHandWidth}
                min={1} max={12}
                onChange={v => set({clockHandWidth: v})}
              />
            </Section>
          </View>

          <View style={s.column}>
            <Section title="Chips">
              {config.chips.map((chip, i) => (
                <ChipRow
                  key={i}
                  chip={chip}
                  onLabelChange={label => setChip(i, {label})}
                  onShowChange={show => setChip(i, {show})}
                  onCheckedChange={checked => setChip(i, {checked})}
                />
              ))}
            </Section>

            <Section title="Device & layout">
              <CycleRow label="Device" value={config.device} onPress={() => set({device: next(DEVICES, config.device)})} />
              <CycleRow label="Toolbar side" value={config.reservedSide} onPress={() => set({reservedSide: next(RESERVED_SIDES, config.reservedSide)})} />
              <NumberRow
                label="Header border thickness"
                value={config.headerBorderWidth}
                min={1} max={10}
                onChange={v => set({headerBorderWidth: v})}
              />
              <NumberRow
                label="Top bar height"
                value={config.topBarHeight}
                min={30} max={160}
                onChange={v => set({topBarHeight: v})}
              />
              <ToggleRow label="Main area (bottom portion)" value={config.showMainArea} onChange={v => set({showMainArea: v})} />
              <NumberRow
                label="Main area height"
                value={config.mainAreaHeight}
                min={120} max={500}
                onChange={v => set({mainAreaHeight: v})}
              />
            </Section>

            {mode === 'settings' && (
              <Section title="Insert behavior">
                <ToggleRow
                  label="Confirm before inserting"
                  value={config.confirmBeforeInsert}
                  onChange={v => set({confirmBeforeInsert: v})}
                />
              </Section>
            )}

            <Text style={s.footnote}>
              Settings apply immediately to new headers, but reset to defaults if the Note app restarts —
              this plugin sandbox has no persistent storage API.
            </Text>
          </View>
        </View>

        {mode === 'confirmInsert' && (
          <View style={s.insertBar}>
            <TouchableOpacity
              style={s.dontShowRow}
              onPress={() => set({confirmBeforeInsert: !config.confirmBeforeInsert})}>
              <View style={[s.checkbox, !config.confirmBeforeInsert && s.checkboxOn]}>
                {!config.confirmBeforeInsert && <Text style={s.checkboxMark}>✓</Text>}
              </View>
              <Text style={s.dontShowLabel}>Don't show this again</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.insertBtn} onPress={handleInsert} disabled={inserting}>
              <Text style={s.insertBtnText}>{inserting ? 'Inserting…' : 'Insert'}</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </View>
  );
}

function Section({title, children}: {title: string; children: React.ReactNode}) {
  return (
    <View style={s.section}>
      <Text style={s.sectionTitle}>{title.toUpperCase()}</Text>
      {children}
    </View>
  );
}

function ToggleSwitch({value, onChange}: {value: boolean; onChange: (v: boolean) => void}) {
  return (
    <TouchableOpacity
      style={[s.toggleTrack, value && s.toggleTrackOn]}
      onPress={() => onChange(!value)}
      activeOpacity={0.75}>
      <View style={[s.toggleKnob, value && s.toggleKnobOn]} />
    </TouchableOpacity>
  );
}

function ToggleRow({label, value, onChange}: {label: string; value: boolean; onChange: (v: boolean) => void}) {
  return (
    <View style={s.row}>
      <Text style={s.rowLabel}>{label}</Text>
      <ToggleSwitch value={value} onChange={onChange} />
    </View>
  );
}

function CycleRow({label, value, onPress}: {label: string; value: string; onPress: () => void}) {
  return (
    <TouchableOpacity style={s.row} onPress={onPress}>
      <Text style={s.rowLabel}>{label}</Text>
      <Text style={s.rowValue}>{value}</Text>
    </TouchableOpacity>
  );
}

/** Type-in numeric field (replaces the old fixed-option cycle rows).
 * Local text state so partial input ("", "1" while typing "16") doesn't
 * clamp mid-keystroke; the committed config value is clamped to [min,max]
 * and the display resnaps to it on blur. */
function NumberRow({label, value, min, max, onChange}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <View style={s.row}>
      <Text style={s.rowLabel}>{label}</Text>
      <TextInput
        style={s.numInput}
        value={text}
        keyboardType="number-pad"
        maxLength={3}
        onChangeText={t => {
          setText(t);
          const n = parseInt(t, 10);
          if (!isNaN(n)) onChange(Math.max(min, Math.min(max, n)));
        }}
        onBlur={() => setText(String(value))}
      />
    </View>
  );
}

/** Free-text field — e.g. a manual location name (geocoded in weather.ts
 * instead of using IP geolocation) that overrides the auto-detected one
 * when non-empty. */
function TextRow({label, value, placeholder, onChange}: {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (v: string) => void;
}) {
  return (
    <View style={s.row}>
      <Text style={s.rowLabel}>{label}</Text>
      <TextInput
        style={s.textRowInput}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        maxLength={64}
      />
    </View>
  );
}

function ChipRow({chip, onLabelChange, onShowChange, onCheckedChange}: {
  chip: {label: string; show: boolean; checked: boolean};
  onLabelChange: (label: string) => void;
  onShowChange: (show: boolean) => void;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <View style={s.chipRow}>
      <TextInput
        style={s.chipInput}
        value={chip.label}
        onChangeText={onLabelChange}
        placeholder="Chip name"
        maxLength={16}
      />
      {/* Settings preview uses a plain solid fill (simplest/clearest in a
          UI list) — the actual header renders its own outline+mark version
          via buildElements.ts, independent of this preview style. */}
      <TouchableOpacity
        style={[s.fillBox, chip.checked && s.fillBoxOn]}
        onPress={() => onCheckedChange(!chip.checked)}
        disabled={!chip.show}
      />
      <ToggleSwitch value={chip.show} onChange={onShowChange} />
    </View>
  );
}

const s = StyleSheet.create({
  // Full-bleed area behind the floating card — left transparent (no dim
  // overlay) per request, so it doesn't read as a heavy black scrim
  // regardless of whether the note page shows through underneath.
  backdrop: {
    flex: 1, backgroundColor: 'transparent',
    alignItems: 'center', justifyContent: 'center',
  },
  card: {
    // Wide two-column layout so all settings fit without scrolling.
    width: 880, maxWidth: '96%',
    backgroundColor: '#fff', borderRadius: 22,
    // #e2e2e2 was too close to white/transparent backdrop to read on
    // device (same contrast issue as the toggles) — darkened and
    // thickened so the card edge is actually visible.
    borderWidth: 1.5, borderColor: '#999',
    overflow: 'hidden',
  },
  titleBar: {
    height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, borderBottomWidth: 1, borderBottomColor: '#f0f0f0',
  },
  title: {fontSize: 17, fontWeight: '600', color: '#1a1a1a', letterSpacing: 0.2},
  closeBtn: {
    width: 28, height: 28, borderRadius: 14, backgroundColor: '#f2f2f2',
    alignItems: 'center', justifyContent: 'center',
  },
  closeBtnText: {fontSize: 13, color: '#666', fontWeight: '600'},
  body: {flexDirection: 'row', gap: 28, padding: 20, paddingBottom: 16},
  column: {flex: 1},
  section: {marginBottom: 16},
  sectionTitle: {fontSize: 11, color: '#a3a3a3', letterSpacing: 1.2, marginBottom: 4, fontWeight: '600'},
  row: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#f4f4f4',
  },
  rowLabel: {fontSize: 14, color: '#1a1a1a'},
  rowValue: {fontSize: 14, color: '#8a8a8a'},
  chipRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: '#f4f4f4',
  },
  // Editable fields get a clear border + white fill so they read as
  // inputs, not labels (the earlier flat #f7f7f7 style was too subtle).
  chipInput: {
    flex: 1, fontSize: 15, color: '#1a1a1a',
    backgroundColor: '#fff', borderWidth: 1.5, borderColor: '#999', borderRadius: 8,
    paddingHorizontal: 10, paddingVertical: 6,
  },
  numInput: {
    width: 72, fontSize: 14, color: '#1a1a1a', textAlign: 'center',
    backgroundColor: '#fff', borderWidth: 1.5, borderColor: '#999', borderRadius: 8,
    paddingHorizontal: 8, paddingVertical: 4,
  },
  textRowInput: {
    width: 160, fontSize: 14, color: '#1a1a1a',
    backgroundColor: '#fff', borderWidth: 1.5, borderColor: '#999', borderRadius: 8,
    paddingHorizontal: 10, paddingVertical: 6,
  },
  fillBox: {
    width: 30, height: 30, borderWidth: 2, borderColor: '#1a1a1a', borderRadius: 4,
  },
  fillBoxOn: {backgroundColor: '#1a1a1a'},
  footnote: {fontSize: 12, color: '#b0b0b0', marginTop: 4, lineHeight: 17},
  // Horizontal: checkbox on the left, Insert button on the right — a
  // stacked layout wasted vertical space the no-scroll card can't spare.
  insertBar: {
    borderTopWidth: 1, borderTopColor: '#f0f0f0',
    paddingHorizontal: 20, paddingVertical: 12,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 14,
  },
  dontShowRow: {flexDirection: 'row', alignItems: 'center', gap: 9},
  checkbox: {
    width: 19, height: 19, borderWidth: 1.5, borderColor: '#c9c9c9', borderRadius: 5,
    alignItems: 'center', justifyContent: 'center',
  },
  checkboxOn: {backgroundColor: '#1a1a1a', borderColor: '#1a1a1a'},
  checkboxMark: {color: '#fff', fontSize: 12, fontWeight: '700'},
  dontShowLabel: {fontSize: 14, color: '#555'},
  insertBtn: {
    backgroundColor: '#1a1a1a', borderRadius: 12,
    paddingVertical: 12, paddingHorizontal: 60, alignItems: 'center',
  },
  insertBtnText: {color: '#fff', fontSize: 16, fontWeight: '600'},
  // Custom toggle (replaces the stock Android-styled Switch component).
  // The off-state fill was too close to the card's white background to
  // read on-device (several rows looked toggle-less) — a visible border
  // plus a darker off-fill fixes that regardless of state.
  toggleTrack: {
    width: 44, height: 26, borderRadius: 13, backgroundColor: '#d6d6d6',
    borderWidth: 1, borderColor: '#b5b5b5',
    justifyContent: 'center', paddingHorizontal: 3,
  },
  toggleTrackOn: {backgroundColor: '#1a1a1a', borderColor: '#1a1a1a'},
  toggleKnob: {
    width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff',
    alignSelf: 'flex-start',
  },
  toggleKnobOn: {alignSelf: 'flex-end'},
});
