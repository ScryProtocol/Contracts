import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { formatEther, parseEther, parseUnits, MaxUint256 } from 'ethers';
import {
  getShardReadContract,
  getErc20ReadContract,
  buildShardWalletContract,
  switchWalletToShardNetwork,
  SHARD_ADDRESS,
  SHARD_CHAIN_NAME,
  SHARD_EXPLORER_ADDRESS_URL,
  ZERO_ADDRESS,
} from './payEthDao';
import {
  Coins, Flame, ShieldCheck, TrendingUp, Users, Wallet, ExternalLink,
  ChevronRight, ChevronDown, AlertCircle, Trophy, Gavel, Lock, Unlock,
  Check, X, Plus, Minus, Clock, ArrowUp, ArrowRight, Zap, Image as ImageIcon,
  Tag, Hammer, Loader2, Copy, Sparkles,
} from 'lucide-react';

/* ───────────────────────── helpers ───────────────────────── */

const INITIAL_AUCTION_DURATION = 7 * 24 * 3600;
const BID_EXTENSION_DURATION   = 24 * 3600;

const shortAddr = (a) => (a ? a.slice(0, 6) + '…' + a.slice(-4) : '');
const eqAddr    = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const explorerAddressUrl = (address) => {
  if (!address || SHARD_EXPLORER_ADDRESS_URL === '#') return '#';
  return `${SHARD_EXPLORER_ADDRESS_URL.split('/address/')[0]}/address/${address}`;
};

const fmtEth = (wei, maxDp = 3) => {
  if (wei == null) return '0';
  const n = Number(formatEther(wei));
  return n.toLocaleString(undefined, { maximumFractionDigits: maxDp });
};
const fmtPct = (num, den, dp = 1) => {
  if (!den || den === 0n) return '0.0';
  return ((Number(num) / Number(den)) * 100).toFixed(dp);
};
const fmtCountdown = (ts) => {
  if (!ts || ts === 0n) return null;
  const r = Number(ts) - Math.floor(Date.now() / 1000);
  if (r <= 0) return 'Ended';
  const d = Math.floor(r / 86400);
  const h = Math.floor((r % 86400) / 3600);
  const m = Math.floor((r % 3600) / 60);
  const s = r % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
};
const relTime = (ts) => {
  const diff = Math.floor(Date.now() / 1000) - Number(ts);
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
};

// Contract math: effective = value * totalDeposited / (totalDeposited - locked)
const effectiveBid = (value, locked, total) => {
  if (!value || value === 0n) return 0n;
  if (!total || total === 0n) return value;
  const denom = total - locked;
  if (denom <= 0n) return value;
  return (value * total) / denom;
};
const requiredMsgValue = (effective, locked, total) => {
  if (!effective || effective === 0n) return 0n;
  if (!total || total === 0n) return effective;
  const denom = total - locked;
  if (denom <= 0n) return effective;
  return (effective * denom + total - 1n) / total; // ceil
};

/* ───────────────────────── primitives ───────────────────────── */

const B4 = 'border-4 border-black';
const B3 = 'border-[3px] border-black';
const B2 = 'border-2 border-black';
const SHADOW   = 'shadow-[6px_6px_0_0_#000]';
const SHADOW_L = 'shadow-[10px_10px_0_0_#000]';
const SHADOW_X = 'shadow-[14px_14px_0_0_#000]';

const Press = 'active:translate-x-[3px] active:translate-y-[3px] active:shadow-none transition-[transform,box-shadow]';

const TabButton = ({ children, active, onClick }) => (
  <button
    onClick={onClick}
    className={`flex-1 py-4 font-black uppercase text-sm md:text-base border-r-4 last:border-r-0 border-black transition-colors tracking-wide ${
      active ? 'bg-black text-[#FFDE00]' : 'bg-white hover:bg-[#F5F1E8]'
    }`}
  >
    {children}
  </button>
);

const StatCard = ({ label, value, icon, color, hint }) => (
  <div className={`bg-white ${B4} ${SHADOW} p-4 flex flex-col gap-2`}>
    <div className="flex items-center gap-2 font-black uppercase text-[10px] tracking-widest">
      <div style={{ backgroundColor: color }} className={`p-1 ${B2} text-black`}>{icon}</div>
      {label}
    </div>
    <div className="text-2xl font-black font-mono tracking-tight truncate">{value}</div>
    {hint && <div className="text-[10px] font-bold uppercase opacity-60 tracking-wider">{hint}</div>}
  </div>
);

const FeatureBox = ({ title, desc }) => (
  <div className={`${B4} p-3 flex items-start gap-2 bg-white`}>
    <ChevronRight size={18} strokeWidth={3} className="mt-[3px] shrink-0" />
    <div className="min-w-0">
      <p className="font-black uppercase text-sm leading-tight">{title}</p>
      <p className="text-[11px] font-medium text-black/70 mt-1 leading-snug">{desc}</p>
    </div>
  </div>
);

const BrutalButton = ({ children, onClick, disabled, variant = 'primary', size = 'md', className = '' }) => {
  const variants = {
    primary: 'bg-black text-white hover:bg-[#FF007F]',
    ghost:   'bg-white text-black hover:bg-[#F5F1E8]',
    ice:     'bg-[#00F5FF] text-black hover:bg-white',
    hot:     'bg-[#FF007F] text-white hover:bg-black',
    yolk:    'bg-[#FFDE00] text-black hover:bg-white',
  };
  const sizes = {
    sm: `px-4 py-2 text-xs ${SHADOW}`,
    md: `px-6 py-3 text-sm ${SHADOW}`,
    lg: `px-8 py-4 text-lg ${SHADOW}`,
  };
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`${B4} ${variants[variant]} ${sizes[size]} ${Press} font-black uppercase tracking-wide inline-flex items-center justify-center gap-2 ${disabled ? 'opacity-40 cursor-not-allowed' : ''} ${className}`}
    >
      {children}
    </button>
  );
};

const ProgressBar = ({ value, total, label }) => {
  const pct = total > 0n ? Math.min(100, (Number(value) / Number(total)) * 100) : 0;
  return (
    <div className={`h-12 w-full bg-black p-1 ${B4}`}>
      <div className="h-full bg-white relative overflow-hidden">
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.7 }}
          className="h-full bg-[#FF007F] border-r-4 border-black"
        />
        <div className="absolute inset-0 flex items-center justify-center font-black mix-blend-difference text-white tracking-widest text-sm">
          {label ?? `${pct.toFixed(1)}% COMPLETE`}
        </div>
      </div>
    </div>
  );
};

const phaseChipMeta = {
  NOT_LISTED:    { label: 'UNLISTED',  bg: '#FFFFFF', dot: '#999999' },
  DEPOSIT_EMPTY: { label: 'OPEN',      bg: '#00F5FF', dot: '#00AA00' },
  DEPOSIT:       { label: 'FILLING',   bg: '#00F5FF', dot: '#CC0000' },
  FUNDED:        { label: 'FUNDED',    bg: '#FFDE00', dot: '#000000' },
  AUCTION_LIVE:  { label: 'AUCTION',   bg: '#FF007F', dot: '#FFDE00' },
  AUCTION_EXT:   { label: 'EXTENDED',  bg: '#FF007F', dot: '#FFDE00' },
  AUCTION_ENDED: { label: 'SETTLE',    bg: '#FFDE00', dot: '#000000' },
  SOLD:          { label: 'SETTLED',   bg: '#FFDE00', dot: '#000000' },
};

const StatusChip = ({ phase }) => {
  const m = phaseChipMeta[phase] || phaseChipMeta.NOT_LISTED;
  return (
    <div style={{ background: m.bg }} className={`${B3} px-3 py-1.5 inline-flex items-center gap-2 font-black uppercase text-xs tracking-widest`}>
      <span style={{ background: m.dot }} className="w-2.5 h-2.5 rounded-full animate-[pulsedot_1.4s_ease-in-out_infinite]" />
      {m.label}
    </div>
  );
};

const Marquee = ({ items }) => {
  const content = items.filter(Boolean).join(' ◆ ');
  return (
    <div className={`overflow-hidden bg-black ${B4} text-[#FFDE00] font-mono text-xs font-bold tracking-widest`}>
      <div className="py-2 flex whitespace-nowrap animate-[marquee_22s_linear_infinite]">
        <span className="px-6 shrink-0">{content} ◆ {content} ◆ {content}</span>
        <span className="px-6 shrink-0">{content} ◆ {content} ◆ {content}</span>
      </div>
    </div>
  );
};

// Deterministic avatar color from address bytes
const AVATAR_COLORS = ['#FF007F', '#00F5FF', '#FFDE00', '#000000', '#F5F1E8'];
const avatarColor = (addr) => {
  if (!addr) return '#000';
  const n = parseInt(addr.slice(-4), 16);
  return AVATAR_COLORS[n % AVATAR_COLORS.length];
};

