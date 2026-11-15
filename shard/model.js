import {parseUnits, formatUnits, ZeroAddress} from './vendor/ethers.min.js';
export const DEMO = '0x0000000000000000000000000000000000001111';
export const OTHER = '0x0000000000000000000000000000000000002222';
export const B = value => BigInt(value || 0);
export const ceilDiv = (a, b) => (a + b - 1n) / b;
export const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
export const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const short = value => value ? `${value.slice(0, 6)}…${value.slice(-4)}` : '—';
export const exact = (amount, decimals = 18) => formatUnits(B(amount), decimals);
export function format(amount, decimals = 18) {
  const value = Number(exact(amount, decimals));
  if (value === 0) return '0';
  if (value < .0001) return value.toPrecision(3);
  return value.toLocaleString('en-US', {maximumFractionDigits: 4});
}
export const status = p => p.cancelled ? 'cancelled' : p.sold ? 'sold' : !p.listed ? 'draft' : p.auctionStarted ? 'auction' : p.funded ? 'ready' : 'funding';
export const labels = {funding:'Funding open',ready:'Ready for auction',auction:'Live auction',sold:'Settled',draft:'Awaiting escrow',cancelled:'Cancelled'};
export function quote(p) {
  const owned = B(p.userShares) + B(p.userLocked);
  const price = B(p.price);
  if (owned === price) return 0n;
  const minimum = p.auctionStarted ? B(p.highestBid) + ceilDiv(B(p.highestBid), 100n) : price * 2n;
  const required = ceilDiv(minimum * (price - owned), price);
  return required > B(p.userBid) ? required - B(p.userBid) : 0n;
}
/**
 * The safety hatch. Until a pool fills, its contributions sit in the pool contract and whoever
 * holds the shares can take the money back, in full: `withdraw()` then `withdrawPayments()`.
 * `shares` is what would come out of the pool; `total` adds any credit already waiting.
 */
