import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
  errorMsg: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMsg: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMsg: error.message || 'অপ্রত্যাশিত ত্রুটি ঘটেছে।' };
  }

  componentDidCatch(error: Error) {
    console.error('UI ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F5F7FA] dark:bg-[#07101C] p-6">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1B2E] p-6 text-center shadow-sm">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              একটি কারিগরি ত্রুটি হয়েছে
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              আপনার ক্লাউড ডেটা সম্পূর্ণ নিরাপদ আছে। নিচের বাটনে ক্লিক করে পৃষ্ঠাটি রিলোড করুন।
            </p>
            <p className="mt-3 rounded-lg bg-slate-100 dark:bg-slate-900 p-2.5 text-xs font-mono text-slate-600 dark:text-slate-400 break-words text-left max-h-28 overflow-auto">
              {this.state.errorMsg}
            </p>
            <button
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex items-center justify-center gap-2 rounded-lg bg-[#064E3B] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#043B2D] transition-colors cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
              পুনরায় লোড করুন
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
