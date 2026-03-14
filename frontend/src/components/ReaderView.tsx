"use client"
import { useState, useEffect, useCallback } from 'react';
import DOMPurify from 'dompurify';
import { Lock, FileText, ArrowRight, BookOpen, Clock, Loader2, Search, ShieldCheck, X, Sparkles, Library, CheckCircle2 } from 'lucide-react';
import { getPurchasePayload, aptos, normalizeAddress, WRITEPAY_MODULE, wrapSignAndSubmit, fetchUserProfile, UserProfile, fetchFollowedAuthors, getFollowPayload } from '@/lib/aptos';
import { fetchFromShelby } from '@/lib/shelby';
import { useWallet } from '@aptos-labs/wallet-adapter-react';
import ReactMarkdown from 'react-markdown';

interface Article {
  id: string;
  title: string;
  excerpt: string;
  author: string;
  authorProfile?: UserProfile | null;
  price: number;
  readTime: string;
  date: string;
}

export default function ReaderView() {
  const { account, signAndSubmitTransaction } = useWallet();
  const [articles, setArticles] = useState<Article[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedArticle, setSelectedArticle] = useState<Article | null>(null);
  const [purchasing, setPurchasing] = useState(false);
  const [unlockedContent, setUnlockedContent] = useState<string | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  // Social Features
  const [feedMode, setFeedMode] = useState<'trending' | 'following' | 'library'>('trending');
  const [followedAuthors, setFollowedAuthors] = useState<string[]>([]);
  const [followingAuthor, setFollowingAuthor] = useState(false);

  // Purchase Cache
  const PURCHASE_CACHE_KEY = 'writepay_purchases';

  const getPurchaseCache = useCallback((): Record<string, string> => {
    try {
      const raw = localStorage.getItem(PURCHASE_CACHE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch { return {}; }
  }, []);

  const cachePurchase = useCallback((blobId: string, content: string) => {
    try {
      const cache = getPurchaseCache();
      cache[blobId] = content;
      localStorage.setItem(PURCHASE_CACHE_KEY, JSON.stringify(cache));
    } catch (e) {
      console.warn('Failed to cache purchase:', e);
    }
  }, [getPurchaseCache]);

  const getCachedContent = useCallback((blobId: string): string | null => {
    return getPurchaseCache()[blobId] || null;
  }, [getPurchaseCache]);

  const isPurchased = useCallback((blobId: string): boolean => {
    return !!getPurchaseCache()[blobId];
  }, [getPurchaseCache]);

  useEffect(() => {
    async function loadFollows() {
      if (account) {
        const followed = await fetchFollowedAuthors(account.address.toString());
        setFollowedAuthors(followed);
      }
    }
    loadFollows();
  }, [account]);

  useEffect(() => {
    async function fetchArticles() {
      try {
        const moduleAddress = WRITEPAY_MODULE.split('::')[0];
        const eventType = `${moduleAddress}::ArticleManagement::ArticlePublishedEvent`;

        // Step 1: Use Indexer account_transactions to find ALL transactions touching the contract
        // (getAccountTransactions REST endpoint only returns txns where the contract is the SENDER,
        //  but publish_article is called by user wallets, so we need the indexer view)
        const indexerResult: any = await aptos.queryIndexer({
          query: {
            query: `query GetContractTxns($addr: String!) {
              account_transactions(
                where: { account_address: { _eq: $addr } }
                order_by: { transaction_version: desc }
                limit: 50
              ) { transaction_version }
            }`,
            variables: { addr: moduleAddress },
          },
        });

        const versions: number[] = (indexerResult?.account_transactions || []).map(
          (row: any) => Number(row.transaction_version)
        );

        // Step 2: Fetch full transaction details from the REST API for each version
        const publishEvents: any[] = [];
        await Promise.all(
          versions.map(async (ver) => {
            try {
              const tx: any = await aptos.getTransactionByVersion({ ledgerVersion: ver });
              if (tx.events) {
                for (const ev of tx.events) {
                  if (ev.type === eventType) {
                    publishEvents.push(ev);
                  }
                }
              }
            } catch {
              // skip failed fetches
            }
          })
        );

        const onchainArticles: Article[] = publishEvents.map((ev: any) => ({
          id: ev.data.shelby_blob_id,
          title: ev.data.title,
          excerpt: ev.data.excerpt,
          author: ev.data.author,
          price: parseInt(ev.data.price) / 100_000_000,
          readTime: "Read full",
          date: new Date(parseInt(ev.data.timestamp) / 1000).toLocaleString()
        })).reverse();

        // Step 3: Fetch profiles for each author
        const articlesWithProfiles = await Promise.all(onchainArticles.map(async (article) => {
          const profile = await fetchUserProfile(article.author);
          return {
            ...article,
            authorProfile: profile
          };
        }));

        setArticles(articlesWithProfiles);
      } catch (e) {
        console.error("Failed to fetch events from Aptos Indexer", e);
        setArticles([]);
      } finally {
        setLoading(false);
      }
    }
    fetchArticles();
  }, []);

  const handlePurchase = async () => {
    if (!account) {
      alert("Please connect your wallet to purchase this article.");
      return;
    }

    setPurchasing(true);
    try {
      if (!selectedArticle) return;

      console.log("Submitting transaction (Standard Mode)...");
      const payload = getPurchasePayload(selectedArticle.id, selectedArticle.price);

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
            console.log("Poll status:", tx.type, "Success:", tx.success);
            if (tx.success) {
              txSucceeded = true;
              break;
            } else if (tx.type !== "pending_transaction") {
              throw new Error("Transaction failed on-chain: " + tx.vm_status);
            }
          }
        } catch (e: any) {
          console.log("Poll attempt pending or error:", e.message);
        }
        await new Promise(r => setTimeout(r, 1500));
      }

      if (!txSucceeded) throw new Error("Transaction confirmation timed out after 45 seconds");
      console.log("Purchase confirmed!");

      // 2. Fetch the ENCRYPTED content from the decentralized Shelby network
      console.log("Fetching ciphertext from Shelby for blob:", selectedArticle.id);
      const encryptedContent = await fetchFromShelby(selectedArticle.id);

      // 3. Request the decryption key from the Server KMS, verifying the transaction hash
      console.log("Verifying payment and requesting decryption key for tx:", response.hash);
      const keyRes = await fetch('/api/encryption/decrypt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transactionHash: response.hash,
          blobId: selectedArticle.id,
          readerAddress: normalizeAddress(account.address.toString())
        })
      });

      if (!keyRes.ok) throw new Error("Payment verification failed or key denied.");
      const { key: hexKey } = await keyRes.json();
      console.log("Key received (hex):", hexKey);

      // 4. Decrypt the content natively in WebCrypto
      const keyBytes = new Uint8Array(hexKey.match(/.{1,2}/g)!.map((byte: string) => parseInt(byte, 16)));
      console.log("Key bytes length:", keyBytes.length);

      const cryptoKey = await crypto.subtle.importKey(
        'raw',
        keyBytes,
        { name: 'AES-GCM' },
        false,
        ['decrypt']
      );

      // Extract the 12-byte IV prepended to the ciphertext
      console.log("Encrypted content total length:", encryptedContent.length);

      // WebCrypto requires strict buffer alignment. 
      // If encryptedContent is a view onto a larger ArrayBuffer (common with streams/TextEncoder), 
      // crypto.subtle.decrypt will fail with an OperationError.
      // We must explicitly allocate fresh buffers and copy the bytes to guarantee a 0 byteOffset.

      const ivBuffer = new ArrayBuffer(12);
      const ivView = new Uint8Array(ivBuffer);
      ivView.set(encryptedContent.subarray(0, 12));

      const cipherBuffer = new ArrayBuffer(encryptedContent.length - 12);
      const cipherView = new Uint8Array(cipherBuffer);
      cipherView.set(encryptedContent.subarray(12));

      console.log("Extracted IV length:", ivView.length);
      console.log("Ciphertext (+tag) length:", cipherView.length);

      try {
        console.log("Decryption attempt with normalized buffers...");
        const decryptedBuffer = await crypto.subtle.decrypt(
          {
            name: 'AES-GCM',
            iv: ivView,
            tagLength: 128
          },
          cryptoKey,
          cipherView
        );

        const decryptedContent = new TextDecoder().decode(decryptedBuffer);
        console.log("Decryption successful!");
        // Cache the decrypted content so user can re-read without re-paying
        cachePurchase(selectedArticle.id, decryptedContent);
        setUnlockedContent(decryptedContent);
      } catch (decryptErr) {
        console.error("Crypto.subtle.decrypt failed - Detailed Error:", decryptErr);
        throw decryptErr;
      }
    } catch (err) {
      console.error(err);
      alert("Failed to complete purchase.");
    } finally {
      setPurchasing(false);
    }
  }

  const handleFollow = async () => {
    if (!account) {
      alert("Please connect your wallet to follow authors.");
      return;
    }
    if (!selectedArticle) return;

    setFollowingAuthor(true);
    try {
      console.log("Submitting follow transaction...");
      const payload = getFollowPayload(selectedArticle.author);
      const response: any = await wrapSignAndSubmit(signAndSubmitTransaction, payload);

      console.log("Polling for follow transaction confirmation...");
      const fullnodeUrl = "https://fullnode.testnet.aptoslabs.com/v1";
      let txSucceeded = false;
      for (let i = 0; i < 30; i++) {
        try {
          const res = await fetch(`${fullnodeUrl}/transactions/by_hash/${response.hash}`);
          if (res.ok) {
            const tx = await res.json();
            if (tx.success) {
              txSucceeded = true;
              break;
            } else if (tx.type !== "pending_transaction") {
              throw new Error("Transaction failed on-chain");
            }
          }
        } catch (e: any) { }
        await new Promise(r => setTimeout(r, 1500));
      }

      if (!txSucceeded) throw new Error("Timeout");

      // Optimistically update UI
      setFollowedAuthors(prev => [...prev, normalizeAddress(selectedArticle.author)]);
    } catch (err) {
      console.error(err);
      alert("Failed to follow author.");
    } finally {
      setFollowingAuthor(false);
    }
  };

  // ── Unlocked article view (after successful purchase + decryption) ──
  if (unlockedContent && selectedArticle) {
    return (
      <article className="max-w-3xl mx-auto bg-[#0f172a]/80 backdrop-blur-2xl rounded-3xl p-10 md:p-16 shadow-[0_0_40px_rgba(0,0,0,0.5)] border border-white/5 mt-8 mb-20 animate-in fade-in slide-in-from-bottom-4 duration-700">
        <button
          onClick={() => { setSelectedArticle(null); setUnlockedContent(null); }}
          className="text-slate-400 hover:text-white font-semibold mb-12 flex items-center gap-2 transition-colors cursor-pointer group"
        >
          <span className="group-hover:-translate-x-1 transition-transform">&lArr;</span> Back to Feed
        </button>
        <div className="prose prose-lg prose-invert max-w-none break-words prose-headings:font-extrabold prose-headings:-tracking-tight prose-a:text-blue-400 prose-img:rounded-2xl">
          {/* Auto-detect: if content has HTML tags, render as HTML; otherwise render as Markdown for legacy articles */}
          {/<[a-z][\s\S]*>/i.test(unlockedContent) ? (
            <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(unlockedContent) }} />
          ) : (
            <ReactMarkdown>{unlockedContent}</ReactMarkdown>
          )}
        </div>
      </article>
    );
  }

  // ── Article detail / paywall view ──
  if (selectedArticle) {
    // Check if already purchased — load from cache instantly
    const cached = getCachedContent(selectedArticle.id);
    if (cached && !unlockedContent) {
      setUnlockedContent(cached);
      return null; // Re-render will hit the unlocked view above
    }

    return (
      <div className="max-w-3xl mx-auto mt-10 animate-in fade-in slide-in-from-bottom-8 duration-500">
        <button
          onClick={() => setSelectedArticle(null)}
          className="text-slate-400 hover:text-white font-semibold mb-8 flex items-center gap-2 transition-colors cursor-pointer group"
        >
          <span className="group-hover:-translate-x-1 transition-transform">&lArr;</span> Back to Feed
        </button>

        <div className="bg-[#0f172a]/60 backdrop-blur-xl rounded-3xl shadow-2xl border border-white/10 overflow-hidden transform transition-all group hover:border-blue-500/30">
          <div className="p-10 border-b border-white/5 pb-16 relative overflow-hidden">
            <div className="absolute top-0 inset-x-0 h-px bg-gradient-to-r from-transparent via-blue-500/50 to-transparent"></div>
            <div className="flex items-center gap-3 mb-6 text-sm font-semibold text-blue-400">
              <span className="flex items-center gap-1.5 bg-blue-500/10 px-3 py-1 rounded-full"><Clock size={14} /> {selectedArticle.readTime}</span>
              <span className="text-slate-600">•</span>
              <span className="text-slate-400">{selectedArticle.date}</span>
            </div>
            <h1 className="text-4xl md:text-5xl font-black tracking-tight text-white mb-6 leading-tight group-hover:bg-clip-text group-hover:text-transparent group-hover:bg-gradient-to-r group-hover:from-white group-hover:to-blue-200 transition-all">
              {selectedArticle.title}
            </h1>
            <p className="text-xl text-slate-300 leading-relaxed max-w-2xl mb-8">
              {selectedArticle.excerpt} <span className="text-slate-600 blur-[2px] select-none">and the rest of the text is hidden waiting for payment to unlock the full Shelby blob...</span>
            </p>

            <div className="flex items-center gap-4 mb-4">
              {selectedArticle.authorProfile?.avatar_url ? (
                <img src={selectedArticle.authorProfile.avatar_url} alt="Author avatar" className="w-12 h-12 rounded-full shadow-lg object-cover" onError={(e) => {
                  (e.target as HTMLImageElement).src = "https://ui-avatars.com/api/?name=" + (selectedArticle.authorProfile?.username || "A") + "&background=random";
                }} />
              ) : (
                <div className="w-12 h-12 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-full shadow-lg shadow-indigo-500/20"></div>
              )}
              <div>
                <p className="font-bold text-white tracking-wide">{selectedArticle.authorProfile?.username || (selectedArticle.author.slice(0, 6) + "..." + selectedArticle.author.slice(-4))}</p>
                <p className="text-sm text-slate-400 font-medium">Author</p>
              </div>

              <div className="ml-auto">
                {account && normalizeAddress(account.address.toString()) !== normalizeAddress(selectedArticle.author) && (
                  <button
                    onClick={handleFollow}
                    disabled={followingAuthor || followedAuthors.includes(normalizeAddress(selectedArticle.author))}
                    className={`px-5 py-2 rounded-xl font-bold transition-all ${followedAuthors.includes(normalizeAddress(selectedArticle.author))
                      ? 'bg-white/10 text-slate-300 cursor-default'
                      : 'bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-500/20 active:scale-[0.98]'
                      }`}
                  >
                    {followingAuthor ? <Loader2 size={16} className="animate-spin" /> :
                      followedAuthors.includes(normalizeAddress(selectedArticle.author)) ? 'Following' : 'Follow'}
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="bg-black/40 p-10 flex flex-col items-center justify-center border-t border-white/5 shadow-inner relative">
            <div className="absolute inset-0 bg-blue-500/5 blur-3xl rounded-full"></div>
            <div className="w-16 h-16 bg-[#1e293b] shadow-xl border border-white/10 rounded-2xl flex items-center justify-center text-blue-400 mb-8 -mt-20 z-10 relative group-hover:scale-110 transition-transform duration-500">
              <Lock size={28} className="drop-shadow-[0_0_8px_rgba(96,165,250,0.5)]" />
            </div>
            <h3 className="text-3xl font-black mb-3 text-white">Unlock Full Article</h3>
            <p className="text-slate-400 mb-8 max-w-md text-center text-lg leading-relaxed">
              Pay instantly with Aptos. <span className="text-blue-400 font-semibold">90%</span> goes directly to the author, no subscriptions required.
            </p>

            <button
              onClick={() => setShowConfirmModal(true)}
              disabled={purchasing}
              className="w-full max-w-md flex items-center justify-between px-8 py-5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold text-lg rounded-2xl shadow-[0_0_30px_rgba(59,130,246,0.3)] hover:shadow-[0_0_40px_rgba(59,130,246,0.5)] transition-all transform hover:-translate-y-1 disabled:opacity-50 disabled:cursor-wait cursor-pointer relative z-10 overflow-hidden"
            >
              <span className="flex items-center gap-3">
                {purchasing ? <Loader2 size={24} className="animate-spin" /> : <FileText size={24} />}
                {purchasing ? 'Processing with Aptos...' : 'Pay to Read'}
              </span>
              <span className="bg-black/30 backdrop-blur-md px-4 py-1.5 rounded-xl text-white tabular-nums tracking-widest font-black border border-white/10">
                {selectedArticle.price.toFixed(4)} APT
              </span>
            </button>
          </div>
        </div>

        {/* ── Purchase Confirmation Modal ── */}
        {showConfirmModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
            <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setShowConfirmModal(false)} />
            <div className="relative bg-[#0f172a] border border-white/10 rounded-3xl shadow-[0_0_60px_rgba(0,0,0,0.8)] max-w-md w-full p-8 animate-in zoom-in-95 slide-in-from-bottom-4 duration-300">
              <button
                onClick={() => setShowConfirmModal(false)}
                className="absolute top-4 right-4 text-slate-500 hover:text-white transition-colors p-1 cursor-pointer"
              >
                <X size={20} />
              </button>

              <div className="flex items-center gap-3 mb-6">
                <div className="w-12 h-12 bg-blue-500/10 border border-blue-500/20 rounded-2xl flex items-center justify-center text-blue-400">
                  <ShieldCheck size={24} />
                </div>
                <div>
                  <h3 className="text-xl font-black text-white">Confirm Purchase</h3>
                  <p className="text-sm text-slate-400 font-medium">This will trigger a wallet transaction</p>
                </div>
              </div>

              <div className="bg-white/5 rounded-2xl p-5 mb-6 border border-white/5">
                <p className="text-sm text-slate-400 font-bold uppercase tracking-wider mb-2">Article</p>
                <p className="text-lg font-bold text-white mb-3 leading-snug">{selectedArticle.title}</p>
                <div className="flex items-center justify-between">
                  <span className="text-sm text-slate-400 font-medium">
                    By {selectedArticle.authorProfile?.username || (selectedArticle.author.slice(0, 6) + '...' + selectedArticle.author.slice(-4))}
                  </span>
                  <span className="bg-blue-500/10 border border-blue-500/20 text-blue-400 font-black px-3 py-1 rounded-lg text-sm tabular-nums">
                    {selectedArticle.price.toFixed(4)} APT
                  </span>
                </div>
              </div>

              <div className="flex gap-3">
                <button
                  onClick={() => setShowConfirmModal(false)}
                  className="flex-1 px-5 py-3.5 bg-white/5 hover:bg-white/10 text-slate-300 font-bold rounded-xl transition-colors border border-white/10 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  onClick={() => { setShowConfirmModal(false); handlePurchase(); }}
                  className="flex-1 px-5 py-3.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold rounded-xl shadow-lg shadow-blue-500/20 transition-all cursor-pointer"
                >
                  Confirm & Pay
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── Discovery Feed ──
  return (
    <div className="max-w-4xl mx-auto w-full">
      <div className="flex flex-col md:flex-row items-start md:items-end justify-between mb-12 gap-6">
        <div>
          <h1 className="text-5xl font-black tracking-tight mb-3 text-white drop-shadow-sm">Discovery Feed</h1>
          <p className="text-xl text-slate-400">Find phenomenal writing, pay pennies to read directly on-chain.</p>
        </div>
        <div className="flex gap-2 text-sm font-bold bg-[#0f172a]/60 backdrop-blur-md p-1.5 rounded-2xl border border-white/10">
          <button
            onClick={() => setFeedMode('trending')}
            className={`px-5 py-2.5 rounded-xl transition-colors cursor-pointer ${feedMode === 'trending' ? 'bg-blue-600/20 text-blue-400 shadow-inner border border-blue-500/20' : 'text-slate-500 hover:text-slate-300 hover:bg-white/5 border border-transparent'}`}>
            Trending
          </button>
          <button
            onClick={() => setFeedMode('following')}
            className={`px-5 py-2.5 rounded-xl transition-colors cursor-pointer ${feedMode === 'following' ? 'bg-blue-600/20 text-blue-400 shadow-inner border border-blue-500/20' : 'text-slate-500 hover:text-slate-300 hover:bg-white/5 border border-transparent'}`}>
            Following
          </button>
          <button
            onClick={() => setFeedMode('library')}
            className={`px-5 py-2.5 rounded-xl transition-colors cursor-pointer flex items-center gap-1.5 ${feedMode === 'library' ? 'bg-emerald-600/20 text-emerald-400 shadow-inner border border-emerald-500/20' : 'text-slate-500 hover:text-slate-300 hover:bg-white/5 border border-transparent'}`}>
            <Library size={14} /> My Library
          </button>
        </div>
      </div>

      {/* Loading State — Shimmer Skeleton Cards */}
      {loading && (
        <div className="grid gap-6 animate-in fade-in duration-500">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="bg-[#0f172a]/40 p-8 rounded-3xl border border-white/5 overflow-hidden">
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="h-6 w-28 bg-white/5 rounded-full animate-pulse" />
                    <div className="h-4 w-4 bg-white/5 rounded-full animate-pulse" />
                    <div className="h-6 w-24 bg-white/5 rounded-full animate-pulse" style={{ animationDelay: `${i * 100}ms` }} />
                  </div>
                  <div className="h-8 w-3/4 bg-white/[0.07] rounded-xl mb-4 animate-pulse" style={{ animationDelay: `${i * 150}ms` }} />
                  <div className="space-y-2 mb-6">
                    <div className="h-5 w-full bg-white/[0.04] rounded-lg animate-pulse" style={{ animationDelay: `${i * 100 + 50}ms` }} />
                    <div className="h-5 w-2/3 bg-white/[0.04] rounded-lg animate-pulse" style={{ animationDelay: `${i * 100 + 100}ms` }} />
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="h-8 w-28 bg-blue-500/5 rounded-full animate-pulse" />
                    <div className="h-8 w-24 bg-white/5 rounded-full animate-pulse" style={{ animationDelay: `${i * 100}ms` }} />
                  </div>
                </div>
                <div className="hidden sm:block w-14 h-14 bg-white/5 rounded-2xl animate-pulse ml-6 shrink-0" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Empty State / Feed logic */}
      {(() => {
        if (loading) return null;

        const displayArticles = feedMode === 'following'
          ? articles.filter(a => followedAuthors.includes(normalizeAddress(a.author)))
          : feedMode === 'library'
            ? articles.filter(a => isPurchased(a.id))
            : articles;

        if (displayArticles.length === 0) {
          return (
            <div className="flex flex-col items-center justify-center py-24 bg-[#0f172a]/30 rounded-3xl border border-white/5 animate-in fade-in duration-500">
              <div className="w-20 h-20 bg-slate-800/50 rounded-2xl flex items-center justify-center mb-6 border border-white/10">
                <Search size={36} className="text-slate-500" />
              </div>
              <h3 className="text-2xl font-black text-white mb-3">
                {feedMode === 'following' ? 'No Articles Found' : 'No Articles Yet'}
              </h3>
              <p className="text-slate-400 text-lg max-w-md text-center leading-relaxed">
                {feedMode === 'following'
                  ? "The authors you follow haven't published anything yet."
                  : "Be the first to publish! Switch to the Write & Publish tab to create your first article on Shelby."}
              </p>
            </div>
          );
        }

        return (
          <div className="grid gap-6">
            {displayArticles.map((article, idx) => (
              <div
                key={article.id}
                onClick={() => setSelectedArticle(article)}
                className="group relative bg-[#0f172a]/40 hover:bg-[#0f172a]/80 p-8 rounded-3xl shadow-lg border border-white/5 cursor-pointer transition-all duration-500 border-l-4 border-l-transparent hover:border-l-blue-500 overflow-hidden backdrop-blur-sm hover:shadow-[0_0_30px_rgba(59,130,246,0.1)] animate-in fade-in slide-in-from-bottom-4"
                style={{ animationDelay: `${idx * 80}ms`, animationFillMode: 'both' }}
              >
                <div className="absolute inset-0 bg-gradient-to-r from-blue-500/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500"></div>
                <div className="flex items-start justify-between relative z-10">
                  <div className="max-w-2xl">
                    <div className="flex flex-wrap items-center gap-3 mb-4 text-sm font-bold text-slate-500">
                      <span className="flex items-center gap-2 text-slate-300 bg-white/5 border border-white/10 px-3 py-1 rounded-full">
                        {article.authorProfile?.avatar_url && (
                          <img src={article.authorProfile.avatar_url} alt="" className="w-4 h-4 rounded-full object-cover" />
                        )}
                        {article.authorProfile?.username || (article.author.slice(0, 6) + "..." + article.author.slice(-4))}
                      </span>
                      <span>•</span>
                      <span>{article.date}</span>
                    </div>
                    <h2 className="text-3xl font-black text-white mb-4 group-hover:text-blue-400 transition-colors drop-shadow-sm">
                      {article.title}
                    </h2>
                    <p className="text-lg text-slate-400 leading-relaxed mb-6 line-clamp-2 font-medium">
                      {article.excerpt.replace(/<[^>]*>?/gm, '')}
                    </p>
                    <div className="flex items-center gap-4 text-sm font-bold text-slate-400">
                      <span className="flex items-center gap-2 bg-blue-500/10 border border-blue-500/20 px-4 py-1.5 rounded-full text-blue-400 shadow-inner">
                        <Lock size={14} /> {article.price.toFixed(4)} APT
                      </span>
                      <span className="flex items-center gap-2 bg-white/5 border border-white/5 px-4 py-1.5 rounded-full text-slate-300 shadow-inner">
                        <BookOpen size={14} /> {article.readTime}
                      </span>
                      {isPurchased(article.id) && (
                        <span className="flex items-center gap-1.5 bg-emerald-500/10 border border-emerald-500/20 px-3 py-1.5 rounded-full text-emerald-400 text-xs font-bold">
                          <CheckCircle2 size={12} /> Purchased
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="hidden sm:flex self-center w-14 h-14 bg-white/5 group-hover:bg-blue-600 rounded-2xl flex-shrink-0 items-center justify-center text-slate-500 group-hover:text-white transition-all duration-300 group-hover:shadow-[0_0_20px_rgba(37,99,235,0.4)] group-hover:rotate-[-10deg] border border-white/5">
                    <ArrowRight size={24} className="group-hover:translate-x-1 transition-transform" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        );
      })()}
    </div>
  )
}
