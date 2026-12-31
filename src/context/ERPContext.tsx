import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  getDocs,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  AppLanguage,
  AppNotification,
  AppSettings,
  AuditLogEntry,
  BackupLogEntry,
  CompanyFilter,
  CompanyId,
  CorrectionRequest,
  InventoryItem,
  InventoryTransaction,
  MasterRecord,
  MeasurementUnit,
  NavRoute,
  OfflineDraft,
  StockBalance,
  StockVerification,
  ThemeMode,
  UserProfile,
  UserRole,
  UserStatus,
} from '../types/erp';
import { useAuth } from './AuthContext';
import { canPerform } from '../i18n/translations';
import { listOfflineDrafts } from '../services/offlineStore';

export interface ToastMsg {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  message: string;
}

interface StickyPreferences {
  lastLocationId: string;
  lastUnitCode: string;
  lastSupplierName: string;
  lastCompanyId?: CompanyId;
}

interface ERPContextValue {
  activeRoute: NavRoute;
  setActiveRoute: (r: NavRoute) => void;
  routeParam: string | null;
  navigateWithParam: (r: NavRoute, param?: string | null) => void;

  lang: AppLanguage;
  setLang: (l: AppLanguage) => void;
  theme: ThemeMode;
  setTheme: (t: ThemeMode) => void;

  activeCompany: CompanyFilter;
  setActiveCompany: (c: CompanyFilter) => void;
  entryDefaultCompany: CompanyId;

  dataLoading: boolean;
  settings: AppSettings | null;
  units: MeasurementUnit[];
  masterData: MasterRecord[];
  items: InventoryItem[];
  stockBalances: StockBalance[];
  transactions: InventoryTransaction[];
  verifications: StockVerification[];
  correctionRequests: CorrectionRequest[];
  notifications: AppNotification[];
  auditLogs: AuditLogEntry[];
  backupLogs: BackupLogEntry[];
  allUsers: UserProfile[];
  offlineDrafts: OfflineDraft[];
  refreshOfflineDrafts: () => Promise<void>;
  refreshAdminLists: () => Promise<void>;

  stickyPrefs: StickyPreferences;
  updateStickyPrefs: (patch: Partial<StickyPreferences>) => void;

  hasUnsavedForm: boolean;
  setHasUnsavedForm: (v: boolean) => void;

  toasts: ToastMsg[];
  showToast: (type: ToastMsg['type'], message: string) => void;
  dismissToast: (id: string) => void;
}

const ERPContext = createContext<ERPContextValue | null>(null);

const PREF_LANG_KEY = 'smsi_erp_lang';
const PREF_THEME_KEY = 'smsi_erp_theme';
const PREF_STICKY_KEY = 'smsi_erp_sticky';
const PREF_COMPANY_KEY = 'smsi_erp_company';

