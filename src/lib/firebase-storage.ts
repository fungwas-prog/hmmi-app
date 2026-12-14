// Cloud Storage (Library recordings and documents), loaded only when the Library needs it.
import { connectStorageEmulator, getStorage } from 'firebase/storage';
import { app, emulatorHost, usingEmulators } from './firebase';

export const storage = getStorage(app);
if (usingEmulators) connectStorageEmulator(storage, emulatorHost, 9199);