export function hatch(p) {
  const open = !p.funded, shares = open ? B(p.userShares) : 0n;
  return {open, shares, total: shares + B(p.userCredits)};
}
export function seededPools() {
  const rows = [
    ['Chromatic Forms', 'Form & feeling', '8', '5.6', 0, 3, 'funding'],
    ['Orbital Studies', 'Beyond the frame', '6', '6', 1, 2, 'auction'],
    ['Quiet Architecture', 'Objects of tomorrow', '4.5', '2.025', 2, 4, 'funding'],
    ['After Hours', 'Light & motion', '3', '3', 3, 1, 'ready'],
    ['Parallel Worlds', 'A different perspective', '5', '5', 4, 2, 'auction'],
    ['Soft Geometry', 'The shape of things', '2.4', '2.4', 5, 3, 'sold'],
  ];
  return rows.map(([name, collection, price, deposited, palette, count, s], i) => {
    const a = value => parseUnits(value, 18).toString();
    return {id:`demo-${i+1}`, address:`0x${(100+i).toString(16).padStart(40,'0')}`, name, collection, palette,
      price:a(price), totalDeposited:a(deposited), decimals:18, symbol:'ETH', currency:ZeroAddress,
      seller:OTHER, assets:Array.from({length:count}, (_, j) => ({address:`0x${(500+i).toString(16).padStart(40,'0')}`, id:String(101+i*10+j)})),
      listed:s!=='sold', funded:s!=='funding', auctionStarted:['auction','sold'].includes(s), sold:s==='sold', cancelled:false,
      highestBid:a(String(Number(price)*2.08)), highestBidder:OTHER,
      auctionEnd:Math.floor(Date.now()/1000)+(i===1 ? 189_000 : 72_000),
      remainingProceeds:s==='sold'?a('4.992'):'0', remainingClaimShares:s==='sold'?a(price):'0',
      cashSaleProceeds:s==='sold'?a('4.992'):'0', userShares:a(i===0?'0.4':i===5?'0.24':'0'),
      userLocked:'0', userBid:'0', userCredits:'0', saleProceeds:s==='sold'?a('4.992'):'0'};
  });
}
export function simulate(p, action, amount = 0n) {
  const state = status(p);
  const addCredit = value => { p.userCredits = (B(p.userCredits) + value).toString(); };
  if (action === 'fund') {
    if (state !== 'funding' || amount <= 0n) throw Error('Enter a positive contribution for an open pool.');
    const remaining = B(p.price) - B(p.totalDeposited);
    const accepted = amount > remaining ? remaining : amount;
    p.totalDeposited = (B(p.totalDeposited) + accepted).toString();
    p.userShares = (B(p.userShares) + accepted).toString();
    addCredit(amount - accepted);
    if (B(p.totalDeposited) === B(p.price)) {p.funded = true; if (same(p.seller, DEMO)) addCredit(B(p.price));}
  } else if (action === 'bid') {
    if (!p.funded || p.sold || (p.auctionStarted && p.auctionEnd <= Date.now()/1000)) throw Error('This pool cannot accept a bid.');
    const owned = B(p.userShares) + B(p.userLocked);
    if (owned === B(p.price)) throw Error('Use Redeem basket before an auction starts.');
    if (amount < quote(p) || amount < 0n) throw Error('The bid is below the required minimum.');
    p.userLocked = owned.toString(); p.userShares = '0'; p.userBid = (B(p.userBid) + amount).toString();
    p.highestBid = (B(p.userBid) * B(p.price) / (B(p.price) - owned)).toString();
    p.auctionEnd = p.auctionStarted ? Math.max(p.auctionEnd, Math.floor(Date.now()/1000)+86400) : Math.floor(Date.now()/1000)+604800;
    p.auctionStarted = true; p.highestBidder = DEMO;
  } else if (action === 'settle') {
    if (!p.auctionStarted || p.sold || p.auctionEnd > Date.now()/1000) throw Error('The auction is still running.');
    p.sold = true; p.listed = false; p.saleProceeds = p.highestBid;
    const won = same(p.highestBidder, DEMO);
    p.remainingProceeds = won ? p.userBid : p.highestBid;
    p.cashSaleProceeds = p.remainingProceeds;
    p.remainingClaimShares = (B(p.price) - (won ? B(p.userLocked) : 0n)).toString();
    if (won) {p.userLocked = '0'; p.userBid = '0';}
  } else if (action === 'claim') {
    if (!p.sold || B(p.userShares) === 0n) throw Error('There are no shares to claim.');
    const payout = B(p.remainingProceeds) * B(p.userShares) / B(p.remainingClaimShares);
    p.remainingProceeds = (B(p.remainingProceeds) - payout).toString();
    p.remainingClaimShares = (B(p.remainingClaimShares) - B(p.userShares)).toString();
    p.userShares = '0'; addCredit(payout);
  } else if (action === 'refund') {
    if (same(p.highestBidder, DEMO) || B(p.userBid) === 0n) throw Error('Only a losing bid can be released.');
    addCredit(B(p.userBid)); p.userBid = '0'; p.userShares = (B(p.userShares) + B(p.userLocked)).toString(); p.userLocked = '0';
  } else if (action === 'withdraw-shares') {
    if (p.funded || B(p.userShares) === 0n) throw Error('No unfunded shares are available.');
    const shares = B(p.userShares); addCredit(shares); p.userShares = '0'; p.totalDeposited = (B(p.totalDeposited) - shares).toString();
  } else if (action === 'exit') {
    if (hatch(p).shares === 0n) throw Error('The safety hatch is open only before a pool fills, to those who funded it.');
    simulate(p, 'withdraw-shares'); simulate(p, 'withdraw-cash');
  } else if (action === 'withdraw-cash') {
    if (B(p.userCredits) === 0n) throw Error('No payment is available.'); p.userCredits = '0';
  } else if (action === 'redeem') {
    if (!p.funded || p.auctionStarted || p.sold || B(p.userShares) !== B(p.price)) throw Error('Redemption requires all shares before any auction.');
    p.sold = true; p.listed = false; p.userShares = '0'; p.highestBidder = DEMO; p.saleProceeds = p.price;
  } else if (action === 'cancel') {
    if (!same(p.seller, DEMO) || p.funded || !p.listed) throw Error('Only the seller can cancel an unfunded pool.');
    p.cancelled = true; p.listed = false;
  } else if (action === 'rival') {
    if (!p.auctionStarted || p.sold || p.auctionEnd <= Date.now()/1000 || !same(p.highestBidder, DEMO)) throw Error('A rival can only outbid you while you lead a running auction.');
    p.highestBid = (B(p.highestBid) + ceilDiv(B(p.highestBid) * 5n, 100n)).toString(); p.highestBidder = OTHER;
    p.auctionEnd = Math.max(p.auctionEnd, Math.floor(Date.now()/1000)+86400);
  } else if (action === 'advance') {
    if (!p.auctionStarted || p.sold) throw Error('No running auction.'); p.auctionEnd = Math.floor(Date.now()/1000)-1;
  } else throw Error('Unknown demo action.');
  return p;
}
