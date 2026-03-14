"use client"
import { useWallet } from "@aptos-labs/wallet-adapter-react";
import { LogOut, Wallet } from "lucide-react";
import { useEffect, useState } from "react";

export function WalletConnectButton() {
    const { account, connected, connect, disconnect } = useWallet();
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        const timeout = setTimeout(() => setMounted(true), 0);
        return () => clearTimeout(timeout);
    }, []);

    if (!mounted) {
        return (
            <button className="px-5 py-2.5 bg-white/5 border border-white/10 text-transparent font-medium rounded-xl shadow-sm">
                Connect Wallet
            </button>
        );
    }

    const handleConnect = async () => {
        try {
            /* eslint-disable-next-line @typescript-eslint/ban-ts-comment */
            // @ts-ignore
            await connect("Petra");
        } catch (error) {
            console.error(error);
            alert("Failed to connect. Make sure you have the Petra Wallet extension installed.");
        }
    };

    if (connected && account) {
        return (
            <div className="flex items-center gap-3">
                <div className="px-4 py-2 bg-slate-900/80 backdrop-blur-md text-slate-200 font-semibold rounded-xl shadow-[0_0_15px_rgba(59,130,246,0.1)] flex items-center gap-2 border border-blue-500/20">
                    <Wallet size={16} className="text-blue-400" />
                    <span className="font-mono text-sm tracking-widest text-blue-200/80">
                        {account?.address?.toString().slice(0, 6)}...{account?.address?.toString().slice(-4)}
                    </span>
                </div>
                <button
                    onClick={() => disconnect()}
                    className="p-2.5 text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded-xl transition-all duration-300 cursor-pointer border border-transparent hover:border-red-500/20 shadow-sm"
                    title="Disconnect wallet"
                >
                    <LogOut size={18} />
                </button>
            </div>
        );
    }

    return (
        <button
            onClick={handleConnect}
            className="group flex items-center gap-2.5 px-6 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold rounded-xl shadow-lg shadow-blue-500/25 transition-all duration-300 cursor-pointer transform hover:-translate-y-0.5"
        >
            <Wallet size={18} className="group-hover:scale-110 transition-transform duration-300" />
            Connect Wallet
        </button>
    );
}
