"use client"
import { useState, useRef, useEffect, useCallback } from 'react';
import { UploadCloud, PenLine, Coins, Loader2, CheckCircle2, ArrowRight, Save, Trash2 } from 'lucide-react';
import { shelbyClient } from '@/lib/shelby';
import { useUploadBlobs } from '@shelby-protocol/react';
import { getPublishPayload, aptos, normalizeAddress, WRITEPAY_MODULE, wrapSignAndSubmit } from '@/lib/aptos';
import { useWallet } from '@aptos-labs/wallet-adapter-react';
import dynamic from 'next/dynamic';

const RichTextEditor = dynamic(() => import('@/components/RichTextEditor'), { ssr: false });

export default function WriterDashboard() {
  const wallet = useWallet();
  const { account, signAndSubmitTransaction } = useWallet();
  const { mutateAsync: uploadBlobs } = useUploadBlobs({ client: shelbyClient });
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [price, setPrice] = useState('0.05');
  const [publishing, setPublishing] = useState(false);
  const [published, setPublished] = useState(false);
  const [draftSaved, setDraftSaved] = useState(false);
  const [editorKey, setEditorKey] = useState(0);

  const DRAFT_KEY = 'writepay_draft';

  // Restore draft from localStorage on mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) {
        const draft = JSON.parse(raw);
        if (draft.title) setTitle(draft.title);
        if (draft.content) setContent(draft.content);
        if (draft.price) setPrice(draft.price);
      }
    } catch { /* ignore corrupted drafts */ }
  }, []);

  // Auto-save draft every 5 seconds
  useEffect(() => {
    const interval = setInterval(() => {
      if (title || content) {
        try {
          localStorage.setItem(DRAFT_KEY, JSON.stringify({ title, content, price }));
          setDraftSaved(true);
          setTimeout(() => setDraftSaved(false), 2000);
        } catch { /* localStorage full */ }
      }
    }, 5000);
    return () => clearInterval(interval);
  }, [title, content, price]);

  // Clear draft after successful publish
  const clearDraft = useCallback(() => {
    localStorage.removeItem(DRAFT_KEY);
  }, []);

  const discardDraft = useCallback(() => {
    setTitle('');
    setContent('');
    setPrice('0.05');
    localStorage.removeItem(DRAFT_KEY);
    setEditorKey(k => k + 1); // Force remount the contentEditable editor
  }, []);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!account) {
      alert("Please connect your wallet to publish.");
      return;
    }

    setPublishing(true);

    try {
      // 1. Prepare the blob bytes and metadata
      const pathSlug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      const uniqueId = Math.random().toString(36).substring(2, 8);
      const blobName = `${pathSlug}-${uniqueId}.md`;

      // Force a canonical 64-character address format (lowercase)
      // This is crucial for deterministic key derivation
      const authorAddr = normalizeAddress(account.address.toString());
      const fullBlobId = `${authorAddr}/${blobName}`;

      console.log("Standardized BlobId for encryption:", fullBlobId);
      const keyRes = await fetch('/api/encryption/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ blobId: fullBlobId, authorAddress: authorAddr })
      });
      const { key: hexKey } = await keyRes.json();
      console.log("Encryption Key derived:", hexKey);

      // Convert hex key to CryptoKey
      const keyBytes = new Uint8Array(hexKey.match(/.{1,2}/g)!.map((byte: string) => parseInt(byte, 16)));
      const cryptoKey = await crypto.subtle.importKey(
        'raw',
        keyBytes,
        { name: 'AES-GCM' },
        false,
        ['encrypt']
      );

      // AES-GCM Encryption with explicit tagLength
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encryptedBuffer = await crypto.subtle.encrypt(
        {
          name: 'AES-GCM',
          iv,
          tagLength: 128
        },
        cryptoKey,
        new TextEncoder().encode(content)
      );

      // We prefix the IV to the ciphertext so the decrypt logic knows it
      const blobData = new Uint8Array(iv.length + encryptedBuffer.byteLength);
      blobData.set(iv, 0);
      blobData.set(new Uint8Array(encryptedBuffer), iv.length);

      console.log("Encrypted Data Summary:", {
        plaintextLen: content.length,
        ivLen: iv.length,
        ciphertextPlusTagLen: encryptedBuffer.byteLength,
        totalBlobLen: blobData.length
      });

      const expirationMicros = Date.now() * 1000 + 365 * 24 * 60 * 60 * 1_000_000; // 1 year expiration

      // 3. Upload the ENCRYPTED payload to the decentralized Shelby protocol with a compatibility wrapper
      const adaptedSigner = {
        account: { address: account.address.toString() },
        signAndSubmitTransaction: (payload: any) => wrapSignAndSubmit(signAndSubmitTransaction, payload)
      };

      await uploadBlobs({
        signer: adaptedSigner,
        blobs: [{ blobName, blobData }],
        expirationMicros
      });

      const blobId = fullBlobId;

      const stripHtml = (html: string) => html.replace(/<[^>]*>?/gm, '');
      const excerpt = stripHtml(content).substring(0, 160).trim() + "...";

      // 3. Reverting to signAndSubmitTransaction with V1 payload for maximum wallet compatibility
      console.log("Submitting transaction (Standard Mode)...", { price, priceNum: parseFloat(price) });
      const payload = getPublishPayload(blobId, title, excerpt, parseFloat(price));

      const response: any = await wrapSignAndSubmit(
        signAndSubmitTransaction,
        payload
      );

      // Manual poll to avoid indexer timeout
      console.log("Polling for transaction success:", response.hash);
      const fullnodeUrl = "https://fullnode.testnet.aptoslabs.com/v1";
      let txSucceeded = false;
      for (let i = 0; i < 30; i++) {
        try {
          const tx: any = await aptos.getTransactionByHash({ transactionHash: response.hash });
          if (tx && tx.success) {
            txSucceeded = true;
            break;
          }
          if (tx && !tx.success) throw new Error("Transaction failed on-chain");
        } catch (e: any) {
          if (e.message?.includes("not found")) {
            // still pending
          } else {
            throw e;
          }
        }
        await new Promise(r => setTimeout(r, 1000));
      }
      if (!txSucceeded) throw new Error("Transaction timeout or failed");



      setPublished(true);
    } catch (err) {
      console.error(err);
      alert("Failed to publish transaction.");
    } finally {
      setPublishing(false);
    }
  }

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      if (event.target?.result) {
        setContent(event.target.result.toString());
      }
    };
    reader.readAsText(file);
    // Reset the input value so the same file can be selected again if needed
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  if (published) {
    return (
      <div className="bg-[#0f172a]/80 backdrop-blur-xl rounded-3xl shadow-[0_0_40px_rgba(0,0,0,0.5)] border border-white/10 p-12 text-center max-w-2xl mx-auto mt-10 animate-in fade-in zoom-in-95 duration-500">
        <div className="mx-auto w-24 h-24 bg-gradient-to-br from-emerald-400/20 to-emerald-600/20 text-emerald-400 rounded-full flex items-center justify-center mb-8 shadow-[0_0_30px_rgba(16,185,129,0.3)] border border-emerald-500/20">
          <CheckCircle2 size={48} />
        </div>
        <h2 className="text-4xl font-black mb-4 text-white drop-shadow-sm">Article Published!</h2>
        <p className="text-slate-400 mb-10 text-xl font-medium leading-relaxed">
          Your article has been permanently stored on the <span className="font-bold text-blue-400">Shelby Network</span> and registered on <span className="font-bold text-blue-400">Aptos</span>.
        </p>
        <button
          onClick={() => {
            setPublished(false);
            setTitle('');
            setContent('');
            clearDraft();
          }}
          className="px-8 py-4 bg-white/5 hover:bg-white/10 text-white font-bold rounded-2xl transition-colors border border-white/10 shadow-inner group"
        >
          <PenLine className="inline-block mr-2 group-hover:-rotate-12 transition-transform" size={20} /> Write Another Article
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto w-full">
      <div className="mb-10 lg:mb-12">
        <h1 className="text-5xl font-black tracking-tight mb-3 text-white drop-shadow-sm">Writer Dashboard</h1>
        <p className="text-xl text-slate-400 max-w-2xl">Publish your work instantly to Shelby and start earning <span className="text-blue-400 font-bold">90% revenue</span> directly to your wallet.</p>
      </div>

      <form onSubmit={handlePublish} className="space-y-6">
        <div className="bg-[#0f172a]/60 backdrop-blur-xl rounded-3xl shadow-2xl border border-white/10 overflow-hidden transform transition-all focus-within:border-blue-500/30 focus-within:shadow-[0_0_30px_rgba(59,130,246,0.1)]">
          <div className="p-1.5 border-b border-white/5 bg-black/20 flex gap-2 items-center">
            <div className="px-5 py-3 flex items-center gap-2 text-sm font-bold text-blue-400 bg-blue-500/10 shadow-inner border border-blue-500/20 rounded-2xl">
              <PenLine size={16} /> Draft
            </div>
            <div
              onClick={() => fileInputRef.current?.click()}
              className="px-5 py-3 flex items-center gap-2 text-sm font-bold text-slate-500 hover:text-white hover:bg-white/5 cursor-pointer rounded-2xl transition-colors border border-transparent"
            >
              <UploadCloud size={16} /> Upload Markdown
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileUpload}
                accept=".md,.txt,text/markdown,text/plain"
                className="hidden"
              />
            </div>

            {/* Auto-save indicator + Discard */}
            <div className="ml-auto flex items-center gap-2">
              {draftSaved && (
                <span className="text-xs font-bold text-emerald-400/70 flex items-center gap-1 animate-in fade-in duration-300">
                  <Save size={12} /> Draft saved
                </span>
              )}
              {(title || content) && (
                <button
                  type="button"
                  onClick={discardDraft}
                  className="text-xs font-bold text-slate-600 hover:text-red-400 flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-red-500/10 transition-colors cursor-pointer"
                  title="Discard draft"
                >
                  <Trash2 size={12} /> Discard
                </button>
              )}
            </div>
          </div>

          <div className="p-8 md:p-10 space-y-6">
            <div>
              <input
                type="text"
                placeholder="Article Title..."
                className="w-full text-4xl md:text-5xl font-black bg-transparent outline-none placeholder-slate-700 text-white tracking-tight"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>
            <div className="bg-transparent rounded-xl overflow-hidden border border-slate-700/50 focus-within:border-blue-500/50 transition-colors">
              <RichTextEditor
                key={editorKey}
                content={content}
                onChange={(html) => setContent(html)}
                onSave={() => {
                  const form = document.querySelector('form');
                  form?.requestSubmit();
                }}
                placeholder="Start writing your masterpiece here..."
              />
            </div>
          </div>
        </div>

        <div className="bg-[#0f172a]/80 backdrop-blur-2xl rounded-3xl shadow-2xl border border-white/10 p-6 md:p-8 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-5 w-full md:w-auto">
            <div className="w-16 h-16 bg-blue-500/10 border border-blue-500/20 text-blue-400 rounded-2xl flex items-center justify-center shrink-0 shadow-inner">
              <Coins size={28} />
            </div>
            <div>
              <p className="text-sm font-bold tracking-wide text-slate-500 uppercase mb-1">Set Price per Read</p>
              <div className="flex items-center gap-2 bg-black/30 rounded-xl px-4 py-2 border border-white/5 focus-within:border-blue-500/50 focus-within:bg-black/50 transition-colors shadow-inner">
                <span className="text-2xl font-black text-blue-400">$</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  className="text-3xl font-black bg-transparent outline-none w-28 text-white tabular-nums tracking-widest placeholder-slate-700"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  required
                />
                <span className="text-sm text-slate-500 font-bold tracking-widest ml-2 border-l border-white/10 pl-3">APT</span>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={publishing || !title || !content}
            className="w-full md:w-auto flex items-center justify-center gap-3 px-10 py-5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-black tracking-wide text-lg rounded-2xl shadow-[0_0_30px_rgba(59,130,246,0.3)] hover:shadow-[0_0_40px_rgba(59,130,246,0.5)] transition-all transform hover:-translate-y-1 cursor-pointer"
          >
            {publishing ? (
              <>
                <Loader2 size={24} className="animate-spin" />
                Publishing to Shelby...
              </>
            ) : (
              <>
                Confirm & Publish <ArrowRight size={20} className="hidden sm:inline-block ml-1" />
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  )
}
