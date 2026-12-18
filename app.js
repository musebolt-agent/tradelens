"use strict";
const $=id=>document.getElementById(id);
const fmt$=v=>v==null?"—":v>=1000?"$"+v.toLocaleString(undefined,{maximumFractionDigits:0}):
 v>=1?"$"+v.toFixed(2):v>=0.01?"$"+v.toFixed(4):"$"+v.toPrecision(3);
const fmtBig=v=>v==null?"—":"$"+Intl.NumberFormat(undefined,{notation:"compact",maximumFractionDigits:2}).format(v);
const pct=v=>v==null?"—":`<span class="${v>=0?"up":"dn"}">${v>=0?"+":""}${v.toFixed(2)}%</span>`;
let coins=[],watch=new Set(JSON.parse(localStorage.getItem("tl-watch")||"[]")),alerts=[];
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

function score(c){
  const m1=c.price_change_percentage_1h_in_currency||0,m24=c.price_change_percentage_24h||0,
        m7=c.price_change_percentage_7d_in_currency||0;
  const mom=clamp(50+m1*4+m24*2.2+m7*0.9,0,100);                     // momentum
  const vr=c.market_cap?c.total_volume/c.market_cap:0;
  const vol=clamp(vr*260,0,100);                                       // volume intensity
  const range=(c.high_24h>c.low_24h)?(c.current_price-c.low_24h)/(c.high_24h-c.low_24h)*100:50;
  const ath=c.ath_change_percentage||0;
  const draw=clamp(100+ath*0.8,0,100);                                 // closer to ATH = stronger trend
  return Math.round(mom*0.45+vol*0.25+range*0.15+draw*0.15);
}
function spark(prices){
  if(!prices||prices.length<2)return"";
  const w=96,h=28,min=Math.min(...prices),max=Math.max(...prices),r=max-min||1;
  const pts=prices.filter((_,i)=>i%4===0).map((p,i,a)=>`${(i/(a.length-1)*w).toFixed(1)},${(h-2-(p-min)/r*(h-4)).toFixed(1)}`).join(" ");
  const up=prices[prices.length-1]>=prices[0];
  return `<svg width="${w}" height="${h}"><polyline points="${pts}" fill="none" stroke="${up?"#16c784":"#ea3943"}" stroke-width="1.6"/></svg>`;
}
async function fetchJSON(url){const r=await fetch(url);if(!r.ok)throw new Error(r.status);return r.json();}
async function load(force){
  const cached=JSON.parse(localStorage.getItem("tl-cache")||"null");
  if(!force&&cached&&Date.now()-cached.t<5*60*1000){coins=cached.data;render(cached.t);return;}
  $("rows").innerHTML='<tr><td colspan="13" class="muted">Loading 500 assets from CoinGecko…</td></tr>';
  try{
    const base="https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&sparkline=true&price_change_percentage=1h,24h,7d&page=";
    const p1=await fetchJSON(base+"1");
    await new Promise(r=>setTimeout(r,1200)); // respect free rate limit
    const p2=await fetchJSON(base+"2");
    coins=[...p1,...p2].map(c=>({...c,_score:score(c),_vr:c.market_cap?c.total_volume/c.market_cap:0}));
    localStorage.setItem("tl-cache",JSON.stringify({t:Date.now(),data:coins}));
    render(Date.now());
  }catch(e){
    if(cached){coins=cached.data;render(cached.t);
      $("updated").textContent+=" · refresh failed (rate limit?), showing cached data";}
    else $("rows").innerHTML='<tr><td colspan="13" class="dn">Data API rate-limited. Wait a minute and press Refresh.</td></tr>';
  }
  loadGlobal();
}
async function loadGlobal(){
  try{
    const g=(await fetchJSON("https://api.coingecko.com/api/v3/global")).data;
    const btcDom=g.market_cap_percentage.btc,ethDom=g.market_cap_percentage.eth;
    const chg=g.market_cap_change_percentage_24h_usd;
    $("globalStats").innerHTML=`
      <div class="stat"><span>Total market cap</span><b>${fmtBig(g.total_market_cap.usd)}</b></div>
      <div class="stat"><span>24h change</span><b class="${chg>=0?"up":"dn"}">${chg>=0?"+":""}${chg.toFixed(2)}%</b></div>
      <div class="stat"><span>BTC dominance</span><b>${btcDom.toFixed(1)}%</b></div>
      <div class="stat"><span>ETH dominance</span><b>${ethDom.toFixed(1)}%</b></div>
      <div class="stat"><span>Assets screened</span><b>${coins.length||500}</b></div>
      <div class="stat"><span>Regime</span><b>${chg>2?"Risk-on":chg<-2?"Risk-off":"Neutral"}</b></div>`;
  }catch(e){$("globalStats").innerHTML='<div class="stat">Global stats unavailable (rate limit)</div>';}
}
function filtered(){
  const q=$("search").value.trim().toLowerCase(),preset=$("preset").value,sort=$("sort").value;
  let list=coins.filter(c=>!q||c.name.toLowerCase().includes(q)||c.symbol.includes(q));
  if(preset==="gainers")list=[...list].sort((a,b)=>(b.price_change_percentage_24h||0)-(a.price_change_percentage_24h||0)).slice(0,50);
  if(preset==="losers")list=[...list].sort((a,b)=>(a.price_change_percentage_24h||0)-(b.price_change_percentage_24h||0)).slice(0,50);
  if(preset==="momentum")list=list.filter(c=>(c.price_change_percentage_1h_in_currency||0)>0&&(c.price_change_percentage_24h||0)>0&&(c.price_change_percentage_7d_in_currency||0)>0);
  if(preset==="volume")list=list.filter(c=>c._vr>0.25);
  if(preset==="oversold")list=list.filter(c=>(c.ath_change_percentage||0)<-70);
  if(preset==="watch")list=list.filter(c=>watch.has(c.id));
  const key={rank:(a,b)=>a.market_cap_rank-b.market_cap_rank,score:(a,b)=>b._score-a._score,
    change24:(a,b)=>(b.price_change_percentage_24h||0)-(a.price_change_percentage_24h||0),
    change7:(a,b)=>(b.price_change_percentage_7d_in_currency||0)-(a.price_change_percentage_7d_in_currency||0),
    volume:(a,b)=>b.total_volume-a.total_volume,volratio:(a,b)=>b._vr-a._vr}[sort];
  if(preset==="all"||preset==="momentum"||preset==="volume"||preset==="oversold"||preset==="watch")list.sort(key);
  return list;
}
function render(t){
  $("updated").textContent="Updated "+new Date(t).toLocaleTimeString()+" · "+coins.length+" assets";
  const list=filtered();
  $("rows").innerHTML=list.length?list.map(c=>`<tr data-id="${c.id}">
    <td>${c.market_cap_rank}</td>
    <td><div class="asset"><img src="${c.image}" alt="" loading="lazy"><b>${c.name}</b><small>${c.symbol}</small></div></td>
    <td>${fmt$(c.current_price)}</td>
    <td>${pct(c.price_change_percentage_1h_in_currency)}</td>
    <td>${pct(c.price_change_percentage_24h)}</td>
    <td>${pct(c.price_change_percentage_7d_in_currency)}</td>
    <td>${fmtBig(c.market_cap)}</td><td>${fmtBig(c.total_volume)}</td>
    <td>${(c._vr*100).toFixed(1)}%</td><td>${pct(c.ath_change_percentage)}</td>
    <td>${spark(c.sparkline_in_7d&&c.sparkline_in_7d.price)}</td>
    <td><span class="score ${c._score>=60?"":c._score>=40?"mid":"low"}">${c._score}</span></td>
    <td><button class="star ${watch.has(c.id)?"on":""}" data-star="${c.id}" title="Watchlist">★</button></td>
  </tr>`).join(""):'<tr><td colspan="13" class="muted">No assets match. Try another preset or search.</td></tr>';
  document.querySelectorAll("#rows tr[data-id]").forEach(tr=>tr.onclick=e=>{
    if(e.target.dataset.star)return;openDetail(tr.dataset.id);});
  document.querySelectorAll("[data-star]").forEach(b=>b.onclick=()=>{
    watch.has(b.dataset.star)?watch.delete(b.dataset.star):watch.add(b.dataset.star);
    localStorage.setItem("tl-watch",JSON.stringify([...watch]));render(t);});
  renderSignals();
}
function renderSignals(){
  if(!coins.length)return;
  const top=(fn,n=5)=>[...coins].sort(fn).slice(0,n);
  const line=(c,v)=>`<div data-open="${c.id}"><span>${c.symbol.toUpperCase()}</span><span>${v}</span></div>`;
  $("signals").innerHTML=`
   <div class="sig"><h4>Highest composite score</h4>${top((a,b)=>b._score-a._score).map(c=>line(c,c._score)).join("")}</div>
   <div class="sig"><h4>Momentum aligned 1h/24h/7d</h4>${coins.filter(c=>(c.price_change_percentage_1h_in_currency||0)>0&&(c.price_change_percentage_24h||0)>3&&(c.price_change_percentage_7d_in_currency||0)>0).sort((a,b)=>b._score-a._score).slice(0,5).map(c=>line(c,pct(c.price_change_percentage_24h))).join("")||"<div>None right now</div>"}</div>
   <div class="sig"><h4>Volume intensity</h4>${top((a,b)=>b._vr-a._vr).map(c=>line(c,(c._vr*100).toFixed(0)+"%")).join("")}</div>
   <div class="sig"><h4>Biggest 24h drops (top 200)</h4>${coins.slice(0,200).sort((a,b)=>(a.price_change_percentage_24h||0)-(b.price_change_percentage_24h||0)).slice(0,5).map(c=>line(c,pct(c.price_change_percentage_24h))).join("")}</div>`;
  document.querySelectorAll("[data-open]").forEach(d=>d.onclick=()=>openDetail(d.dataset.open));
}
/* ---- technicals ---- */
const ema=(a,p)=>{const k=2/(p+1);let e=a[0];const out=[e];for(let i=1;i<a.length;i++){e=a[i]*k+e*(1-k);out.push(e);}return out;};
function rsi(a,p=14){if(a.length<=p)return null;let g=0,l=0;
  for(let i=1;i<=p;i++){const d=a[i]-a[i-1];d>0?g+=d:l-=d;}
  g/=p;l/=p;for(let i=p+1;i<a.length;i++){const d=a[i]-a[i-1];
    g=(g*(p-1)+(d>0?d:0))/p;l=(l*(p-1)+(d<0?-d:0))/p;}
  return l===0?100:100-100/(1+g/l);}
