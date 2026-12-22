import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.suketech.pocketrouter',
  appName: 'Pocket Router',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#F2F2F7'
  },
  server: {
    androidScheme: 'https'
  }
};

export default config;
