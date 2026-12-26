import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.packlab.app',
  appName: 'PackLab',
  webDir: 'dist',
  server: {
    url: 'https://battery-configurator.vercel.app',
    cleartext: false,
  },
  plugins: {
    AdMob: {
      androidApplicationId: 'ca-app-pub-8674456476419103~4222339970',
    },
  },
};

export default config;