function macd(a){const f=ema(a,12),s=ema(a,26),m=f.map((v,i)=>v-s[i]),sig=ema(m,9);
  return{macd:m[m.length-1],signal:sig[sig.length-1],hist:m[m.length-1]-sig[sig.length-1]};}
let current=null;
async function openDetail(id){
  const c=coins.find(x=>x.id===id);if(!c)return;current=c;
  $("detail").hidden=false;$("dTitle").textContent=`${c.name} (${c.symbol.toUpperCase()}) — ${fmt$(c.current_price)}`;
  $("dCards").innerHTML='<div class="kpi">Loading daily candles…</div>';$("dNote").textContent="";
  $("detail").scrollIntoView({behavior:"smooth"});
  let closes=null,highs=null,lows=null,src="";
  try{ // Binance public daily klines (true OHLC)
    const sym=c.symbol.toUpperCase()+"USDT";
    const k=await fetchJSON(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=1d&limit=200`);
    closes=k.map(x=>+x[4]);highs=k.map(x=>+x[2]);lows=k.map(x=>+x[3]);src="Binance daily candles ("+closes.length+"d)";
  }catch(e){
    try{const h=await fetchJSON(`https://api.coingecko.com/api/v3/coins/${id}/market_chart?vs_currency=usd&days=90&interval=daily`);
      closes=h.prices.map(p=>p[1]);highs=closes;lows=closes;src="CoinGecko daily closes (90d)";
    }catch(e2){closes=c.sparkline_in_7d.price;highs=closes;lows=closes;src="7d sparkline only (APIs rate-limited)";}
  }
  drawChart(closes);
  const price=closes[closes.length-1],r=rsi(closes),m=closes.length>35?macd(closes):null;
  const e20=ema(closes,20).pop(),e50=closes.length>=50?ema(closes,50).pop():null;
  const sup=Math.min(...lows.slice(-30)),res=Math.max(...highs.slice(-30));
  const rets=closes.slice(1).map((v,i)=>Math.log(v/closes[i]));
  const vol=Math.sqrt(rets.reduce((s,x)=>s+x*x,0)/rets.length)*Math.sqrt(365)*100;
  const trend=e50?(price>e50&&e20>e50?"Uptrend":price<e50&&e20<e50?"Downtrend":"Mixed / ranging"):"—";
  const kpi=(label,val,note)=>`<div class="kpi"><span>${label}</span><b>${val}</b><i>${note}</i></div>`;
  $("dCards").innerHTML=
    kpi("RSI (14d)",r==null?"—":r.toFixed(1),r>70?"overbought zone":r<30?"oversold zone":"neutral")+
    kpi("MACD hist",m?m.hist.toPrecision(3):"—",m?(m.hist>0?"momentum up":"momentum down"):"needs 35d+")+
    kpi("EMA20 / EMA50",fmt$(e20)+" / "+(e50?fmt$(e50):"—"),trend)+
    kpi("Support (30d)",fmt$(sup),((price/sup-1)*100).toFixed(1)+"% above")+
    kpi("Resistance (30d)",fmt$(res),((res/price-1)*100).toFixed(1)+"% below")+
    kpi("Volatility (ann.)",vol.toFixed(0)+"%","from daily log returns")+
    kpi("Composite score",c._score+"/100","screener attention rank")+
    kpi("From ATH",pct(c.ath_change_percentage),"ATH "+fmt$(c.ath));
  $("dNote").textContent="Source: "+src+". Indicators describe the past; they do not predict returns. Not financial advice.";
  $("psEntry").value=c.current_price;$("rrEntry").value=c.current_price;$("lqEntry").value=c.current_price;
  calcAll();
}
function drawChart(a){
  const cv=$("chart"),ctx=cv.getContext("2d"),W=cv.width,H=cv.height;
  ctx.clearRect(0,0,W,H);
  const min=Math.min(...a),max=Math.max(...a),r=max-min||1;
  const X=i=>i/(a.length-1)*(W-70)+10,Y=v=>H-30-(v-min)/r*(H-60);
  ctx.strokeStyle="#1f2a38";ctx.fillStyle="#8b98a9";ctx.font="12px system-ui";
  for(let i=0;i<=4;i++){const v=min+r*i/4,y=Y(v);ctx.beginPath();ctx.moveTo(10,y);ctx.lineTo(W-60,y);ctx.stroke();ctx.fillText(fmt$(v),W-55,y+4);}
  const e20=ema(a,20);
  ctx.strokeStyle="#f0b90b";ctx.lineWidth=1.2;ctx.beginPath();
  e20.forEach((v,i)=>i?ctx.lineTo(X(i),Y(v)):ctx.moveTo(X(i),Y(v)));ctx.stroke();
  ctx.strokeStyle=a[a.length-1]>=a[0]?"#16c784":"#ea3943";ctx.lineWidth=2;ctx.beginPath();
  a.forEach((v,i)=>i?ctx.lineTo(X(i),Y(v)):ctx.moveTo(X(i),Y(v)));ctx.stroke();
  ctx.fillStyle="#8b98a9";ctx.fillText("price",14,18);ctx.fillStyle="#f0b90b";ctx.fillText("EMA20",60,18);
}
$("dClose").onclick=()=>{$("detail").hidden=true;};
$("alertSet").onclick=()=>{
  if(!current)return;const p=parseFloat($("alertPrice").value);
  if(!p){$("alertMsg").textContent="Enter a price first.";return;}
  alerts.push({id:current.id,sym:current.symbol.toUpperCase(),dir:$("alertDir").value,price:p});
  $("alertMsg").textContent=`Alert set: ${current.symbol.toUpperCase()} ${$("alertDir").value} ${fmt$(p)} (checked on refresh while this tab is open; cloud alerts are Pro).`;
  if("Notification"in window&&Notification.permission==="default")Notification.requestPermission();
};
function checkAlerts(){
  alerts=alerts.filter(a=>{const c=coins.find(x=>x.id===a.id);if(!c)return true;
    const hit=a.dir==="above"?c.current_price>=a.price:c.current_price<=a.price;
    if(hit){const msg=`TradeLens alert: ${a.sym} is ${fmt$(c.current_price)} (${a.dir} ${fmt$(a.price)})`;
      if("Notification"in window&&Notification.permission==="granted")new Notification(msg);alert(msg);}
    return !hit;});
}
/* ---- calculators ---- */
const num=id=>parseFloat($(id).value)||0;
function calcAll(){
  const acc=num("psAccount"),risk=num("psRisk"),en=num("psEntry"),st=num("psStop");
  if(en&&st&&en!==st){const riskAmt=acc*risk/100,per=Math.abs(en-st),qty=riskAmt/per;
    $("psOut").innerHTML=`Risk budget <b>${fmt$(riskAmt)}</b> → position <b>${qty.toPrecision(4)} units</b> ≈ <b>${fmt$(qty*en)}</b> notional (${(qty*en/acc).toFixed(2)}× account).`;}
  const re=num("rrEntry"),rs=num("rrStop"),rt=num("rrTarget");
  if(re&&rs&&rt&&re!==rs){const rr=Math.abs(rt-re)/Math.abs(re-rs);
    $("rrOut").innerHTML=`Reward:risk <b>${rr.toFixed(2)} : 1</b> · break-even win rate <b>${(100/(1+rr)).toFixed(1)}%</b>.`;}
  const le=num("lqEntry"),lev=num("lqLev"),mm=num("lqMm")/100;
  if(le&&lev>1){const liq=le*(1-1/lev+mm);
    $("lqOut").innerHTML=`Est. liquidation ≈ <b>${fmt$(liq)}</b> (${((liq/le-1)*100).toFixed(1)}% from entry). Approximation — check your exchange.`;}
  const amt=num("dcaAmt"),wk=num("dcaWeeks"),g=num("dcaGrowth")/100;
  if(amt&&wk){let units=0,price=100;const step=Math.pow(1+g,1/52);
    for(let i=0;i<wk;i++){units+=amt/price;price*=step;}
    const inv=amt*wk,val=units*price;
    $("dcaOut").innerHTML=`Invested <b>${fmt$(inv)}</b> → hypothetical value <b>${fmt$(val)}</b> (${val>=inv?"+":""}${((val/inv-1)*100).toFixed(1)}%). Hypothetical smooth growth — real markets are not smooth.`;}
}
document.querySelectorAll("#tools input").forEach(i=>i.addEventListener("input",calcAll));
["search","preset","sort"].forEach(id=>$(id).addEventListener("input",()=>render(Date.now())));
$("refresh").onclick=async()=>{await load(true);checkAlerts();};
load(false).then(checkAlerts);calcAll();
setInterval(()=>{load(true).then(checkAlerts);},5*60*1000);
