"use strict";
const $=id=>document.getElementById(id);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
let CUR="$",CURDEC=null;
const fmt$=v=>{if(v==null||!isFinite(v))return"—";
 if(CURDEC!=null)return CUR+v.toLocaleString(undefined,{minimumFractionDigits:CURDEC,maximumFractionDigits:CURDEC});
 return Math.abs(v)>=1000?CUR+v.toLocaleString(undefined,{maximumFractionDigits:0}):
 Math.abs(v)>=1?CUR+v.toFixed(2):Math.abs(v)>=0.01?CUR+v.toFixed(4):CUR+Number(v).toPrecision(3);};
const fmtP=v=>v==null||!isFinite(v)?"—":Math.abs(v)>=1000?v.toLocaleString(undefined,{maximumFractionDigits:1}):
 Math.abs(v)>=1?v.toFixed(3):Math.abs(v)>=0.001?v.toFixed(5):Number(v).toPrecision(3);
const fmtBig=v=>v==null||!isFinite(v)?"—":"$"+Intl.NumberFormat(undefined,{notation:"compact",maximumFractionDigits:2}).format(v);
const pct=v=>v==null||!isFinite(v)?"—":`<span class="delta ${v>=0?"up":"dn"}"><i>${v>=0?"▲":"▼"}</i>${v>=0?"+":""}${Number(v).toFixed(2)}%</span>`;
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function fetchJSON(url){const r=await fetch(url);if(!r.ok)throw new Error(r.status);return r.json();}

let prevPx={},coins=[],watch=new Set(JSON.parse(localStorage.getItem("tl-watch")||"[]")),alerts=[];
let current=null,candles=[],timeframe="4h",chartSrc="";
let charts={main:null,rsi:null,macd:null},series={},priceLines=[];
const IND={ema20:true,ema50:true,sma50:false,bb:false,vol:true,rsi:true,macd:false};

