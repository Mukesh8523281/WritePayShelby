"use client"
import { useState } from 'react';
import WriterDashboard from '@/components/WriterDashboard';
import ReaderView from '@/components/ReaderView';
import ProfileSettings from '@/components/ProfileSettings';
import { PenTool, Library, User } from 'lucide-react';

export default function Home() {
  const [mode, setMode] = useState<'reader' | 'writer' | 'profile'>('reader');

  return (
    <div className="space-y-12 relative z-10 w-full pt-4">
      <div className="flex justify-center">
        <div className="bg-[#0f172a]/60 backdrop-blur-md p-1.5 rounded-2xl shadow-xl border border-white/10 inline-flex gap-1">
          <button
            onClick={() => setMode('reader')}
            className={`flex items-center gap-2.5 px-8 py-3 rounded-xl font-bold text-sm transition-all duration-300 ${mode === 'reader'
              ? 'bg-blue-600/20 text-blue-400 shadow-inner border border-blue-500/20 shadow-blue-500/10'
              : 'text-slate-500 hover:text-slate-300 hover:bg-white/5 border border-transparent'
              }`}
          >
            <Library size={18} className={mode === 'reader' ? 'animate-pulse' : ''} />
            Read & Discover
          </button>
          <button
            onClick={() => setMode('writer')}
            className={`flex items-center gap-2.5 px-8 py-3 rounded-xl font-bold text-sm transition-all duration-300 ${mode === 'writer'
              ? 'bg-blue-600/20 text-blue-400 shadow-inner border border-blue-500/20 shadow-blue-500/10'
              : 'text-slate-500 hover:text-slate-300 hover:bg-white/5 border border-transparent'
              }`}
          >
            <PenTool size={18} className={mode === 'writer' ? 'animate-pulse' : ''} />
            Write & Publish
          </button>
          <button
            onClick={() => setMode('profile')}
            className={`flex items-center gap-2.5 px-8 py-3 rounded-xl font-bold text-sm transition-all duration-300 ${mode === 'profile'
              ? 'bg-blue-600/20 text-blue-400 shadow-inner border border-blue-500/20 shadow-blue-500/10'
              : 'text-slate-500 hover:text-slate-300 hover:bg-white/5 border border-transparent'
              }`}
          >
            <User size={18} className={mode === 'profile' ? 'animate-pulse' : ''} />
            Identity
          </button>
        </div>
      </div>

      <div className="min-h-[600px] w-full animate-in slide-in-from-bottom-6 fade-in duration-700 ease-out flex justify-center mt-6">
        {mode === 'reader' && <ReaderView />}
        {mode === 'writer' && <WriterDashboard />}
        {mode === 'profile' && <ProfileSettings />}
      </div>
    </div>
  );
}
