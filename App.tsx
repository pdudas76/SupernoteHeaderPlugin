/**
 * App.tsx — plugin host UI. Renders nothing while idle. When either
 * sidebar button (or, for the config/gear button, index.js) calls
 * settingsBridge.openSettings(), this component swaps in the visible
 * SettingsScreen — in plain "settings" mode, or "confirmInsert" mode (the
 * pre-insert popup with an Insert button) for the "New Header Page" button
 * when HeaderConfig.confirmBeforeInsert is true.
 */
import React, {useState, useEffect} from 'react';
import {View, StyleSheet} from 'react-native';
import {SettingsScreen} from './src/SettingsScreen';
import {onOpenSettings, OpenSettingsOptions} from './src/settingsBridge';
import {PluginManager} from 'sn-plugin-lib';

export default function App() {
  const [openOptions, setOpenOptions] = useState<OpenSettingsOptions | null>(null);

  useEffect(() => onOpenSettings(opts => setOpenOptions(opts)), []);

  if (!openOptions) {
    return <View style={styles.idle} pointerEvents="none" />;
  }

  return (
    <SettingsScreen
      mode={openOptions.mode}
      onInsert={openOptions.onInsert}
      onClose={() => {
        setOpenOptions(null);
        PluginManager.closePluginView();
      }}
    />
  );
}

const styles = StyleSheet.create({
  idle: {flex: 1, backgroundColor: 'transparent'},
});