const ContributorStrip = ({ depositors, label = 'depositors' }) => {
  if (!depositors || depositors.length === 0) {
    return (
      <div className="flex items-center gap-2">
        <span className="text-[11px] font-black uppercase tracking-widest opacity-60">
          No {label} yet
        </span>
      </div>
    );
  }
  const shown = depositors.slice(0, 5);
  const extra = Math.max(0, depositors.length - shown.length);
  return (
    <div className="flex items-center gap-2">
      <div className="flex -space-x-2">
        {shown.map((a, i) => (
          <div
            key={a + i}
            style={{ background: avatarColor(a) }}
            className={`${B2} w-7 h-7`}
            title={a}
          />
        ))}
      </div>
      <span className="text-[11px] font-black uppercase tracking-widest opacity-70">
        {extra > 0 ? `+${extra.toLocaleString()} ${label}` : `${depositors.length} ${label}`}
      </span>
    </div>
  );
};

/* ───────────────────────── NFT preview ───────────────────────── */

const NFTPreview = ({ phase }) => {
  const sold = phase === 'SOLD';
  const c1 = sold ? '#FFDE00' : '#00F5FF';
  const c2 = sold ? '#FFDE00' : '#FF007F';
  const c3 = sold ? '#FFFFFF' : '#FFDE00';

  const statusText = {
    NOT_LISTED:    'SHARD • AWAITING LIST',
    DEPOSIT_EMPTY: 'SHARD • OPEN FOR DEPOSITS',
    DEPOSIT:       'SHARD • FILLING',
    FUNDED:        'SHARD • FUNDED • AUCTION PENDING',
    AUCTION_LIVE:  'SHARD • AUCTION LIVE',
    AUCTION_EXT:   'SHARD • BID EXTENDED +1D',
    AUCTION_ENDED: 'SHARD • AWAITING SETTLE',
    SOLD:          'SHARD • SETTLED • CLAIMS OPEN',
  }[phase] || 'SHARD';

  return (
    <svg viewBox="0 0 200 200" className="w-full h-full" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <pattern id="brutal-grid" width="20" height="20" patternUnits="userSpaceOnUse">
          <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#000" strokeWidth="2" opacity="0.1" />
        </pattern>
        <style>{`
          .bf { animation: bf 4s ease-in-out infinite; transform-origin: center; }
          .bs { animation: bs 12s linear infinite; transform-origin: 165px 40px; }
          .bp { animation: bp 1.5s ease-in-out infinite alternate; transform-origin: 30px 140px; }
          @keyframes bf { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-12px); } }
          @keyframes bs { 100% { transform: rotate(360deg); } }
          @keyframes bp { 0% { transform: scale(1) rotate(-15deg); } 100% { transform: scale(1.1) rotate(5deg); } }
        `}</style>
      </defs>
      <rect width="200" height="200" fill="url(#brutal-grid)" />
      <g transform="rotate(-5 100 185)">
        <rect x="-50" y="165" width="300" height="30" fill="#000" />
        <text x="12" y="186" fontFamily="'JetBrains Mono', monospace" fontWeight="800" fontSize="12" fill="#FFDE00" letterSpacing="0.5">
          {statusText} • {statusText}
        </text>
      </g>
      <g className="bs">
        <polygon points="169,19 174,34 189,39 174,44 169,59 164,44 149,39 164,34" fill="#000" />
        <polygon points="165,15 170,30 185,35 170,40 165,55 160,40 145,35 160,30" fill={c1} stroke="#000" strokeWidth="3" />
      </g>
      <g className="bp">
        <rect x="19" y="129" width="24" height="24" fill="#000" />
        <rect x="15" y="125" width="24" height="24" fill={c2} stroke="#000" strokeWidth="3" />
      </g>
      <g className="bf">
        <polygon points="108,46 148,96 108,136 68,96" fill="#000" />
        <polygon points="108,144 148,114 108,184 68,114" fill="#000" />
        <polygon points="100,40 140,90 100,130" fill={c1} stroke="#000" strokeWidth="4" />
        <polygon points="100,40 60,90 100,130" fill="#FFFFFF" stroke="#000" strokeWidth="4" />
        <polygon points="100,138 140,108 100,178" fill={c2} stroke="#000" strokeWidth="4" />
        <polygon points="100,138 60,108 100,178" fill={c3} stroke="#000" strokeWidth="4" />
        <line x1="100" y1="40" x2="100" y2="130" stroke="#000" strokeWidth="4" />
        <line x1="100" y1="138" x2="100" y2="178" stroke="#000" strokeWidth="4" />
        <line x1="60" y1="90" x2="140" y2="90" stroke="#000" strokeWidth="4" />
      </g>
      {sold && (
        <g transform="rotate(-8 100 100)">
          <rect x="34" y="80" width="132" height="40" fill="#FFDE00" stroke="#000" strokeWidth="4" />
          <text x="100" y="109" textAnchor="middle" fontFamily="Archivo, sans-serif" fontWeight="900" fontSize="26" fill="#000" fontStyle="italic">SOLD</text>
        </g>
      )}
    </svg>
  );
};

/* ───────────────────────── panels ───────────────────────── */

