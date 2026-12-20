import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signOut as firebaseSignOut,
  updateProfile,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../lib/firebase';
import { SUPER_ADMIN_EMAIL, UserProfile, UserRole, UserStatus } from '../types/erp';
import { logAudit } from '../services/inventoryEngine';

export interface RegisterPayload {
  fullName: string;
  employeeId?: string;
  email: string;
  password: string;
  mobile: string;
  designation: string;
  requestedRole: UserRole;
}

interface AuthContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  profile: UserProfile | null;
  profileLoading: boolean;
  emailNotVerified: boolean;
  isSuperAdminBootstrapped: boolean;
  signInWithGoogle: () => Promise<void>;
  signInEmail: (email: string, password: string) => Promise<void>;
  registerEmail: (payload: RegisterPayload) => Promise<void>;
  resendVerification: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  const isSuperAdminBootstrapped =
    !!firebaseUser &&
    firebaseUser.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() &&
    firebaseUser.emailVerified;

  const emailNotVerified = !!firebaseUser && !firebaseUser.emailVerified;

  const loadOrCreateProfile = useCallback(async (u: User) => {
    setProfileLoading(true);
    try {
      // Wait for verified email before reading/writing protected Firestore documents
      if (!u.emailVerified) {
        setProfile({
          uid: u.uid,
          fullName: u.displayName || u.email || 'User',
          email: u.email || '',
          role: UserRole.VIEWER,
          status: UserStatus.PENDING,
        });
        setProfileLoading(false);
        return;
      }

      const ref = doc(db, 'users', u.uid);
      const snap = await getDoc(ref);

      if (snap.exists()) {
        const data = snap.data() as UserProfile;
        setProfile(data);
        setProfileLoading(false);
        return;
      }

      // First-time verified sign-in: never auto-grant admin except verified owner-configured Super Admin email
      const isBootstrapOwner =
        u.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() && u.emailVerified;

      const newProfile = {
        uid: u.uid,
        fullName: (u.displayName || u.email?.split('@')[0] || 'SMSI User').slice(0, 120),
        email: (u.email || '').slice(0, 180),
        employeeId: '',
        mobile: '',
        designation: isBootstrapOwner ? 'Super Administrator' : '',
        requestedRole: isBootstrapOwner ? UserRole.SUPER_ADMIN : UserRole.STAFF,
        role: isBootstrapOwner ? UserRole.SUPER_ADMIN : UserRole.VIEWER,
        status: isBootstrapOwner ? UserStatus.APPROVED : UserStatus.PENDING,
        photoUrl: u.photoURL ? u.photoURL.slice(0, 500) : '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(ref, newProfile);
      const saved = await getDoc(ref);
      const finalProfile = saved.exists()
        ? (saved.data() as UserProfile)
        : (newProfile as unknown as UserProfile);
      setProfile(finalProfile);

      void logAudit({
        user: finalProfile,
        action: isBootstrapOwner ? 'SUPER_ADMIN_INITIALIZED' : 'USER_REGISTERED',
        entityType: 'user',
        entityId: u.uid,
        summary: isBootstrapOwner
          ? `প্রাথমিক Super Admin অ্যাকাউন্ট সক্রিয় হয়েছে (${u.email})`
          : `নতুন ব্যবহারকারী নিবন্ধন (অনুমোদন অপেক্ষমাণ): ${u.email}`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${u.uid}`);
    } finally {
      setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setFirebaseUser(u);
      setAuthReady(true);
      if (u) {
        try {
          await loadOrCreateProfile(u);
        } catch (err) {
          console.error('Profile load error:', err);
          setProfile(null);
        }
      } else {
        setProfile(null);
      }
    });
    return unsub;
  }, [loadOrCreateProfile]);

  const signInWithGoogle = useCallback(async () => {
    const res = await signInWithPopup(auth, googleProvider);
    if (res.user) {
      await loadOrCreateProfile(res.user);
    }
  }, [loadOrCreateProfile]);

  const signInEmail = useCallback(
    async (email: string, password: string) => {
      const res = await signInWithEmailAndPassword(auth, email.trim(), password);
      if (res.user) {
        await loadOrCreateProfile(res.user);
      }
    },
    [loadOrCreateProfile]
  );

  const registerEmail = useCallback(async (payload: RegisterPayload) => {
    const cred = await createUserWithEmailAndPassword(
      auth,
      payload.email.trim(),
      payload.password
    );
    await updateProfile(cred.user, { displayName: payload.fullName.trim() });
    await sendEmailVerification(cred.user);
    setFirebaseUser(cred.user);
    setProfile({
      uid: cred.user.uid,
      fullName: payload.fullName.trim(),
      employeeId: payload.employeeId?.trim() || '',
      email: payload.email.trim(),
      mobile: payload.mobile.trim(),
      designation: payload.designation.trim(),
      requestedRole: payload.requestedRole,
      role: UserRole.VIEWER,
      status: UserStatus.PENDING,
    });
  }, []);

  const resendVerification = useCallback(async () => {
    if (auth.currentUser) {
      await sendEmailVerification(auth.currentUser);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    if (auth.currentUser) {
      await auth.currentUser.reload();
      setFirebaseUser({ ...auth.currentUser } as User);
      await loadOrCreateProfile(auth.currentUser);
    }
  }, [loadOrCreateProfile]);

  const signOut = useCallback(async () => {
    await firebaseSignOut(auth);
    setProfile(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        authReady,
        firebaseUser,
        profile,
        profileLoading,
        emailNotVerified,
        isSuperAdminBootstrapped,
        signInWithGoogle,
        signInEmail,
        registerEmail,
        resendVerification,
        refreshProfile,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
