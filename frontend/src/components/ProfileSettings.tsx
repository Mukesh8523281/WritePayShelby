"use client"
import { useState, useEffect } from 'react';
import { User, Image as ImageIcon, CheckCircle2, Loader2 } from 'lucide-react';
import { useWallet } from '@aptos-labs/wallet-adapter-react';
import { aptos, WRITEPAY_MODULE, wrapSignAndSubmit, fetchUserProfile } from '@/lib/aptos';

export default function ProfileSettings() {
    const { account, signAndSubmitTransaction } = useWallet();
    const [username, setUsername] = useState('');
    const [bio, setBio] = useState('');
    const [avatarUrl, setAvatarUrl] = useState('');

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);

    useEffect(() => {
        async function loadProfile() {
            if (!account) {
                setLoading(false);
                return;
            }
            try {
                const profile = await fetchUserProfile(account.address.toString());
                if (profile) {
                    setUsername(profile.username);
                    setBio(profile.bio);
                    setAvatarUrl(profile.avatar_url);
                }
            } catch (e) {
                console.warn("Could not load existing profile", e);
            } finally {
                setLoading(false);
            }
        }
        loadProfile();
    }, [account]);

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!account) {
            alert("Please connect your wallet first.");
            return;
        }

        setSaving(true);
        setSaved(false);

        try {
            // 1. Reverting to signAndSubmitTransaction with V1 payload for maximum wallet compatibility
            console.log("Submitting transaction (Standard Mode)...");
            const payload = {
                data: {
                    function: `${WRITEPAY_MODULE}::update_profile`,
                    functionArguments: [username, bio, avatarUrl],
                }
            };

            const response: any = await wrapSignAndSubmit(
                signAndSubmitTransaction,
                payload
            );

            console.log("Transaction submitted. ID:", response.hash);

            // Manual poll via DIRECT REST API to avoid ANY SDK indexer logic
            console.log("Polling for transaction confirmation via REST...");
            let txSucceeded = false;
            const fullnodeUrl = "https://fullnode.testnet.aptoslabs.com/v1";

            for (let i = 0; i < 30; i++) {
                try {
                    const res = await fetch(`${fullnodeUrl}/transactions/by_hash/${response.hash}`);
                    if (res.ok) {
                        const tx = await res.json();
                        if (tx.success) {
                            txSucceeded = true;
                            break;
                        } else if (tx.type !== "pending_transaction") {
                            throw new Error("Transaction failed on-chain: " + tx.vm_status);
                        }
                    }
                } catch (e: any) {
                    // ignore
                }
                await new Promise(r => setTimeout(r, 1500));
            }

            if (!txSucceeded) throw new Error("Transaction confirmation timed out after 45 seconds");

            setSaved(true);
            setTimeout(() => setSaved(false), 3000);

        } catch (error) {
            console.error(error);
            alert("Failed to save profile.");
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <div className="w-full max-w-4xl mx-auto flex items-center justify-center p-12 mt-12">
                <Loader2 className="animate-spin text-blue-500" size={32} />
            </div>
        );
    }

    return (
        <div className="w-full max-w-2xl mx-auto p-8 bg-[#0f172a]/80 backdrop-blur-xl rounded-3xl border border-white/5 shadow-2xl mt-12">
            <div className="mb-8">
                <h2 className="text-3xl font-bold text-white mb-2">Your Identity</h2>
                <p className="text-slate-400">Manage your WritePay public profile.</p>
            </div>

            <form onSubmit={handleSave} className="space-y-6">
                <div>
                    <label className="block text-sm font-semibold text-slate-300 mb-2">Username</label>
                    <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                            <User size={18} className="text-slate-500" />
                        </div>
                        <input
                            type="text"
                            value={username}
                            onChange={(e) => setUsername(e.target.value)}
                            className="w-full pl-10 pr-4 py-3 bg-slate-900/50 border border-slate-700/50 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 transition-all placeholder:text-slate-600"
                            placeholder="e.g., satoshi_nakamoto"
                            required
                        />
                    </div>
                </div>

                <div>
                    <label className="block text-sm font-semibold text-slate-300 mb-2">Avatar URL</label>
                    <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                            <ImageIcon size={18} className="text-slate-500" />
                        </div>
                        <input
                            type="text"
                            value={avatarUrl}
                            onChange={(e) => setAvatarUrl(e.target.value)}
                            className="w-full pl-10 pr-4 py-3 bg-slate-900/50 border border-slate-700/50 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 transition-all placeholder:text-slate-600"
                            placeholder="https://example.com/avatar.png"
                        />
                    </div>
                </div>

                <div>
                    <label className="block text-sm font-semibold text-slate-300 mb-2">Bio</label>
                    <textarea
                        value={bio}
                        onChange={(e) => setBio(e.target.value)}
                        rows={4}
                        className="w-full px-4 py-3 bg-slate-900/50 border border-slate-700/50 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 transition-all placeholder:text-slate-600 resize-none leading-relaxed"
                        placeholder="Tell us about yourself..."
                    />
                </div>

                <button
                    type="submit"
                    disabled={saving || !account}
                    className="w-full py-3.5 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-500 text-white font-bold rounded-xl transition-all shadow-lg hover:shadow-blue-500/25 active:scale-[0.98] flex items-center justify-center gap-2"
                >
                    {saving ? (
                        <><Loader2 className="animate-spin" size={20} /> Updating Registry...</>
                    ) : saved ? (
                        <><CheckCircle2 size={20} /> Profile Updated</>
                    ) : (
                        "Save Profile"
                    )}
                </button>
            </form>
        </div>
    );
}
