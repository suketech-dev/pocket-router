import type { CapacitorConfig } from '@capacitor/cli';

const otaUrl = process.env.CAP_SERVER_URL?.trim();

const config: CapacitorConfig = {
  appId: 'com.suketech.pocketrouter',
  appName: 'Pocket Router',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#F2F2F7'
  },
  server: otaUrl
    ? {
        url: otaUrl,
        cleartext: false,
        androidScheme: 'https',
        errorPath: 'index.html'
      }
    : {
        androidScheme: 'https'
      }
};

export default config;