/* ================= screener ================= */
function score(c){
  const m1=c.price_change_percentage_1h_in_currency||0,m24=c.price_change_percentage_24h||0,
        m7=c.price_change_percentage_7d_in_currency||0;
  const mom=clamp(50+m1*4+m24*2.2+m7*0.9,0,100);
  const vr=c.market_cap?c.total_volume/c.market_cap:0;
  const vol=clamp(vr*260,0,100);
  const range=(c.high_24h>c.low_24h)?(c.current_price-c.low_24h)/(c.high_24h-c.low_24h)*100:50;
  const draw=clamp(100+(c.ath_change_percentage||0)*0.8,0,100);
  return Math.round(mom*0.45+vol*0.25+range*0.15+draw*0.15);
}
function spark(prices){
  if(!prices||prices.length<2)return"";
  const w=96,h=28,min=Math.min(...prices),max=Math.max(...prices),r=max-min||1;
  const pts=prices.filter((_,i)=>i%4===0).map((p,i,a)=>`${(i/(a.length-1)*w).toFixed(1)},${(h-2-(p-min)/r*(h-4)).toFixed(1)}`).join(" ");
  return `<svg width="${w}" height="${h}"><polyline points="${pts}" fill="none" stroke="${prices[prices.length-1]>=prices[0]?"#16c784":"#ea3943"}" stroke-width="1.6"/></svg>`;
}
async function load(force){
  const cached=JSON.parse(localStorage.getItem("tl-cache")||"null");
  if(!force&&cached&&Date.now()-cached.t<5*60*1000){coins=cached.data;render(cached.t);loadGlobal();return;}
  try{
    const base="https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&sparkline=true&price_change_percentage=1h,24h,7d&page=";
    const p1=await fetchJSON(base+"1");
    await new Promise(r=>setTimeout(r,1200));
    const p2=await fetchJSON(base+"2");
    coins=[...p1,...p2].map(c=>({...c,_score:score(c),_vr:c.market_cap?c.total_volume/c.market_cap:0}));
    localStorage.setItem("tl-cache",JSON.stringify({t:Date.now(),data:coins}));
    render(Date.now());
  }catch(e){
    if(cached){coins=cached.data;render(cached.t);
      $("updated").textContent+=" · refresh failed (rate limit?), showing cached";}
    else $("rows").innerHTML='<tr><td colspan="13" class="dn">Data API rate-limited. Wait a minute and press Refresh.</td></tr>';
  }
  loadGlobal();
}
async function loadGlobal(){
  try{
    const g=(await fetchJSON("https://api.coingecko.com/api/v3/global")).data;
    const chg=g.market_cap_change_percentage_24h_usd;
    $("globalStats").innerHTML=`
      <div class="stat"><span>Total market cap</span><b>${fmtBig(g.total_market_cap.usd)}</b></div>
      <div class="stat"><span>24h change</span><b class="${chg>=0?"up":"dn"}">${chg>=0?"+":""}${chg.toFixed(2)}%</b></div>
      <div class="stat"><span>BTC dominance</span><b>${g.market_cap_percentage.btc.toFixed(1)}%</b></div>
      <div class="stat"><span>ETH dominance</span><b>${g.market_cap_percentage.eth.toFixed(1)}%</b></div>
      <div class="stat"><span>Assets screened</span><b>${coins.length||500}</b></div>
      <div class="stat"><span>Regime</span><b>${chg>2?"Risk-on":chg<-2?"Risk-off":"Neutral"}</b></div>`;
    $("topStat").textContent=`MCap ${fmtBig(g.total_market_cap.usd)} · BTC.D ${g.market_cap_percentage.btc.toFixed(1)}%`;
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
  if(["all","momentum","volume","oversold","watch"].includes(preset))list.sort(key);
  return list;
}
function coinHref(c){return `#/coin/${c.symbol.toUpperCase()}?id=${encodeURIComponent(c.id)}`;}
function render(t){
  $("updated").innerHTML='<span class="live-dot"></span>Updated '+new Date(t).toLocaleTimeString()+" · "+coins.length+" assets";
  const list=filtered();
  $("rows").innerHTML=list.length?list.map(c=>`<tr data-href="${coinHref(c)}">
    <td>${c.market_cap_rank}</td>
    <td><div class="asset"><img src="${esc(c.image)}" alt="" loading="lazy"><b>${esc(c.name)}</b><small>${esc(c.symbol)}</small></div></td>
    <td class="${prevPx[c.id]!=null&&c.current_price>prevPx[c.id]?"flash-up":prevPx[c.id]!=null&&c.current_price<prevPx[c.id]?"flash-dn":""}">${fmt$(c.current_price)}</td>
    <td>${pct(c.price_change_percentage_1h_in_currency)}</td>
    <td>${pct(c.price_change_percentage_24h)}</td>
    <td>${pct(c.price_change_percentage_7d_in_currency)}</td>
    <td>${fmtBig(c.market_cap)}</td><td>${fmtBig(c.total_volume)}</td>
    <td>${(c._vr*100).toFixed(1)}%</td><td>${pct(c.ath_change_percentage)}</td>
    <td>${spark(c.sparkline_in_7d&&c.sparkline_in_7d.price)}</td>
    <td><span class="score ${c._score>=60?"":c._score>=40?"mid":"low"}">${c._score}</span></td>
    <td><button class="star ${watch.has(c.id)?"on":""}" data-star="${esc(c.id)}" title="Watchlist">★</button></td>
  </tr>`).join(""):'<tr><td colspan="13" class="muted">No assets match.</td></tr>';
  document.querySelectorAll("#rows tr[data-href]").forEach(tr=>tr.onclick=e=>{
    if(e.target.dataset.star)return;location.hash=tr.dataset.href;});
  document.querySelectorAll("[data-star]").forEach(b=>b.onclick=()=>{
    watch.has(b.dataset.star)?watch.delete(b.dataset.star):watch.add(b.dataset.star);
    localStorage.setItem("tl-watch",JSON.stringify([...watch]));render(t);});
  coins.forEach(c=>prevPx[c.id]=c.current_price);
  const upd=$("updated");upd.dataset.t=t;upd.classList.remove("stale");
  document.querySelector(".tablewrap")?.classList.remove("stale");
  renderSignals();renderTape();
}
function renderTape(){
  if(!coins.length)return;
  $("tape").innerHTML=coins.slice(0,14).map(c=>
    `<span><b>${esc(c.symbol.toUpperCase())}</b> ${fmt$(c.current_price)} ${pct(c.price_change_percentage_24h)}</span>`).join("");
}
function renderSignals(){
  if(!coins.length)return;
  const top=(fn,n=5)=>[...coins].sort(fn).slice(0,n);
  const line=(c,v)=>`<div data-href="${coinHref(c)}"><span>${esc(c.symbol.toUpperCase())}</span><span>${v}</span></div>`;
  $("signals").innerHTML=`
   <div class="sig"><h4>Highest composite score</h4>${top((a,b)=>b._score-a._score).map(c=>line(c,c._score)).join("")}</div>
   <div class="sig"><h4>Momentum aligned 1h/24h/7d</h4>${coins.filter(c=>(c.price_change_percentage_1h_in_currency||0)>0&&(c.price_change_percentage_24h||0)>3&&(c.price_change_percentage_7d_in_currency||0)>0).sort((a,b)=>b._score-a._score).slice(0,5).map(c=>line(c,pct(c.price_change_percentage_24h))).join("")||"<div>None right now</div>"}</div>
   <div class="sig"><h4>Volume intensity</h4>${top((a,b)=>b._vr-a._vr).map(c=>line(c,(c._vr*100).toFixed(0)+"%")).join("")}</div>
   <div class="sig"><h4>Biggest 24h drops (top 200)</h4>${coins.slice(0,200).sort((a,b)=>(a.price_change_percentage_24h||0)-(b.price_change_percentage_24h||0)).slice(0,5).map(c=>line(c,pct(c.price_change_percentage_24h))).join("")}</div>`;
  document.querySelectorAll("[data-href]").forEach(d=>{if(d.tagName==="DIV")d.onclick=()=>location.hash=d.dataset.href;});
}

/* ================= indicators ================= */
function emaArr(a,p){const k=2/(p+1);let e=a[0];const out=[e];
  for(let i=1;i<a.length;i++){e=a[i]*k+e*(1-k);out.push(e);}return out;}
function smaArr(a,p){return a.map((_,i)=>i<p-1?null:a.slice(i-p+1,i+1).reduce((s,x)=>s+x,0)/p);}
function rsiArr(a,p=14){const out=new Array(a.length).fill(null);if(a.length<=p)return out;
  let g=0,l=0;for(let i=1;i<=p;i++){const d=a[i]-a[i-1];d>0?g+=d:l-=d;}
  g/=p;l/=p;out[p]=l===0?100:100-100/(1+g/l);
  for(let i=p+1;i<a.length;i++){const d=a[i]-a[i-1];
    g=(g*(p-1)+(d>0?d:0))/p;l=(l*(p-1)+(d<0?-d:0))/p;
    out[i]=l===0?100:100-100/(1+g/l);}
  return out;}
function macdArr(a){const f=emaArr(a,12),s=emaArr(a,26),m=f.map((v,i)=>v-s[i]),sig=emaArr(m,9);
  return{macd:m,signal:sig,hist:m.map((v,i)=>v-sig[i])};}
function bollinger(a,p=20,mult=2){const mid=smaArr(a,p);
  const up=a.map((_,i)=>{if(mid[i]==null)return null;
    const w=a.slice(i-p+1,i+1),sd=Math.sqrt(w.reduce((s,x)=>s+(x-mid[i])**2,0)/p);return mid[i]+mult*sd;});
  const lo=a.map((_,i)=>mid[i]==null?null:2*mid[i]-up[i]);
  return{mid,up,lo};}
function atrArr(cd,p=14){const tr=cd.map((c,i)=>i===0?c.high-c.low:
  Math.max(c.high-c.low,Math.abs(c.high-cd[i-1].close),Math.abs(c.low-cd[i-1].close)));
  let a=tr.slice(0,p).reduce((s,x)=>s+x,0)/p;const out=new Array(cd.length).fill(null);
  if(cd.length>p){out[p-1]=a;for(let i=p;i<cd.length;i++){a=(a*(p-1)+tr[i])/p;out[i]=a;}}
  return out;}

/* ================= coin page ================= */
async function fetchCandles(c,tf){
  if(c._stock){
    const range=stockRange,interval=range==="5y"?"1wk":"1d";
    const d=await fetchJSON(`${DATA_API}/chart?symbol=${encodeURIComponent(c.symbol)}&range=${range}&interval=${interval}`);
    if(!d.candles||d.candles.length<15)throw new Error("short");
    chartSrc=`Yahoo Finance via TradeLens proxy · ${c.symbol} · ${range} ${interval==="1wk"?"weekly":"daily"} · ${d.candles.length} candles · delayed ~15m`;
    if(d.meta)Object.assign(c._meta||(c._meta={}),d.meta);
    return d.candles;
  }
  const sym=c.symbol.toUpperCase()+"USDT";
  try{
    const k=await fetchJSON(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}&interval=${tf}&limit=500`);
    if(!Array.isArray(k)||k.length<30)throw new Error("short");
    chartSrc=`Binance ${sym} · ${tf} · ${k.length} candles`;
    return k.map(x=>({time:Math.floor(x[0]/1000),open:+x[1],high:+x[2],low:+x[3],close:+x[4],volume:+x[5]}));
  }catch(e){
    const days=tf==="1d"?365:tf==="4h"?90:30;
    const o=await fetchJSON(`https://api.coingecko.com/api/v3/coins/${c.id}/ohlc?vs_currency=usd&days=${days}`);
    chartSrc=`CoinGecko OHLC · ${days}d (Binance pair unavailable)`;
    return o.map(x=>({time:Math.floor(x[0]/1000),open:x[1],high:x[2],low:x[3],close:x[4],volume:0}));
  }
}
const chartOpts=()=>({autoSize:true,
  layout:{background:{color:"#11161f"},textColor:"#8b98a9",fontFamily:"ui-monospace,Menlo,monospace",fontSize:11},
  grid:{vertLines:{color:"#161e2a"},horzLines:{color:"#161e2a"}},
  rightPriceScale:{borderColor:"#2a3648"},
  timeScale:{borderColor:"#2a3648",timeVisible:true,secondsVisible:false},
  crosshair:{mode:0}});
function lineData(vals){return candles.map((c,i)=>vals[i]==null?null:{time:c.time,value:vals[i]}).filter(Boolean);}
function destroyCharts(){Object.values(charts).forEach(ch=>{try{ch&&ch.remove();}catch(e){}});
  charts={main:null,rsi:null,macd:null};series={};priceLines=[];}

function drawCharts(action){
  destroyCharts();
  if(!window.LightweightCharts){$("chartNote").textContent="Chart library failed to load (CDN). Check connection and reload.";return;}
  const closes=candles.map(c=>c.close);
  const main=LightweightCharts.createChart($("chartMain"),chartOpts());charts.main=main;
  const lastP=closes[closes.length-1];
  const prec=lastP>=1?2:lastP>=0.01?4:lastP>=0.0001?6:8;
  const cs=main.addCandlestickSeries({upColor:"#16c784",downColor:"#ea3943",borderUpColor:"#16c784",
    borderDownColor:"#ea3943",wickUpColor:"#16c784",wickDownColor:"#ea3943",
    priceFormat:{type:"price",precision:prec,minMove:Math.pow(10,-prec)}});
  cs.setData(candles);series.candle=cs;
  const addLine=(vals,color,width=1)=>{const s=main.addLineSeries({color,lineWidth:width,
    priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false});
    s.setData(lineData(vals));return s;};
  if(IND.ema20)addLine(emaArr(closes,20),"#f0b90b");
  if(IND.ema50)addLine(emaArr(closes,50),"#4c8dff");
  if(IND.sma50)addLine(smaArr(closes,50),"#b388ff");
  if(IND.bb){const b=bollinger(closes);addLine(b.up,"#5b6b80");addLine(b.mid,"#3d4a5c");addLine(b.lo,"#5b6b80");}
  if(IND.vol&&candles.some(c=>c.volume>0)){
    const vs=main.addHistogramSeries({priceFormat:{type:"volume"},priceScaleId:"vol"});
    main.priceScale("vol").applyOptions({scaleMargins:{top:0.82,bottom:0}});
    vs.setData(candles.map(c=>({time:c.time,value:c.volume,
      color:c.close>=c.open?"rgba(22,199,132,.45)":"rgba(234,57,67,.45)"})));}
  if(action){
    const pl=(price,color,title)=>{try{priceLines.push(cs.createPriceLine({price,color,lineWidth:1,
      lineStyle:2,axisLabelVisible:true,title}));}catch(e){}};
    pl(action.entryHi,"#16c784","entry zone top");
    pl(action.entryLo,"#16c784","entry zone");
    pl(action.stop,"#ea3943","invalidation");
    pl(action.target1,"#4c8dff","target 1");
    if(action.target2)pl(action.target2,"#4c8dff","target 2");
  }
  main.timeScale().fitContent();
  // RSI pane
  $("chartRsi").hidden=!IND.rsi;
  if(IND.rsi){
    const rc=LightweightCharts.createChart($("chartRsi"),chartOpts());charts.rsi=rc;
    const rs=rc.addLineSeries({color:"#b388ff",lineWidth:2,priceLineVisible:false});
    rs.setData(lineData(rsiArr(closes)));
    [70,30].forEach(v=>rs.createPriceLine({price:v,color:"#3d4a5c",lineWidth:1,lineStyle:2,
      axisLabelVisible:true,title:String(v)}));
    rc.priceScale("right").applyOptions({scaleMargins:{top:0.1,bottom:0.1}});
    syncRange(main,rc);
  }
  // MACD pane
  $("chartMacd").hidden=!IND.macd;
  if(IND.macd){
    const mc=LightweightCharts.createChart($("chartMacd"),chartOpts());charts.macd=mc;
    const m=macdArr(closes);
    const hs=mc.addHistogramSeries({priceLineVisible:false});
    hs.setData(candles.map((c,i)=>({time:c.time,value:m.hist[i],
      color:m.hist[i]>=0?"rgba(22,199,132,.7)":"rgba(234,57,67,.7)"})));
    const l1=mc.addLineSeries({color:"#4c8dff",lineWidth:1,priceLineVisible:false,lastValueVisible:false});
    l1.setData(lineData(m.macd));
    const l2=mc.addLineSeries({color:"#f0b90b",lineWidth:1,priceLineVisible:false,lastValueVisible:false});
    l2.setData(lineData(m.signal));
    syncRange(main,mc);
  }
  $("chartNote").textContent=chartSrc+" · dashed lines: entry zone / invalidation / targets from the action panel. "+
    "Indicators describe the past; they do not predict returns.";
}
function syncRange(a,b){
  let lock=false;
  const link=(src,dst)=>src.timeScale().subscribeVisibleLogicalRangeChange(r=>{
    if(lock||!r)return;lock=true;try{dst.timeScale().setVisibleLogicalRange(r);}catch(e){}lock=false;});
  link(a,b);link(b,a);
  try{b.timeScale().setVisibleLogicalRange(a.timeScale().getVisibleLogicalRange());}catch(e){}
}

/* ---- where to act: mechanical zones ---- */
function swingLevels(cd){
  const look=cd.slice(-160),supports=[],resistances=[];
  for(let i=3;i<look.length-3;i++){
    const w=look.slice(i-3,i+4);
    if(look[i].low===Math.min(...w.map(x=>x.low)))supports.push(look[i].low);
    if(look[i].high===Math.max(...w.map(x=>x.high)))resistances.push(look[i].high);
  }
  return{supports,resistances};
}
function computeAction(c){
  const closes=candles.map(x=>x.close),price=closes[closes.length-1];
  const atr=atrArr(candles).filter(v=>v!=null).pop()||price*0.02;
  const rsi=rsiArr(closes).filter(v=>v!=null).pop();
  const e20=emaArr(closes,20).pop(),e50=emaArr(closes,50).pop();
  const m=macdArr(closes),hist=m.hist[m.hist.length-1];
  const {supports,resistances}=swingLevels(candles);
  const supBelow=supports.filter(s=>s<price*0.999).sort((a,b)=>b-a);
  const resAbove=resistances.filter(r=>r>price*1.001).sort((a,b)=>a-b);
  const support=supBelow[0]??Math.min(...candles.slice(-60).map(x=>x.low));
  const support2=supBelow[1]??support-atr;
  const resistance=resAbove[0]??Math.max(...candles.slice(-60).map(x=>x.high));
  const resistance2=resAbove[1]??resistance+atr*1.5;
  const trend=price>e50&&e20>e50?"up":price<e50&&e20<e50?"down":"range";
  const distSup=(price/support-1)*100,distRes=(resistance/price-1)*100;
  const why=[];
  why.push(`Trend (${timeframe}): ${trend==="up"?"uptrend — price & EMA20 above EMA50":trend==="down"?"downtrend — price & EMA20 below EMA50":"ranging / mixed EMA structure"}.`);
  why.push(`RSI ${rsi==null?"—":rsi.toFixed(1)}${rsi>70?" — overbought, chasing here is late":rsi<30?" — oversold, bounce risk both ways":" — neutral zone"}.`);
  why.push(`MACD histogram ${hist>=0?"positive":"negative"} — short-term momentum ${hist>=0?"above":"below"} long-term.`);
  why.push(`Nearest support ${fmt$(support)} (${distSup.toFixed(1)}% below), resistance ${fmt$(resistance)} (${distRes.toFixed(1)}% above). ATR ${fmt$(atr)} = typical ${timeframe} range.`);
  let bias,label,entryLo,entryHi,stop,target1,target2,plan;
  const nearSupport=distSup<Math.max(2.5,atr/price*150);
  const nearResistance=distRes<Math.max(2.5,atr/price*150);
  if(trend!=="down"&&rsi<72&&nearSupport){
    bias="long";label="▲ LONG ZONE — buy-the-dip area";
    entryLo=support;entryHi=Math.min(price,support+atr*0.6);
    stop=support-atr*0.7;target1=resistance;target2=resistance2;
    plan="Price is sitting on support inside a non-downtrend. Mechanical plan: scale in inside the entry zone, idea is wrong below invalidation.";
  }else if(trend==="down"&&nearResistance){
    bias="short";label="▼ SHORT / SELL ZONE — resistance in downtrend";
    entryHi=resistance;entryLo=Math.max(price,resistance-atr*0.6);
    stop=resistance+atr*0.7;target1=support;target2=support2;
    plan="Price rallied into resistance inside a downtrend. Mechanical plan: sell/short zone at resistance, idea is wrong above invalidation. Longs here fight the trend.";
  }else if(rsi>=72||nearResistance){
    bias="wait";label="⏸ NO CHASE — extended at resistance";
    entryLo=support;entryHi=support+atr*0.6;stop=support-atr*0.7;target1=resistance;target2=resistance2;
    plan="Price is extended near resistance / RSI hot. Mechanical plan: do not chase. The next long zone is the pullback to support below; set an alert there.";
  }else{
    bias="wait";label="⏸ WAIT — mid-range, no edge";
    entryLo=support;entryHi=support+atr*0.6;stop=support-atr*0.7;target1=resistance;target2=resistance2;
    plan="Price is mid-range between support and resistance. Mechanical plan: wait for price to come to a zone — long near support, sell near resistance — instead of trading the middle.";
  }
  const entryMid=(entryLo+entryHi)/2;
  const risk=Math.abs(entryMid-stop),reward=Math.abs(target1-entryMid);
  const rr=risk>0?reward/risk:null;
  return{bias,label,price,entryLo,entryHi,stop,target1,target2,rr,why,plan,rsi,e20,e50,atr,support,resistance,trend,hist};
}
function renderAction(a,c){
  const zone=(cls,name,val)=>`<div class="zone ${cls}"><span>${name}</span><b>${val}</b></div>`;
  $("actionBody").innerHTML=`
    <div class="bias ${a.bias}">${a.label}</div>
    <p style="margin:0 0 8px">${esc(a.plan)}</p>
    ${zone("now","Price now",fmt$(a.price))}
    ${zone("entry",a.bias==="short"?"Sell / short zone":"Buy / entry zone",fmt$(a.entryLo)+" – "+fmt$(a.entryHi))}
    ${zone("stop","Invalidation (stop)",fmt$(a.stop))}
    ${zone("target","Target 1 (resistance/support)",fmt$(a.target1))}
    ${zone("target","Target 2",fmt$(a.target2))}
    ${zone("","Reward : risk to target 1",a.rr?a.rr.toFixed(2)+" : 1":"—")}
    <ul class="why">${a.why.map(w=>`<li>${esc(w)}</li>`).join("")}</ul>
    <p class="muted small">⚠️ Mechanical reading of past price (${timeframe}) — <b>not a signal, not financial advice</b>.
    Zones fail often; size positions so invalidation costs only your planned risk. Verify on your exchange.</p>`;
  const kpi=(label,val,note)=>`<div class="kpi"><span>${label}</span><b>${val}</b><i>${note}</i></div>`;
  $("dCards").innerHTML=
    kpi("RSI (14)",a.rsi==null?"—":a.rsi.toFixed(1),a.rsi>70?"overbought":a.rsi<30?"oversold":"neutral")+
    kpi("MACD hist",a.hist.toPrecision(3),a.hist>0?"momentum up":"momentum down")+
    kpi("EMA20 / EMA50",fmtP(a.e20)+" / "+fmtP(a.e50),a.trend+"trend structure")+
    kpi("ATR ("+timeframe+")",fmt$(a.atr),"typical candle range")+
    kpi("Support",fmt$(a.support),((a.price/a.support-1)*100).toFixed(1)+"% below price")+
    kpi("Resistance",fmt$(a.resistance),((a.resistance/a.price-1)*100).toFixed(1)+"% above price")+
    kpi(c._stock?"Momentum score":"Composite score",(c._score??"—")+"/100","screener attention rank")+
    kpi(c._stock?"From 52w high":"From ATH",pct(c.ath_change_percentage),(c._stock?"52w high ":"ATH ")+fmt$(c.ath));
  window._lastAction=a;
}
function setTfButtons(stock){
  const opts=stock?[["1mo","1M"],["3mo","3M"],["6mo","6M"],["1y","1Y"],["5y","5Y"]]
                  :[["15m","15m"],["1h","1H"],["4h","4H"],["1d","1D"]];
  const active=stock?stockRange:timeframe;
  $("tfGroup").innerHTML=opts.map(o=>`<button data-tf="${o[0]}" class="${o[0]===active?"on":""}">${o[1]}</button>`).join("");
}
async function openCoin(c){
  current=c;
  CUR=c._stock?curPrefix(c.symbol):"$";CURDEC=c._stock?curDecimals(c.symbol):null;
  setTfButtons(!!c._stock);
  if(c._stock)timeframe=stockRange+(stockRange==="5y"?" weekly":" daily");
  $("viewHome").hidden=true;$("viewStocks").hidden=true;$("viewSangkut").hidden=true;$("viewCoin").hidden=false;window.scrollTo(0,0);
  document.title=`${c.symbol.toUpperCase()} ${fmt$(c.current_price)} — TradeLens`;
  $("cImg").style.display=c.image?"":"none";$("cImg").src=c.image||"";
  $("cName").textContent=`${c.name} (${c.symbol.toUpperCase()})`;
  $("cPair").textContent=c._stock
    ?`${c._meta?.exchange||c._region} · ${c._meta?.currency||""} · delayed ~15m`
    :`${c.symbol.toUpperCase()}/USDT · rank #${c.market_cap_rank}`;
  $("cPrice").textContent=fmt$(c.current_price);
  $("cChange").innerHTML=pct(c.price_change_percentage_24h)+(c._stock?" today":" 24h");
  $("cStats").innerHTML=c._stock?`
    <div><span>Day high / low</span><b>${fmtP(c.high_24h)} / ${fmtP(c.low_24h)}</b></div>
    <div><span>Volume</span><b>${c.total_volume?Intl.NumberFormat(undefined,{notation:"compact",maximumFractionDigits:2}).format(c.total_volume):"—"}</b></div>
    <div><span>52w high / low</span><b>${fmtP(c.ath)} / ${fmtP(c._meta?.fiftyTwoWeekLow)}</b></div>
    <div><span>From 52w high</span><b>${pct(c.ath_change_percentage)}</b></div>
    <div><span>Score</span><b>${c._score??"—"}/100</b></div>`
  :`
    <div><span>Market cap</span><b>${fmtBig(c.market_cap)}</b></div>
    <div><span>Volume 24h</span><b>${fmtBig(c.total_volume)}</b></div>
    <div><span>24h high / low</span><b>${fmtP(c.high_24h)} / ${fmtP(c.low_24h)}</b></div>
    <div><span>From ATH</span><b>${pct(c.ath_change_percentage)}</b></div>
    <div><span>Score</span><b>${c._score??"—"}/100</b></div>`;
  $("cStar").classList.toggle("on",watch.has(c.id));
  $("alertMsg").textContent="";
  if(c._stock){$("futuresPanel").hidden=true;$("futuresBox").innerHTML="";}
  else renderFutures(c.symbol);
  await loadCoinChart();
}
async function loadCoinChart(){
  if(!current)return;
  $("actionBody").innerHTML='<p class="muted">Loading candles…</p>';
  try{
    candles=await fetchCandles(current,timeframe);
  }catch(e){
    $("actionBody").innerHTML='<p class="dn">Candle data unavailable (API rate limit or no pair). Wait a minute and reopen.</p>';
    $("chartNote").textContent="";return;
  }
  const action=computeAction(current);
  drawCharts(action);
  renderAction(action,current);
  $("psEntry").value=((action.entryLo+action.entryHi)/2).toPrecision(6);
  $("psStop").value=action.stop.toPrecision(6);
  $("rrEntry").value=((action.entryLo+action.entryHi)/2).toPrecision(6);
  $("rrStop").value=action.stop.toPrecision(6);
  $("rrTarget").value=action.target1.toPrecision(6);
  $("lqEntry").value=current.current_price;
  calcAll();
}
$("tfGroup").addEventListener("click",e=>{
  const b=e.target.closest("[data-tf]");if(!b)return;
  if(current&&current._stock){stockRange=b.dataset.tf;
    timeframe=stockRange+(stockRange==="5y"?" weekly":" daily");}
  else timeframe=b.dataset.tf;
  document.querySelectorAll("#tfGroup button").forEach(x=>x.classList.toggle("on",x===b));
  loadCoinChart();
});
$("indGroup").addEventListener("click",e=>{
  const b=e.target.closest("[data-ind]");if(!b)return;
  IND[b.dataset.ind]=!IND[b.dataset.ind];
  b.classList.toggle("on",IND[b.dataset.ind]);
  if(candles.length)drawCharts(window._lastAction);
});
$("cStar").onclick=()=>{if(!current)return;
  watch.has(current.id)?watch.delete(current.id):watch.add(current.id);
  localStorage.setItem("tl-watch",JSON.stringify([...watch]));
  $("cStar").classList.toggle("on",watch.has(current.id));};
$("fillCalc").onclick=()=>{location.hash="#/";setTimeout(()=>$("tools").scrollIntoView({behavior:"smooth"}),60);};
document.querySelector('.back').addEventListener("click",e=>{
  if(current&&current._stock){e.preventDefault();location.hash="#/stocks";}});
$("alertSet").onclick=()=>{
  if(!current)return;const p=parseFloat($("alertPrice").value);
  if(!p){$("alertMsg").textContent="Enter a price first.";return;}
  alerts.push({id:current.id,sym:current.symbol.toUpperCase(),stock:!!current._stock,dir:$("alertDir").value,price:p});
  $("alertMsg").textContent=`Alert set: ${current.symbol.toUpperCase()} ${$("alertDir").value} ${fmt$(p)} (checked on refresh while this tab is open).`;
  if("Notification"in window&&Notification.permission==="default")Notification.requestPermission();
};
async function checkAlerts(){
  const stockAlerts=alerts.filter(a=>a.stock);
  if(stockAlerts.length){
    try{
      const d=await fetchJSON(`${DATA_API}/quote?symbols=${encodeURIComponent(stockAlerts.map(a=>a.sym).join(","))}`);
      const bySym={};(d.quotes||[]).forEach(q=>bySym[q.symbol]=q.price);
      alerts=alerts.filter(a=>{if(!a.stock)return true;
        const px=bySym[a.sym];if(px==null)return true;
        const hit=a.dir==="above"?px>=a.price:px<=a.price;
        if(hit){const msg=`TradeLens alert: ${a.sym} is ${px} (${a.dir} ${a.price})`;
          if("Notification"in window&&Notification.permission==="granted")new Notification(msg);alert(msg);}
        return !hit;});
    }catch(e){}
  }
  alerts=alerts.filter(a=>{if(a.stock)return true;
    const c=coins.find(x=>x.id===a.id);if(!c)return true;
    const hit=a.dir==="above"?c.current_price>=a.price:c.current_price<=a.price;
    if(hit){const msg=`TradeLens alert: ${a.sym} is ${fmt$(c.current_price)} (${a.dir} ${fmt$(a.price)})`;
      if("Notification"in window&&Notification.permission==="granted")new Notification(msg);alert(msg);}
    return !hit;});
}

/* ================= CA lookup (DexScreener) ================= */
function ageStr(ts){
  if(!ts)return"—";
  const s=(Date.now()-ts)/1000;
  if(s<3600)return Math.max(1,Math.round(s/60))+" min";
  if(s<86400)return (s/3600).toFixed(1)+" hours";
  if(s<86400*30)return (s/86400).toFixed(1)+" days";
  return (s/86400/30.4).toFixed(1)+" months";
}
async function lookupCA(addr){
  const box=$("caResult");
  addr=addr.trim();
  const isEvm=/^0x[a-fA-F0-9]{40}$/.test(addr);
  const isSol=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr);
  if(!isEvm&&!isSol){
    box.innerHTML='<div class="warn red">That does not look like a contract address. Paste a Solana mint (base58, 32–44 chars) or an EVM contract (0x + 40 hex).</div>';
    return;
  }
  box.innerHTML='<p class="muted">Querying DexScreener…</p>';
  let pairs;
  try{
    const d=await fetchJSON(`https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(addr)}`);
    pairs=(d.pairs||[]).filter(p=>p.baseToken&&p.baseToken.address.toLowerCase()===addr.toLowerCase());
    if(!pairs.length)pairs=d.pairs||[];
  }catch(e){
    box.innerHTML='<div class="warn red">DexScreener lookup failed (network/rate limit). Try again in a minute.</div>';return;
  }
  if(!pairs.length){
    box.innerHTML='<div class="warn red">No trading pairs found for this CA. Either it is not launched yet, not indexed, or the address is wrong. Do not send money to an unverified CA.</div>';
    return;
  }
  pairs.sort((a,b)=>(b.liquidity?.usd||0)-(a.liquidity?.usd||0));
  const p=pairs[0],t=p.baseToken;
  const liq=p.liquidity?.usd||0,vol=p.volume?.h24||0,fdv=p.fdv||p.marketCap||0;
  const ageMs=p.pairCreatedAt?Date.now()-p.pairCreatedAt:null;
  const buys=p.txns?.h24?.buys||0,sells=p.txns?.h24?.sells||0;
  const flags=[];
  if(liq<10000)flags.push(["red",`🔴 Liquidity only ${fmtBig(liq)} — extremely thin. A small sell can crash the price and you may not be able to exit. Classic rug setup.`]);
  else if(liq<50000)flags.push(["yellow",`🟡 Liquidity ${fmtBig(liq)} is thin — expect heavy slippage; size tiny or skip.`]);
  else if(liq<250000)flags.push(["yellow",`🟡 Liquidity ${fmtBig(liq)} is modest — check slippage before any size.`]);
  else flags.push(["green",`🟢 Liquidity ${fmtBig(liq)} on the deepest pair — exit depth exists (still not a safety guarantee).`]);
  if(ageMs!=null&&ageMs<86400000)flags.push(["red",`🔴 Pair is only ${ageStr(p.pairCreatedAt)} old — brand-new pairs are where most rugs happen. Dev can pull liquidity any time.`]);
  else if(ageMs!=null&&ageMs<7*86400000)flags.push(["yellow",`🟡 Pair age ${ageStr(p.pairCreatedAt)} — still very young, treat as high risk.`]);
  if(fdv&&liq&&fdv/liq>50)flags.push(["yellow",`🟡 FDV is ${(fdv/liq).toFixed(0)}× the liquidity — valuation is mostly air; small sells move price violently.`]);
  if(vol&&liq&&vol>liq*3)flags.push(["yellow",`🟡 24h volume (${fmtBig(vol)}) is ${(vol/liq).toFixed(1)}× liquidity — churn/wash-trading pattern, price action may be manufactured.`]);
  if(buys+sells>0&&sells/(buys+sells)>0.65)flags.push(["yellow",`🟡 Sell pressure: ${sells} sells vs ${buys} buys in 24h.`]);
  const inScreener=coins.find(c=>c.symbol.toUpperCase()===String(t.symbol).replace("$","").toUpperCase());
  box.innerHTML=`
    <div class="tokenhead">
      <h3>${esc(t.name)} <span class="muted">(${esc(t.symbol)})</span></h3>
      <span class="chip">${esc(p.chainId)}</span><span class="chip">${esc(p.dexId)}</span>
      <span class="chip">${pairs.length} pair${pairs.length>1?"s":""}</span>
      <span class="chip">CA ${esc(addr.slice(0,6))}…${esc(addr.slice(-4))}</span>
      ${inScreener?`<a href="${coinHref(inScreener)}">Open ${esc(inScreener.symbol.toUpperCase())} chart page →</a>`:""}
    </div>
    ${flags.map(f=>`<div class="warn ${f[0]}">${f[1]}</div>`).join("")}
    <div class="pairgrid">
      <div class="kpi"><span>Price</span><b>${fmt$(parseFloat(p.priceUsd))}</b><i>vs ${esc(p.quoteToken?.symbol||"")}</i></div>
      <div class="kpi"><span>Liquidity (deepest pair)</span><b>${fmtBig(liq)}</b><i>${esc(p.dexId)} · ${esc(p.chainId)}</i></div>
      <div class="kpi"><span>Volume 24h</span><b>${fmtBig(vol)}</b><i>1h ${fmtBig(p.volume?.h1||0)}</i></div>
      <div class="kpi"><span>FDV / Mkt cap</span><b>${fmtBig(fdv)}</b><i>${p.marketCap?"mcap "+fmtBig(p.marketCap):""}</i></div>
      <div class="kpi"><span>Pair age</span><b>${ageStr(p.pairCreatedAt)}</b><i>created ${p.pairCreatedAt?new Date(p.pairCreatedAt).toLocaleDateString():"—"}</i></div>
      <div class="kpi"><span>Price change</span><b>${pct(p.priceChange?.h24)}</b><i>1h ${pct(p.priceChange?.h1)} · 5m ${pct(p.priceChange?.m5)}</i></div>
      <div class="kpi"><span>Txns 24h</span><b>${buys} buys / ${sells} sells</b><i>${buys+sells?Math.round(buys/(buys+sells)*100):"—"}% buys</i></div>
      <div class="kpi"><span>FDV / liquidity</span><b>${liq&&fdv?(fdv/liq).toFixed(1)+"×":"—"}</b><i>lower = deeper exit</i></div>
    </div>
    <div class="tablewrap"><table style="min-width:760px">
      <thead><tr><th style="text-align:left">Pair</th><th>Price</th><th>Liquidity</th><th>Vol 24h</th><th>FDV</th><th>Age</th><th>24h %</th><th></th></tr></thead>
      <tbody>${pairs.slice(0,8).map(x=>`<tr style="cursor:default">
        <td style="text-align:left"><b>${esc(x.baseToken.symbol)}/${esc(x.quoteToken?.symbol||"")}</b>
          <span class="muted small">${esc(x.chainId)} · ${esc(x.dexId)}</span></td>
        <td>${fmt$(parseFloat(x.priceUsd))}</td>
        <td>${fmtBig(x.liquidity?.usd||0)}</td>
        <td>${fmtBig(x.volume?.h24||0)}</td>
        <td>${fmtBig(x.fdv||x.marketCap||0)}</td>
        <td>${ageStr(x.pairCreatedAt)}</td>
        <td>${pct(x.priceChange?.h24)}</td>
        <td><a href="${esc(x.url)}" target="_blank" rel="noopener">DexScreener ↗</a></td></tr>`).join("")}
      </tbody></table></div>
    <p class="muted small">Data: DexScreener public API. Liquidity/age flags are heuristics, not a safety audit —
    honeypots, mint authority and dev wallets are not checked here. Verify the CA from official sources. Not financial advice.</p>`;
}
$("caForm").addEventListener("submit",e=>{
  e.preventDefault();
  const v=$("caInput").value.trim();
  if(v)location.hash="#/ca/"+encodeURIComponent(v);
});

