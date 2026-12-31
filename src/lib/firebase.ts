import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
// Pass explicit firestoreDatabaseId provisioned by AI Studio
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export { firebaseConfig };

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function getFriendlyBnError(error: unknown, lang: 'bn' | 'en' = 'bn'): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (raw.includes('INSUFFICIENT_STOCK:')) {
    const detail = raw.split('INSUFFICIENT_STOCK:')[1]?.trim() || '';
    return lang === 'bn'
      ? `পর্যাপ্ত স্টক নেই! ${detail}`
      : `Insufficient stock! ${detail}`;
  }
  if (raw.includes('EXCEEDS_OUTSTANDING:')) {
    const detail = raw.split('EXCEEDS_OUTSTANDING:')[1]?.trim() || '';
    return lang === 'bn'
      ? `ইস্যুকৃত পরিমাণের বেশি রিটার্ন করা যাবে না! ${detail}`
      : `Cannot return more than issued quantity! ${detail}`;
  }
  if (raw.includes('DUPLICATE_TX:')) {
    return lang === 'bn'
      ? 'এই লেনদেনটি আগেই সংরক্ষিত হয়েছে (ডুপ্লিকেট প্রতিরোধ করা হয়েছে)।'
      : 'This transaction was already saved (duplicate prevented).';
  }
  if (raw.includes('SAME_LOCATION')) {
    return lang === 'bn'
      ? 'উৎস ও গন্তব্য গুদাম একই হতে পারবে না।'
      : 'Source and destination locations cannot be the same.';
  }
  if (raw.includes('permission-denied') || raw.includes('Missing or insufficient permissions')) {
    let pathHint = '';
    let authHint = '';
    try {
      const parsed = JSON.parse(raw) as {
        path?: string;
        authInfo?: { email?: string | null; emailVerified?: boolean | null };
      };
      if (parsed?.path) pathHint = ` [${parsed.path}]`;
      if (parsed?.authInfo) {
        const em = parsed.authInfo.email || 'unknown';
        const ver = parsed.authInfo.emailVerified === false ? ' (email unverified)' : '';
        authHint = ` | ${em}${ver}`;
      }
    } catch {
      // ignore non-JSON errors
    }
    return lang === 'bn'
      ? `সার্ভার অনুমতি দেয়নি${pathHint}${authHint}। অনুগ্রহ করে এই মেসেজের স্ক্রিনশট দিন।`
      : `Permission denied${pathHint}${authHint}. Please share a screenshot of this message.`;
  }
  if (raw.includes('the client is offline') || raw.includes('network')) {
    return lang === 'bn'
      ? 'ইন্টারনেট সংযোগ নেই। এন্ট্রিটি অফলাইন ড্রাফটে সংরক্ষণ করা যাবে।'
      : 'No internet connection. You can save this entry as an offline draft.';
  }
  if (raw.includes('auth/operation-not-allowed')) {
    return lang === 'bn'
      ? 'Firebase Console-এ Email/Password লগইন চালু করা নেই। এখন Google দিয়ে লগইন করুন অথবা সেটিংস গাইড দেখুন।'
      : 'Email/Password sign-in is not yet enabled in Firebase Console. Please use Google Sign-In or check the setup guide.';
  }
  if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password')) {
    return lang === 'bn' ? 'ইমেইল বা পাসওয়ার্ড সঠিক নয়।' : 'Invalid email or password.';
  }
  if (raw.includes('auth/email-already-in-use')) {
    return lang === 'bn' ? 'এই ইমেইল দিয়ে আগেই অ্যাকাউন্ট খোলা হয়েছে।' : 'This email is already registered.';
  }
  if (raw.includes('auth/popup-closed-by-user')) {
    return lang === 'bn' ? 'লগইন উইন্ডোটি বন্ধ করা হয়েছে।' : 'Sign-in popup was closed.';
  }
  if (raw.includes('Quota exceeded')) {
    return lang === 'bn'
      ? 'আজকের বিনামূল্যে ডাটাবেস কোটা শেষ হয়েছে। আগামীকাল পুনরায় রিসেট হবে।'
      : 'Free daily Firestore quota exceeded. Quota resets tomorrow (midnight Pacific).';
  }
  return lang === 'bn' ? raw : raw;
}

export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration (client offline).');
      return false;
    }
    // Permission denied on default-deny test doc confirms server is reachable
    return true;
  }
}

void testFirestoreConnection();
