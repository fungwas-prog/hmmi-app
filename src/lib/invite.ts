import { APP_URL, inviteLink } from '../../shared/messages';

/** The test copy (and the emulators), where people are invited to the test copy itself. */
export const testCopy =
  import.meta.env.VITE_FIREBASE_PROJECT_ID === 'hmmi-activity-book-test' ||
  import.meta.env.VITE_USE_EMULATORS === 'true';

export const invite = (name: string, phone: string | null, email: string) =>
  inviteLink(name, phone, email, testCopy ? location.origin : APP_URL);