/* ================= calculators ================= */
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
document.querySelectorAll("[data-nav]").forEach(a=>a.addEventListener("click",e=>{
  e.preventDefault();location.hash="#/";
  setTimeout(()=>$(a.dataset.nav).scrollIntoView({behavior:"smooth"}),60);
}));

/* ================= stocks (US / global / IDX via Worker proxy) =================
   Yahoo Finance sends no CORS headers, so quotes/candles come through our own
   Cloudflare Worker (tradelens-data) which fetches Yahoo server-side and
   re-serves JSON with CORS + cache. Quotes delayed ~15 min. */
const DATA_API="https://tradelens-data.magiccosmos765.workers.dev";
let stockRange="6mo",stockQuotes={},stocksLoadedAt=0;
const STOCKS=[
 // US mega-caps
 ["AAPL","Apple","US"],["MSFT","Microsoft","US"],["NVDA","NVIDIA","US"],["AMZN","Amazon","US"],
 ["GOOGL","Alphabet","US"],["META","Meta","US"],["TSLA","Tesla","US"],["AVGO","Broadcom","US"],
 ["BRK-B","Berkshire Hathaway","US"],["JPM","JPMorgan","US"],["V","Visa","US"],["MA","Mastercard","US"],
 ["UNH","UnitedHealth","US"],["XOM","Exxon Mobil","US"],["LLY","Eli Lilly","US"],["WMT","Walmart","US"],
 ["PG","Procter & Gamble","US"],["JNJ","Johnson & Johnson","US"],["COST","Costco","US"],["NFLX","Netflix","US"],
 ["AMD","AMD","US"],["CRM","Salesforce","US"],["ORCL","Oracle","US"],["BAC","Bank of America","US"],
 ["KO","Coca-Cola","US"],["MCD","McDonald's","US"],
 // Global
 ["TSM","TSMC (ADR)","Global"],["ASML","ASML (ADR)","Global"],["NVO","Novo Nordisk (ADR)","Global"],
 ["SHEL","Shell (ADR)","Global"],["AZN","AstraZeneca (ADR)","Global"],
 ["7203.T","Toyota (Tokyo)","Global"],["9984.T","SoftBank (Tokyo)","Global"],
 ["0700.HK","Tencent (HK)","Global"],["9988.HK","Alibaba (HK)","Global"],
 ["005930.KS","Samsung Electronics","Global"],["ASML.AS","ASML (Amsterdam)","Global"],
 ["SAP.DE","SAP (Frankfurt)","Global"],["MC.PA","LVMH (Paris)","Global"],
 ["NESN.SW","Nestlé (Zurich)","Global"],["HSBA.L","HSBC (London)","Global"],
 ["BHP.AX","BHP (Sydney)","Global"],["RELIANCE.NS","Reliance (India)","Global"],["TCS.NS","TCS (India)","Global"],
 // Indonesia IDX
 ["BBCA.JK","Bank Central Asia","IDX"],["BBRI.JK","Bank Rakyat Indonesia","IDX"],
 ["BMRI.JK","Bank Mandiri","IDX"],["BBNI.JK","Bank Negara Indonesia","IDX"],
 ["TLKM.JK","Telkom Indonesia","IDX"],["ASII.JK","Astra International","IDX"],
 ["GOTO.JK","GoTo Gojek Tokopedia","IDX"],["ADRO.JK","Adaro Energy","IDX"],
 // Indices
 ["^GSPC","S&P 500","Index"],["^IXIC","Nasdaq Composite","Index"],["^DJI","Dow Jones","Index"],
 ["^JKSE","IHSG (Jakarta)","Index"],["^N225","Nikkei 225","Index"],["^HSI","Hang Seng","Index"],
 ["^FTSE","FTSE 100","Index"],["^GDAXI","DAX (Frankfurt)","Index"],
];
function curPrefix(sym){
  if(sym.endsWith(".JK"))return"Rp";
  if(sym.endsWith(".T"))return"¥";
  if(sym.endsWith(".HK"))return"HK$";
  if(sym.endsWith(".KS"))return"₩";
  if(/\.(AS|DE|PA)$/.test(sym))return"€";
  if(sym.endsWith(".SW"))return"CHF ";
  if(sym.endsWith(".L"))return"p";
  if(sym.endsWith(".AX"))return"A$";
  if(sym.endsWith(".NS"))return"₹";
  if(sym.startsWith("^"))return"";
  return"$";
}
function curDecimals(sym){
  return /\.(JK|T|KS)$/.test(sym)||sym.startsWith("^")?0:2;
}
function fmtStockPrice(sym,v){
  if(v==null||!isFinite(v))return"—";
  const dec=curDecimals(sym);
  return curPrefix(sym)+v.toLocaleString(undefined,{minimumFractionDigits:dec,maximumFractionDigits:dec});
}
function stockScore(q){
  return Math.round(clamp(50+(q.changePct||0)*3+(q.change5dPct||0)*1.2+(q.change1moPct||0)*0.7,0,100));
}
async function loadStocks(force){
  if(!force&&stocksLoadedAt&&Date.now()-stocksLoadedAt<3*60*1000){renderStocks();return;}
  try{
    const syms=STOCKS.map(s=>s[0]).join(",");
    const d=await fetchJSON(`${DATA_API}/quote?symbols=${encodeURIComponent(syms)}`);
    stockQuotes={};
    (d.quotes||[]).forEach(q=>stockQuotes[q.symbol]=q);
    stocksLoadedAt=Date.now();
    renderStocks();
  }catch(e){
    if(!Object.keys(stockQuotes).length)
      $("stockRows").innerHTML='<tr><td colspan="9" class="dn">Stock data unavailable (proxy/Yahoo error). Wait a minute and press Refresh.</td></tr>';
    else $("stockUpdated").textContent+=" · refresh failed, showing previous";
  }
}
function renderStocks(){
  $("stockUpdated").textContent="Updated "+new Date(stocksLoadedAt).toLocaleTimeString()+
    " · delayed ~15m · Yahoo Finance via proxy";
  const idx=STOCKS.filter(s=>s[2]==="Index"&&stockQuotes[s[0]]);
  $("indexStats").innerHTML=idx.map(s=>{const q=stockQuotes[s[0]];
    return `<div class="stat" data-stock="${esc(s[0])}" style="cursor:pointer"><span>${esc(s[1])}</span>
      <b>${fmtStockPrice(s[0],q.price)}</b> ${pct(q.changePct)}</div>`;}).join("")||
    '<div class="stat">Indices unavailable</div>';
  const q0=$("stockSearch").value.trim().toLowerCase(),region=$("stockRegion").value,sort=$("stockSort").value;
  let list=STOCKS.map((s,i)=>({sym:s[0],name:s[1],region:s[2],i,q:stockQuotes[s[0]]}))
    .filter(x=>x.q)
    .filter(x=>region==="all"||x.region===region)
    .filter(x=>!q0||x.name.toLowerCase().includes(q0)||x.sym.toLowerCase().includes(q0));
  list.forEach(x=>x._score=stockScore(x.q));
  const key={list:(a,b)=>a.i-b.i,change:(a,b)=>(b.q.changePct||0)-(a.q.changePct||0),
    change5:(a,b)=>(b.q.change5dPct||0)-(a.q.change5dPct||0),
    change1mo:(a,b)=>(b.q.change1moPct||0)-(a.q.change1moPct||0),
    score:(a,b)=>b._score-a._score}[sort];
  list.sort(key);
  $("stockRows").innerHTML=list.length?list.map(x=>`<tr data-stock="${esc(x.sym)}">
    <td style="text-align:left"><b>${esc(x.sym)}</b></td>
    <td style="text-align:left">${esc(x.name)}</td>
    <td>${esc(x.region)}</td>
    <td>${fmtStockPrice(x.sym,x.q.price)}</td>
    <td>${pct(x.q.changePct)}</td><td>${pct(x.q.change5dPct)}</td><td>${pct(x.q.change1moPct)}</td>
    <td>${spark(x.q.spark)}</td>
    <td><span class="score ${x._score>=60?"":x._score>=40?"mid":"low"}">${x._score}</span></td>
  </tr>`).join(""):'<tr><td colspan="9" class="muted">No stocks match.</td></tr>';
  document.querySelectorAll("[data-stock]").forEach(el=>el.onclick=()=>{
    location.hash="#/stock/"+encodeURIComponent(el.dataset.stock);});
}
["stockSearch","stockRegion","stockSort"].forEach(id=>$(id).addEventListener("input",renderStocks));
$("stockRefresh").onclick=()=>loadStocks(true);

