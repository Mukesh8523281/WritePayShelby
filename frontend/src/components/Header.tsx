"use client"
import { useState, useEffect } from 'react';
import { useWallet } from '@aptos-labs/wallet-adapter-react';
import { WalletConnectButton } from './WalletConnectButton';
import { fetchUserProfile, UserProfile } from '@/lib/aptos';

export default function Header() {
    const { account } = useWallet();
    const [profile, setProfile] = useState<UserProfile | null>(null);

    useEffect(() => {
        async function loadIdentity() {
            if (!account) {
                setProfile(null);
                return;
            }
            try {
                const p = await fetchUserProfile(account.address.toString());
                setProfile(p);
            } catch (e) {
                // Not a big deal if they don't have a profile yet
            }
        }
        loadIdentity();
    }, [account]);

    return (
        <header className="border-b border-white/5 bg-[#050A15]/70 backdrop-blur-xl sticky top-0 z-50 transition-all duration-300">
            <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 h-20 flex items-center justify-between">
                <div className="flex items-center gap-3 group cursor-pointer">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-white font-black text-xl shadow-lg shadow-blue-500/20 group-hover:shadow-blue-500/40 transition-all duration-300 transform group-hover:-translate-y-0.5">
                        W
                    </div>
                    <span className="font-extrabold text-2xl tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-white to-slate-400">
                        WritePay
                    </span>
                </div>
                <div className="flex items-center gap-4">
                    {profile && (
                        <div className="hidden sm:flex items-center gap-2 mr-2 px-3 py-1.5 bg-blue-500/10 border border-blue-500/20 rounded-full">
                            {profile.avatar_url && (
                                <img src={profile.avatar_url} alt="" className="w-6 h-6 rounded-full object-cover" />
                            )}
                            <span className="text-sm font-bold text-blue-400 tracking-wide">{profile.username}</span>
                        </div>
                    )}
                    <WalletConnectButton />
                </div>
            </div>
        </header>
    );
}
