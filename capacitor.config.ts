import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // Same package id as the current app, so 2.0 installs over it when signed with hmmi-release.jks.
  appId: 'io.github.fungwasprog.hmmi',
  appName: 'HMMI Activity Book',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
  },
  plugins: {
    FirebaseAuthentication: {
      // Native Google account picker only; the web SDK holds the session (see src/lib/auth.ts).
      skipNativeAuth: true,
      providers: ['google.com'],
    },
  },
};

export default config;
