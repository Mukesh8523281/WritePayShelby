# WritePay

**Decentralized Pay-Per-Read Publishing Platform** on Aptos + Shelby Protocol

Writers publish encrypted articles. Readers pay on-chain to unlock. 90% of revenue goes directly to the author's wallet — no subscriptions, no middlemen.

---

## Architecture

```
┌─────────────────┐     ┌───────────────────┐     ┌──────────────────┐
│   Next.js 16    │     │  Aptos Testnet    │     │ Shelby Protocol  │
│   (React 19)    │◄───►│  Move Contract    │     │ Blob Storage     │
│                 │     │                   │     │                  │
│ • Rich Editor   │     │ • publish_article │     │ • Encrypted      │
│ • Paywall UI    │     │ • purchase_article│     │   Content Blobs  │
│ • Profile Mgmt  │     │ • update_profile  │     │                  │
│ • My Library    │     │ • follow_author   │     │                  │
└────────┬────────┘     └───────────────────┘     └──────────────────┘
         │
         ▼
┌─────────────────┐
│ Server KMS API  │
│ /api/encryption │
│ • AES-256-GCM   │
│ • Key per blob  │
└─────────────────┘
```

## Data Flow

```
PUBLISH:  Editor → AES-GCM Encrypt → Shelby Upload → Aptos Tx (title, price, blobId)
PURCHASE: Aptos Tx (payment) → Verify Tx → Return Key → Fetch Blob → Client Decrypt
```

## Features

| Feature | Description |
|---------|-------------|
| **Custom Rich Text Editor** | Toolbar with bold/italic/underline/headings/lists/quotes/links/images/code blocks. Built from scratch — zero editor libraries |
| **AES-256-GCM Encryption** | Articles encrypted before upload. Decryption key released only after verified on-chain payment |
| **90/10 Revenue Split** | Smart contract enforces 90% to author, 10% to platform treasury |
| **On-Chain Identity** | Username, bio, avatar stored on Aptos. Social follow graph |
| **My Library** | Purchased articles cached in localStorage. Re-read without re-paying |
| **Draft Auto-Save** | Editor auto-saves every 5s to localStorage. Restored on reload |
| **Purchase Confirmation** | Modal with article details before triggering wallet transaction |
| **Shimmer Skeleton Loading** | Animated loading placeholders while fetching from blockchain |

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | Next.js 16.1.6 (Turbopack) |
| UI | React 19 + Tailwind CSS 4 |
| Blockchain | Aptos Testnet (Move) |
| Storage | Shelby Protocol (decentralized blobs) |
| Encryption | Web Crypto API (AES-256-GCM) |
| Wallet | Petra Wallet Adapter |
| Icons | Lucide React |

## Project Structure

```
WritePay/
├── contracts/
│   └── sources/
│       └── writepay.move          # Move smart contract (285 lines)
├── frontend/
│   ├── src/
│   │   ├── app/
│   │   │   ├── page.tsx           # Main tabbed layout
│   │   │   ├── layout.tsx         # Root layout + providers
│   │   │   └── api/encryption/    # Server KMS endpoints
│   │   │       ├── generate/      # POST: encrypt + return key
│   │   │       └── decrypt/       # POST: verify tx + return key
│   │   ├── components/
│   │   │   ├── RichTextEditor.tsx  # Custom contentEditable editor
│   │   │   ├── WriterDashboard.tsx # Publish flow + draft auto-save
│   │   │   ├── ReaderView.tsx     # Feed + paywall + purchase cache
│   │   │   ├── ProfileSettings.tsx # On-chain identity management
│   │   │   ├── Header.tsx         # Navigation bar
│   │   │   ├── WalletConnectButton.tsx
│   │   │   └── AptosWalletProvider.tsx
│   │   └── lib/
│   │       ├── aptos.ts           # Aptos SDK helpers + payloads
│   │       └── shelby.ts          # Shelby upload/fetch helpers
│   ├── .env.example               # Environment variable template
│   └── package.json
└── README.md
```

## Setup

### Prerequisites

- Node.js 18+
- npm
- [Petra Wallet](https://petra.app/) browser extension (Testnet mode)

### Install & Run

```bash
# 1. Clone and enter the project
cd WritePay/frontend

# 2. Copy environment config
cp .env.example .env.local
# Edit .env.local with your API keys (see .env.example for instructions)

# 3. Install dependencies
npm install --legacy-peer-deps

# 4. Run development server
npm run dev
# → http://localhost:3000

# 5. Production build
npm run build && npm start
```

### Smart Contract

The Move contract is already deployed on Aptos Testnet. To redeploy:

```bash
cd contracts
aptos move publish --named-addresses WritePay=default
```

## Environment Variables

| Variable | Purpose |
|----------|---------|
| `NEXT_PUBLIC_SHELBY_API_KEY` | Shelby Protocol API key for blob uploads |
| `NEXT_PUBLIC_APTOS_API_KEY` | Aptos fullnode API key |
| `ENCRYPTION_SECRET_KEY` | 32-byte hex key for AES-256-GCM key derivation |

## Security Model

1. **Content Encryption**: Articles are AES-256-GCM encrypted client-side before uploading to Shelby
2. **Payment Verification**: Server KMS verifies the Aptos transaction hash before releasing decryption keys
3. **On-Chain Enforcement**: 90/10 split is enforced in the Move contract — not bypassable
4. **Client Decryption**: Decryption happens exclusively in the reader's browser via Web Crypto API