export const ERPProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { authReady, firebaseUser, profile } = useAuth();
  const [activeRoute, setActiveRouteState] = useState<NavRoute>('dashboard');
  const [routeParam, setRouteParam] = useState<string | null>(null);

  const [lang, setLangState] = useState<AppLanguage>(() => {
    const saved = localStorage.getItem(PREF_LANG_KEY);
    return saved === 'en' ? 'en' : 'bn';
  });

  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem(PREF_THEME_KEY);
    if (saved === 'dark' || saved === 'maritime' || saved === 'light') return saved;
    return 'light';
  });

  const [activeCompany, setActiveCompanyState] = useState<CompanyFilter>(() => {
    const saved = localStorage.getItem(PREF_COMPANY_KEY);
    if (saved === 'smsi' || saved === 'seaquant' || saved === 'all') return saved;
    return 'all';
  });

  const [stickyPrefs, setStickyPrefs] = useState<StickyPreferences>(() => {
    try {
      const raw = localStorage.getItem(PREF_STICKY_KEY);
      if (raw) return JSON.parse(raw) as StickyPreferences;
    } catch {
      // ignore
    }
    return {
      lastLocationId: 'wh_main',
      lastUnitCode: 'PCS',
      lastSupplierName: '',
      lastCompanyId: 'smsi',
    };
  });

  const [dataLoading, setDataLoading] = useState(false);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [units, setUnits] = useState<MeasurementUnit[]>([]);
  const [masterData, setMasterData] = useState<MasterRecord[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [stockBalances, setStockBalances] = useState<StockBalance[]>([]);
  const [transactions, setTransactions] = useState<InventoryTransaction[]>([]);
  const [verifications, setVerifications] = useState<StockVerification[]>([]);
  const [correctionRequests, setCorrectionRequests] = useState<CorrectionRequest[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [backupLogs, setBackupLogs] = useState<BackupLogEntry[]>([]);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [offlineDrafts, setOfflineDrafts] = useState<OfflineDraft[]>([]);
  const [hasUnsavedForm, setHasUnsavedForm] = useState(false);
  const [toasts, setToasts] = useState<ToastMsg[]>([]);

  const isApproved =
    authReady &&
    !!firebaseUser &&
    firebaseUser.emailVerified &&
    profile?.status === UserStatus.APPROVED;

  const isAdmin = isApproved && canPerform(profile?.role, 'admin');
  const isSupervisor = isApproved && canPerform(profile?.role, 'supervisor');

  useEffect(() => {
    const html = document.documentElement;
    html.classList.remove('dark', 'theme-maritime');
    if (theme === 'dark') {
      html.classList.add('dark');
    } else if (theme === 'maritime') {
      html.classList.add('theme-maritime');
    }
    localStorage.setItem(PREF_THEME_KEY, theme);
  }, [theme]);

  const setLang = useCallback((l: AppLanguage) => {
    setLangState(l);
    localStorage.setItem(PREF_LANG_KEY, l);
    document.documentElement.lang = l;
  }, []);

  const setTheme = useCallback((t: ThemeMode) => {
    setThemeState(t);
  }, []);

  const setActiveCompany = useCallback((c: CompanyFilter) => {
    setActiveCompanyState(c);
    localStorage.setItem(PREF_COMPANY_KEY, c);
  }, []);

  const entryDefaultCompany: CompanyId =
    activeCompany === 'all' ? (stickyPrefs.lastCompanyId === 'seaquant' ? 'seaquant' : 'smsi') : activeCompany;

  const setActiveRoute = useCallback((r: NavRoute) => {
    setActiveRouteState(r);
    setRouteParam(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateWithParam = useCallback((r: NavRoute, param?: string | null) => {
    setActiveRouteState(r);
    setRouteParam(param ?? null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const updateStickyPrefs = useCallback((patch: Partial<StickyPreferences>) => {
    setStickyPrefs((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(PREF_STICKY_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback((type: ToastMsg['type'], message: string) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    setTimeout(
      () => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      },
      type === 'error' ? 10000 : 4500
    );
  }, []);

  const refreshOfflineDrafts = useCallback(async () => {
    if (!firebaseUser?.uid) {
      setOfflineDrafts([]);
      return;
    }
    const list = await listOfflineDrafts(firebaseUser.uid);
    setOfflineDrafts(list);
  }, [firebaseUser?.uid]);

  useEffect(() => {
    void refreshOfflineDrafts();
  }, [refreshOfflineDrafts]);

  const refreshAdminLists = useCallback(async () => {
    if (!isApproved) return;
    try {
      if (isAdmin) {
        const uSnap = await getDocs(query(collection(db, 'users'), limit(200)));
        setAllUsers(uSnap.docs.map((d) => d.data() as UserProfile));
        const bSnap = await getDocs(
          query(collection(db, 'backupLogs'), orderBy('createdAt', 'desc'), limit(60))
        );
        setBackupLogs(
          bSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BackupLogEntry, 'id'>) }))
        );
      }
      if (isSupervisor) {
        const aSnap = await getDocs(
          query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(150))
        );
        setAuditLogs(
          aSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogEntry, 'id'>) }))
        );
      }
    } catch (err) {
      console.warn('Admin list refresh warning:', err);
    }
  }, [isApproved, isAdmin, isSupervisor]);

  // Real-time Firestore listeners (bounded for Enterprise quota efficiency!)
  useEffect(() => {
    if (!isApproved) {
      setUnits([]);
      setMasterData([]);
      setItems([]);
      setStockBalances([]);
      setTransactions([]);
      setVerifications([]);
      setCorrectionRequests([]);
      setNotifications([]);
      setAllUsers([]);
      setAuditLogs([]);
      setBackupLogs([]);
      return;
    }

    setDataLoading(true);
    const unsubs: Array<() => void> = [];

    unsubs.push(
      onSnapshot(
        doc(db, 'appSettings', 'company'),
        (snap) => {
          if (snap.exists()) setSettings(snap.data() as AppSettings);
        },
        (err) => console.warn('settings snapshot:', err)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'units'), limit(100)),
        (snap) => {
          setUnits(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MeasurementUnit, 'id'>) }))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'units')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'masterData'), limit(400)),
        (snap) => {
          setMasterData(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MasterRecord, 'id'>) }))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'masterData')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'items'), limit(500)),
        (snap) => {
          setItems(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<InventoryItem, 'id'>) }))
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'items')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'stockBalances'), limit(800)),
        (snap) => {
          setStockBalances(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StockBalance, 'id'>) }))
          );
          setDataLoading(false);
        },
        (err) => {
          setDataLoading(false);
          handleFirestoreError(err, OperationType.LIST, 'stockBalances');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'transactions'), orderBy('createdAt', 'desc'), limit(400)),
        (snap) => {
          setTransactions(
            snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<InventoryTransaction, 'id'>),
            }))
          );
        },
        (err) => console.warn('transactions snapshot:', err)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'verifications'), orderBy('createdAt', 'desc'), limit(150)),
        (snap) => {
          setVerifications(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StockVerification, 'id'>) }))
          );
        },
        (err) => console.warn('verifications snapshot:', err)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'correctionRequests'), orderBy('createdAt', 'desc'), limit(100)),
        (snap) => {
          setCorrectionRequests(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CorrectionRequest, 'id'>) }))
          );
        },
        (err) => console.warn('correctionRequests snapshot:', err)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(60)),
        (snap) => {
          setNotifications(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AppNotification, 'id'>) }))
          );
        },
        (err) => console.warn('notifications snapshot:', err)
      )
    );

    if (isAdmin) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'users'), limit(200)),
          (snap) => {
            setAllUsers(snap.docs.map((d) => d.data() as UserProfile));
          },
          (err) => console.warn('users snapshot:', err)
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'backupLogs'), orderBy('createdAt', 'desc'), limit(60)),
          (snap) => {
            setBackupLogs(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BackupLogEntry, 'id'>) }))
            );
          },
          (err) => console.warn('backupLogs snapshot:', err)
        )
      );
    }

    if (isSupervisor) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(150)),
          (snap) => {
            setAuditLogs(
              snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogEntry, 'id'>) }))
            );
          },
          (err) => console.warn('auditLogs snapshot:', err)
        )
      );
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [isApproved, isAdmin, isSupervisor]);

  // Warn user on tab close if unsaved drafts/entries exist
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (hasUnsavedForm) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [hasUnsavedForm]);

  return (
    <ERPContext.Provider
      value={{
        activeRoute,
        setActiveRoute,
        routeParam,
        navigateWithParam,
        lang,
        setLang,
        theme,
        setTheme,
        activeCompany,
        setActiveCompany,
        entryDefaultCompany,
        dataLoading,
        settings,
        units,
        masterData,
        items,
        stockBalances,
        transactions,
        verifications,
        correctionRequests,
        notifications,
        auditLogs,
        backupLogs,
        allUsers,
        offlineDrafts,
        refreshOfflineDrafts,
        refreshAdminLists,
        stickyPrefs,
        updateStickyPrefs,
        hasUnsavedForm,
        setHasUnsavedForm,
        toasts,
        showToast,
        dismissToast,
      }}
    >
      {children}
    </ERPContext.Provider>
  );
};

export function useERP(): ERPContextValue {
  const ctx = useContext(ERPContext);
  if (!ctx) throw new Error('useERP must be used inside ERPProvider');
  return ctx;
}
