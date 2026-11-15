import {BrowserProvider, Contract, ContractFactory, ZeroAddress, isAddress, getAddress, parseUnits, toBeHex} from './vendor/ethers.min.js';
import {DEMO, B, same, escapeHTML as esc, short, exact, format, status, labels, quote, hatch, seededPools, simulate} from './model.js';
import {stone, stoneTint, LOOK_COUNT} from './stone.js';
import {source, art, piece, peek, pieceName, keyOf, tokenLabel, collectionName, onPiece, redraw, retryMissing} from './nft.js';
import {demoCollection} from './demo-art.js';

const $ = selector => document.querySelector(selector);
const storage = {get(key, fallback) {try {return JSON.parse(localStorage.getItem(key)) ?? fallback;} catch {return fallback;}}, set(key, value) {try {localStorage.setItem(key, JSON.stringify(value));} catch {}}};
const state = {mode:storage.get('shard-v2-mode','demo'), config:storage.get('shard-v2-config',{chainId:11155111,factory:''}),
  demo:storage.get('shard-v2-demo',null)||seededPools(), pools:[], account:null, provider:null, signer:null, eth:null, wallet:null, walletChain:null,
  artifacts:null, filter:'all', view:'explore', query:'', selected:null, busy:false, loadedStart:0, total:0, loading:false, loadError:'', failedPools:0, chainOffset:0};
const syncSource = () => Object.assign(source,{demo:state.mode==='demo',provider:state.provider,chainId:Number(state.config.chainId)});
const TOKEN_ABI = ['function decimals() view returns (uint8)','function symbol() view returns (string)','function allowance(address,address) view returns(uint256)','function approve(address,uint256) returns(bool)'];
const NFT_ABI = ['function ownerOf(uint256) view returns(address)','function getApproved(uint256) view returns(address)','function isApprovedForAll(address,address) view returns(bool)','function approve(address,uint256)'];
const networkNames = {1:'Ethereum',11155111:'Sepolia',8453:'Base',84532:'Base Sepolia',31337:'Local network',42161:'Arbitrum'};
const explorers = {1:'https://etherscan.io',11155111:'https://sepolia.etherscan.io',8453:'https://basescan.org',84532:'https://sepolia.basescan.org',42161:'https://arbiscan.io'};
const currentAccount = () => state.mode==='demo' ? DEMO : state.account;
const eth = () => state.eth || window.ethereum;
const networkName = id => networkNames[id] || `Chain ${id}`;
const persistDemo = () => storage.set('shard-v2-demo',state.demo);
const currency = p => esc(p.symbol || 'TOKEN');
const amount = (p, value) => `${format(value,p.decimals)} ${currency(p)}`;
const activePool = () => state.pools.find(p=>p.id===state.selected);
const now = () => Math.floor(Date.now()/1000)+(state.mode==='live'?state.chainOffset:0);
async function updateChainTime() {const block=await state.provider.getBlock('latest');state.chainOffset=block.timestamp-Math.floor(Date.now()/1000);}
let toastTimer;
function toast(message, error=false) {
  const el=$('#toast'); el.textContent=message; el.className=`toast${error?' error':''}`; el.hidden=false;
  // Shown as a popover so it sits above an open dialog instead of behind its backdrop.
  try {if(el.matches(':popover-open')) el.hidePopover(); el.showPopover();} catch {}
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>{try {el.hidePopover();} catch {} el.hidden=true;},error?9000:6000);
}
function readableError(error) {
  if (error.code===4001 || error.code==='ACTION_REJECTED') return 'Request declined in your wallet. No new action was submitted.';
  if (error.code===-32002) return 'A wallet request is already waiting. Open your wallet to answer it.';
  const text=error.revert?.name || error.shortMessage || error.message || 'The action could not be completed.';
  const known={BidTooLow:'The minimum bid changed. Refresh the pool and try again.',InvalidState:'The pool changed state. Refresh to see available actions.',AuctionEnded:'The auction has ended. It is ready to settle.',AuctionLive:'The auction is still running.',UnsupportedPaymentToken:'This token does not transfer exact amounts. Fee and rebasing tokens are unsupported.',AllSharesOwned:'You own the entire basket. Redeem it before an auction begins.',HighestBidderCannotRefund:'The leading bid stays escrowed until settlement.',NothingToWithdraw:'There is no balance available for this action.',PaymentFailed:'This address cannot receive the payment. Use another withdrawal address.'};
  for (const [key,value] of Object.entries(known)) if(text.includes(key)) return value;
  return text.slice(0,450);
}
function modalError(error) { const node=$('#modal').open&&$('#modal-error'); if(node){node.hidden=false;node.textContent=readableError(error);node.scrollIntoView({block:'nearest'});} else toast(readableError(error),true); }
function progress(message) {const el=$('#modal-status');if(el) el.textContent=message;}
/** Reads an amount a person typed. Says what is wrong in plain words instead of failing inside the number library. */
function parseAmount(text, decimals, what='an amount') {
  const typed=String(text??'').replace(/\s/g,''),tidy=/^\d+,\d+$/.test(typed)?typed.replace(',','.'):typed;
  if(!tidy) throw Error(`Enter ${what}.`);
  if(!/^(\d+\.?\d*|\.\d+)$/.test(tidy)) throw Error(`Enter ${what} as a plain number, such as 0.5.`);
  const [whole,places='']=tidy.split('.');
  if(places.length>decimals) throw Error(decimals?`Use at most ${decimals} decimal places.`:'This currency has no decimal places.');
  return parseUnits(`${whole||'0'}${places?`.${places}`:''}`,decimals);
}
async function run(work) {
  if(state.busy) return;
  state.busy=true;
  const controls=[...document.querySelectorAll('button')].map(el=>[el,el.disabled]);
  controls.forEach(([el])=>el.disabled=true);
  const err=$('#modal-error');if(err) err.hidden=true;
  try {await work();} catch(error) {console.warn('Shard action:',error);modalError(error);} finally {
    state.busy=false;controls.forEach(([el,was])=>el.disabled=was);progress('');
  }
}
async function send(transaction, step='') {
  await verifyNetwork();
  const accounts=await eth().request({method:'eth_accounts'});
  if(!accounts[0]||!same(accounts[0],state.account)) throw Error('Your wallet account changed. Reconnect before continuing.');
  progress(`${step}Confirm this transaction in your wallet.`);
  const sent=await transaction();
  progress(`${step}Waiting for confirmation of ${short(sent.hash)}`);
  const receipt=await sent.wait();
  if(receipt.status!==1) throw Error('The transaction reverted.');
  return receipt;
}
function closeModal() {if(!state.busy){$('#modal').close();state.selected=null;shown=null;}}
function timeLeft(end) {
  const seconds=Math.max(0,end-now());
  if(!seconds) return 'Ready to settle';
  const days=Math.floor(seconds/86400),hours=Math.floor(seconds%86400/3600),minutes=Math.floor(seconds%3600/60);
  return days?`${days}d ${hours}h left`:`${hours}h ${minutes}m left`;
}
const wonBasket = p => p.sold&&!!currentAccount()&&same(p.highestBidder,currentAccount());
function hasPosition(p) {return B(p.userShares)+B(p.userLocked)+B(p.userBid)+B(p.userCredits)>0n || same(p.seller,currentAccount()) || wonBasket(p);}

// ---------------------------------------------------------------------------
// What the page shows. Everything below up to the wallet code builds markup;
// every value that came from a person or a contract goes through esc().