async function openStock(sym){
  sym=sym.toUpperCase();
  const known=STOCKS.find(s=>s[0]===sym);
  // header meta from 1y daily chart (also warms the candle cache)
  let meta=null,quote=stockQuotes[sym]||null;
  try{
    const d=await fetchJSON(`${DATA_API}/chart?symbol=${encodeURIComponent(sym)}&range=1y&interval=1d`);
    meta=d.meta;
  }catch(e){}
  if(!meta&&!quote){
    $("viewHome").hidden=true;$("viewStocks").hidden=false;$("viewCoin").hidden=true;$("viewSangkut").hidden=true;
    $("stockRows").innerHTML=`<tr><td colspan="9" class="dn">No data for ${esc(sym)} (unknown ticker or Yahoo error).</td></tr>`;
    return;
  }
  const price=meta?.price??quote?.price;
  const prev=meta?.prevClose??quote?.prevClose;
  const c={
    _stock:true,_region:known?known[2]:"Stock",_meta:meta||{},
    id:"stock:"+sym,symbol:sym,name:meta?.name||known?.[1]||sym,image:"",
    current_price:price,
    price_change_percentage_24h:quote?.changePct??(prev?((price/prev-1)*100):null),
    market_cap:null,total_volume:meta?.volume??null,
    high_24h:meta?.dayHigh??null,low_24h:meta?.dayLow??null,
    ath:meta?.fiftyTwoWeekHigh??null,
    ath_change_percentage:meta?.fiftyTwoWeekHigh?((price/meta.fiftyTwoWeekHigh-1)*100):null,
    _score:quote?stockScore(quote):null,
  };
  openCoin(c);
}


