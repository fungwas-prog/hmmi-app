/**
 * Firebase, split in two so the first screen appears quickly:
 *  - app and Auth load with the page (sign-in state and roles come from the token);
 *  - Firestore and Functions load in a second chunk, fetched in parallel, via getDb() and getFns().
 */
import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, indexedDBLocalPersistence, initializeAuth } from 'firebase/auth';
import { Capacitor } from '@capacitor/core';

const env = import.meta.env;
export const usingEmulators = env.VITE_USE_EMULATORS === 'true';
export const emulatorHost =
  typeof location !== 'undefined' && location.hostname !== 'localhost' ? location.hostname : '127.0.0.1';

export const app = initializeApp({
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
});

// Inside the Android app the web view cannot show Google's sign-in pop-up, so
// sign-in is native (see auth.ts) and Auth must not load pop-up helpers.
export const auth = Capacitor.isNativePlatform()
  ? initializeAuth(app, { persistence: indexedDBLocalPersistence })
  : getAuth(app);

if (usingEmulators) connectAuthEmulator(auth, `http://${emulatorHost}:9099`, { disableWarnings: true });

const data = import('./firebase-data');
// Start downloading at once; nothing waits for it until a screen needs data.
data.catch(() => {});

export const getDb = () => data.then((m) => m.db);
export const getFns = () => data.then((m) => m.functions);
export const getFiles = () => import('./firebase-storage').then((m) => m.storage);