const ICONS = {
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  wallet: '<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H17a2 2 0 0 1 2 2v1"/><path d="M4 7.5V17a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2H6.5A2.5 2.5 0 0 1 4 7.5Z"/><path d="M16 13.5h.01"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  back: '<path d="m15 6-6 6 6 6"/>',
  forward: '<path d="m9 6 6 6-6 6"/>',
  expand: '<path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/>',
  hatch: '<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/><path d="M10 12h10M16 8l4 4-4 4"/>',
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
const held = p => B(p.userShares)+B(p.userLocked);
const part = (value, whole) => whole>0n ? Number(value*10000n/whole)/10000 : 0;
const percent = (value, whole) => whole>0n ? Number(value*100n/whole) : 0;
const fundedPercent = p => p.funded ? 100 : percent(B(p.totalDeposited),B(p.price));
const ownership = p => B(p.price)>0n ? String(Number(held(p)*10000n/B(p.price))/100) : '0';
const count = (n, word) => `${n} ${word}${n===1?'':'s'}`;
const inFilter = (p, filter) => filter==='all'||(filter==='funding'?['funding','ready','draft'].includes(status(p)):status(p)===filter);

/** The pool's stone: lit as far as it is funded, palest where the visitor holds shares. */
function poolStone(p, size, sweep=false) {
  const price=B(p.price);
  return stone({seed:p.address,look:p.palette,funded:p.funded?1:part(B(p.totalDeposited),price),mine:part(held(p),price),state:status(p),size,sweep});
}
/** The pool's funding gauge, small enough to pin to its artwork. */
const seal = (p, sweep=false) => `<span class="seal">${poolStone(p,'mini',sweep)}</span>`;
/** Up to four pictures from the basket, laid out to fill a card. */
function collage(p) {
  const some=p.assets.slice(0,4),extra=p.assets.length-some.length;
  return `<div class="collage" data-pieces="${some.length}">${some.map((a,i)=>`<span class="collage-cell">${art(a)}${extra&&i===3?`<span class="collage-more">+${extra}</span>`:''}</span>`).join('')}</div>`;
}
/** The first three pictures, fanned out with the first on top. */
function fan(p) {
  const some=p.assets.slice(0,3);
  return `<span class="fan" data-pieces="${some.length}">${some.map((a,i)=>`<span class="fan-card">${art(a,{eager:true})}</span>`).reverse().join('')}</span>`;
}
/** What a basket is called when nobody has named it: its collection and what is in it. */
function basketTitle(assets, names) {
  const first=assets[0],name=names.get(first.address.toLowerCase())||'NFT';
  if(assets.length===1) return `${name} ${tokenLabel(first.id)}`;
  return basketKinds(assets)===1?`${name}, ${assets.length} pieces`:`${name} and ${assets.length-1} more`;
}
const basketKinds = assets => new Set(assets.map(a=>a.address.toLowerCase())).size;
function basketCollection(assets, names) {
  const kinds=basketKinds(assets);
  return kinds===1?names.get(assets[0].address.toLowerCase())||short(assets[0].address):`${kinds} collections`;
}
function tintStyle(p) {
  const tint=stoneTint({seed:p.address,look:p.palette});
  return `--stone-lit:${tint.lit};--stone-own:${tint.own};--stone-ghost:${tint.ghost}`;
}
function legend(p) {
  const s=status(p);
  if(s==='draft'||s==='cancelled') return '';
  const funded=fundedPercent(p),items=[`<li><i class="key"></i>Funded <b>${funded}%</b></li>`];
  if(held(p)>0n) items.push(`<li><i class="key yours"></i>Yours <b>${ownership(p)}%</b></li>`);
  if(funded<100) items.push(`<li><i class="key open"></i>Open <b>${100-funded}%</b></li>`);
  return `<ul class="legend">${items.join('')}</ul>`;
}
/** The two figures that matter most at each stage of a pool's life. */
function figures(p, s) {
  const price=B(p.price);
  if(s==='funding') return [['Funded',`${format(p.totalDeposited,p.decimals)} <span>of ${amount(p,price)}</span>`],['Progress',`${fundedPercent(p)}%`]];
  if(s==='ready') return [['Pool price',amount(p,price)],['Bidding opens at',amount(p,price*2n)]];
  if(s==='auction') return [['Leading valuation',amount(p,p.highestBid)],['Auction closes',timeLeft(p.auctionEnd)]];
  if(s==='sold') return [['Sale valuation',amount(p,p.saleProceeds&&B(p.saleProceeds)>0n?p.saleProceeds:p.highestBid)],['Proceeds',B(p.remainingProceeds)>0n?'Claims open':'Paid out']];
  return [['Pool price',amount(p,price)],['Status',s==='draft'?'Waiting on the seller':'Cancelled']];
}
function yours(p) {
  if(B(p.userCredits)>0n) return `${amount(p,p.userCredits)} ready to withdraw`;
  if(p.cancelled&&hatch(p).shares>0n) return `${amount(p,p.userShares)} to withdraw`;
  if(held(p)>0n) {const shares=format(held(p),p.decimals);return `You hold ${shares} ${shares==='1'?'share':'shares'}`;}
  if(B(p.userBid)>0n) return same(p.highestBidder,currentAccount())?'Your bid is leading':'You were outbid';
  if(wonBasket(p)) return 'You won this basket';
  return p.sold||p.cancelled?'You listed this basket':'Your basket';
}
function card(p) {
  const s=status(p);
  return `<article class="pool" tabindex="0" role="button" aria-label="Open ${esc(p.name)}" data-open-pool="${esc(p.id)}" style="${tintStyle(p)}">
    <div class="pool-tray" data-state="${s}">${collage(p)}${seal(p)}</div>
    <div class="pool-body">
      <p class="chip plain ${s}">${labels[s]}</p>
      <h3 class="pool-name">${esc(p.name)}</h3>
      <p class="pool-collection"><span>${esc(p.collection)}</span><span>${count(p.assets.length,'NFT')}</span></p>
      <dl class="pool-figures">${figures(p,s).map(([label,value])=>`<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
      ${hasPosition(p)?`<p class="pool-yours"><span class="dot"></span>${yours(p)}</p>`:''}
    </div>
  </article>`;
}
function emptyState() {
  const waiting=state.mode==='live'&&!state.account;
  const title=state.loading?'Loading onchain pools…':state.loadError?'Connection needs attention':waiting?'Connect to your network':state.view==='positions'?'Your collection starts here':'No pools found';
  const text=state.loadError||(waiting?'Connect an Ethereum wallet, choose the configured network, and load your V2 factory.':state.query?'Try another name, token ID, or address.':state.view==='positions'?'Fund a pool or create one, and it will show up here.':'Change the filters or create a basket to get started.');
  return `<div class="empty">${stone({seed:'empty',look:0,state:'draft',size:'mini'})}<h3>${title}</h3><p>${esc(text)}</p>${waiting?'<button class="button primary" data-action="wallet">Connect wallet</button>':'<button class="button quiet" data-action="create">Create a pool</button>'}</div>`;
}

// The hero shows one real pool: the open one closest to full, or failing that
// the next most active. With no pools loaded it shows a labelled example.
const featureRank = {funding:0,auction:1,ready:2,sold:3,draft:4,cancelled:5};
let featureShown = null;
let shown = null; // the pool the dialog is showing and how funded it looked, so new funding can animate in
function featuredPool() {
  return [...state.pools].sort((a,b)=>featureRank[status(a)]-featureRank[status(b)]||fundedPercent(b)-fundedPercent(a))[0];
}
function featureLine(p, s) {
  if(s==='funding') return `<strong>${format(p.totalDeposited,p.decimals)}</strong> of ${amount(p,p.price)} funded`;
  if(s==='ready') return `Fully funded. Bidding opens at <strong>${amount(p,B(p.price)*2n)}</strong>`;
  if(s==='auction') return `<strong>${amount(p,p.highestBid)}</strong> leading, ${timeLeft(p.auctionEnd).toLowerCase()}`;
  if(s==='sold') return `Sold at a <strong>${amount(p,p.saleProceeds&&B(p.saleProceeds)>0n?p.saleProceeds:p.highestBid)}</strong> valuation`;
  return s==='draft'?'Waiting for the seller to escrow the basket':'Cancelled by the seller';
}
function renderFeature() {
  const p=featuredPool(),s=p&&status(p);
  const shown=p?[state.mode,p.id,p.name,s,p.totalDeposited,p.price,p.highestBid,p.saleProceeds,p.userShares,p.userLocked,p.symbol,s==='auction'?timeLeft(p.auctionEnd):''].map(String).join('|'):'example';
  if(shown===featureShown) return;
  const sweep=featureShown===null;
  featureShown=shown;
  document.body.style.setProperty('--glow',p?stoneTint({seed:p.address,look:p.palette}).lit:'');
  $('#hero-feature').innerHTML=p
    ?`<div class="feature" style="${tintStyle(p)}"><button class="feature-art" data-open-pool="${esc(p.id)}" aria-label="Open ${esc(p.name)}">${fan(p)}${seal(p,sweep)}</button><div class="feature-caption"><div><p class="chip plain ${s}">${labels[s]}</p><p class="feature-name">${esc(p.name)}</p><p class="feature-figure">${featureLine(p,s)}</p></div><button class="button quiet small" data-open-pool="${esc(p.id)}">View pool</button>${legend(p)}</div></div>`
    :`<div class="feature"><div class="feature-stone">${stone({seed:'example',look:0,funded:.62,mine:.08,size:'hero',sweep})}</div><div class="feature-caption"><div><p class="feature-name">An example pool</p><p class="feature-figure">Each facet is a slice of the pool. Lit facets are funded.</p></div><ul class="legend"><li><i class="key"></i>Funded <b>62%</b></li><li><i class="key yours"></i>Yours <b>8%</b></li><li><i class="key open"></i>Open <b>38%</b></li></ul></div></div>`;
}
let gridShown = null;
function render() {
  if(state.mode==='demo') state.pools=state.demo;
  syncSource();
  const network=networkName(state.config.chainId);
  $('#network-label').textContent=state.mode==='demo'?'Demo sandbox':network;
  $('#network-button .dot').classList.toggle('good',state.mode==='live');
  $('#connect-button').innerHTML=state.account?`<span class="dot good"></span><span class="wallet">${short(state.account)}</span>`:'Connect wallet';
  $('#connect-button').setAttribute('aria-label',state.account?`Wallet ${state.account}. Open wallet details`:'Connect wallet');
  $('#search-clear').hidden=!state.query;
  $('#market-title').textContent=state.view==='positions'?'Your piece of the market.':'Find your next piece.';
  document.querySelectorAll('[data-nav]').forEach(el=>el.classList.toggle('active',el.dataset.nav===state.view));
  $('#mode-banner').innerHTML=state.mode==='demo'?`<span class="tag">Demo</span><span>Sample pools. Everything you do here is simulated.</span><button class="link" data-action="settings">Set up a live network</button>`:`<span class="tag good">Live</span><span>${esc(network)}, factory ${esc(short(state.config.factory))}. ${state.account?'Wallet connected.':'Connect your wallet to load pools.'}</span><button class="link" data-action="settings">Network settings</button>`;
  const list=state.pools.filter(p=>state.view!=='positions'||hasPosition(p));
  const filtered=list.filter(p=>inFilter(p,state.filter)&&`${p.name} ${p.address} ${p.collection} ${p.assets.map(a=>`${a.address} ${a.id} ${peek(a)?.name||''}`).join(' ')}`.toLowerCase().includes(state.query.toLowerCase()));
  document.querySelectorAll('[data-count]').forEach(el=>{el.textContent=list.filter(p=>inFilter(p,el.dataset.count)).length;});
  // Only touch the grid when it would look different, so pictures are not reloaded for nothing.
  const grid=filtered.length?filtered.map(card).join(''):emptyState();
  if(grid!==gridShown) {gridShown=grid;$('#pool-grid').innerHTML=grid;}
  $('#market-message').textContent=state.mode==='demo'?'These are sample pools. The artwork is drawn in your browser for the demo; none of it is a real NFT, price or owner.':state.loading?'Reading pool contracts…':state.loadError||`Showing ${state.pools.length} of ${state.total} pools.${state.failedPools?` ${state.failedPools} could not be read; refresh to retry.`:''}${state.loadedStart>0?' Load older pools to discover more positions.':''}`;
  $('#load-more').hidden=state.mode!=='live'||state.loadedStart===0||state.loading;
  renderFeature();
}
function openModal(title, kicker, body, narrow=false, kind='') {
  $('#modal').dataset.kind=kind;
  $('#modal-content').innerHTML=`<div class="modal-head"><div><p class="modal-kicker">${kicker}</p><h2 id="modal-title">${esc(title)}</h2></div><button class="icon-button modal-close" data-action="close" aria-label="Close dialog">${icon('close')}</button></div>${body}<div class="modal-feedback"><div class="error-note" id="modal-error" role="alert" hidden></div><p id="modal-status" class="modal-status" role="status"></p></div>`;
  $('#modal').classList.toggle('narrow',narrow);
  if(!$('#modal').open) $('#modal').showModal();
}

// ---------------------------------------------------------------------------
// Wallet and chain.

async function verifyNetwork() {
  if(!state.provider) throw Error('Connect your wallet first.');
  const chain=Number(await eth().request({method:'eth_chainId'}));state.walletChain=chain;
  if(chain!==Number(state.config.chainId)) throw Error(`Your wallet is on ${networkName(chain)}. Switch to ${networkName(state.config.chainId)} in Network settings.`);
}

// Wallets announce themselves (EIP-6963). A browser with a single older wallet
// only offers window.ethereum, so that is the fallback when nothing announces.
const announced=new Map();
window.addEventListener('eip6963:announceProvider',event=>{
  const {info,provider}=event.detail||{};
  if(!info?.uuid||typeof provider?.request!=='function') return;
  announced.set(String(info.uuid),{id:String(info.uuid),key:String(info.rdns||info.uuid),name:String(info.name||'Wallet').slice(0,40),icon:String(info.icon||''),provider});
  if($('#modal').open&&$('#modal').dataset.kind==='wallet'&&!state.busy) openWallet();
});
window.dispatchEvent(new Event('eip6963:requestProvider'));
function walletList() {
  if(announced.size) return [...announced.values()];
  return window.ethereum?[{id:'injected',key:'injected',name:window.ethereum.isMetaMask?'MetaMask':'Browser wallet',icon:'',provider:window.ethereum}]:[];
}
// A wallet's icon is only ever shown as an image, and only from an inline image.
const walletIcon = w => /^data:image\/(png|jpeg|gif|webp|svg\+xml)[;,]/i.test(w?.icon||'')?`<img src="${esc(w.icon)}" alt="" width="40" height="40">`:icon('wallet');
const watched=new WeakSet();
function watch(provider) {
  if(watched.has(provider)||typeof provider.on!=='function') return;
  watched.add(provider);
  provider.on('accountsChanged',async accounts=>{
    if(provider!==state.eth) return;
    if(!accounts?.length) {forget();} else {state.account=getAddress(accounts[0]);state.signer=await state.provider.getSigner();}
    if($('#modal').open&&!state.busy)$('#modal').close();state.selected=null;shown=null;
    if(state.mode==='live')await loadLive();else render();
  });
  provider.on('chainChanged',async chain=>{
    if(provider!==state.eth) return;
    state.walletChain=Number(chain);state.provider=new BrowserProvider(provider,'any');
    if(state.account)state.signer=await state.provider.getSigner();
    if(state.mode==='live'&&!state.busy)await loadLive();
    if($('#modal').open&&$('#modal').dataset.kind==='wallet'&&!state.busy) openWallet();
  });
}
async function adopt(choice) {
  state.eth=choice.provider;state.wallet={name:choice.name,icon:choice.icon};
  state.provider=new BrowserProvider(choice.provider,'any');
  state.signer=await state.provider.getSigner();state.account=await state.signer.getAddress();
  state.walletChain=Number(await choice.provider.request({method:'eth_chainId'}));
  watch(choice.provider);storage.set('shard-v2-wallet',choice.key);
}
function forget() {state.account=null;state.signer=null;state.provider=null;state.eth=null;state.wallet=null;state.walletChain=null;storage.set('shard-v2-wallet',null);}
async function connect(id) {
  const choice=walletList().find(w=>w.id===id);
  if(!choice) throw Error('That wallet is no longer available. Close this and try again.');
  progress(`Approve the connection in ${choice.name}.`);
  const accounts=await choice.provider.request({method:'eth_requestAccounts'});
  if(!accounts?.length) throw Error('The wallet did not share an account.');
  await adopt(choice);
  const back=walletReturn;walletReturn=null;
  if(state.mode==='live') {
    await loadLive();
    if(back&&state.pools.some(p=>p.id===back)) openPool(back); else {$('#modal').close();state.selected=null;}
    toast(`Wallet connected: ${short(state.account)}.`);
  } else {render();openWallet();toast(`Wallet connected: ${short(state.account)}. The demo still uses simulated funds.`);}
}
async function disconnect() {
  // Sites cannot sign a wallet out. Ask it to forget this site where that is supported, and forget it here either way.
  try {await state.eth?.request({method:'wallet_revokePermissions',params:[{eth_accounts:{}}]});} catch {}
  forget();
  if(state.mode==='live') await loadLive(); else render();
  openWallet();toast('Wallet disconnected from this site.');
}
/** Restores a wallet the visitor already connected, without prompting. */
async function reconnect() {
  const saved=storage.get('shard-v2-wallet',null);
  if(!saved&&state.mode!=='live') return;
  await new Promise(resolve=>setTimeout(resolve,120));
  const list=walletList(),choice=list.find(w=>w.key===saved)||(state.mode==='live'?list[0]:null);
  if(!choice) return;
  const accounts=await choice.provider.request({method:'eth_accounts'});
  if(accounts?.length) await adopt(choice);
}
let walletReturn=null;
function openWallet() {
  if(state.selected) walletReturn=state.selected;
  state.selected=null;shown=null;
  const demo=state.mode==='demo';
  if(state.account) {
    const wrong=!demo&&state.walletChain!==null&&state.walletChain!==Number(state.config.chainId);
    openModal('Your wallet','<span class="dot good"></span><span>Connected</span>',`<div class="modal-body">
      <div class="wallet-card"><span class="wallet-mark">${walletIcon(state.wallet)}</span><div><p class="wallet-name">${esc(state.wallet?.name||'Wallet')}</p><code id="wallet-address">${esc(state.account)}</code></div><button class="icon-button" data-action="copy-address" aria-label="Copy address">${icon('copy')}</button></div>
      <dl class="rows wallet-rows">
        <div><dt>Wallet network</dt><dd>${state.walletChain===null?'Unknown':`${esc(networkName(state.walletChain))} <span class="fine">${state.walletChain}</span>`}</dd></div>
        <div><dt>This site is using</dt><dd>${demo?'Demo sandbox':esc(networkName(state.config.chainId))}</dd></div>
      </dl>
      ${demo?'<p class="note">You are in the demo. Nothing here touches your wallet until you set up a live network.</p>':wrong?`<p class="note warn">Your wallet is on ${esc(networkName(state.walletChain))}, but this site is set to ${esc(networkName(state.config.chainId))}. Switch networks in Network settings.</p>`:''}
      <div class="button-row"><button class="button primary small" data-action="settings">${demo?'Set up a live network':'Network settings'}</button><button class="button quiet small" data-action="disconnect">Disconnect</button></div>
    </div>`,true,'wallet');
    return;
  }
  const list=walletList();
  openModal('Connect a wallet','<span>Wallet</span>',`<div class="modal-body">${list.length
    ?`<p class="wallet-lede">Choose a wallet found in this browser. Shard only asks for your address; every transaction is confirmed in your wallet.</p>
      <ul class="wallet-list">${list.map(w=>`<li><button class="wallet-option" data-wallet="${esc(w.id)}"><span class="wallet-mark">${walletIcon(w)}</span><span class="wallet-name">${esc(w.name)}</span><span class="wallet-hint">Detected</span>${icon('arrow')}</button></li>`).join('')}</ul>`
    :`<div class="wallet-none">${stone({seed:'wallet',look:0,state:'draft',size:'mini'})}<h3>No wallet found in this browser</h3><p>To use Shard on a live network, open this page in a browser with an Ethereum wallet extension, or in a wallet app&rsquo;s built-in browser, then connect again.</p></div>
      <p class="note">${demo?'You do not need a wallet for the demo. Fund, bid and claim with simulated funds to see how a pool works.':'Without a wallet, you can still switch to the demo sandbox in Network settings.'}</p>
      <div class="button-row"><button class="button primary small" data-action="${demo?'close':'settings'}">${demo?'Keep exploring the demo':'Network settings'}</button><a class="button quiet small" href="https://ethereum.org/wallets/" target="_blank" rel="noopener noreferrer">About Ethereum wallets</a></div>`}
  </div>`,true,'wallet');
}
async function tokenMetadata(address) {
  if(same(address,ZeroAddress)) return {decimals:18,symbol:'ETH'};
  const token=new Contract(address,TOKEN_ABI,state.provider);
  let decimals=18,symbol='TOKEN';
  try {decimals=Number(await token.decimals());} catch {}
  try {symbol=(await token.symbol()).slice(0,16);} catch {}
  if(decimals>36) throw Error('This interface supports payment tokens with up to 36 decimal places.');
  return {decimals,symbol};
}
/** The name each NFT contract in a basket gives itself, by lower-case address. */
async function collectionNames(assets) {
  const addresses=[...new Set(assets.map(a=>a.address.toLowerCase()))];
  const names=await Promise.all(addresses.map(collectionName));
  return new Map(addresses.map((address,i)=>[address,names[i]]));
}
async function readPool(address) {
  const p=new Contract(address,state.artifacts.ShardV2.abi,state.provider);
  const who=state.account||ZeroAddress;
  const keys=['price','totalDeposited','highestBid','auctionEnd','saleProceeds','cashSaleProceeds','remainingProceeds','remainingClaimShares','highestBidder','seller','paymentToken','listed','funded','auctionStarted','sold','cancelled','decimals'];
  const values=await Promise.all(keys.map(key=>p[key]()));
  const data=Object.fromEntries(keys.map((key,i)=>[key,values[i]]));
  const [[assets,ids],userShares,userLocked,userBid,userCredits]=await Promise.all([p.getAssets(),p.balanceOf(who),p.lockedTokens(who),p.pendingReturns(who),p.credits(who)]);
  const metadata=await tokenMetadata(data.paymentToken);
  const basket=assets.map((a,i)=>({address:a,id:ids[i].toString()}));
  const names=await collectionNames(basket);
  const model={...data,id:address,address,name:basketTitle(basket,names),collection:basketCollection(basket,names),palette:Number(BigInt(address)%BigInt(LOOK_COUNT)),
    currency:data.paymentToken,decimals:Number(data.decimals),symbol:metadata.symbol,auctionEnd:Number(data.auctionEnd),
    assets:basket,userShares,userLocked,userBid,userCredits};
  if(model.funded&&!model.sold&&(!model.auctionStarted||model.auctionEnd>now())) {
    try {model.minBid=(await p.getBid(who))[0];} catch {model.minBid=null;}
  }
  return model;
}
async function loadLive(older=false) {
  state.loading=true;state.loadError='';if(!older) {state.pools=[];state.failedPools=0;retryMissing();}
  render();
  try {
    if(!state.account) return;
    if(!isAddress(state.config.factory)||same(state.config.factory,ZeroAddress)) throw Error('Set a deployed ShardFactoryV2 address in Network settings.');
    await verifyNetwork();
    await updateChainTime();
    if(await state.provider.getCode(state.config.factory)==='0x') throw Error('The configured factory address has no contract on this network.');
    const factory=new Contract(state.config.factory,state.artifacts.ShardFactoryV2.abi,state.provider);
    const count=Number(await factory.getTotalShards());state.total=count;
    const end=older?state.loadedStart:count,start=Math.max(0,end-24);
    const addresses=[...(await factory.getAllShards(start,end))].reverse();
    const pools=[];
    for(let i=0;i<addresses.length;i+=3){
      const results=await Promise.allSettled(addresses.slice(i,i+3).map(readPool));
      for(const result of results) if(result.status==='fulfilled') pools.push(result.value); else {state.failedPools++;console.warn('Pool read failed',result.reason);}
    }
    state.loadedStart=start;state.pools=older?[...state.pools,...pools]:pools;
  } catch(error) {state.loadError=readableError(error);state.total=0;state.loadedStart=0;}
  finally {state.loading=false;render();}
}
async function refreshSelected() {
  if(state.mode==='demo') {persistDemo();render();}
  else {
    await updateChainTime();
    const fresh=await readPool(state.selected),index=state.pools.findIndex(p=>p.id===state.selected);
    if(index<0) state.pools.unshift(fresh); else state.pools[index]=fresh;
    render();
  }
  if(state.selected) openPool(state.selected);
}

// ---------------------------------------------------------------------------
// The pool dialog.

function detailActions(p) {
  const s=status(p),can=state.mode==='demo'||!!state.account;
  if(!can) return '<button class="button primary wide" data-action="wallet">Connect wallet</button>';
  if(s==='draft') return same(p.seller,currentAccount())?'<p class="note">Your pool is created. Approve each NFT, then escrow the basket to open funding.</p><button class="button primary wide" data-pool-action="list">Approve and escrow basket</button>':'<p class="note">The seller must escrow the complete basket before funding opens.</p>';
  if(s==='funding') {
    const left=B(p.price)-B(p.totalDeposited);
    // Offer a quarter, a half and all of what is left, labelled with the amounts themselves.
    const fills=[...new Map([left/4n,left/2n,left].filter(v=>v>0n).map(v=>[exact(v,p.decimals),v])).keys()];
    return `<form id="action-form" data-submit-action="fund"><label class="field"><span>Your contribution (${currency(p)})</span><input id="action-amount" name="amount" inputmode="decimal" placeholder="0.00" required autocomplete="off"></label><div class="quick" role="group" aria-label="Suggested amounts">${fills.map((value,i)=>`<button type="button" data-fill="${esc(value)}">${i===fills.length-1?`${format(left,p.decimals)} ${currency(p)}, the rest`:`${esc(format(parseUnits(value,p.decimals),p.decimals))} ${currency(p)}`}</button>`).join('')}</div><p class="preview" id="action-preview" aria-live="polite">${actionPreview(p,'fund','')}</p><button class="button primary wide" type="submit">${state.mode==='demo'?'Simulate contribution':'Fund this basket'}</button></form>${hatch(p).shares>0n?'':`<p class="hatch-line">${icon('hatch')}<span><b>Safety hatch.</b> Until this pool fills, you can withdraw your whole contribution directly from the contract, with no fees.</span></p>`}`;
  }
  if(s==='sold') return `<p class="note good">${wonBasket(p)?'You received this basket.':'The basket has a new owner.'} ${B(p.remainingProceeds)>0n?(wonBasket(p)?'The other shareholders can now claim their part of your bid.':B(p.userShares)>0n?'Claim your part of the proceeds below.':'Shareholders can claim their part of the proceeds.'):'No sale proceeds remain to claim.'}</p>`;
  if(s==='cancelled') return `<p class="note">The seller cancelled this pool and took the NFTs back. ${hatch(p).shares>0n?'Your contribution never left the pool contract. Withdraw it through the safety hatch below.':'Contributions never left the pool contract, and everyone who funded it can still withdraw in full.'}</p>`;
  if(s==='auction'&&p.auctionEnd<=now()) return '<p class="note">Bidding has closed. Anyone can settle the auction to deliver the NFTs and open claims.</p><button class="button primary wide" data-pool-action="settle">Settle auction</button>';
  if(B(p.userShares)+B(p.userLocked)===B(p.price)) return p.auctionStarted?'<p class="note">You own all shares. This auction must settle normally; full ownership cannot bypass a live bid.</p>':'<p class="note">You own 100% of the shares. Redeem the basket before an auction starts.</p><button class="button primary wide" data-pool-action="redeem">Redeem basket</button>';
  const minimum=state.mode==='demo'?quote(p):p.minBid;
  if(minimum===null||minimum===undefined) return '<p class="note">A bid quote could not be loaded. Refresh this pool before bidding.</p>';
  const outbid=p.auctionStarted&&B(p.userBid)>0n&&!same(p.highestBidder,currentAccount());
  return `${outbid?`<p class="note warn">You have been outbid at a ${amount(p,p.highestBid)} valuation. Raise your bid, or release it under Your position.</p>`:''}<form id="action-form" data-submit-action="bid"><label class="field"><span>${p.auctionStarted?'Additional bid':'Opening bid'} (${currency(p)})</span><input id="action-amount" name="amount" inputmode="decimal" value="${exact(minimum,p.decimals)}" required autocomplete="off"><small>Minimum additional cash: ${esc(exact(minimum,p.decimals))} ${currency(p)}. Your shares and existing bid are included in this quote.</small></label><p class="preview" id="action-preview" aria-live="polite">${actionPreview(p,'bid',exact(minimum,p.decimals))}</p><button class="button primary wide" type="submit">${state.mode==='demo'?'Simulate bid':'Place bid'}</button></form><p class="fine">${p.auctionStarted?'Each new bid raises the valuation by at least 1%. Late bids extend the end to 24 hours away.':'Opening valuation starts at 2× the pool target. The first bid starts a 7-day auction.'}</p>`;
}
/** One line under the amount box saying what the typed amount would do. */
function actionPreview(p, kind, text) {
  const price=B(p.price),owned=held(p),left=price-B(p.totalDeposited);
  let value;
  if(!String(text).trim()) return kind==='fund'?`Anything over ${amount(p,left)} comes back to you as a credit.`:'';
  try {value=parseAmount(text,p.decimals);} catch(error) {return `<span class="warn">${esc(error.message)}</span>`;}
  const share=v=>`${Number(v*10000n/price)/100}%`;
  if(kind==='fund') {
    if(value===0n) return '<span class="warn">Enter an amount above zero.</span>';
    const taken=value>left?left:value;
    return `You would hold <b>${share(owned+taken)}</b> of the pool${taken===left?', and this fills it':''}.${value>left?` ${amount(p,value-left)} comes back to you as a credit.`:''}${taken===left?' Filling the pool pays the seller and closes the safety hatch.':''}`;
  }
  const minimum=state.mode==='demo'?quote(p):p.minBid;
  if(minimum!==null&&minimum!==undefined&&value<B(minimum)) return `<span class="warn">Below the minimum of ${esc(exact(minimum,p.decimals))} ${currency(p)}.</span>`;
  if(owned>=price) return '';
  return `Values the basket at <b>${amount(p,(B(p.userBid)+value)*price/(price-owned))}</b>${owned>0n?`, counting your ${share(owned)} of the shares`:''}.`;
}
/** Where the pool is on its way from escrow to settlement. */
function stages(s) {
  if(s==='cancelled') return '';
  const current={draft:0,funding:1,ready:2,auction:2,sold:3}[s];
  return `<ol class="stages" aria-label="Stage of this pool">${['Escrow','Funding','Auction','Settled'].map((name,i)=>`<li class="${i<current?'done':''}"${i===current?' aria-current="step"':''}>${name}</li>`).join('')}</ol>`;
}
/** The safety hatch, for someone whose money is in a pool that has not filled. */
function hatchPanel(p) {
  const {shares,total}=hatch(p);
  if(shares===0n) return '';
  const demo=state.mode==='demo',explorer=!demo&&explorers[Number(state.config.chainId)],credited=total-shares;
  return `<div class="hatch-panel">
    <p class="hatch-label">${icon('hatch')}Safety hatch</p>
    <p>${p.cancelled?'The seller cancelled this pool, and the hatch stays open.':'This pool has not filled, so the hatch is open.'} Your ${amount(p,shares)} is still in the pool contract, and you can take all of it back with no fees${demo?'':'. Network gas is the only cost'}.${credited>0n?` The withdrawal also collects the ${amount(p,credited)} already credited to you.`:''}</p>
    <button class="button primary wide" data-pool-action="exit">${demo?'Simulate withdrawing':'Withdraw'} ${amount(p,total)}</button>
    ${demo?'':'<p class="fine">Your wallet will ask twice: once to take your contribution out of the pool, once to send it to you.</p>'}
    <details class="more-options"><summary>Withdraw without this site</summary>
      <p>${demo?'On a live network, the':'The'} hatch is part of the pool contract, not of this site. From any wallet or block explorer, send the pool these two calls in order, with no ETH attached. A wallet that sends raw transactions takes the data shown under each call.</p>
      <ol class="calls">
        <li><code>withdraw()</code><span>Takes your contribution out of the pool and credits it to you.</span><code class="fine">data 0x3ccfd60b</code></li>
        <li><code>withdrawPayments()</code><span>Sends the credit to your wallet.</span><code class="fine">data 0x6103d70b</code></li>
      </ol>
      ${demo?'':`<p class="hatch-address"><span>Pool contract</span><code title="${esc(p.address)}">${esc(short(p.address))}</code><button class="link" data-copy="${esc(p.address)}">Copy address</button>${explorer?`<a class="link" href="${explorer}/address/${esc(p.address)}" target="_blank" rel="noopener noreferrer">Open in block explorer</a>`:''}</p>`}
    </details>
  </div>`;
}
let pick = 0; // which NFT in the basket the pool dialog is showing
const picked = p => p.assets[Math.min(pick,p.assets.length-1)];
/** The words under the picture: what the piece is, where it comes from and what it is made of. */
function caption(p) {
  const asset=picked(p),known=piece(asset),index=p.assets.indexOf(asset);
  return `${p.assets.length>1?`<p class="piece-count">${index+1} of ${p.assets.length}</p>`:''}
    <h3 class="piece-name">${esc(pieceName(asset,known))}</h3>
    <p class="piece-from">${esc(known.collection||'Unnamed collection')}, token ${esc(tokenLabel(asset.id))}</p>
    ${known.state==='loading'?'<p class="fine">Reading this NFT from its contract…</p>':known.state==='missing'?'<p class="fine">This contract did not return details for the token. The pool still holds it by contract and token ID.</p>':''}
    ${known.description?`<p class="piece-about">${esc(known.description)}</p>`:''}
    ${known.traits.length?`<ul class="traits">${known.traits.map(([kind,value])=>`<li>${kind?`<span>${esc(kind)}</span>`:''}${esc(value)}</li>`).join('')}</ul>`:''}
    <p class="piece-contract"><span>NFT contract</span><code title="${esc(asset.address)}">${esc(short(asset.address))}</code><button class="link" data-copy="${esc(asset.address)}">Copy address</button>${asset.id.length>12?`<button class="link" data-copy="${esc(asset.id)}">Copy token ID</button>`:''}</p>`;
}
function gallery(p) {
  const asset=picked(p),index=p.assets.indexOf(asset);
  return `<button class="gallery-main" data-nft-zoom="${index}" aria-label="View ${esc(pieceName(asset))} larger">${art(asset,{eager:true})}<span class="gallery-zoom">${icon('expand')}</span></button>
    ${p.assets.length>1?`<ul class="gallery-strip" aria-label="NFTs in this basket">${p.assets.map((a,i)=>`<li><button data-nft-pick="${i}" aria-label="Show ${esc(pieceName(a))}"${i===index?' aria-current="true"':''}>${art(a)}</button></li>`).join('')}</ul>`:''}
    <div class="piece" id="piece">${caption(p)}</div>`;
}
function showPiece(index, focus=false) {
  const p=activePool();if(!p) return;
  pick=(index+p.assets.length)%p.assets.length;
  const node=$('#gallery');if(!node) return;
  node.innerHTML=gallery(p);
  if(focus) node.querySelector('[aria-current]')?.focus();
}
/** One NFT, as large as the screen allows. */
function openViewer(index) {
  const p=activePool();if(!p) return;
  showPiece(index);
  const asset=picked(p),known=piece(asset),many=p.assets.length>1,original=known.images.find(url=>url.startsWith('https://'));
  $('#viewer-content').innerHTML=`<figure class="viewer-figure">${art(asset,{eager:true})}
    <figcaption><div><p class="viewer-name">${esc(pieceName(asset,known))}</p><p class="viewer-from">${esc(known.collection||'Unnamed collection')}, token ${esc(tokenLabel(asset.id))}</p></div>
    ${many?`<p class="viewer-count">${pick+1} of ${p.assets.length}</p>`:''}${original?`<a class="link" href="${esc(original)}" target="_blank" rel="noopener noreferrer">Open original</a>`:''}</figcaption></figure>
    ${many?`<button class="icon-button viewer-step back" data-viewer-step="-1" aria-label="Previous NFT">${icon('back')}</button><button class="icon-button viewer-step forward" data-viewer-step="1" aria-label="Next NFT">${icon('forward')}</button>`:''}
    <button class="icon-button viewer-close" data-action="close-viewer" aria-label="Close viewer">${icon('close')}</button>`;
  if(!$('#viewer').open) $('#viewer').showModal();
}
// A piece that has just been read fills in wherever it is on the page.
onPiece(key=>{
  redraw(key);
  const p=activePool();
  if(p&&$('#piece')&&keyOf(picked(p))===key) {$('#piece').innerHTML=caption(p);if($('#viewer').open) openViewer(pick);}
  document.querySelectorAll('.nft-row').forEach(row=>{if(row.dataset.key===key) describeRow(row);});
});
function openPool(id) {
  state.selected=id;const p=activePool();if(!p) return;
  if(!shown||shown.id!==p.id) pick=0;
  const s=status(p),my=hasPosition(p),account=currentAccount();
  // When this pool was already showing and has funded further, only the new facets light up.
  const share=p.funded?1:part(B(p.totalDeposited),B(p.price)),grown=shown&&shown.id===p.id&&share>shown.share;
  const stoneMarkup=grown?stone({seed:p.address,look:p.palette,funded:share,mine:part(held(p),B(p.price)),state:s,size:'mini',sweep:true,from:shown.share}):poolStone(p,'mini');
  shown={id:p.id,share};
  const running=state.mode==='demo'&&s==='auction'&&p.auctionEnd>Date.now()/1000;
  const controls=running?`<div class="demo-controls"><span class="tag">Demo controls</span>${same(p.highestBidder,DEMO)?'<button class="link" data-pool-action="rival">Have a rival outbid you</button>':''}<button class="link" data-pool-action="advance">Skip to the end of the auction</button></div>`:'';
  const buttons=[];
  if(B(p.userBid)>0n&&!same(p.highestBidder,account)) buttons.push('<button class="button quiet small" data-pool-action="refund">Release losing bid</button>');
  if(p.sold&&B(p.userShares)>0n) buttons.push('<button class="button primary small" data-pool-action="claim">Claim proceeds</button>');
  if(!p.funded&&p.listed&&same(p.seller,account)) buttons.push('<button class="button quiet danger small" data-pool-action="cancel">Cancel pool</button>');
  const claim=B(p.remainingClaimShares)>0n?B(p.remainingProceeds)*B(p.userShares)/B(p.remainingClaimShares):0n;
  // Only what the visitor actually has in this pool; a column of zeroes says nothing.
  const holdings=[['Available shares',p.userShares,`${format(p.userShares,p.decimals)} SHARD`],['Shares locked in bids',p.userLocked,`${format(p.userLocked,p.decimals)} SHARD`],['Bid escrow',p.userBid,amount(p,p.userBid)],['Withdrawable payment',p.userCredits,amount(p,p.userCredits)],['Claim estimate',p.sold?p.userShares:0,amount(p,claim)]].filter(row=>B(row[1])>0n);
  // The stone's legend already gives the percentages, so the third figure says what happens next.
  const next=p.auctionStarted?['Auction timing',p.sold?'Complete':timeLeft(p.auctionEnd)]:s==='funding'?['Left to fund',amount(p,B(p.price)-B(p.totalDeposited))]:s==='ready'?['Bidding opens at',amount(p,B(p.price)*2n)]:['Funding progress',`${percent(B(p.totalDeposited),B(p.price))}% funded`];
  const kicker=`<span class="chip plain ${s}">${labels[s]}</span>${state.mode==='demo'?'<span class="tag">Demo</span>':''}<span>${esc(p.collection)}</span>`;
  openModal(p.name,kicker,`${stages(s)}<div class="modal-body"><div class="detail" style="${tintStyle(p)}">
    <div class="gallery" id="gallery">${gallery(p)}</div>
    <div class="detail-main">
      <div class="gauge"><span class="seal">${stoneMarkup}</span>${legend(p)||`<p class="fine">${s==='draft'?'Funding opens once the seller escrows the basket.':'This pool was cancelled before it filled.'}</p>`}</div>
      <dl class="figures">
        <div><dt>Pool target</dt><dd>${amount(p,p.price)}</dd></div>
        <div><dt>${p.auctionStarted?'Effective valuation':'Funded so far'}</dt><dd>${amount(p,p.auctionStarted?p.highestBid:p.totalDeposited)}</dd></div>
        <div><dt>${next[0]}</dt><dd>${next[1]}</dd></div>
        <div><dt>Your ownership</dt><dd>${ownership(p)}%</dd></div>
      </dl>
      <div class="action">${detailActions(p)}${controls}</div>
      <section class="position">
        <h3>Your position${state.mode==='demo'?' <span class="tag">Simulated</span>':''}</h3>
        ${holdings.length?`<dl class="rows">${holdings.map(([label,,value])=>`<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`:''}
        ${hatchPanel(p)}
        ${buttons.length?`<div class="button-row">${buttons.join('')}</div>`:''}
        ${B(p.userCredits)>0n&&hatch(p).shares===0n?`<label class="field"><span>Withdrawal recipient (optional)</span><input id="withdraw-recipient" placeholder="Your wallet address by default" autocomplete="off"></label><button class="button primary wide" data-pool-action="withdraw-cash">Withdraw ${amount(p,p.userCredits)}</button>`:''}
        ${B(p.userShares)>0n?`<details class="more-options"><summary>Transfer shares</summary><form id="transfer-form"><label class="field"><span>Recipient</span><input name="recipient" placeholder="0x…" required autocomplete="off"></label><label class="field"><span>Shares to transfer</span><input name="shares" inputmode="decimal" placeholder="0.0" required autocomplete="off"></label><button class="button quiet small" type="submit">Transfer shares</button></form></details>`:''}
        ${!my?`<p class="fine">You have no funds or shares in this pool${p.sold||p.cancelled?'':' yet'}.</p>`:holdings.length?'':`<p class="fine">${wonBasket(p)?'You won this basket. Nothing of yours is left in the pool.':'You listed this basket. Nothing of yours is in the pool right now.'}</p>`}
      </section>
    </div>
    <section class="detail-facts">
      <dl class="facts">
        <div><dt>In this basket</dt><dd>${count(p.assets.length,'NFT')}${basketKinds(p.assets)>1?` from ${basketKinds(p.assets)} collections`:''}, ${p.sold?'delivered to the buyer':p.cancelled?'no longer for sale':p.listed?'held in escrow by the pool':'not yet in escrow'}</dd></div>
        <div><dt>Pool contract</dt><dd><code>${esc(p.address)}</code></dd></div>
        <div><dt>Payment asset</dt><dd>${same(p.currency,ZeroAddress)?'Native ETH':`<code>${esc(p.currency)}</code>`}</dd></div>
        <div><dt>Seller</dt><dd><code>${esc(p.seller)}</code></dd></div>
      </dl>
      <p class="fine">${state.mode==='demo'?'This artwork is drawn for the demo and is not a real NFT.':'Names and pictures come from each NFT’s own contract, and anyone can copy a famous one. Check the contract address before you fund.'} NFTs are held in escrow through funding and auction. Payments are credited first, then withdrawn separately.</p>
    </section>
  </div></div>`,false,'pool');
}
async function ensureAllowance(p, value) {
  if(same(p.currency,ZeroAddress)||value===0n) return;
  const token=new Contract(p.currency,TOKEN_ABI,state.signer);
  const allowance=await token.allowance(state.account,p.address);
  if(allowance<value) {
    if(allowance>0n) {progress('Reset the existing token allowance in your wallet.');await send(()=>token.approve(p.address,0));}
    progress('Approve only the amount required for this action.');await send(()=>token.approve(p.address,value));
  }
}
const demoDone={fund:'Contribution added. Nothing left your wallet; this is the demo.',bid:'Bid placed in the demo. You are leading the auction.',settle:'Auction settled in the demo.',claim:'Proceeds claimed. Withdraw them below.',refund:'Your bid and shares are released.',exit:'Contribution withdrawn in full through the safety hatch. This is the demo; no real funds moved.','withdraw-cash':'Withdrawn in the demo. No real funds moved.',redeem:'Basket redeemed in the demo.',cancel:'Pool cancelled in the demo.',rival:'A rival outbid you. Raise your bid or release it.',advance:'The demo auction has ended. Settle it to finish.'};
async function poolAction(action, value=0n) {
  const p=activePool();if(!p) return;
  if(state.mode==='demo') {
    if(action==='withdraw-cash') {const recipient=$('#withdraw-recipient')?.value.trim();if(recipient&&(!isAddress(recipient)||same(recipient,ZeroAddress)||same(recipient,p.address))) throw Error('Enter a valid withdrawal address.');}
    simulate(p,action,value);persistDemo();toast(demoDone[action]||'Demo updated. No wallet transaction was made.');await refreshSelected();return;
  }
  if(!state.signer) throw Error('Connect your wallet before making a transaction.');
  await verifyNetwork();
  const contract=new Contract(p.address,state.artifacts.ShardV2.abi,state.signer);
  if(action==='fund'||action==='bid') {
    await ensureAllowance(p,value);
    const method=action==='fund'?'deposit':'offer';
    await send(()=>contract[method](same(p.currency,ZeroAddress)?0:value,{value:same(p.currency,ZeroAddress)?value:0}));
  } else if(action==='list') {
    for(const asset of p.assets){
      const nft=new Contract(asset.address,NFT_ABI,state.signer);
      if(!same(await nft.ownerOf(asset.id),state.account)) throw Error(`Your wallet does not own token #${asset.id}.`);
      if(!same(await nft.getApproved(asset.id),p.address)&&!await nft.isApprovedForAll(state.account,p.address)) await send(()=>nft.approve(p.address,asset.id));
    }
    await send(()=>contract.list());
  } else if(action==='exit') {
    // The safety hatch is two calls: withdraw() turns unfunded shares into a credit, withdrawPayments() pays it out.
    await send(()=>contract.withdraw(),'Step 1 of 2. ');
    try {await send(()=>contract.withdrawPayments(),'Step 2 of 2. ');}
    catch(error) {
      // The contribution is already out of the pool. Show the credit, with its own withdraw button, before saying what happened.
      try {await refreshSelected();} catch {}
      throw Error(`Your contribution is out of the pool and credited to you, but it has not been sent yet. ${readableError(error)} Use the withdraw button under Your position to collect it.`);
    }
    toast('Withdrawn through the safety hatch. Your contribution is back in your wallet.');await refreshSelected();return;
  } else if(action==='withdraw-cash') {
    const recipient=$('#withdraw-recipient')?.value.trim()||state.account;
    if(!isAddress(recipient)||same(recipient,ZeroAddress)||same(recipient,p.address)) throw Error('Enter a valid withdrawal recipient.');
    await send(()=>contract.withdrawPaymentsTo(recipient));
  } else {
    const methods={settle:'settle',claim:'claim',refund:'withdrawRefund',redeem:'redeem',cancel:'unlist'};
    if(!methods[action]) throw Error('Unsupported action.');
    await send(()=>contract[methods[action]]());
  }
  toast('Transaction confirmed. Your pool is updated.');await refreshSelected();
}

// ---------------------------------------------------------------------------
// Creating a pool, connection settings, and the guide.

function openCreate() {
  state.selected=null;
  const demo=state.mode==='demo';
  openModal('Start something collective.',demo?'<span class="tag">Demo</span><span>Create a sample pool</span>':'<span>Create a basket</span>',`<div class="modal-body"><form id="create-form">
    <p class="note">${demo?'This creates a simulated pool stored in this browser. It does not mint tokens or move NFTs.':'Creating a pool deploys a clone. You will then approve and escrow the NFTs in separate wallet transactions.'}</p>
    ${demo?'<label class="field"><span>Basket name</span><input name="name" placeholder="Your next collection" maxlength="60" required autocomplete="off"></label>':''}
    <h3 class="section-title">NFTs in the basket</h3>
    <div id="asset-inputs"></div>
    <button type="button" class="button quiet small add-asset" data-action="add-asset">${icon('plus')}Add another NFT</button>
    <div class="form-grid">
      <label class="field"><span>Payment currency</span><select id="create-currency" name="currency"><option value="eth">Native ETH</option><option value="erc20">ERC20 token</option></select></label>
      <label class="field"><span>Total funding target</span><input name="price" placeholder="0.00" inputmode="decimal" required autocomplete="off"></label>
    </div>
    <label class="field" id="token-field" hidden><span>Payment token contract</span><input name="token" placeholder="0x…" autocomplete="off"><small>Exact-transfer, non-rebasing tokens only. Decimals are read from the contract; 18 is the fallback.</small></label>
    <div class="form-foot"><p>Up to 32 NFTs. Funding starts after escrow. Opening auction valuation is twice the target.</p><button class="button primary" type="submit">${demo?'Create demo pool':'Create pool'}</button></div>
  </form></div>`,false,'create');
  addAssetRow();
}
function addAssetRow() {
  const root=$('#asset-inputs');
  root.insertAdjacentHTML('beforeend',assetRow(root.children.length));
  previewRow(root.lastElementChild);
}
function assetRow(index) {
  // The demo fills in a sample piece, so there is something to look at straight away.
  const demo=state.mode==='demo',taken=new Set([...document.querySelectorAll('#asset-inputs .nft-id')].map(el=>el.value.trim()));
  let id=1;while(taken.has(String(id))) id++;
  return `<div class="nft-row"><span class="nft-thumb"></span><label class="field"><span>NFT contract</span><input class="nft-address" placeholder="0x…" value="${demo?'0x0000000000000000000000000000000000000500':''}" required autocomplete="off" spellcheck="false"></label><label class="field"><span>Token ID</span><input class="nft-id" inputmode="numeric" placeholder="${index+1}" value="${demo?id:''}" required autocomplete="off"></label><button type="button" class="icon-button" data-action="remove-asset" aria-label="Remove NFT">${icon('close')}</button><p class="nft-found" aria-live="polite"></p></div>`;
}
/** The asset a row of the create form describes, or null while it is incomplete. */
function rowAsset(row) {
  const address=row.querySelector('.nft-address').value.trim(),id=row.querySelector('.nft-id').value.trim();
  if(!isAddress(address)||same(address,ZeroAddress)||!/^\d+$/.test(id)||B(id)>2n**256n-1n) return null;
  return {address:getAddress(address),id:B(id).toString()};
}
/** Shows the NFT a row points at, and on a live network whether this wallet can escrow it. */
function previewRow(row) {
  const asset=rowAsset(row),thumb=row.querySelector('.nft-thumb'),ready=asset&&(state.mode==='demo'||state.provider);
  row.dataset.key=ready?keyOf(asset):'';row.dataset.owner='';
  thumb.innerHTML=ready?art(asset,{eager:true}):'';
  describeRow(row);
  if(!ready||state.mode==='demo') return;
  const key=row.dataset.key;
  new Contract(asset.address,NFT_ABI,state.provider).ownerOf(asset.id).then(owner=>same(owner,ZeroAddress)?'none':owner,()=>'none').then(owner=>{if(row.dataset.key===key){row.dataset.owner=owner;describeRow(row);}});
}
function describeRow(row) {
  const asset=rowAsset(row),note=row.querySelector('.nft-found'),owner=row.dataset.owner;
  note.className='nft-found';
  if(!asset) {note.textContent='';return;}
  if(!row.dataset.key) {note.textContent='Connect a wallet to preview this NFT.';return;}
  const known=piece(asset),name=known.state==='loading'?'Looking for this NFT…':pieceName(asset,known);
  if(state.mode==='demo'||!owner) {note.textContent=name;return;}
  const mine=same(owner,state.account);
  note.classList.toggle('warn',!mine);
  note.textContent=owner==='none'?`No token ${tokenLabel(asset.id)} was found at this contract on ${networkName(state.config.chainId)}.`:mine?`${name}, in your wallet.`:`${name} is held by ${short(owner)}, not this wallet.`;
}
async function createPool(form) {
  const assets=[...form.querySelectorAll('.nft-row')].map(row=>({address:row.querySelector('.nft-address').value.trim(),id:row.querySelector('.nft-id').value.trim()}));
  if(!assets.length||assets.length>32) throw Error('Choose between 1 and 32 NFTs.');
  const unique=new Set();
  for(const asset of assets) {
    if(!isAddress(asset.address)||same(asset.address,ZeroAddress)||!/^\d+$/.test(asset.id)) throw Error('Every NFT needs a valid contract address and non-negative integer token ID.');
    if(B(asset.id)>2n**256n-1n) throw Error('Token ID exceeds uint256.');
    asset.address=getAddress(asset.address);asset.id=B(asset.id).toString();
    const key=`${asset.address}:${asset.id}`;if(unique.has(key)) throw Error('Each NFT can appear only once.');unique.add(key);
  }
  const data=new FormData(form),payment=data.get('currency')==='eth'?ZeroAddress:String(data.get('token')).trim();
  if(!isAddress(payment)) throw Error('Enter a valid ERC20 payment address.');
  if(data.get('currency')==='erc20'&&same(payment,ZeroAddress)) throw Error('Choose Native ETH for the zero address.');
  let metadata={decimals:18,symbol:'ETH'};
  if(!same(payment,ZeroAddress)) {
    if(state.mode==='demo') metadata={decimals:18,symbol:'TOKEN'};
    else {if(!state.provider) throw Error('Connect a wallet to read token metadata.');await verifyNetwork();metadata=await tokenMetadata(payment);}
  }
  const price=parseAmount(data.get('price'),metadata.decimals,'a funding target');
  if(price<=0n||price>(2n**256n-1n)/2n) throw Error('Enter a positive, supported pool target.');
  if(state.mode==='demo') {
    const p={...seededPools()[0],...metadata,id:`demo-${Date.now()}`,address:`0x${BigInt(Date.now()).toString(16).padStart(40,'0')}`,name:String(data.get('name')).trim()||'My basket',collection:basketKinds(assets)===1?demoCollection(assets[0].address):`${basketKinds(assets)} collections`,palette:state.demo.length%6,assets,
      price:price.toString(),totalDeposited:'0',seller:DEMO,currency:payment,userShares:'0',userLocked:'0',userBid:'0',userCredits:'0',highestBid:'0',highestBidder:ZeroAddress,auctionEnd:0,listed:true,funded:false,auctionStarted:false,sold:false,cancelled:false,remainingProceeds:'0',remainingClaimShares:'0',saleProceeds:'0',cashSaleProceeds:'0'};
    state.demo.unshift(p);persistDemo();state.view='explore';state.filter='all';state.query='';$('#search').value='';syncTabs();render();openPool(p.id);toast('Demo pool created. Try funding your basket.');
  } else {
    if(!state.signer) throw Error('Connect your wallet first.');await verifyNetwork();
    if(!isAddress(state.config.factory)||same(state.config.factory,ZeroAddress)) throw Error('Configure a V2 factory in Network settings first.');
    for(const asset of assets) {const nft=new Contract(asset.address,NFT_ABI,state.provider);if(!same(await nft.ownerOf(asset.id),state.account)) throw Error(`Your wallet does not own token #${asset.id}.`);}
    const factory=new Contract(state.config.factory,state.artifacts.ShardFactoryV2.abi,state.signer);
    const receipt=await send(()=>factory.createShard(assets.map(a=>a.address),assets.map(a=>a.id),price,payment));
    let poolAddress;for(const log of receipt.logs) {try {const parsed=factory.interface.parseLog(log);if(parsed?.name==='ShardCreated') poolAddress=parsed.args.shard;} catch {}}
    if(!poolAddress) throw Error('Pool creation confirmed, but its event could not be read. Refresh the market to find it.');
    await loadLive();openPool(poolAddress);toast('Pool created. Approve and escrow the basket to open funding.');
  }
}
function openSettings() {
  state.selected=null;
  openModal('Your network, your assets.','<span>Connection settings</span>',`<div class="modal-body">
    <div class="segmented"><button class="${state.mode==='demo'?'active':''}" data-mode="demo">Demo sandbox</button><button class="${state.mode==='live'?'active':''}" data-mode="live">Live network</button></div>
    <form id="settings-form">
      <p class="note">A live connection needs a deployed ShardFactoryV2 and a wallet on the same network. Start on Sepolia to test the complete flow.</p>
      <div class="form-grid"><label class="field"><span>Chain ID</span><input name="chainId" type="number" min="1" step="1" value="${Number(state.config.chainId)}" required></label><label class="field"><span>Connected wallet</span><input readonly value="${esc(state.account?short(state.account):'Not connected')}"></label></div>
      <label class="field"><span>ShardFactoryV2 address</span><input name="factory" placeholder="0x…" value="${esc(state.config.factory)}" autocomplete="off"><small>Use a factory deployed from the included V2 source. V1 factory addresses are incompatible.</small></label>
      <div class="button-row"><button type="button" class="button quiet small" data-action="wallet">${state.account?'Wallet details':'Connect wallet'}</button><button type="button" class="button quiet small" data-action="switch-network">Switch wallet network</button></div>
      <div class="form-foot"><p>Configuration is stored in this browser. Your wallet controls every transaction.</p><button class="button primary" type="submit">Save and load live pools</button></div>
    </form>
    <details class="more-options"><summary>Deploy a new V2 factory</summary><p>Deploys a factory and its fixed implementation in one wallet transaction on your selected chain. Network gas fees apply. This build has automated tests but has not had an independent security audit.</p><button class="button quiet small" data-action="deploy">Deploy factory with wallet</button><p class="fine">No blockchain contracts have been deployed by this app’s creator.</p></details>
    <details class="more-options"><summary>Demo settings</summary><p>Reset all simulated pools and positions in this browser.</p><button class="button quiet small" data-action="reset-demo">Reset demo data</button></details>
  </div>`,true,'settings');
}
function settingsValues(requireFactory=true) {
  const form=$('#settings-form'),chainId=Number(form.elements.chainId.value),factory=form.elements.factory.value.trim();
  if(!Number.isSafeInteger(chainId)||chainId<1) throw Error('Enter a positive integer chain ID.');
  if(requireFactory&&(!isAddress(factory)||same(factory,ZeroAddress))) throw Error('Enter a deployed V2 factory address, or deploy one below.');
  if(factory&&!isAddress(factory)) throw Error('The factory address is invalid.');
  return {chainId,factory:factory?getAddress(factory):''};
}
async function saveSettings() {
  state.config=settingsValues();storage.set('shard-v2-config',state.config);state.mode='live';storage.set('shard-v2-mode','live');state.pools=[];
  $('#modal').close();await loadLive();toast(state.account?'Live network configuration saved.':'Configuration saved. Connect your wallet to load pools.');
}
async function deployFactory() {
  if(!state.artifacts) throw Error('Contract artifacts did not load. Refresh and try again.');
  if(!state.signer) throw Error('Connect your wallet before deploying.');
  state.config=settingsValues(false);storage.set('shard-v2-config',state.config);await verifyNetwork();
  progress('Confirm V2 factory deployment and network gas in your wallet.');
  const a=state.artifacts.ShardFactoryV2;
  const deployed=await new ContractFactory(a.abi,a.bytecode,state.signer).deploy();
  progress(`Factory deployment submitted as ${short(deployed.deploymentTransaction().hash)}`);
  await deployed.waitForDeployment();state.config.factory=await deployed.getAddress();
  storage.set('shard-v2-config',state.config);state.mode='live';storage.set('shard-v2-mode','live');
  await loadLive();openSettings();toast('Factory deployed. Your live network is ready for its first pool.');
}
function openGuide() {
  state.selected=null;
  openModal('From a piece to a whole.','<span>The Shard V2 protocol</span>',`<div class="modal-body"><div class="guide">
    <h3 class="numbered">Create and escrow</h3><p>A seller sets a fixed funding target for a basket of 1–32 NFTs. The pool is created first, then each NFT is approved and transferred into escrow. Deposits cannot start until the complete basket is held by the pool.</p>
    <h3 class="numbered">Fund together</h3><p>Each currency base unit deposited mints one share base unit. At full funding, the seller receives a withdrawable payment credit. Excess deposits become contributor credits. Before full funding, contributors may take their money back out through the safety hatch, and the seller may cancel the pool permanently.</p>
    <h3 class="numbered">Bid with your ownership</h3><p>The first bid starts a 7-day auction at a minimum effective valuation of twice the funding target. Shares held by a bidder are locked and discount the cash they need to pay. For a 10 ETH basket, a holder of 20% needs 16 ETH to bid at a 20 ETH valuation. Later bids must increase the valuation by at least 1%; bids near the end extend the close to 24 hours away.</p>
    <h3 class="numbered">Settle, claim, withdraw</h3><p>Anyone may settle an ended auction. The winner receives every NFT and their locked shares are burned. Losing bidders release their cash and locked shares. Other shares can be burned to claim a proportional part of the winning cash. The last claim receives any rounding dust. All cash is credited first; use Withdraw payment to collect it.</p>
    <h3 id="guide-hatch">The safety hatch</h3><p>If the funding goal isn’t met, contributors can withdraw their ETH directly from the contract, with no fees, at any time. Contributions stay in the pool contract until the goal is reached in full; only then is the seller paid. Until that moment, <code>withdraw()</code> burns your shares and credits back exactly what they were minted for, and <code>withdrawPayments()</code> sends it to you. Both are calls on the pool itself, so they work from any wallet or block explorer, with or without this site. The contracts have no protocol fee, no owner and no pause switch; network gas is the only cost. Token pools work the same way, in their own token.</p><p>The hatch stays open if the seller cancels. It closes when the pool fills, which can happen at any moment because anyone may contribute the remainder. After that, the ways out are the auction or transferring your shares.</p>
    <h3>Your shares stay yours</h3><p>Unlocked shares can be transferred, including before funding and after a sale. Payout rights follow the shares. A 100% owner can redeem the NFTs only before the first auction bid. Locked shares cannot be transferred.</p>
    <h3>Know what you are using</h3><p>The demo is a browser-local simulation; its artwork is drawn for the demo and is not real. On a live network, each NFT’s name and picture are read from its own contract, so check the contract address rather than trusting the picture. Live mode requires a V2 factory and your wallet. Native ETH and exact-transfer ERC20 currencies are supported; rebasing and fee-on-transfer tokens are not. NFT and payment contracts must behave correctly. The code is not independently audited.</p>
    <p class="guide-links"><a class="link" href="./downloads/ShardV2.flattened.sol" download>Download the complete Solidity source</a><a class="link" href="https://docs.openzeppelin.com/contracts/5.x/api/proxy" target="_blank" rel="noopener noreferrer">OpenZeppelin clones</a><a class="link" href="https://docs.soliditylang.org/en/v0.8.30/common-patterns.html" target="_blank" rel="noopener noreferrer">Withdrawal pattern</a></p>
  </div></div>`,true,'guide');
}
function syncTabs() {document.querySelectorAll('[data-filter]').forEach(el=>{const active=el.dataset.filter===state.filter;el.classList.toggle('active',active);el.setAttribute('aria-selected',String(active));});}

// ---------------------------------------------------------------------------
// Events.

document.addEventListener('click',event=>{
  const el=event.target.closest('button,[data-open-pool]');if(!el||el.disabled) return;
  if(el.dataset.openPool){openPool(el.dataset.openPool);return;}
  if(el.dataset.filter){state.filter=el.dataset.filter;syncTabs();render();return;}
  if(el.dataset.nav){state.view=el.dataset.nav;render();$('#pools').scrollIntoView({behavior:'smooth'});return;}
  if(el.dataset.mode){
    if(el.dataset.mode==='demo'){state.mode='demo';state.loadError='';state.loading=false;storage.set('shard-v2-mode','demo');$('#modal').close();render();toast('Demo mode enabled. All actions are simulated.');}
    else {$('#settings-form').elements.factory.focus();toast('Add a V2 factory and save to enable live mode.');}return;
  }
  if(el.dataset.poolAction){run(()=>poolAction(el.dataset.poolAction));return;}
  if(el.dataset.fill){const input=$('#action-amount');input.value=el.dataset.fill;input.dispatchEvent(new Event('input',{bubbles:true}));input.focus();return;}
  if(el.dataset.wallet){run(()=>connect(el.dataset.wallet));return;}
  if(el.dataset.nftPick){showPiece(Number(el.dataset.nftPick),true);return;}
  if(el.dataset.nftZoom){openViewer(Number(el.dataset.nftZoom));return;}
  if(el.dataset.viewerStep){openViewer(pick+Number(el.dataset.viewerStep));$(`[data-viewer-step="${el.dataset.viewerStep}"]`)?.focus();return;}
  if(el.dataset.copy){navigator.clipboard?.writeText(el.dataset.copy).then(()=>toast('Copied.'),()=>toast('Copy was blocked by the browser.',true))??toast('Copy is unavailable here.',true);return;}
  const action=el.dataset.action;
  if(!action) return;
  if(action==='close'){closeModal();return;}
  if(action==='close-viewer'){$('#viewer').close();return;}
  if(action==='create'){openCreate();return;}
  if(action==='guide'){openGuide();return;}
  if(action==='settings'){openSettings();return;}
  if(action==='wallet'){openWallet();return;}
  if(action==='clear-search'){state.query='';$('#search').value='';render();$('#search').focus();return;}
  if(action==='copy-address'){navigator.clipboard?.writeText(state.account).then(()=>toast('Address copied.'),()=>toast('Copy was blocked. Select the address to copy it.',true))??toast('Copy is unavailable here. Select the address to copy it.',true);return;}
  if(action==='add-asset'){if($('#asset-inputs').children.length>=32){toast('A basket can contain at most 32 NFTs.',true);return;}addAssetRow();$('#asset-inputs').lastElementChild.querySelector(state.mode==='demo'?'.nft-id':'.nft-address').focus();return;}
  if(action==='remove-asset'){if($('#asset-inputs').children.length>1) el.closest('.nft-row').remove();return;}
  if(action==='reset-demo'){state.demo=seededPools();persistDemo();if(state.mode==='demo')render();toast('Demo pools and positions have been reset.');return;}
  run(async()=>{
    if(action==='disconnect') await disconnect();
    else if(action==='refresh'){if(state.mode==='live') await loadLive();else {render();toast('Demo pool data refreshed.');}}
    else if(action==='switch-network') {if(!eth()) throw Error('Connect a browser wallet first.');const config=settingsValues(false);await eth().request({method:'wallet_switchEthereumChain',params:[{chainId:toBeHex(config.chainId)}]});toast('Wallet network switched. Save your configuration to load pools.');}
    else if(action==='deploy') await deployFactory();
  });
});
document.addEventListener('submit',event=>{
  event.preventDefault();const form=event.target;
  run(async()=>{
    if(form.id==='settings-form') await saveSettings();
    else if(form.id==='create-form') await createPool(form);
    else if(form.id==='action-form') {
      const p=activePool(),value=parseAmount(form.elements.amount.value,p.decimals,form.dataset.submitAction==='fund'?'a contribution':'a bid');
      if(form.dataset.submitAction==='fund'&&value===0n) throw Error('Enter a contribution above zero.');
      await poolAction(form.dataset.submitAction,value);
    } else if(form.id==='transfer-form') {
      const p=activePool(),data=new FormData(form),recipient=String(data.get('recipient')).trim();
      if(!isAddress(recipient)||same(recipient,ZeroAddress)||same(recipient,p.address)) throw Error('Enter a valid recipient other than the pool.');
      const value=parseAmount(data.get('shares'),p.decimals,'how many shares to transfer');
      if(value<=0n||value>B(p.userShares)) throw Error('Enter an amount within your available share balance.');
      if(state.mode==='demo') {if(!same(recipient,DEMO))p.userShares=(B(p.userShares)-value).toString();persistDemo();toast('Demo shares transferred. No real tokens moved.');}
      else {await verifyNetwork();const pool=new Contract(p.address,state.artifacts.ShardV2.abi,state.signer);await send(()=>pool.transfer(recipient,value));toast('Share transfer confirmed.');}
      await refreshSelected();
    }
  });
});
document.addEventListener('change',event=>{if(event.target.id==='create-currency') $('#token-field').hidden=event.target.value!=='erc20';});
$('#search').addEventListener('input',event=>{state.query=event.target.value;render();});
$('#search').addEventListener('keydown',event=>{if(event.key==='Escape'&&state.query){state.query='';event.target.value='';render();}});
const rowTimers=new WeakMap();
document.addEventListener('input',event=>{
  const row=event.target.closest('.nft-row');
  if(row) {clearTimeout(rowTimers.get(row));rowTimers.set(row,setTimeout(()=>previewRow(row),300));return;}
  if(event.target.id!=='action-amount') return;
  const p=activePool(),node=$('#action-preview');
  if(p&&node) node.innerHTML=actionPreview(p,$('#action-form').dataset.submitAction,event.target.value);
});
$('#load-more').addEventListener('click',()=>run(()=>loadLive(true)));
$('#modal').addEventListener('cancel',event=>{if(state.busy)event.preventDefault();else {state.selected=null;shown=null;}});
$('#modal').addEventListener('click',event=>{if(event.target===$('#modal')){const r=$('#modal').getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)closeModal();}});
$('#viewer').addEventListener('click',event=>{if(event.target===$('#viewer')) $('#viewer').close();});
$('#viewer').addEventListener('keydown',event=>{
  const step={ArrowLeft:-1,ArrowRight:1}[event.key],p=activePool();
  if(step&&p&&p.assets.length>1) {event.preventDefault();openViewer(pick+step);}
});
document.addEventListener('keydown',event=>{const card=event.target.closest('[data-open-pool]');if(card&&(event.key==='Enter'||event.key===' ')){event.preventDefault();openPool(card.dataset.openPool);}});
// One stone, followed through the four steps of "How a pool works". The safety hatch branches off step 2.
const stepStones={draft:{state:'draft'},funding:{state:'funding',funded:.62,mine:.1},auction:{state:'auction',funded:1},sold:{state:'sold',funded:1}};
document.querySelectorAll('[data-stone]').forEach(el=>{el.innerHTML=stone({seed:'0x64',look:0,size:'mini',...stepStones[el.dataset.stone]});});

setInterval(()=>{if(!state.busy&&!$('#modal').open&&!state.loading)render();},60000);
render();
try {
  const response=await fetch('./contracts.json');if(!response.ok)throw Error('Contract artifacts could not be loaded.');state.artifacts=await response.json();
  if(state.mode==='live') {state.pools=[];render();}
  try {await reconnect();} catch(error) {console.warn('Wallet was not restored:',error);}
  if(state.mode==='live') await loadLive(); else render();
} catch(error){toast(readableError(error),true);}
