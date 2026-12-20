import Constants from 'expo-constants';

/**
 * Firebase phone sign-in for numbers that are not test numbers: Firebase sends the SMS and checks the code on the
 * phone, then Rugo's server checks Firebase's signed proof of the number and starts the usual Rugo session.
 * Only in builds made with the Firebase project's google-services.json (app.config.ts); loaded on first use.
 */
export const firebaseReady = Constants.expoConfig?.extra?.firebase === true;

export interface Confirmation {
  confirm(code: string): Promise<unknown>;
}

/** Firebase's error codes, as words the caller can act on. English: the screen translates them. */
export function firebaseProblem(error: unknown): string {
  const code = (error as { code?: string } | null)?.code ?? '';
  if (code.endsWith('invalid-verification-code')) return 'The code is wrong. Check it and try again.';
  if (code.endsWith('code-expired') || code.endsWith('session-expired'))
    return 'The code has expired. Ask for a new one.';
  if (code.endsWith('too-many-requests') || code.endsWith('quota-exceeded'))
    return 'Too many tries. Wait a while and try again.';
  if (code.endsWith('network-request-failed')) return 'No internet connection. Try again.';
  return 'Could not send the code. Try again.';
}

/** Asks Firebase to text a code to this number (E.164, e.g. +919812345678). */
export async function sendFirebaseCode(phone: string): Promise<Confirmation> {
  if (!firebaseReady) throw new Error('not-configured');
  const { getAuth, signInWithPhoneNumber } = await import('@react-native-firebase/auth');
  return signInWithPhoneNumber(getAuth(), phone);
}

/**
 * Checks the code with Firebase and returns its proof for Rugo's server. Rugo keeps its own session, so the Firebase
 * sign-in is ended straight away.
 */
export async function firebaseProof(confirmation: Confirmation, code: string, phone: string): Promise<string> {
  const { getAuth, getIdToken, signOut } = await import('@react-native-firebase/auth');
  const auth = getAuth();
  try {
    await confirmation.confirm(code);
  } catch (error) {
    // Android can read the SMS and finish the sign-in by itself; the typed code is then already used.
    if (auth.currentUser?.phoneNumber !== phone) throw error;
  }
  const user = auth.currentUser;
  if (!user) throw new Error('not-signed-in');
  const proof = await getIdToken(user);
  await signOut(auth).catch(() => undefined);
  return proof;
}