/* ================= Sangkut / Position Planner =================
   Manual-input average-down & breakeven planner. Inputs live only in
   localStorage; the optional price fetch is a single user-triggered
   Binance ticker request — no polling, monitoring or alerts.
   Planning maths only: no bottom/target/signal claims. */
const SK_IDS=["skAsset","skEntry","skSizeUsd","skQty","skCurrent","skSpare"];
function skSave(){
  const o={};SK_IDS.forEach(id=>o[id]=$(id).value);
  try{localStorage.setItem("tl-sangkut",JSON.stringify(o));}catch(e){}
}
function skRestore(){
  try{const o=JSON.parse(localStorage.getItem("tl-sangkut")||"null");
    if(o)SK_IDS.forEach(id=>{if(o[id]!=null)$(id).value=o[id];});}catch(e){}
}
const skFmtPct=v=>(v>=0?"+":"")+v.toFixed(2)+"%";
const skCls=v=>v>=0?"up":"dn";
function skCalc(){
  const asset=$("skAsset").value.trim()||"your asset";
  const entry=num("skEntry"),cur=num("skCurrent"),spare=num("skSpare");
  let qty=num("skQty"),cost=num("skSizeUsd");
  if(qty>0&&entry>0)cost=qty*entry;
  else if(cost>0&&entry>0)qty=cost/entry;
  const out=$("skOut");
  if(!(entry>0&&cur>0&&qty>0&&cost>0)){
    out.innerHTML='<p class="muted">Fill average entry, position size ($ cost or quantity) and current price to see the plan.</p>';
    return;
  }
  const value=qty*cur,pnl=value-cost,pnlPct=(cur/entry-1)*100;
  const bePct=(entry/cur-1)*100; // gain needed from current price to break even
  const kpi=(label,val,note,cls)=>`<div class="kpi"><span>${label}</span><b class="${cls||""}">${val}</b><i>${note}</i></div>`;
  let html=`<div class="sk-kpis">`+
    kpi("Position",esc(asset),`${qty.toPrecision(5)} units · cost ${fmt$(cost)}`)+
    kpi("Value now",fmt$(value),`at ${fmt$(cur)}`)+
    kpi("Unrealized P/L",`${pnl>=0?"+":"−"}${fmt$(Math.abs(pnl))} (${skFmtPct(pnlPct)})`,
        pnl<0?"underwater — sangkut":"in profit",skCls(pnl))+
    kpi("Gain needed to break even",bePct<=0?"already there":`+${bePct.toFixed(2)}%`,
        bePct<=0?`average entry ${fmt$(entry)} is below price`:`price must climb ${fmt$(cur)} → ${fmt$(entry)}`,
        bePct<=0?"up":"dn")+
    kpi("Capital at risk now",fmt$(cost),"what you have in this position")+
    `</div>`;
  if(pnl<0&&bePct>0)
    html+=`<div class="warn yellow">Down ${Math.abs(pnlPct).toFixed(1)}% needs <b>+${bePct.toFixed(1)}%</b> to recover —
      losses and gains are not symmetric. Judge any plan against that climb, not against the entry price you remember.</div>`;
  // Scenario table: further falls from current price, position unchanged
  const drops=[-10,-20,-30,-50];
  html+=`<h3 style="margin-top:18px">If it falls further (no adding)</h3>
    <div class="tablewrap"><table class="sk-table"><thead><tr>
    <th>Scenario from now</th><th>Price</th><th>Position value</th><th>P/L vs cost</th><th>Gain then needed to break even</th>
    </tr></thead><tbody>`+
    drops.map(d=>{const p=cur*(1+d/100),v=qty*p,pl=v-cost;
      return `<tr style="cursor:default"><td>${d}%</td><td>${fmt$(p)}</td><td>${fmt$(v)}</td>
      <td class="${skCls(pl)}">${pl>=0?"+":"−"}${fmt$(Math.abs(pl))} (${skFmtPct((p/entry-1)*100)})</td>
      <td>+${((entry/p-1)*100).toFixed(1)}%</td></tr>`;}).join("")+
    `</tbody></table></div>
    <p class="muted small">Scenarios are arithmetic, not forecasts — price may never visit these levels, or may go straight through them.</p>`;
  // Tranche average-down plan
  if(spare>0){
    const tranches=[
      {label:"Tranche 1 — now",share:0.25,price:cur},
      {label:"Tranche 2 — if −20% from now",share:0.25,price:cur*0.8},
      {label:"Tranche 3 — if −40% from now",share:0.50,price:cur*0.6},
    ];
    let q=qty,c=cost,rows="";
    tranches.forEach(t=>{
      const spend=spare*t.share,addQ=spend/t.price;
      q+=addQ;c+=spend;
      const avg=c/q,beFromBuy=(avg/t.price-1)*100;
      rows+=`<tr style="cursor:default"><td>${t.label}</td><td>${fmt$(spend)}</td><td>${fmt$(t.price)}</td>
        <td>${fmt$(avg)}</td><td>${beFromBuy<=0?"already ≤ price":"+"+beFromBuy.toFixed(1)+"%"}</td>
        <td>${fmt$(c)}</td></tr>`;
    });
    const finalAvg=c/q,halfVal=q*cur*0.5,halfPnl=halfVal-c;
    html+=`<h3 style="margin-top:18px">Staged average-down plan for your ${fmt$(spare)} spare cash</h3>
      <div class="tablewrap"><table class="sk-table"><thead><tr>
      <th>Tranche</th><th>Spend</th><th>Buy price</th><th>New average entry</th>
      <th>Gain to break even (from that buy price)</th><th>Total capital in</th>
      </tr></thead><tbody>${rows}</tbody></table></div>
      <div class="warn red">After all three tranches: average entry <b>${fmt$(finalAvg)}</b> (was ${fmt$(entry)}),
      but total capital at risk grows <b>${fmt$(cost)} → ${fmt$(c)}</b>. If price then sits at −50% from today
      (${fmt$(cur*0.5)}), the position is worth ${fmt$(halfVal)} — a loss of
      <b>${fmt$(Math.abs(halfPnl))}</b>, versus ${fmt$(Math.abs(qty*cur*0.5-cost))} if you never added.
      Averaging down only pays if price recovers to the new average; if it doesn't, you simply lost more.
      Only use spare cash whose total loss would not hurt you, and decide the tranche levels <i>before</i> emotions do.</div>`;
  }else{
    html+=`<p class="muted" style="margin-top:14px">Add spare cash above to see a staged average-down plan
      (25% now / 25% at −20% / 50% at −40%) with the new average entry and breakeven after each tranche.
      Holding without adding is also a plan — it risks nothing new.</p>`;
  }
  out.innerHTML=html;
}
SK_IDS.forEach(id=>$(id).addEventListener("input",()=>{skSave();skCalc();}));
$("skClear").onclick=()=>{
  SK_IDS.forEach(id=>$(id).value="");
  try{localStorage.removeItem("tl-sangkut");}catch(e){}
  $("skFetchMsg").textContent="Cleared. Nothing was stored anywhere else.";
  skCalc();
};
$("skExample").onclick=()=>{
  // Generic round-number example — not anyone's real position.
  $("skAsset").value="EXAMPLE";$("skEntry").value=100;$("skSizeUsd").value=500;
  $("skQty").value="";$("skCurrent").value=62;$("skSpare").value=300;
  skSave();skCalc();
};
$("skFetch").onclick=async()=>{
  const raw=$("skAsset").value.trim().toUpperCase().replace(/[^A-Z0-9]/g,"");
  const msg=$("skFetchMsg");
  if(!raw){msg.textContent="Type a ticker first (e.g. BTC) — or just enter the price manually.";return;}
  msg.textContent=`Fetching ${raw}USDT once from Binance…`;
  try{
    const d=await fetchJSON(`https://data-api.binance.vision/api/v3/ticker/price?symbol=${encodeURIComponent(raw+"USDT")}`);
    const p=parseFloat(d.price);
    if(!(p>0))throw new Error("bad price");
    $("skCurrent").value=p;
    msg.textContent=`${raw} = ${fmt$(p)} (Binance spot, fetched ${new Date().toLocaleTimeString()}). One-shot only — press again to re-fetch; nothing is monitored.`;
    skSave();skCalc();
  }catch(e){
    msg.textContent=`No Binance ${raw}USDT pair found (or rate-limited). Enter the current price manually — the planner works the same.`;
  }
};
skRestore();skCalc();