const LeftPanel = ({ phase, state, account }) => {
  const { price, totalDeposited, highestBid, auctionEnd, saleProceeds, userSharesTotal, nftAddr, tokenId, nftCount, bidCount, contributorCount } = state;
  const inAuction = phase === 'AUCTION_LIVE' || phase === 'AUCTION_EXT';
  const countdown = fmtCountdown(auctionEnd);

  const primary = (() => {
    if (phase === 'SOLD') return { l: 'Sold For', v: `${fmtEth(saleProceeds)} ETH` };
    if (inAuction || phase === 'AUCTION_ENDED') return { l: 'Highest Bid', v: `${fmtEth(highestBid)} ETH` };
    return { l: 'List Price', v: `${fmtEth(price)} ETH` };
  })();

  return (
    <section className="space-y-5">
      <div className={`bg-white ${B4} ${SHADOW_L} overflow-hidden`}>
        <div className="relative aspect-square border-b-4 border-black bg-[#F5F1E8]">
          <NFTPreview phase={phase} />
          <div className="absolute top-3 left-3 bg-black text-white px-2.5 py-1 font-black text-[10px] uppercase tracking-widest font-mono">
            TOKEN #{tokenId != null ? tokenId.toString() : '—'}{nftCount > 1 ? ` +${nftCount - 1}` : ''}
          </div>
          <div className="absolute top-3 right-3">
            <StatusChip phase={phase} />
          </div>
        </div>

        <div className="p-5 border-b-4 border-black">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-2xl font-black uppercase italic tracking-tight leading-none truncate">
              {nftAddr ? shortAddr(nftAddr) : '—'}
            </h2>
            <p className="text-[10px] font-mono font-bold uppercase tracking-widest opacity-60 shrink-0">ERC-721</p>
          </div>
          <a
            href={explorerAddressUrl(nftAddr)}
            target="_blank" rel="noreferrer"
            className="text-xs font-bold uppercase tracking-widest opacity-60 mt-1 hover:underline inline-flex items-center gap-1"
          >
            View on Etherscan <ExternalLink size={10} />
          </a>

          <div className={`mt-4 grid grid-cols-2 gap-0 ${B3} divide-x-[3px] divide-black`}>
            <div className="p-3">
              <p className="text-[10px] font-bold uppercase opacity-60 tracking-widest">{primary.l}</p>
              <p className="text-xl font-black font-mono">{primary.v}</p>
            </div>
            <div className="p-3">
              <p className="text-[10px] font-bold uppercase opacity-60 tracking-widest">
                {inAuction ? 'Auction Ends' : phase === 'SOLD' ? 'Your Shares' : phase === 'AUCTION_ENDED' ? 'Auction' : 'Pool'}
              </p>
              <p className="text-xl font-black font-mono">
                {inAuction ? (countdown || '—')
                 : phase === 'SOLD' ? `${fmtEth(userSharesTotal)} Ξ`
                 : phase === 'AUCTION_ENDED' ? 'Ended'
                 : `${fmtEth(totalDeposited)} / ${fmtEth(price)}`}
              </p>
            </div>
          </div>
        </div>

        <div className="p-5 space-y-3">
          {(phase === 'DEPOSIT' || phase === 'DEPOSIT_EMPTY') && (
            <div className={`bg-[#00F5FF] ${B3} p-3 flex items-center gap-3`}>
              <ShieldCheck size={22} strokeWidth={2.5} />
              <p className="text-xs font-black uppercase tracking-wider leading-tight">100% withdrawal before fill</p>
            </div>
          )}
          {phase === 'FUNDED' && (
            <div className={`bg-[#FFDE00] ${B3} p-3 flex items-center gap-3`}>
              <Check size={22} strokeWidth={3} />
              <p className="text-xs font-black uppercase tracking-wider leading-tight">Funded — awaiting first offer (≥ 2× floor)</p>
            </div>
          )}
          {(phase === 'AUCTION_LIVE' || phase === 'AUCTION_EXT') && (
            <div className={`bg-[#FF007F] text-white ${B3} p-3 flex items-center gap-3`}>
              <Gavel size={22} strokeWidth={2.5} />
              <p className="text-xs font-black uppercase tracking-wider leading-tight">Auction live — +1d per bid</p>
            </div>
          )}
          {phase === 'AUCTION_ENDED' && (
            <div className={`bg-[#FFDE00] ${B3} p-3 flex items-center gap-3`}>
              <Hammer size={22} strokeWidth={2.5} />
              <p className="text-xs font-black uppercase tracking-wider leading-tight">Auction ended — anyone can settle</p>
            </div>
          )}
          {phase === 'SOLD' && (
            <div className={`bg-[#FFDE00] ${B3} p-3 flex items-center gap-3`}>
              <Trophy size={22} strokeWidth={2.5} />
              <p className="text-xs font-black uppercase tracking-wider leading-tight">Sold — pro-rata claims open</p>
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <StatCard
          label={inAuction || phase === 'AUCTION_ENDED' || phase === 'SOLD' ? 'Bids' : 'Contributors'}
          value={
            inAuction || phase === 'AUCTION_ENDED' || phase === 'SOLD'
              ? String(bidCount)
              : contributorCount.toLocaleString()
          }
          icon={inAuction || phase === 'AUCTION_ENDED' || phase === 'SOLD' ? <Gavel size={16} strokeWidth={3} /> : <Users size={16} strokeWidth={3} />}
          color="#FF007F"
          hint={inAuction || phase === 'AUCTION_ENDED' || phase === 'SOLD'
            ? `High ${fmtEth(highestBid)} Ξ`
            : `${fmtEth(totalDeposited)} / ${fmtEth(price)} Ξ`}
        />
        <StatCard
          label="Your Stake"
          value={account ? `${fmtEth(userSharesTotal)} Ξ` : '—'}
          hint={account ? `${fmtPct(userSharesTotal, price, 2)}% of pool` : 'Connect wallet'}
          icon={<Coins size={16} strokeWidth={3} />}
          color="#FFDE00"
        />
      </div>
    </section>
  );
};

const FundPanel = ({ phase, state, account, depositAmt, setDepositAmt, onDeposit, onWithdrawDeposit, txPending }) => {
  const { price, totalDeposited, userShares, depositors } = state;
  const isFunded = phase !== 'DEPOSIT' && phase !== 'DEPOSIT_EMPTY' && phase !== 'NOT_LISTED';
  const remaining = price > totalDeposited ? price - totalDeposited : 0n;
  const remainingEth = Number(formatEther(remaining));
  const canDeposit = (phase === 'DEPOSIT' || phase === 'DEPOSIT_EMPTY') && !!account;

  const quickAmounts = useMemo(() => {
    const priceEth = Number(formatEther(price || 0n));
    if (priceEth >= 10) return ['0.1', '0.5', '1', '5'];
    if (priceEth >= 1)  return ['0.05', '0.1', '0.25', '0.5'];
    return ['0.01', '0.05', '0.1', '0.25'];
  }, [price]);

  return (
    <div className="space-y-6">
      <div>
        <div className="flex justify-between mb-3 items-end flex-wrap gap-2">
          <h2 className="text-3xl md:text-4xl font-black uppercase italic tracking-tight leading-none">
            {isFunded ? 'Goal Reached' : 'Funding'}
          </h2>
          <span className="text-base md:text-lg font-black font-mono">
            {fmtEth(totalDeposited)} / {fmtEth(price)} ETH
          </span>
        </div>
        <ProgressBar
          value={totalDeposited}
          total={price}
          label={price > 0n ? `${fmtPct(totalDeposited, price)}% ${isFunded ? 'FILLED' : 'COMPLETE'}` : ''}
        />

        <div className="mt-3">
          <ContributorStrip depositors={depositors} label="depositors" />
        </div>
      </div>

      <div className={`bg-[#F5F1E8] ${B4} p-5 space-y-4`}>
        <div className="flex items-center justify-between">
          <label className="block text-base font-black uppercase tracking-wide">
            {isFunded ? 'Deposits Closed' : 'Contribute ETH'}
          </label>
          {!isFunded && (
            <span className="text-[10px] font-black uppercase tracking-widest font-mono opacity-60">
              {remainingEth.toFixed(3)} ETH remaining
            </span>
          )}
        </div>

        <div className="flex gap-3">
          <div className="relative flex-grow">
            <input
              type="number" step="any" min="0"
              value={depositAmt}
              onChange={(e) => setDepositAmt(e.target.value)}
              disabled={isFunded}
              placeholder={remainingEth.toFixed(3)}
              className={`w-full bg-white ${B4} p-4 text-2xl font-black font-mono focus:outline-none focus:bg-[#00F5FF] disabled:opacity-50`}
            />
            <span className="absolute right-4 top-1/2 -translate-y-1/2 font-black text-lg font-mono">ETH</span>
          </div>
          <BrutalButton
            onClick={onDeposit}
            disabled={!canDeposit || txPending || !depositAmt}
            variant="primary" size="lg"
            className="shrink-0"
          >
            {txPending ? <Loader2 size={18} className="animate-spin" /> : null}
            {!account ? 'Connect First' : txPending ? 'Sending…' : 'Deposit'}
          </BrutalButton>
        </div>

        {!isFunded && (
          <div className="flex gap-2 flex-wrap">
            {quickAmounts.map((a) => (
              <button
                key={a}
                onClick={() => setDepositAmt(a)}
                className={`${B3} bg-white px-3 py-1.5 text-xs font-black uppercase tracking-wider hover:bg-[#00F5FF] ${Press}`}
              >
                {a} ETH
              </button>
            ))}
            <button
              onClick={() => setDepositAmt(remainingEth.toString())}
              className={`${B3} bg-[#FFDE00] px-3 py-1.5 text-xs font-black uppercase tracking-wider hover:bg-[#FF007F] hover:text-white ${Press}`}
            >
              Fill remainder
            </button>
          </div>
        )}

        <p className="text-[11px] font-medium italic opacity-70 leading-snug">
          * Overflow is auto-refunded. If the {fmtEth(price, 0)} ETH goal isn't met, you can withdraw 100% of your ETH any time — no fees.
        </p>
      </div>

      {account && userShares > 0n && (
        <div className={`${B4} bg-[#00F5FF] p-4 flex items-center justify-between`}>
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest opacity-70">Your position</p>
            <p className="text-2xl font-black font-mono">{fmtEth(userShares)} ETH</p>
          </div>
          <div className="text-right">
            <p className="text-[10px] font-black uppercase tracking-widest opacity-70">Pool share</p>
            <p className="text-2xl font-black font-mono">{fmtPct(userShares, price, 2)}%</p>
          </div>
        </div>
      )}

      {!isFunded && account && userShares > 0n && (
        <BrutalButton onClick={onWithdrawDeposit} disabled={txPending} variant="ghost" size="md" className="w-full">
          {txPending && <Loader2 size={16} className="animate-spin" />}
          Withdraw my {fmtEth(userShares)} ETH deposit
        </BrutalButton>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
        <FeatureBox title="Fractional Shares" desc="Pro-rata ownership of the flip. Deposit any amount up to the list price." />
        <FeatureBox title="7-Day Auction" desc="Once funded, opens at 2× floor. Each bid extends the clock by 24h." />
        <FeatureBox title="Safety Hatch" desc="Pool not filling? Pull your ETH any time before it fills. Trustless." />
        <FeatureBox title="Pro-Rata Claim" desc="After settlement, claim your slice of the final sale by share." />
      </div>
    </div>
  );
};

const AuctionPanel = ({
  phase, state, account, bidAmt, setBidAmt, onOffer, onSettle, onWithdrawRefund, txPending,
}) => {
  const { price, totalDeposited, highestBid, highestBidder, auctionEnd, bidCount, bidHistory, minBidIncrement, userShares, userLocked, userPending } = state;
  const pending   = phase === 'FUNDED';
  const inAuction = phase === 'AUCTION_LIVE' || phase === 'AUCTION_EXT';
  const ended     = phase === 'AUCTION_ENDED';
  const sold      = phase === 'SOLD';
  const isWinner  = account && eqAddr(account, highestBidder);
  const extended  = phase === 'AUCTION_EXT';

  const floor = price * 2n;
  const minNextEffective = inAuction || ended || sold ? highestBid + minBidIncrement : floor;

  // Mirror the contract: on offer it locks the bidder's unlocked shares as
  // collateral and credits any prior pending bid, so effective collateral =
  // userLocked + userShares and the ETH that counts = msg.value + userPending.
  // A share-holder therefore needs less new ETH than a fresh bidder.
  const collateral = userLocked + userShares;
  const ownsAll = totalDeposited > 0n && collateral >= totalDeposited;
  const minNextActual = requiredMsgValue(minNextEffective, collateral, totalDeposited);
  const minNextMsgValue = ownsAll ? 0n : (minNextActual > userPending ? minNextActual - userPending : 0n);

  let bidValueWei = 0n;
  try { bidValueWei = bidAmt ? parseEther(bidAmt) : 0n; } catch {}
  const previewEffective = effectiveBid(bidValueWei + userPending, collateral, totalDeposited);
  const leverageX = collateral > 0n && totalDeposited > 0n
    ? Number(totalDeposited) / Math.max(1, Number(totalDeposited - collateral))
    : 1;

  const countdown = fmtCountdown(auctionEnd);

  const quickBids = useMemo(() => {
    const base = minNextMsgValue;
    if (base === 0n) return [];
    return [base, (base * 105n) / 100n, (base * 110n) / 100n, (base * 125n) / 100n];
  }, [minNextMsgValue]);

  const canOffer = (pending || inAuction) && !!account;
  const canPullRefund = userPending > 0n && !isWinner;

  return (
    <div className="space-y-6">
      <div>
        <div className="flex justify-between mb-3 items-end flex-wrap gap-2">
          <h2 className="text-3xl md:text-4xl font-black uppercase italic tracking-tight leading-none">
            {pending ? 'Awaiting First Offer' : ended ? 'Auction Ended' : sold ? 'Auction Settled' : 'Auction Live'}
          </h2>
          {!pending && (
            <span className="text-base md:text-lg font-black font-mono bg-black text-[#00F5FF] px-3 py-1">
              {bidCount} {bidCount === 1 ? 'BID' : 'BIDS'}
            </span>
          )}
        </div>

        <div className={`${B4} bg-black text-[#FFDE00] font-mono p-4 flex items-center justify-between`}>
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-[#00F5FF]">
              {pending ? 'Needs 2× floor to start' : ended ? 'Auction ended' : extended ? 'Auction extended +24h' : 'Auction ends in'}
            </p>
            <p className="text-4xl font-black tabular-nums mt-1">
              {pending ? `${fmtEth(floor)} ETH` : (countdown ?? '—')}
            </p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <p className="text-[10px] font-black uppercase tracking-widest text-[#00F5FF]">Highest bid</p>
            <p className="text-4xl font-black tabular-nums text-[#FF007F]">
              {pending ? '—' : `${fmtEth(highestBid)} Ξ`}
            </p>
            {(inAuction || ended || sold) && (
              <p className="text-[10px] font-bold opacity-70">
                by {shortAddr(highestBidder)}{isWinner ? ' (you)' : ''}
              </p>
            )}
          </div>
        </div>

        {extended && (
          <div className={`mt-2 bg-[#FF007F] text-white ${B3} px-3 py-2 font-black uppercase text-xs tracking-widest flex items-center gap-2`}>
            <Zap size={16} strokeWidth={3} />
            Clock extended on last bid
          </div>
        )}
      </div>

      {(pending || inAuction) && (
        <div className={`bg-[#F5F1E8] ${B4} p-5 space-y-4`}>
          <div className="flex items-center justify-between">
            <label className="block text-base font-black uppercase tracking-wide">
              {pending ? 'Open The Auction' : 'Raise The Bid'}
            </label>
            <span className="text-[10px] font-black uppercase tracking-widest font-mono opacity-60">
              Min: {fmtEth(minNextMsgValue)} ETH
            </span>
          </div>

          <div className="flex gap-3">
            <div className="relative flex-grow">
              <input
                type="number" step="any" min="0"
                value={bidAmt}
                onChange={(e) => setBidAmt(e.target.value)}
                placeholder={fmtEth(minNextMsgValue)}
                className={`w-full bg-white ${B4} p-4 text-2xl font-black font-mono focus:outline-none focus:bg-[#00F5FF]`}
              />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 font-black text-lg font-mono">ETH</span>
            </div>
            <BrutalButton
              onClick={onOffer}
              disabled={!canOffer || txPending || !bidAmt}
              variant="primary" size="lg" className="shrink-0"
            >
              {txPending ? <Loader2 size={18} className="animate-spin" /> : <Gavel size={18} strokeWidth={3} />}
              {pending ? 'Open Bid' : 'Raise'}
            </BrutalButton>
          </div>

          {quickBids.length > 0 && (
            <div className="flex gap-2 flex-wrap">
              {quickBids.map((v, i) => (
                <button
                  key={i}
                  onClick={() => setBidAmt(formatEther(v))}
                  className={`${B3} bg-white px-3 py-1.5 text-xs font-black uppercase tracking-wider hover:bg-[#00F5FF] ${Press}`}
                >
                  {fmtEth(v, 3)} ETH
                </button>
              ))}
            </div>
          )}

          <div className={`bg-white ${B3} p-3 text-sm font-bold space-y-1`}>
            <div className="flex justify-between">
              <span className="opacity-60">You send</span>
              <span className="font-mono">{fmtEth(bidValueWei)} ETH</span>
            </div>
            {collateral > 0n && (
              <>
                <div className="flex justify-between">
                  <span className="opacity-60">Share leverage</span>
                  <span className="font-mono text-[#FF007F]">×{leverageX.toFixed(2)}</span>
                </div>
                <div className="flex justify-between pt-1 border-t-2 border-black">
                  <span>Effective bid</span>
                  <span className="font-mono text-[#FF007F]">{fmtEth(previewEffective)} ETH</span>
                </div>
              </>
            )}
            <div className="flex justify-between pt-1 border-t-2 border-black">
              <span>Must beat</span>
              <span className="font-mono">{fmtEth(minNextEffective)} ETH effective</span>
            </div>
          </div>

          <p className="text-[11px] font-medium italic opacity-70 leading-snug">
            * Placing a bid locks any shares you hold as collateral. If outbid, you can reclaim both your ETH and your shares.
          </p>
        </div>
      )}

      {ended && (
        <div className={`bg-[#FFDE00] ${B4} ${SHADOW} p-6 space-y-4`}>
          <h3 className="text-2xl font-black uppercase">Ready To Settle</h3>
          <p className="font-bold">
            Anyone can settle to transfer the NFT to{' '}
            <span className="text-[#FF007F]">{shortAddr(highestBidder)}</span> and lock in {fmtEth(highestBid)} ETH proceeds.
          </p>
          <BrutalButton onClick={onSettle} disabled={txPending} variant="primary" size="lg" className="w-full">
            {txPending && <Loader2 size={18} className="animate-spin" />}
            <Hammer size={18} strokeWidth={3} /> Settle Auction
          </BrutalButton>
        </div>
      )}

      {canPullRefund && (
        <div className={`bg-[#00F5FF] ${B4} p-5 space-y-3`}>
          <div className="flex items-center gap-2">
            <Unlock size={20} strokeWidth={2.5} />
            <h3 className="text-lg font-black uppercase">You Were Outbid</h3>
          </div>
          <p className="font-bold text-sm">
            Pull back <span className="text-[#FF007F] font-mono">{fmtEth(userPending)} ETH</span> and unlock your shares.
          </p>
          <BrutalButton onClick={onWithdrawRefund} disabled={txPending} variant="primary" size="md" className="w-full">
            {txPending && <Loader2 size={16} className="animate-spin" />}
            Withdraw Refund
          </BrutalButton>
        </div>
      )}

      <div className={`${B4} bg-white`}>
        <div className="bg-black text-[#FFDE00] px-4 py-2 font-black uppercase text-xs tracking-widest font-mono flex justify-between">
          <span>Bid Ladder</span>
          <span className="text-[#00F5FF]">floor: {fmtEth(floor)} ETH</span>
        </div>
        {bidHistory.length === 0 ? (
          <div className="p-8 text-center">
            <p className="font-black uppercase text-sm opacity-60 tracking-widest">No bids yet</p>
            <p className="text-[11px] font-mono opacity-50 mt-1">Be the first to open the auction at 2× floor</p>
          </div>
        ) : (
          <ul className="divide-y-4 divide-black">
            {bidHistory.map((b, i) => (
              <li key={`${b.tx}-${i}`} className={`flex items-center justify-between px-4 py-3 ${i === 0 ? 'bg-[#FFDE00]' : 'bg-white'}`}>
                <div className="flex items-center gap-3">
                  <span className={`${B2} w-7 h-7 flex items-center justify-center text-[11px] font-black font-mono ${i === 0 ? 'bg-[#FF007F] text-white' : 'bg-[#F5F1E8] text-black'}`}>
                    {i === 0 ? '▲' : bidHistory.length - i}
                  </span>
                  <span className="font-mono text-xs font-bold">
                    {shortAddr(b.bidder)}{eqAddr(b.bidder, account) ? ' (you)' : ''}
                  </span>
                </div>
                <div className="flex items-center gap-4">
                  <span className="text-[10px] font-mono opacity-60">{b.when}</span>
                  <span className="font-black font-mono text-base">{fmtEth(b.amount)} Ξ</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

const Row = ({ label, value }) => (
  <div className="flex items-center justify-between px-4 py-3">
    <span className="text-[11px] font-black uppercase tracking-widest opacity-60">{label}</span>
    <span className="text-sm font-black font-mono">{value}</span>
  </div>
);

const ClaimPanel = ({ phase, state, account, onClaim, onWithdrawRefund, onWithdrawDeposit, txPending }) => {
  const { price, highestBid, highestBidder, saleProceeds, userShares, userLocked, userPending, settledAtBlock } = state;
  const sold = phase === 'SOLD';
  const isWinner = account && eqAddr(account, highestBidder);

  const myPayout   = sold && price > 0n ? (saleProceeds * userShares) / price : 0n;
  const profit     = sold && userShares > 0n ? myPayout - userShares : 0n;
  const multiplier = sold && userShares > 0n ? Number(formatEther(myPayout)) / Number(formatEther(userShares)) : 0;

  if (!sold) {
    const canEarlyWithdraw = (phase === 'DEPOSIT' || phase === 'DEPOSIT_EMPTY') && userShares > 0n;
    return (
      <div className="py-10 flex flex-col items-center text-center space-y-4 px-6">
        <div className={`bg-black p-5 text-[#FFDE00] ${B4}`}>
          <Lock size={56} strokeWidth={2.5} />
        </div>
        <h3 className="text-2xl font-black uppercase italic tracking-tight">Claims Locked</h3>
        <p className="max-w-sm font-bold text-sm opacity-70 leading-snug">
          Pro-rata claims unlock after the auction settles. You can withdraw your deposit any time before the pool fills.
        </p>
        <div className="grid grid-cols-2 gap-3 w-full max-w-md mt-4">
          <div className={`${B3} bg-white p-3 text-left`}>
            <p className="text-[10px] font-black uppercase tracking-widest opacity-60">Your deposits</p>
            <p className="text-xl font-black font-mono">{fmtEth(userShares)} Ξ</p>
          </div>
          <div className={`${B3} bg-white p-3 text-left`}>
            <p className="text-[10px] font-black uppercase tracking-widest opacity-60">Pool share</p>
            <p className="text-xl font-black font-mono">{fmtPct(userShares, price, 2)}%</p>
          </div>
        </div>
        {canEarlyWithdraw && (
          <BrutalButton onClick={onWithdrawDeposit} disabled={txPending} variant="primary" size="md" className="mt-4 w-full max-w-md">
            {txPending && <Loader2 size={16} className="animate-spin" />}
            <Unlock size={16} strokeWidth={3} /> Withdraw my {fmtEth(userShares)} ETH deposit
          </BrutalButton>
        )}
        {userPending > 0n && !isWinner && (
          <BrutalButton onClick={onWithdrawRefund} disabled={txPending} variant="primary" size="md" className="mt-2 w-full max-w-md">
            {txPending && <Loader2 size={16} className="animate-spin" />}
            <Unlock size={16} strokeWidth={3} /> Withdraw outbid refund ({fmtEth(userPending)} ETH)
          </BrutalButton>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="flex justify-between mb-3 items-end flex-wrap gap-2">
          <h2 className="text-3xl md:text-4xl font-black uppercase italic tracking-tight leading-none">Claim Proceeds</h2>
          <span className="text-base md:text-lg font-black font-mono px-3 py-1 bg-[#FFDE00]">
            FINAL: {fmtEth(saleProceeds)} Ξ
          </span>
        </div>

        <div className={`${B4} p-5 bg-[#FFDE00]`}>
          <p className="text-[10px] font-black uppercase tracking-widest opacity-70">You will receive</p>
          <p className="text-6xl md:text-7xl font-black font-mono leading-none mt-1">
            {fmtEth(myPayout)}
            <span className="text-2xl ml-2 opacity-60">ETH</span>
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <div className={`${B3} bg-white px-3 py-2`}>
              <p className="text-[10px] font-black uppercase tracking-widest opacity-60">Deposited</p>
              <p className="font-black font-mono">{fmtEth(userShares)} Ξ</p>
            </div>
            <div className={`${B3} bg-[#FF007F] text-white px-3 py-2`}>
              <p className="text-[10px] font-black uppercase tracking-widest opacity-80">Profit</p>
              <p className="font-black font-mono">+{fmtEth(profit)} Ξ</p>
            </div>
            <div className={`${B3} bg-black text-[#FFDE00] px-3 py-2`}>
              <p className="text-[10px] font-black uppercase tracking-widest opacity-80">Multiplier</p>
              <p className="font-black font-mono">{multiplier.toFixed(2)}×</p>
            </div>
          </div>
        </div>
      </div>

      {userShares > 0n && (
        <BrutalButton onClick={onClaim} disabled={txPending} variant="hot" size="lg" className="w-full">
          {txPending ? <Loader2 size={20} className="animate-spin" /> : <Trophy size={20} strokeWidth={2.5} />}
          Claim {fmtEth(myPayout)} ETH
        </BrutalButton>
      )}

      {userShares === 0n && userLocked > 0n && isWinner && (
        <div className={`bg-[#FFDE00] ${B4} p-5`}>
          <div className="flex items-center gap-2 mb-2">
            <Trophy size={22} strokeWidth={2.5} />
            <h3 className="text-xl font-black uppercase">You Won The NFT</h3>
          </div>
          <p className="font-bold text-sm">
            Your shares were spent as part of your winning bid. The NFT is yours.
          </p>
        </div>
      )}

      {userPending > 0n && !isWinner && (
        <BrutalButton onClick={onWithdrawRefund} disabled={txPending} variant="primary" size="md" className="w-full">
          {txPending && <Loader2 size={16} className="animate-spin" />}
          <Unlock size={16} strokeWidth={3} /> Withdraw outbid refund ({fmtEth(userPending)} ETH)
        </BrutalButton>
      )}

      <div className={`${B4} bg-white`}>
        <div className="bg-black text-[#FFDE00] px-4 py-2 font-black uppercase text-xs tracking-widest font-mono">Sale Summary</div>
        <dl className="divide-y-4 divide-black">
          <Row label="Winning bidder" value={shortAddr(highestBidder)} />
          <Row label="Final bid" value={`${fmtEth(saleProceeds)} ETH`} />
          <Row label="Total shares" value={`${fmtEth(price)} ETH`} />
          <Row
            label="Pool multiplier"
            value={`${price > 0n ? (Number(formatEther(saleProceeds)) / Number(formatEther(price))).toFixed(3) : '—'}×`}
          />
          {settledAtBlock && <Row label="Settled at block" value={`#${settledAtBlock}`} />}
        </dl>
      </div>
    </div>
  );
};

const Step = ({ n, label, done, active, subtitle }) => (
  <li className={`flex items-start gap-3 px-4 py-3 ${active ? 'bg-[#FFDE00]' : 'bg-white'}`}>
    <span className={`${B2} w-7 h-7 flex items-center justify-center text-[11px] font-black font-mono shrink-0 ${done ? 'bg-black text-[#FFDE00]' : active ? 'bg-[#FF007F] text-white' : 'bg-white text-black'}`}>
      {done ? '✓' : n}
    </span>
    <div className="flex-grow">
      <p className="font-black uppercase text-sm tracking-wide leading-tight">{label}</p>
      {subtitle && <p className="text-[11px] font-mono opacity-60 mt-0.5">{subtitle}</p>}
    </div>
  </li>
);

const SellerPanel = ({ phase, state, account, onList, txPending }) => {
  const { price, totalDeposited, highestBid, bidCount, listed, sold, auctionStarted } = state;
  const isFunded = phase !== 'NOT_LISTED' && phase !== 'DEPOSIT' && phase !== 'DEPOSIT_EMPTY';

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-3xl md:text-4xl font-black uppercase italic tracking-tight leading-none">Seller Console</h2>
        <p className="text-xs font-mono font-bold uppercase tracking-widest opacity-60 mt-2">
          {account ? shortAddr(account) : '—'} · owner
        </p>
      </div>

      <div className={`${B4} p-5 ${isFunded ? 'bg-[#FFDE00]' : 'bg-white'}`}>
        <p className="text-[10px] font-black uppercase tracking-widest opacity-70">
          {isFunded ? 'You received' : 'Target payout'}
        </p>
        <p className="text-6xl font-black font-mono leading-none mt-1">
          {fmtEth(price, 0)}
          <span className="text-2xl ml-2 opacity-60">ETH</span>
        </p>
        {isFunded && (
          <div className="mt-4 flex items-center gap-2 text-xs font-black uppercase tracking-widest">
            <Check size={18} strokeWidth={3} />
            <span>Paid out on fill</span>
          </div>
        )}
      </div>

      {!listed && (
        <div className={`${B4} bg-[#F5F1E8] p-5 space-y-4`}>
          <h3 className="text-lg font-black uppercase tracking-wide">Approve & List</h3>
          <p className="text-sm font-bold opacity-70 leading-snug">
            The NFT contract and token ID were fixed at deployment. To list, first approve this contract on the NFT collection, then call <code className="bg-black text-[#FFDE00] px-1">list()</code>.
          </p>
          <BrutalButton onClick={onList} disabled={txPending} variant="primary" size="md" className="w-full">
            {txPending && <Loader2 size={16} className="animate-spin" />}
            <Tag size={16} strokeWidth={3} /> List for {fmtEth(price, 0)} ETH
          </BrutalButton>
          <p className="text-[11px] font-medium italic opacity-70 leading-snug">
            * Ensure you've already called <code className="bg-black text-[#FFDE00] px-1">approve</code> or <code className="bg-black text-[#FFDE00] px-1">setApprovalForAll</code> on the NFT contract.
          </p>
        </div>
      )}

      <div className={`${B4} bg-white`}>
        <div className="bg-black text-[#FFDE00] px-4 py-2 font-black uppercase text-xs tracking-widest font-mono">Lifecycle</div>
        <ol className="divide-y-4 divide-black">
          <Step n="1" label="NFT Listed" done={listed} active={!listed} />
          <Step
            n="2"
            label={`Pool filled at ${fmtEth(price, 0)} ETH`}
            done={isFunded}
            active={listed && !isFunded}
            subtitle={!isFunded ? `${fmtEth(totalDeposited)} / ${fmtEth(price)} ETH` : 'Funds delivered'}
          />
          <Step
            n="3"
            label="Auction opened (≥ 2× floor)"
            done={auctionStarted}
            active={phase === 'FUNDED'}
            subtitle={auctionStarted ? `${bidCount} bid${bidCount === 1 ? '' : 's'}` : phase === 'FUNDED' ? 'Awaiting first bidder' : null}
          />
          <Step
            n="4"
            label="Settled to winner"
            done={sold}
            active={phase === 'AUCTION_LIVE' || phase === 'AUCTION_EXT' || phase === 'AUCTION_ENDED'}
            subtitle={sold ? `${fmtEth(highestBid)} ETH to pool` : null}
          />
        </ol>
      </div>

      <div className={`${B4} bg-white`}>
        <div className="bg-black text-[#FFDE00] px-4 py-2 font-black uppercase text-xs tracking-widest font-mono">Contract State</div>
        <dl className="divide-y-4 divide-black">
          <Row label="listed" value={String(listed)} />
          <Row label="funded" value={String(isFunded)} />
          <Row label="auctionStarted" value={String(auctionStarted)} />
          <Row label="sold" value={String(sold)} />
          <Row label="totalDeposited" value={`${fmtEth(totalDeposited)} ETH`} />
          <Row label="highestBid" value={`${fmtEth(highestBid)} ETH`} />
        </dl>
      </div>
    </div>
  );
};

// BROWSE — discovery view of multiple flippable NFTs across the protocol.
const POOLS = [
  { id: 'pay-eth',     name: 'PAY.ETH',         coll: 'ENS · Registry',     tid: '00742', goal: 1500, raised: 442.65, contribs: 1248, phase: 'partial', accent: '#FF007F' },
  { id: 'punk-7804',   name: 'CRYPTOPUNK #7804', coll: 'Punks · Wrapped',    tid: '7804',  goal: 4200, raised: 4200,   contribs: 2104, phase: 'auction', accent: '#00F5FF', highBid: 9100, ends: '4d 02h' },
  { id: 'bayc-3215',   name: 'BAYC #3215',       coll: 'Bored Ape YC',       tid: '3215',  goal: 38,   raised: 38,     contribs: 312,  phase: 'sold',    accent: '#FFDE00', highBid: 92 },
  { id: 'azuki-1029',  name: 'AZUKI #1029',      coll: 'Azuki Genesis',      tid: '1029',  goal: 6.4,  raised: 6.4,    contribs: 184,  phase: 'funded',  accent: '#FF007F' },
  { id: 'pudgy-2244',  name: 'PUDGY #2244',      coll: 'Pudgy Penguins',     tid: '2244',  goal: 18,   raised: 4.2,    contribs: 47,   phase: 'partial', accent: '#00F5FF' },
  { id: 'milady-9921', name: 'MILADY #9921',     coll: 'Milady Maker',       tid: '9921',  goal: 2.1,  raised: 0.6,    contribs: 12,   phase: 'failed',  accent: '#999999' },
];

function BrowsePools({ onPick }) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-3xl md:text-4xl font-black uppercase italic tracking-tight leading-none">Browse Pools</h2>
        <p className="text-xs font-mono font-bold uppercase tracking-widest opacity-60 mt-2">Active flips across the protocol · {POOLS.length} pools</p>
      </div>
<ListNFTForm onList={(data) => console.log('List NFT', data)} />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {POOLS.map(p => {
          const pct = Math.min(100, (p.raised / p.goal) * 100);
          const inAuction = p.phase === 'auction';
          const sold = p.phase === 'sold';
          const failed = p.phase === 'failed';
          return (
            <button key={p.id} onClick={() => onPick && onPick(p)} className="text-left b4 bg-white border-4 border-black group">
              <div className="aspect-[2/1] relative bg-bone border-b-4 border-black overflow-hidden">
                <div style={{ background: p.accent }} className="absolute inset-0 opacity-30" />
                <div className="absolute inset-0 flex items-center justify-center">
                  <div style={{ background: p.accent }} className="b3 w-20 h-20 rotate-45" />
                </div>
                <div className="absolute top-2 left-2 bg-black text-white px-2 py-0.5 font-mono font-black text-[9px] uppercase tracking-widest">
                  #{p.tid}
                </div>
                <div className="absolute top-2 right-2"><StatusChip phase={p.phase} /></div>
              </div>
              <div className="p-4 space-y-3">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-widest opacity-60">{p.coll}</p>
                  <p className="text-xl font-black uppercase italic tracking-tight leading-none mt-0.5 truncate">{p.name}</p>
                </div>
                <div className="flex items-end justify-between gap-3 font-mono">
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-widest opacity-60">
                      {sold ? 'Sold for' : inAuction ? 'High bid' : failed ? 'Goal' : 'Raised'}
                    </p>
                    <p className="text-lg font-black">
                      {sold || inAuction ? `${p.highBid} Ξ` : `${p.raised} / ${p.goal} Ξ`}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[9px] font-black uppercase tracking-widest opacity-60">
                      {inAuction ? 'Ends' : 'Contribs'}
                    </p>
                    <p className="text-lg font-black">{inAuction ? p.ends : p.contribs.toLocaleString()}</p>
                  </div>
                </div>
                {!inAuction && !sold && (
                  <div className="h-2 bg-black p-[2px]">
                    <div style={{ width: `${pct}%`, background: p.accent }} className="h-full" />
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>

      <p className="text-[10px] font-mono italic opacity-50 text-center">Any ERC-721 can be flipped. Sellers list via the Seller Console.</p>
    </div>
  );
}
function ListNFTForm({ onList }) {
  const [addr, setAddr] = React.useState('0x57f1…BAc6');
  const [tid, setTid] = React.useState('00742');
  const [price, setPrice] = React.useState('1500');
  const valid = addr.length > 6 && tid.length > 0 && parseFloat(price) > 0;

  return (
    <div className="border-4 border-black p-6 space-y-6">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-black uppercase tracking-wide">List Any NFT</h3>
        <span className="text-[10px] font-mono font-black uppercase tracking-widest opacity-60">ERC-721</span>
      </div>
      <div className="space-y-3">
        <Field label="NFT Contract">
          <input value={addr} onChange={e => setAddr(e.target.value)} placeholder="0x…"
            className="w-full bg-white border-2 border-black p-3 font-mono font-bold text-sm focus:outline-none focus:bg-ice" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Token ID">
            <input value={tid} onChange={e => setTid(e.target.value)}
              className="w-full bg-white border-2 border-black p-3 font-mono font-black text-sm focus:outline-none focus:bg-ice" />
          </Field>
          <Field label="Asking Price (ETH)">
            <input type="number" value={price} onChange={e => setPrice(e.target.value)} step="0.01"
              className="w-full bg-white border-2 border-black p-3 font-mono font-black text-sm focus:outline-none focus:bg-ice" />
          </Field>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center font-mono">
          <Mini label="Auction floor" value={`${(parseFloat(price)||0)*2} Ξ`} />
          <Mini label="Min step" value={`${((parseFloat(price)||0)/100).toFixed(2)} Ξ`} />
          <Mini label="Window" value="7d + ext" />
        </div>
      </div>
      <BrutalButton onClick={onList} disabled={!valid} variant="primary" size="md" className="w-full">
        Approve & List for {parseFloat(price) || 0} ETH
      </BrutalButton>
      <p className="text-[11px] font-medium italic opacity-70 leading-snug">
        * Two transactions: <code className="bg-black text-yolk px-1">setApprovalForAll</code> then <code className="bg-black text-yolk px-1">list()</code>.
      </p>
    </div>
  );
}
function Field({ label, children }) {
  return (
    <label className="block">
      <span className="text-[10px] font-black uppercase tracking-widest opacity-60 block mb-1">{label}</span>
      {children}
    </label>
  );
}

function Mini({ label, value }) {
  return (
    <div className="b2 bg-white border-2 border-black py-2">
      <p className="text-[9px] font-black uppercase tracking-widest opacity-60">{label}</p>
      <p className="text-sm font-black">{value}</p>
    </div>
  );
}




/* ───────────────────────── app ───────────────────────── */

const Flip = () => {
  // Contract static
  const [seller, setSeller] = useState(null);
  const [nftAddr, setNftAddr] = useState(null);
  const [tokenId, setTokenId] = useState(null);
  const [price, setPrice] = useState(0n);
  const [minBidIncrement, setMinBidIncrement] = useState(0n);

  // Payment currency: ETH when paymentToken == ZERO_ADDRESS, else an ERC20.
  const [paymentToken, setPaymentToken] = useState(ZERO_ADDRESS);
  const [ccySymbol, setCcySymbol] = useState('ETH');
  const [ccyDecimals, setCcyDecimals] = useState(18);
  const [nftCount, setNftCount] = useState(1);

  // Contract dynamic
  const [totalDeposited, setTotalDeposited] = useState(0n);
  const [highestBid, setHighestBid] = useState(0n);
  const [highestBidder, setHighestBidder] = useState(ZERO_ADDRESS);
  const [auctionEnd, setAuctionEnd] = useState(0n);
  const [saleProceeds, setSaleProceeds] = useState(0n);
  const [listed, setListed] = useState(false);
  const [funded, setFunded] = useState(false);
  const [auctionStarted, setAuctionStarted] = useState(false);
  const [sold, setSold] = useState(false);
  const [contractLoading, setContractLoading] = useState(true);

  // Bid history (from events)
  const [bidHistory, setBidHistory] = useState([]);
  const [settledAtBlock, setSettledAtBlock] = useState(null);

  // Unique depositors (from Deposited events)
  const [depositors, setDepositors] = useState([]); // array of addresses, first-seen order

  // User state
  const [account, setAccount] = useState(null);
  const [userShares, setUserShares] = useState(0n);
  const [userLocked, setUserLocked] = useState(0n);
  const [userPending, setUserPending] = useState(0n);

  // UI state
  const [depositAmt, setDepositAmt] = useState('');
  const [bidAmt, setBidAmt] = useState('');
  const [activeTab, setActiveTab] = useState(null); // null = auto
  const [txPending, setTxPending] = useState(false);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);
  const [, forceTick] = useState(0);

  const rc = useRef(getShardReadContract());

  /* data loading */

  const loadContractState = useCallback(async () => {
    const c = rc.current;
    try {
      const [
        _seller, _nft, _tokenId, _price, _minInc,
        _total, _highBid, _highBidder, _auctionEnd, _saleProceeds,
        _listed, _funded, _auctionStarted, _sold, _payTok, _nftCount,
      ] = await Promise.all([
        c.seller(), c.nft(), c.tokenId(), c.price(), c.minBidIncrement(),
        c.totalDeposited(), c.highestBid(), c.highestBidder(), c.auctionEnd(), c.saleProceeds(),
        c.listed(), c.funded(), c.auctionStarted(), c.sold(), c.paymentToken(), c.nftCount(),
      ]);
      setSeller(_seller); setNftAddr(_nft); setTokenId(_tokenId);
      setPrice(_price); setMinBidIncrement(_minInc);
      setTotalDeposited(_total); setHighestBid(_highBid); setHighestBidder(_highBidder);
      setAuctionEnd(_auctionEnd); setSaleProceeds(_saleProceeds);
      setListed(_listed); setFunded(_funded); setAuctionStarted(_auctionStarted); setSold(_sold);
      setPaymentToken(_payTok); setNftCount(Number(_nftCount));

      if (_payTok && _payTok !== ZERO_ADDRESS) {
        try {
          const erc = getErc20ReadContract(_payTok);
          const [sym, dec] = await Promise.all([erc.symbol(), erc.decimals()]);
          setCcySymbol(sym); setCcyDecimals(Number(dec));
        } catch { setCcySymbol('TOKEN'); setCcyDecimals(18); }
      } else {
        setCcySymbol('ETH'); setCcyDecimals(18);
      }
    } catch (err) {
      console.error('Contract read failed:', err);
    } finally {
      setContractLoading(false);
    }
  }, []);

  const loadUserState = useCallback(async (addr) => {
    if (!addr) return;
    const c = rc.current;
    try {
      const [s, l, p] = await Promise.all([
        c.shares(addr), c.lockedTokens(addr), c.pendingReturns(addr),
      ]);
      setUserShares(s); setUserLocked(l); setUserPending(p);
    } catch (err) {
      console.error('User state read failed:', err);
    }
  }, []);

  const loadBidHistory = useCallback(async () => {
    const c = rc.current;
    try {
      const filter = c.filters.Offered();
      const events = await c.queryFilter(filter, 0, 'latest');
      const provider = c.runner?.provider || c.provider;
      const history = await Promise.all(events.map(async (ev) => {
        let ts = 0;
        try {
          const blk = await provider.getBlock(ev.blockNumber);
          ts = blk?.timestamp || 0;
        } catch {}
        return {
          bidder: ev.args.bidder,
          amount: ev.args.amount,
          auctionEnd: ev.args.auctionEnd,
          when: ts ? relTime(ts) : `blk ${ev.blockNumber}`,
          tx: ev.transactionHash,
          blockNumber: ev.blockNumber,
        };
      }));
      history.reverse();
      setBidHistory(history);

      try {
        const boughtFilter = c.filters.Bought();
        const boughtEvents = await c.queryFilter(boughtFilter, 0, 'latest');
        if (boughtEvents.length > 0) setSettledAtBlock(boughtEvents[0].blockNumber);
      } catch {}
    } catch (err) {
      console.error('Bid history load failed:', err);
    }
  }, []);

  const loadDepositors = useCallback(async () => {
    const c = rc.current;
    try {
      const filter = c.filters.Deposited();
      const events = await c.queryFilter(filter, 0, 'latest');
      const seen = new Set();
      const uniq = [];
      for (const ev of events) {
        const a = ev.args[0]; // contributor address
        if (!a) continue;
        const key = a.toLowerCase();
        if (!seen.has(key)) { seen.add(key); uniq.push(a); }
      }
      setDepositors(uniq);
    } catch (err) {
      console.error('Depositors load failed:', err);
    }
  }, []);

  /* effects */

  useEffect(() => {
    loadContractState();
    loadBidHistory();
    loadDepositors();
    const id = setInterval(() => loadContractState(), 15_000);
    return () => clearInterval(id);
  }, [loadContractState, loadBidHistory, loadDepositors]);

  useEffect(() => {
    if (account) loadUserState(account);
  }, [account, totalDeposited, highestBid, sold, funded, loadUserState]);

  useEffect(() => {
    const id = setInterval(() => forceTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!window.ethereum) return;
    const onAccs = (a) => setAccount(a[0] || null);
    const onChain = () => window.location.reload();
    window.ethereum.on('accountsChanged', onAccs);
    window.ethereum.on('chainChanged', onChain);
    return () => {
      window.ethereum.removeListener('accountsChanged', onAccs);
      window.ethereum.removeListener('chainChanged', onChain);
    };
  }, []);

  useEffect(() => {
    if (!window.ethereum) return;
    window.ethereum
      .request({ method: 'eth_accounts' })
      .then((a) => { if (a.length) setAccount(a[0]); })
      .catch(() => {});
  }, []);

  /* phase derivation */

  const nowSec = Math.floor(Date.now() / 1000);
  const auctionEndNum = Number(auctionEnd);
  const auctionOver = auctionStarted && auctionEndNum > 0 && nowSec >= auctionEndNum;

  let phase = 'LOADING';
  if (!contractLoading) {
    if (sold) phase = 'SOLD';
    else if (auctionOver) phase = 'AUCTION_ENDED';
    else if (auctionStarted) phase = bidHistory.length > 1 ? 'AUCTION_EXT' : 'AUCTION_LIVE';
    else if (funded) phase = 'FUNDED';
    else if (listed && totalDeposited === 0n) phase = 'DEPOSIT_EMPTY';
    else if (listed) phase = 'DEPOSIT';
    else phase = 'NOT_LISTED';
  }

  const isSeller = account && seller && eqAddr(account, seller);

  /* bid-amt defaulting */

  useEffect(() => {
    if (bidAmt) return;
    // Same collateral/pending accounting as AuctionPanel so the prefilled bid
    // is the true minimum the connected wallet must send (never below it).
    const collateral = userLocked + userShares;
    const total = totalDeposited > 0n ? totalDeposited : price;
    if (total > 0n && collateral >= total) { setBidAmt('0'); return; }
    let target = 0n;
    if (phase === 'FUNDED') target = price * 2n;
    else if (phase === 'AUCTION_LIVE' || phase === 'AUCTION_EXT') target = highestBid + minBidIncrement;
    else return;
    const need = requiredMsgValue(target, collateral, total);
    setBidAmt(formatEther(need > userPending ? need - userPending : 0n));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, price]);

  /* handlers */

  const notify = (msg, kind = 'success') => {
    setToast({ msg, kind });
    setTimeout(() => setToast(null), 3500);
  };

  const refreshAll = () => {
    loadContractState();
    loadBidHistory();
    loadDepositors();
    if (account) loadUserState(account);
  };

  const runTx = async (fn, successText, kind = 'success') => {
    try {
      setError(null);
      setTxPending(true);
      await switchWalletToShardNetwork();
      const { contract, account: addr } = await buildShardWalletContract();
      setAccount(addr);
      const tx = await fn(contract);
      await tx.wait();
      notify(successText, kind);
      refreshAll();
    } catch (err) {
      setError(err.reason || err.shortMessage || err.message);
    } finally {
      setTxPending(false);
    }
  };

  // Currency-aware tx: for ERC20 pools, approve the Shard contract (once) then
  // call with the token `amount`; for ETH pools, forward `amount` as msg.value.
  const runPayTx = async (amountWei, callBuilder, successText, kind = 'success') => {
    try {
      setError(null);
      setTxPending(true);
      await switchWalletToShardNetwork();
      const { contract, erc20, account: addr } = await buildShardWalletContract();
      setAccount(addr);

      const isToken = paymentToken && paymentToken !== ZERO_ADDRESS;
      if (isToken) {
        if (amountWei > 0n) {
          const token = erc20(paymentToken);
          const allowance = await token.allowance(addr, SHARD_ADDRESS);
          if (allowance < amountWei) {
            const atx = await token.approve(SHARD_ADDRESS, MaxUint256);
            await atx.wait();
          }
        }
        const tx = await callBuilder(contract, amountWei, {});
        await tx.wait();
      } else {
        const tx = await callBuilder(contract, amountWei, { value: amountWei });
        await tx.wait();
      }

      notify(successText, kind);
      refreshAll();
    } catch (err) {
      setError(err.reason || err.shortMessage || err.message);
    } finally {
      setTxPending(false);
    }
  };

  const connectWallet = async () => {
    try {
      setError(null);
      await switchWalletToShardNetwork();
      const { account: addr } = await buildShardWalletContract();
      setAccount(addr);
    } catch (err) {
      setError(err.reason || err.message);
    }
  };

  const handleList = () => runTx((c) => c.list(), 'NFT listed');
  const handleDeposit = () => {
    if (!depositAmt) return;
    let wei;
    try { wei = parseUnits(depositAmt, ccyDecimals); } catch { return; }
    runPayTx(wei, (c, amount, ov) => c.deposit(amount, ov), `Deposited ${depositAmt} ${ccySymbol}`)
      .then(() => setDepositAmt(''));
  };
  const handleWithdrawDeposit = () => runTx((c) => c.withdraw(), 'Deposit withdrawn');
  const handleOffer = () => {
    if (!bidAmt) return;
    let wei;
    try { wei = parseUnits(bidAmt, ccyDecimals); } catch { return; }
    runPayTx(wei, (c, amount, ov) => c.offer(amount, ov), `Bid placed at ${bidAmt} ${ccySymbol}`, 'bid')
      .then(() => setBidAmt(''));
  };
  const handleSettle = () => runTx((c) => c.settle(), 'Auction settled');
  const handleClaim = () => runTx((c) => c.claim(), 'Proceeds claimed');
  const handleWithdrawRefund = () => runTx((c) => c.withdrawRefund(), 'Refund withdrawn');

  /* state bundle */

  const state = {
    price, totalDeposited, highestBid, highestBidder, auctionEnd, saleProceeds,
    minBidIncrement, nftAddr, tokenId, nftCount, ccySymbol, paymentToken,
    listed, funded, auctionStarted, sold,
    bidCount: bidHistory.length, bidHistory, settledAtBlock,
    depositors, contributorCount: depositors.length,
    userShares, userLocked, userPending, userSharesTotal: userShares + userLocked,
  };

  /* marquee */
  const marqueeItems = [
    'SHARD',
    tokenId != null ? `TOKEN #${tokenId.toString()}` : null,
    phase === 'SOLD' ? `SOLD · ${fmtEth(saleProceeds)} ETH`
      : (phase === 'AUCTION_LIVE' || phase === 'AUCTION_EXT') ? `BID ${fmtEth(highestBid)} ETH`
      : `${fmtEth(totalDeposited)} / ${fmtEth(price)} ETH`,
    (phase === 'AUCTION_LIVE' || phase === 'AUCTION_EXT') ? `ENDS ${fmtCountdown(auctionEnd) ?? '—'}` : phaseChipMeta[phase]?.label,
    isSeller ? 'SELLER MODE' : null,
  ];

  /* tabs */

  const defaultTab = (() => {
    if (isSeller) return 'seller';
    if (phase === 'SOLD') return 'claim';
    if (phase === 'FUNDED' || phase === 'AUCTION_LIVE' || phase === 'AUCTION_EXT' || phase === 'AUCTION_ENDED') return 'auction';
    return 'fund';
  })();
  const currentTab = activeTab || defaultTab;

  const panelProps = {
    phase, state, account, txPending,
    depositAmt, setDepositAmt, bidAmt, setBidAmt,
    onDeposit: handleDeposit,
    onWithdrawDeposit: handleWithdrawDeposit,
    onOffer: handleOffer,
    onSettle: handleSettle,
    onClaim: handleClaim,
    onWithdrawRefund: handleWithdrawRefund,
    onList: handleList,
  };

  /* render */

  return (
    <div className="min-h-screen bg-[#FFDE00] text-[#0A0A0A] selection:bg-black selection:text-white p-4 md:p-8 font-sans">
      <style>{`
        @keyframes marquee { 0% { transform: translateX(0); } 100% { transform: translateX(-50%); } }
        @keyframes pulsedot {
          0%,100% { opacity: 1; transform: scale(1); }
          50% { opacity: .55; transform: scale(1.35); }
        }
      `}</style>

      <header className="max-w-6xl mx-auto flex flex-col md:flex-row justify-between items-stretch md:items-center mb-6 gap-4">
        <div className={`flex items-center gap-3 bg-white ${B4} p-3 ${SHADOW}`}>
          <div className={`bg-[#FF007F] p-2 ${B2} text-white`}>
            <Hammer size={28} strokeWidth={3} />
          </div>
          <div>
            <h1 className="text-2xl md:text-3xl font-black italic tracking-tighter uppercase leading-none">SH<span className="text-[#FF007F]">ARD</span></h1>
            <p className="text-[10px] font-mono font-bold uppercase tracking-widest opacity-60 mt-1">Fractional NFT Basket Pool</p>
          </div>
        </div>

        <button
          onClick={account ? undefined : connectWallet}
          className={`flex items-center gap-2 px-5 py-3 ${B4} font-black uppercase text-sm ${SHADOW} ${Press} ${
            account ? 'bg-[#00F5FF]' : 'bg-white hover:bg-[#00F5FF]'
          }`}
        >
          <Wallet size={18} strokeWidth={3} />
          {account ? shortAddr(account) : 'Connect Wallet'}
          {isSeller && <span className="text-[9px] font-mono bg-black text-[#FFDE00] px-1.5 py-0.5 ml-1">SELLER</span>}
        </button>
      </header>

      <div className="max-w-6xl mx-auto mb-6">
        <Marquee items={marqueeItems} />
      </div>

      <AnimatePresence>
        {error && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="max-w-6xl mx-auto mb-6"
          >
            <div className={`bg-[#FFDADA] ${B4} p-4 flex justify-between items-start gap-3`}>
              <div className="flex items-start gap-3 min-w-0">
                <AlertCircle size={20} strokeWidth={2.5} className="mt-0.5 shrink-0" />
                <p className="font-bold text-sm break-all">{error}</p>
              </div>
              <button onClick={() => setError(null)} className="font-black text-xl px-2 shrink-0">&times;</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <main className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5">
          <LeftPanel phase={phase} state={state} account={account} />
        </div>
        <div className="lg:col-span-7">
          <section>
            <div className={`bg-white ${B4} ${SHADOW_X} flex flex-col h-full`}>
              <div className="flex border-b-4 border-black">
                {isSeller ? (
                  <TabButton active>Seller Console</TabButton>
                ) : (
                  <><TabButton active={currentTab === 'browse'} onClick={() => setActiveTab('browse')}>Browse</TabButton>
                    <TabButton active={currentTab === 'fund'} onClick={() => setActiveTab('fund')}>Fund</TabButton>
                    <TabButton active={currentTab === 'auction'} onClick={() => setActiveTab('auction')}>Auction</TabButton>
                    <TabButton active={currentTab === 'claim'} onClick={() => setActiveTab('claim')}>
                      {phase === 'SOLD' ? 'Claim' : 'Status'}
                    </TabButton>
                  </>
                )}
              </div>

              <div className="p-6 md:p-8 flex-grow">
                {isSeller && <SellerPanel {...panelProps} />}
                {!isSeller && currentTab === 'fund' && <FundPanel {...panelProps} />}
                {!isSeller && currentTab === 'auction' && <AuctionPanel {...panelProps} />}
                {!isSeller && currentTab === 'claim' && <ClaimPanel {...panelProps} />}
                {!isSeller && currentTab === 'browse' && <BrowsePools onPick={(p) => alert(`You clicked on ${p.name}. In a full implementation, this would navigate to that pool's page.`)} />}
              </div>

              <div className="bg-black text-[#00F5FF] px-6 py-3 flex justify-between items-center font-mono font-bold text-[11px] tracking-widest">
                <div className="flex items-center gap-2">
                  <TrendingUp size={14} strokeWidth={3} />
                  <span>{SHARD_CHAIN_NAME.toUpperCase()}</span>
                </div>
                <div className="flex items-center gap-3">
                  <a href={SHARD_EXPLORER_ADDRESS_URL} target="_blank" rel="noreferrer" className="hover:underline flex items-center gap-1 uppercase">
                    Explorer <ExternalLink size={12} strokeWidth={3} />
                  </a>
                  <span className="opacity-40">|</span>
                  <span>SHARD v1 · {ccySymbol}{nftCount > 1 ? ` · ${nftCount} NFTs` : ''}</span>
                </div>
              </div>
            </div>
          </section>
        </div>
      </main>

      <footer className="max-w-6xl mx-auto mt-16 text-center border-t-4 border-black pt-6 pb-6">
        <p className="text-lg font-black italic tracking-widest uppercase">SHARD</p>
        <p className="text-[11px] font-mono font-bold uppercase tracking-widest opacity-60 mt-1">
          Fractional NFT basket pool · Fund → Flip → Claim
        </p>
      </footer>

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ y: 60, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 60, opacity: 0 }}
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50"
          >
            <div className={`${B4} p-4 ${SHADOW_L} flex items-center gap-3 ${toast.kind === 'bid' ? 'bg-[#FF007F] text-white' : 'bg-[#00F5FF]'}`}>
              <div className={`bg-black text-[#FFDE00] p-2 ${B2}`}>
                {toast.kind === 'bid' ? <Gavel size={18} strokeWidth={3} /> : <Check size={18} strokeWidth={3} />}
              </div>
              <div>
                <p className="font-black uppercase text-sm tracking-wide">{toast.msg}</p>
                <p className="text-[10px] font-mono opacity-70 mt-0.5">tx confirmed</p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default Flip;
