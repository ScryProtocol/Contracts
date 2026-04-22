import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { formatEther, parseEther } from 'ethers';
import {
  getReadContract,
  buildWalletContract,
  switchWalletToEthereumMainnet,
  ETHERSCAN_ADDRESS_URL,
  ZERO_ADDRESS,
} from './payEthDao';
import {
  Coins,
  Flame,
  ShieldCheck,
  TrendingUp,
  Users,
  Wallet,
  ExternalLink,
  ChevronRight,
  AlertCircle,
  Trophy,
  Copy,
  Check,
  Loader2,
} from 'lucide-react';

function shortAddr(addr) {
  if (!addr) return '';
  return addr.slice(0, 6) + '\u2026' + addr.slice(-4);
}

function fmtEth(wei, decimals = 4) {
  if (!wei || wei === 0n) return '0';
  const n = Number(formatEther(wei));
  return n.toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function fmtTokens(wei) {
  if (!wei || wei === 0n) return '0';
  return Number(formatEther(wei)).toLocaleString(undefined, {
    maximumFractionDigits: 0,
  });
}

function fmtCountdown(ts) {
  if (!ts || ts === 0n) return null;
  const remaining = Number(ts) - Math.floor(Date.now() / 1000);
  if (remaining <= 0) return 'Ended';
  const d = Math.floor(remaining / 86400);
  const h = Math.floor((remaining % 86400) / 3600);
  const m = Math.floor((remaining % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

const App = () => {
  // Contract state
  const [saleGoal, setSaleGoal] = useState(0n);
  const [paySupply, setPaySupply] = useState(0n);
  const [totalRaised, setTotalRaised] = useState(0n);
  const [contributorCount, setContributorCount] = useState(0n);
  const [countdown, setCountdown] = useState(0n);
  const [saleState, setSaleState] = useState(0);
  const [milestone1, setMilestone1] = useState(0n);
  const [contractLoading, setContractLoading] = useState(true);

  // User state
  const [account, setAccount] = useState(null);
  const [userContribution, setUserContribution] = useState(0n);
  const [userClaimablePay, setUserClaimablePay] = useState(0n);
  const [userClaimedPay, setUserClaimedPay] = useState(0n);
  const [userReferralReward, setUserReferralReward] = useState(0n);
  const [userPayBalance, setUserPayBalance] = useState(0n);

  // UI state
  const [contribution, setContribution] = useState('');
  const [activeTab, setActiveTab] = useState('mint');
  const [showSuccess, setShowSuccess] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [txPending, setTxPending] = useState(false);
  const [error, setError] = useState(null);
  const [countdownDisplay, setCountdownDisplay] = useState(null);
  const [refCopied, setRefCopied] = useState(false);

  const referrer = useRef(
    new URLSearchParams(window.location.search).get('ref') || ''
  );
  const rc = useRef(getReadContract());

  // --- Data loading ---

  const loadContractState = useCallback(async () => {
    const c = rc.current;
    try {
      const [goal, supply, raised, contribs, cd, state, m1] =
        await Promise.all([
          c.SALE_GOAL(),
          c.PAY_SUPPLY(),
          c.totalRaised(),
          c.contributors(),
          c.countdown(),
          c.saleState(),
          c.milestone1(),
        ]);
      setSaleGoal(goal);
      setPaySupply(supply);
      setTotalRaised(raised);
      setContributorCount(contribs);
      setCountdown(cd);
      setSaleState(Number(state));
      setMilestone1(m1);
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
      const [contrib, preview, claimed, reward, balance] = await Promise.all([
        c.contributions(addr),
        c.previewPay(addr),
        c.claimedPay(addr),
        c.previewReferralReward(addr),
        c.balanceOf(addr),
      ]);
      setUserContribution(contrib);
      setUserClaimablePay(preview);
      setUserClaimedPay(claimed);
      setUserReferralReward(reward);
      setUserPayBalance(balance);
    } catch (err) {
      console.error('User state read failed:', err);
    }
  }, []);

  // --- Effects ---

  useEffect(() => {
    loadContractState();
    const id = setInterval(loadContractState, 15_000);
    return () => clearInterval(id);
  }, [loadContractState]);

  useEffect(() => {
    if (account) loadUserState(account);
  }, [account, totalRaised, loadUserState]);

  useEffect(() => {
    if (!countdown || countdown === 0n) {
      setCountdownDisplay(null);
      return;
    }
    const tick = () => setCountdownDisplay(fmtCountdown(countdown));
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, [countdown]);

  useEffect(() => {
    if (!window.ethereum) return;
    const onAccounts = (accs) => setAccount(accs[0] || null);
    const onChain = () => window.location.reload();
    window.ethereum.on('accountsChanged', onAccounts);
    window.ethereum.on('chainChanged', onChain);
    return () => {
      window.ethereum.removeListener('accountsChanged', onAccounts);
      window.ethereum.removeListener('chainChanged', onChain);
    };
  }, []);

  useEffect(() => {
    if (!window.ethereum) return;
    window.ethereum
      .request({ method: 'eth_accounts' })
      .then((accs) => { if (accs.length) setAccount(accs[0]); })
      .catch(() => {});
  }, []);

  // --- Handlers ---

  const connectWallet = async () => {
    try {
      setError(null);
      await switchWalletToEthereumMainnet();
      const { account: addr } = await buildWalletContract();
      setAccount(addr);
    } catch (err) {
      setError(err.reason || err.message);
    }
  };

  const notify = (msg) => {
    setSuccessMsg(msg);
    setShowSuccess(true);
    setTimeout(() => setShowSuccess(false), 5000);
  };

  const refreshAll = () => {
    loadContractState();
    if (account) loadUserState(account);
  };

  const handleContribute = async () => {
    if (!account || !contribution) return;
    try {
      setError(null);
      setTxPending(true);
      await switchWalletToEthereumMainnet();
      const { contract } = await buildWalletContract();
      const value = parseEther(contribution);
      const ref = referrer.current;
      const tx =
        ref && ref !== ZERO_ADDRESS
          ? await contract['contribute(address)'](ref, { value })
          : await contract['contribute()']({ value });
      await tx.wait();
      notify('Contribution confirmed!');
      setContribution('');
      refreshAll();
    } catch (err) {
      setError(err.reason || err.message);
    } finally {
      setTxPending(false);
    }
  };

  const handleWithdrawRefund = async () => {
    if (!account) return;
    try {
      setError(null);
      setTxPending(true);
      await switchWalletToEthereumMainnet();
      const { contract } = await buildWalletContract();
      const tx = await contract.withdrawRefund();
      await tx.wait();
      notify('Refund withdrawn!');
      refreshAll();
    } catch (err) {
      setError(err.reason || err.message);
    } finally {
      setTxPending(false);
    }
  };

  const handleClaimPay = async () => {
    if (!account) return;
    try {
      setError(null);
      setTxPending(true);
      await switchWalletToEthereumMainnet();
      const { contract } = await buildWalletContract();
      const tx = await contract.claimPay();
      await tx.wait();
      notify('PAY tokens claimed!');
      refreshAll();
    } catch (err) {
      setError(err.reason || err.message);
    } finally {
      setTxPending(false);
    }
  };

  const handleClaimReferral = async () => {
    if (!account) return;
    try {
      setError(null);
      setTxPending(true);
      await switchWalletToEthereumMainnet();
      const { contract } = await buildWalletContract();
      const tx = await contract.claimReferralReward();
      await tx.wait();
      notify('Referral reward claimed!');
      refreshAll();
    } catch (err) {
      setError(err.reason || err.message);
    } finally {
      setTxPending(false);
    }
  };

  const copyRefLink = () => {
    if (!account) return;
    const url = `${window.location.origin}${window.location.pathname}?ref=${account}`;
    navigator.clipboard.writeText(url);
    setRefCopied(true);
    setTimeout(() => setRefCopied(false), 2000);
  };

  // --- Computed ---

  const goalEth = saleGoal > 0n ? Number(formatEther(saleGoal)) : 0;
  const raisedEth = Number(formatEther(totalRaised));
  const progress = goalEth > 0 ? Math.min((raisedEth / goalEth) * 100, 100) : 0;
  const isFilled = saleState === 1;
  const aboveMilestone1 = totalRaised >= milestone1 && milestone1 > 0n;
  const canWithdraw = !aboveMilestone1 && userContribution > 0n;
  const canClaimPay = aboveMilestone1 && userClaimablePay > 0n;
  const canClaimReferral = aboveMilestone1 && userReferralReward > 0n;

  return (
    <div className="min-h-screen bg-[#FFDE00] text-black font-mono selection:bg-black selection:text-white p-4 md:p-8">
      {/* Header */}
      <header className="max-w-6xl mx-auto flex flex-col md:flex-row justify-between items-center mb-12 gap-6">
        <div className="flex items-center gap-3 bg-white border-4 border-black p-3 shadow-[4px_4px_0_0_#000]">
          <div className="bg-[#FF007F] p-2 border-2 border-black">
            <Coins size={32} color="white" />
          </div>
          <h1 className="text-3xl font-black italic tracking-tighter uppercase">pay.eth DAO</h1>
        </div>

        <button
          onClick={account ? undefined : connectWallet}
          className={`flex items-center gap-2 px-6 py-3 border-4 border-black font-black uppercase text-lg shadow-[6px_6px_0_0_#000] transition-all active:translate-x-1 active:translate-y-1 active:shadow-none ${
            account ? 'bg-[#00F5FF]' : 'bg-white hover:bg-[#00F5FF]'
          }`}
        >
          <Wallet size={20} />
          {account ? shortAddr(account) : 'Connect Wallet'}
        </button>
      </header>

      {/* Error banner */}
      <AnimatePresence>
        {error && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="max-w-6xl mx-auto mb-6"
          >
            <div className="bg-red-100 border-4 border-black p-4 flex justify-between items-center">
              <p className="font-bold text-sm">{error}</p>
              <button onClick={() => setError(null)} className="font-black text-xl px-2">&times;</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <main className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left Column */}
        <section className="lg:col-span-5 space-y-8">
          <div className="bg-white border-4 border-black shadow-[8px_8px_0_0_#000] overflow-hidden">
            <div className="relative aspect-square border-b-4 border-black">
              <svg viewBox="0 0 200 200" className="w-full h-full">
                <svg viewBox="0 0 200 200" className="w-full h-full" xmlns="http://www.w3.org/2000/svg">
                  <defs>
                    <style>
                      {`
                        .brutal-float { animation: brutal-float-anim 4s ease-in-out infinite; transform-origin: center; }
                        .brutal-spin { animation: brutal-spin-anim 12s linear infinite; transform-origin: 165px 40px; }
                        .brutal-pulse { animation: brutal-pulse-anim 1.5s ease-in-out infinite alternate; transform-origin: 30px 140px; }
                        @keyframes brutal-float-anim { 0%, 100% { transform: translateY(0px); } 50% { transform: translateY(-15px); } }
                        @keyframes brutal-spin-anim { 100% { transform: rotate(360deg); } }
                        @keyframes brutal-pulse-anim { 0% { transform: scale(1) rotate(-15deg); } 100% { transform: scale(1.1) rotate(5deg); } }
                      `}
                    </style>
                    <pattern id="brutal-grid" width="20" height="20" patternUnits="userSpaceOnUse">
                      <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#000" strokeWidth="2" opacity="0.1" />
                    </pattern>
                  </defs>
                  <rect width="200" height="200" fill="url(#brutal-grid)" />
                  <g transform="rotate(-5 100 185)">
                    <rect x="-50" y="165" width="300" height="30" fill="#000" />
                    <text x="25" y="186" fontFamily="monospace" fontWeight="900" fontSize="14" fill="#FFDE00" letterSpacing="1">
                      PAY.ETH &bull; {isFilled ? 'GOAL REACHED' : 'MINT LIVE'}
                    </text>
                  </g>
                  <g className="brutal-spin">
                    <polygon points="169,19 174,34 189,39 174,44 169,59 164,44 149,39 164,34" fill="#000" />
                    <polygon points="165,15 170,30 185,35 170,40 165,55 160,40 145,35 160,30" fill={isFilled ? "#FFDE00" : "#00F5FF"} stroke="#000" strokeWidth="3" />
                  </g>
                  <g className="brutal-pulse">
                    <rect x="19" y="129" width="24" height="24" fill="#000" />
                    <rect x="15" y="125" width="24" height="24" fill={isFilled ? "#FFDE00" : "#FF007F"} stroke="#000" strokeWidth="3" />
                  </g>
                  <g className="brutal-float">
                    <polygon points="108,46 148,96 108,136 68,96" fill="#000" />
                    <polygon points="108,144 148,114 108,184 68,114" fill="#000" />
                    <polygon points="100,40 140,90 100,130" fill={isFilled ? "#FFDE00" : "#00F5FF"} stroke="#000" strokeWidth="4" />
                    <polygon points="100,40 60,90 100,130" fill="#FFFFFF" stroke="#000" strokeWidth="4" />
                    <polygon points="100,138 140,108 100,178" fill={isFilled ? "#FFDE00" : "#FF007F"} stroke="#000" strokeWidth="4" />
                    <polygon points="100,138 60,108 100,178" fill={isFilled ? "#FFFFFF" : "#FFDE00"} stroke="#000" strokeWidth="4" />
                    <line x1="100" y1="40" x2="100" y2="130" stroke="#000" strokeWidth="4" />
                    <line x1="100" y1="138" x2="100" y2="178" stroke="#000" strokeWidth="4" />
                    <line x1="60" y1="90" x2="140" y2="90" stroke="#000" strokeWidth="4" />
                  </g>
                </svg>
              </svg>
              <div className="absolute top-4 left-4 bg-black text-white px-3 py-1 font-bold text-sm uppercase">
                PAY.ETH
              </div>
            </div>
            <div className="p-6 space-y-4">
              <div className="flex justify-between items-end">
                <div>
                  <p className="text-xs font-bold uppercase opacity-60">Status</p>
                  <p className="text-2xl font-black uppercase flex items-center gap-2">
                    {contractLoading ? 'Loading\u2026' : isFilled ? 'Filled' : 'Live Sale'}
                    {!isFilled && !contractLoading && <span className="inline-block w-3 h-3 bg-red-500 rounded-full animate-pulse" />}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs font-bold uppercase opacity-60">Total Shares</p>
                  <p className="text-2xl font-black">{fmtTokens(paySupply)} $PAY</p>
                </div>
              </div>
              <div className="bg-[#00F5FF] border-2 border-black p-3 flex items-center gap-3">
                <ShieldCheck size={24} />
                <p className="text-sm font-bold">100% Withdrawal if Goal not Met</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <StatCard label="Contributors" value={contractLoading ? '\u2026' : Number(contributorCount).toLocaleString()} icon={<Users size={20} />} color="#FF007F" />
            <StatCard label="Countdown" value={countdownDisplay || (contractLoading ? '\u2026' : 'Not started')} icon={<Flame size={20} />} color="#FFDE00" />
          <StatCard label="Contributed" value={contractLoading ? '\u2026' : `${fmtEth(userContribution)} ETH`} icon={<Wallet size={20} />} color="#00F5FF" />
          <StatCard label="Your $PAY" value={contractLoading ? '\u2026' : `${fmtTokens(userClaimablePay)} PAY`} icon={<Coins size={20} />} color="#00ff22" />
          </div>

  </section>

        {/* Right Column */}
        <section className="lg:col-span-7">
          <div className="bg-white border-4 border-black shadow-[12px_12px_0_0_#000] flex flex-col h-fit">
            <div className="flex border-b-4 border-black">
              <TabButton active={activeTab === 'mint'} onClick={() => setActiveTab('mint')}>Fund DAO</TabButton>
              <TabButton active={activeTab === 'dao'} onClick={() => setActiveTab('dao')}>Governance</TabButton>
              <TabButton active={activeTab === 'withdraw'} onClick={() => setActiveTab('withdraw')}>Withdrawal</TabButton>
            </div>

            <div className="p-8 flex-grow">
              {activeTab === 'mint' && (
                <div className="space-y-8">
                  <div>
                    <div className="flex justify-between mb-4 items-end">
                      <h2 className="text-4xl font-black uppercase italic">Progress</h2>
                      <span className="text-xl font-black">
                        {fmtEth(totalRaised)} / {fmtEth(milestone1)} ETH
                      </span>
                    </div>
                    <div className="h-12 w-full bg-black p-1 border-4 border-black">
                      <div className="h-full bg-white relative overflow-hidden">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${(fmtEth(totalRaised) / fmtEth(milestone1)) * 100}%` }}
                          className="h-full bg-[#FF007F] border-r-4 border-black"
                        />
                        <div className="absolute inset-0 flex items-center justify-center font-black mix-blend-difference text-white">
                          {((fmtEth(totalRaised) / fmtEth(milestone1)) * 100).toFixed(1)}% COMPLETE
                        </div>
                      </div>
                    </div>
                  </div>

                  {!isFilled && (
                    <div className="bg-[#f0f0f0] border-4 border-black p-6 space-y-4">
                      <label className="block text-lg font-black uppercase">Contribute ETH</label>
                      <div className="flex gap-4">
                        <div className="relative flex-grow">
                          <input
                            type="number"
                            step="any"
                            min="0"
                            value={contribution}
                            onChange={(e) => setContribution(e.target.value)}
                            placeholder="0.0"
                            className="w-full bg-white border-4 border-black p-4 text-2xl font-black focus:outline-none focus:bg-[#00F5FF]"
                          />
                          <span className="absolute right-4 top-1/2 -translate-y-1/2 font-black text-xl">ETH</span>
                        </div>
                        <button
                          onClick={handleContribute}
                          disabled={!account || txPending || !contribution}
                          className="bg-black text-white px-8 font-black uppercase text-xl hover:bg-[#FF007F] transition-colors disabled:opacity-30 flex items-center gap-2"
                        >
                          {txPending && <Loader2 size={20} className="animate-spin" />}
                          {txPending ? 'Sending\u2026' : 'Contribute'}
                        </button>
                      </div>
                      {!account && (
                        <p className="text-xs font-bold text-gray-600 italic">
                          Connect your wallet to contribute.
                        </p>
                      )}
                      {referrer.current && referrer.current !== ZERO_ADDRESS && (
                        <p className="text-xs font-bold text-[#FF007F]">
                          Referred by {shortAddr(referrer.current)}
                        </p>
                      )}
                      <p className="text-xs font-bold text-gray-600 italic">
                        * If the {fmtEth(milestone1, 0)} ETH milestone isn't met, you can withdraw 100% of your funds.
                      </p>
                    </div>
                  )}

                  {/* Referral link */}
                  {account && (
                    <button
                      onClick={copyRefLink}
                      className="w-full flex items-center justify-center gap-2 py-3 border-4 border-black bg-white font-bold text-sm hover:bg-[#00F5FF] transition-colors"
                    >
                      {refCopied ? <Check size={16} /> : <Copy size={16} />}
                      {refCopied ? 'Referral Link Copied!' : 'Copy Your Referral Link (10% Reward)'}
                    </button>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-4">
                    <FeatureBox title="DAO Votes" desc="Vote on governance proposals, partnerships, and more once the goal is reached" />
                    <FeatureBox title="Fragmented Ownership" desc="Own a piece of pay.eth. The most valuable domain in crypto should be community owned." />
                    <div className="border-4 border-black p-3 flex items-start gap-2 bg-white">
                      <ChevronRight size={20} className="mt-1 shrink-0" />
                      <div>
                        <p className="font-black uppercase text-sm leading-tight">State Channel</p>
                        <p className="text-xs font-bold text-gray-500">Contributors will be airdropped 20% of the State Channel Protocol tokens as part of the DAO launch.</p>
                        <a href="http://statechannel.org/" target="_blank" rel="noreferrer" className="mt-2 text-xs font-bold text-[#FF007F] hover:underline">check out</a>
                      </div>
                    </div>
                    <FeatureBox title="Safety Hatch" desc="If the funding goal isn't met, contributors can withdraw their ETH directly from the contract with no fees at any time." />
                  </div>
                  <div className="text-center">
                    <p className="text-xs">* Funds raised in this sale are intended for the purchase of the pay.eth domain and not treasury to let me keep building dope open source shit. The DAO treasury can be funded through future proposals and sale of pay.eth</p>
                  </div>
                </div>
              )}

              {activeTab === 'dao' && (
                <div className="space-y-6">
                      <h3 className="text-3xl text-center font-black tracking-tight">Milestones</h3>
 <div className="bg-white border-4 border-black p-4 shadow-[4px_4px_0_0_#000] flex flex-col gap-2">
    <div className="flex items-center gap-2 font-black uppercase text-xs">
      <div style={{ backgroundColor: '#00f7ff' }} className="p-1 border-2 border-black">
<Wallet size={20} />
      </div>
Milestone 1: {fmtEth(totalRaised)} / {fmtEth(milestone1)} ETH
    </div>
    <div className="text-2xl font-black tracking-tight"> Pay.eth Acquired and DAO Launch</div>
    <p className="text-sm font-bold text-gray-600">Once the {fmtEth(milestone1, 0)} ETH milestone is reached, the contract will purchase the pay.eth domain. The DAO will be launched with the acquired domain and contributors will be able to claim their $PAY tokens and participate in governance. If the milestone isn't met, contributors can withdraw their funds with no fees. Starts the countdown to the end of the sale</p>
  </div>
 <div className="bg-white border-4 border-black p-4 shadow-[4px_4px_0_0_#000] flex flex-col gap-2">
    <div className="flex items-center gap-2 font-black uppercase text-xs">
      <div style={{ backgroundColor: '#FF007F' }} className="p-1 border-2 border-black">
<Wallet size={20} />
      </div>
OPTIONAL: Milestone 2: {fmtEth(totalRaised)} / 1200 ETH
    </div>
    <div className="text-2xl font-black tracking-tight">Hey.eth / Now.eth Unlock</div>
    <p className="text-sm font-bold text-gray-600">Once the 1200 ETH milestone is reached, unlock the hey.eth and now.eth domain free to hold the most valuable namespaces in crypto. This milestone is optional and the DAO can still be launched with just pay.eth.</p>
  </div>
  <div className="bg-white border-4 border-black p-4 shadow-[4px_4px_0_0_#000] flex flex-col gap-2">
    <div className="flex items-center gap-2 font-black uppercase text-xs">
      <div style={{ backgroundColor: '#FFDE00' }} className="p-1 border-2 border-black">
<Wallet size={20} />
      </div> OPTIONAL: Milestone 3: {fmtEth(totalRaised)} / 1500 ETH
      </div>
    <div className="text-2xl font-black tracking-tight">2x SCP Bonus</div>
    <p className="text-sm font-bold text-gray-600">Once the 1500 ETH milestone is reached, contributors will receive a 2x bonus on their $SCP airdrop and the DAO treasury will be funded with 200 ETH to fund future proposals and initiatives.</p>
    </div>
                  {aboveMilestone1 ? (
                    <>
                      {canClaimPay && (
                        <div className="bg-[#00F5FF] border-4 border-black p-6 space-y-4">
                          <h3 className="text-xl font-black uppercase">Claim Your PAY Tokens</h3>
                          <p className="font-bold">You have <span className="text-[#FF007F]">{fmtTokens(userClaimablePay)} PAY</span> ready to claim.</p>
                          <button
                            onClick={handleClaimPay}
                            disabled={txPending}
                            className="w-full py-4 bg-black text-white border-4 border-black font-black uppercase text-xl hover:bg-[#FF007F] transition-colors disabled:opacity-30 flex items-center justify-center gap-2"
                          >
                            {txPending && <Loader2 size={20} className="animate-spin" />}
                            Claim PAY
                          </button>
                        </div>
                      )}

                      {userPayBalance > 0n && (
                        <div className="bg-white border-4 border-black p-6 space-y-2">
                          <p className="text-xs font-bold uppercase opacity-60">Your Voting Power</p>
                          <p className="text-3xl font-black">{fmtTokens(userPayBalance)} PAY</p>
                        </div>
                      )}

                      {!canClaimPay && userPayBalance === 0n && account && (
                        <div className="h-full flex flex-col items-center justify-center text-center space-y-4 py-12">
                          <p className="font-bold">You don't have any PAY tokens or pending claims.</p>
                        </div>
                      )}

                      {!account && (
                        <div className="h-full flex flex-col items-center justify-center text-center space-y-4 py-12">
                          <p className="font-bold">Connect your wallet to view governance.</p>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="h-full flex flex-col items-center justify-center text-center space-y-4 py-12">
                      <div className="bg-black p-6 rounded-full text-[#FFDE00]">
                        <Trophy size={64} />
                      </div>
                      <h3 className="text-3xl font-black uppercase">Governance Locked</h3>
                      <p className="max-w-xs font-bold">Voting and proposals will activate once the {fmtEth(milestone1, 0)} ETH milestone is reached.</p>
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'withdraw' && (
                <div className="space-y-6">
                  <div className="bg-red-100 border-4 border-black p-6 flex gap-4">
                    <AlertCircle size={48} className="shrink-0" />
                    <div>
                      <h3 className="text-xl font-black uppercase">Safety Hatch</h3>
                      <p className="font-bold">In "Fill or Kill" mode, if the {fmtEth(milestone1, 0)} ETH milestone is missed, contributors can claw back their ETH directly from the contract.</p>
                    </div>
                  </div>

                  {canWithdraw ? (
                    <button
                      onClick={handleWithdrawRefund}
                      disabled={txPending}
                      className="w-full py-6 bg-[#FF007F] text-white border-4 border-black shadow-[4px_4px_0_0_#000] font-black uppercase text-xl hover:bg-red-600 transition-colors disabled:opacity-30 flex items-center justify-center gap-2"
                    >
                      {txPending && <Loader2 size={20} className="animate-spin" />}
                      Withdraw {fmtEth(userContribution)} ETH
                    </button>
                  ) : (
                    <button className="w-full py-6 bg-white border-4 border-black shadow-[4px_4px_0_0_#000] font-black uppercase text-xl opacity-50 cursor-not-allowed">
                      {aboveMilestone1
                        ? 'Withdrawal Unavailable (Milestone Reached)'
                        : userContribution === 0n
                          ? 'No Contribution to Withdraw'
                          : 'Withdrawal Unavailable (Sale Active)'}
                    </button>
                  )}

                  {/* Referral rewards claim */}
                  {
                    <div className="bg-[#00F5FF55] border-4 border-black p-6 space-y-4">
                      <h3 className="text-xl font-black uppercase">Referral Rewards</h3>
                      <p className="font-bold">You have <span className="text-[#FF007F]">{fmtEth(userReferralReward)} ETH</span> in referral rewards.</p>
                      {totalRaised >= milestone1 && (
                      <button
                        onClick={handleClaimReferral}
                        disabled={txPending}
                        className="w-full py-4 bg-black text-white border-4 border-black font-black uppercase text-xl hover:bg-[#FF007F] transition-colors disabled:opacity-30 flex items-center justify-center gap-2"
                      >
                        {txPending && <Loader2 size={20} className="animate-spin" />}
                        Claim Referral Reward
                      </button>
                      )}
                    </div>
                  }
                </div>
              )}
            </div>

            {/* Footer Status */}
            <div className="bg-black text-[#00F5FF] p-4 flex justify-between items-center px-8 font-bold text-sm">
              <div className="flex items-center gap-2">
                <TrendingUp size={16} />
                <span>MAINNET</span>
              </div>
              <div className="flex items-center gap-4">
                <a href={ETHERSCAN_ADDRESS_URL} target="_blank" rel="noreferrer" className="hover:underline flex items-center gap-1 uppercase">Etherscan <ExternalLink size={14} /></a>
                <span className="opacity-40">|</span>
                <span>V2.0.0</span>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Success toast */}
      <AnimatePresence>
        {showSuccess && (
          <motion.div
            initial={{ y: 100, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 100, opacity: 0 }}
            className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50"
          >
            <div className="bg-[#00F5FF] border-4 border-black p-6 shadow-[8px_8px_0_0_#000] flex items-center gap-4">
              <div className="bg-black p-2 rounded-full">
                <Trophy size={24} color="#00F5FF" />
              </div>
              <div>
                <p className="font-black uppercase text-lg">{successMsg}</p>
                <p className="font-bold text-sm">Welcome to the pay.eth DAO.</p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <footer className="mt-20 text-center border-t-4 border-black pt-8 pb-12">
        <p className="text-xl font-black italic tracking-widest uppercase">pay.eth DAO</p>
        <p className="text-sm font-bold text-gray-600">A community-owned DAO for collective ownership of the pay.eth domain</p>
      </footer>
    </div>
  );
};

// --- Sub-components ---

const TabButton = ({ children, active, onClick }) => (
  <button
    onClick={onClick}
    className={`flex-1 py-4 font-black uppercase text-lg border-r-4 last:border-r-0 border-black transition-colors ${
      active ? 'bg-black text-white' : 'bg-white hover:bg-gray-100'
    }`}
  >
    {children}
  </button>
);

const StatCard = ({ label, value, icon, color }) => (
  <div className="bg-white border-4 border-black p-4 shadow-[4px_4px_0_0_#000] flex flex-col gap-2">
    <div className="flex items-center gap-2 font-black uppercase text-xs">
      <div style={{ backgroundColor: color }} className="p-1 border-2 border-black">
        {icon}
      </div>
      {label}
    </div>
    <div className="text-2xl font-black tracking-tight">{value}</div>
  </div>
);

const FeatureBox = ({ title, desc }) => (
  <div className="border-4 border-black p-3 flex items-start gap-2 bg-white">
    <ChevronRight size={20} className="mt-1 shrink-0" />
    <div>
      <p className="font-black uppercase text-sm leading-tight">{title}</p>
      <p className="text-xs font-bold text-gray-500">{desc}</p>
    </div>
  </div>
);

export default App;