/* ================= router ================= */
async function route(){
  const h=location.hash||"#/";
  const coinMatch=h.match(/^#\/coin\/([^?]+)(?:\?id=([^&]+))?/);
  const stockMatch=h.match(/^#\/stock\/(.+)$/);
  if(h==="#/stocks"){
    destroyCharts();current=null;CUR="$";CURDEC=null;
    $("viewHome").hidden=true;$("viewCoin").hidden=true;$("viewSangkut").hidden=true;$("viewStocks").hidden=false;
    document.title="Stocks — US, Global & IDX Screener — TradeLens";
    window.scrollTo(0,0);loadStocks(false);return;
  }
  if(stockMatch){openStock(decodeURIComponent(stockMatch[1]));return;}
  const caMatch=h.match(/^#\/ca\/(.+)$/);
  if(coinMatch){
    const sym=decodeURIComponent(coinMatch[1]).toUpperCase();
    const id=coinMatch[2]?decodeURIComponent(coinMatch[2]):null;
    if(!coins.length)await load(false);
    let c=(id&&coins.find(x=>x.id===id))||coins.find(x=>x.symbol.toUpperCase()===sym);
    if(!c){
      // deep link to a coin outside cache: fetch minimal record
      try{
        const d=await fetchJSON(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${encodeURIComponent(id||sym.toLowerCase())}&sparkline=false&price_change_percentage=1h,24h,7d`);
        if(d&&d[0]){c={...d[0],_score:score(d[0]),_vr:d[0].market_cap?d[0].total_volume/d[0].market_cap:0};}
      }catch(e){}
    }
    if(c){openCoin(c);return;}
    location.hash="#/";return;
  }
  if(h==="#/sangkut"){
    destroyCharts();current=null;CUR="$";CURDEC=null;
    $("viewHome").hidden=true;$("viewStocks").hidden=true;$("viewCoin").hidden=true;$("viewSangkut").hidden=false;
    document.title="Sangkut Planner — Average-Down & Breakeven Planner — TradeLens";
    window.scrollTo(0,0);skCalc();return;
  }
  // home (incl. #/ca and #/ca/<addr>)
  destroyCharts();current=null;CUR="$";CURDEC=null;
  $("viewCoin").hidden=true;$("viewStocks").hidden=true;$("viewSangkut").hidden=true;$("viewHome").hidden=false;
  document.title="TradeLens — Crypto & Stock Analysis Terminal: Pro Charts, Indicators, Screener, CA Lookup";
  if(h==="#/ca"){$("caPanel").scrollIntoView({behavior:"smooth"});$("caInput").focus();}
  if(caMatch){
    const addr=decodeURIComponent(caMatch[1]);
    $("caInput").value=addr;
    $("caPanel").scrollIntoView({behavior:"smooth"});
    lookupCA(addr);
  }
}
window.addEventListener("hashchange",route);
load(false).then(()=>{checkAlerts();route();});
calcAll();
setInterval(()=>{load(true).then(checkAlerts);},5*60*1000);

/* Futures context (OKX public API, no key). Binance fapi=451, Bybit=403 from
   this network (verified 2026-12-18); OKX reflects Origin in CORS headers, so
   browser fetch from pages.dev works. Hides itself without an OKX USDT swap.
   OI/funding/long-short are OKX venue only — labeled as such in the UI. */
async function fetchFuturesContext(symbol){
  const base=symbol.toUpperCase(),inst=base+"-USDT-SWAP";
  const get=u=>fetch(u).then(r=>r.ok?r.json():null).catch(()=>null);
  const [fr,oi,ls]=await Promise.all([
    get("https://www.okx.com/api/v5/public/funding-rate?instId="+inst),
    get("https://www.okx.com/api/v5/public/open-interest?instType=SWAP&instId="+inst),
    get("https://www.okx.com/api/v5/rubik/stat/contracts/long-short-account-ratio?ccy="+base+"&period=1H")
  ]);
  const f=fr&&fr.data&&fr.data[0],o=oi&&oi.data&&oi.data[0];
  if(!f&&!o)return null;
  const funding=f?parseFloat(f.fundingRate)*100:null; // % per 8h
  const nextFunding=f?+f.nextFundingTime:null;
  const oiUsd=o?parseFloat(o.oiUsd):null;
  const lsRatio=ls&&ls.data&&ls.data[0]?parseFloat(ls.data[0][1]):null;
  let crowding="neutral positioning";
  if(funding!=null&&funding>0.05)crowding="crowded long — longs pay heavily, squeeze-down risk";
  else if(funding!=null&&funding>0.02)crowding="longs leaning in — funding above baseline";
  else if(funding!=null&&funding<-0.05)crowding="crowded short — shorts pay heavily, squeeze-up risk";
  else if(funding!=null&&funding<-0.02)crowding="shorts leaning in — negative funding";
  return{funding,nextFunding,oiUsd,lsRatio,crowding};
}
async function renderFutures(symbol){
  const box=document.getElementById("futuresBox"),panel=document.getElementById("futuresPanel");
  if(!box||!panel)return;
  panel.hidden=false;
  box.innerHTML='<div class="kpi"><span>Futures context</span><b>Loading…</b></div>';
  const x=await fetchFuturesContext(symbol);
  if(!current||current._stock||current.symbol.toUpperCase()!==symbol.toUpperCase())return;
  if(!x){box.innerHTML="";panel.hidden=true;return;}
  const hrs=x.nextFunding?Math.max(0,(x.nextFunding-Date.now())/3.6e6):null;
  box.innerHTML=
    `<div class="kpi"><span>Funding rate (8h, OKX)</span><b class="${x.funding>=0?"up":"dn"}">${x.funding==null?"—":(x.funding>=0?"+":"")+x.funding.toFixed(4)+"%"}</b><i>${x.crowding}${hrs!=null?" · next in "+hrs.toFixed(1)+"h":""}</i></div>`+
    `<div class="kpi"><span>Open interest (OKX)</span><b>${x.oiUsd==null?"—":fmtBig(x.oiUsd)}</b><i>USDT swap only — one venue, not market total</i></div>`+
    (x.lsRatio!=null?`<div class="kpi"><span>Long/short accounts</span><b>${x.lsRatio.toFixed(2)}</b><i>${x.lsRatio>1.5?"most accounts long":x.lsRatio<0.67?"most accounts short":"balanced"} (OKX, 1H)</i></div>`:"");
}

/* Financial UI: staleness indicator (data >6 min = stale, auto-refresh is 5 min) */
setInterval(()=>{const u=$("updated");if(!u||!u.dataset.t)return;
  const stale=Date.now()-Number(u.dataset.t)>6*60*1000;
  u.classList.toggle("stale",stale);
  const dot=u.querySelector(".live-dot");if(dot)dot.classList.toggle("stale",stale);
  document.querySelector(".tablewrap")?.classList.toggle("stale",stale);
  if(stale&&!u.textContent.includes("stale"))u.innerHTML+=' · <b>stale</b>';},30000);
/* Financial UI: light/dark theme via semantic tokens */
(function(){const saved=localStorage.getItem("tl-theme");
  if(saved)document.documentElement.dataset.theme=saved;
  const b=$("themeBtn");if(!b)return;
  const paint=()=>b.textContent=document.documentElement.dataset.theme==="light"?"☾ Dark":"☀ Light";
  paint();b.onclick=()=>{const next=document.documentElement.dataset.theme==="light"?"dark":"light";
    document.documentElement.dataset.theme=next;localStorage.setItem("tl-theme",next);paint();};})();
