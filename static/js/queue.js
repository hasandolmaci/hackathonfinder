// Shared queue table, row and detail-panel code for /hackathons (list.js) and /near (near.js).
// Both pages use the same markup ids: events-body, detail, detail-id, detail-body, detail-close, sheet-backdrop,
// filter-drawer, drawer-backdrop, filters-open, filters-close.
import {favorites,setFavorite} from './favorites.js';
import {kindLabels,sourceName,esc,safeURL,formatName,number,preserveMockLinks,categoryNames} from './shared.js';
const $=id=>document.getElementById(id);
const lensNames={prizes:'Prizes',career:'Career',learning:'Learning',beginner:'Beginner'};
let names=new Map();
// Names from /api/sources win over the short built-in list; unknown ids show as they are (e.g. "germanhackathons").
export function setSourceNames(list){names=new Map((list||[]).filter(s=>s?.id&&s.name).map(s=>[s.id,s.name]));}
export const sourceLabel=id=>names.get(id)||sourceName(id)||'—';
export const shortId=e=>{let h=0;for(const c of e.url||e.title)h=(h*31+c.charCodeAt(0))>>>0;return 'HF-'+String(h%10000).padStart(4,'0');};
const utc=v=>{const d=v?new Date(v):null;return d&&Number.isFinite(d.getTime())?d:null;};
const md=d=>d.toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
// "Mar 5 - Mar 7, 2027"; a single date when the event starts and ends on the same day; TBA without a start.
export function dateRange(e){const s=utc(e.start),f=utc(e.end);if(!s)return 'TBA';const y=d=>d.getUTCFullYear();if(!f||f<=s||(md(f)===md(s)&&y(f)===y(s)))return `${md(s)}, ${y(s)}`;return y(s)===y(f)?`${md(s)} - ${md(f)}, ${y(f)}`:`${md(s)}, ${y(s)} - ${md(f)}, ${y(f)}`;}
export const place=e=>e.location||(e.format==='online'?'Online':'TBA');
export const live=e=>{const n=Date.now(),s=Date.parse(e.start),f=Date.parse(e.end||e.start);return s<=n&&f>=n;};
const host=u=>{try{return new URL(u).hostname.replace(/^www\./,'');}catch{return 'the event site';}};
const formatCell=f=>({online:'Online','in-person':'In-person',hybrid:'Hybrid'})[f]||'—';
export const distance=km=>!Number.isFinite(km)?'—':km<10?`${km.toFixed(1)} km`:`${Math.round(km)} km`;
export const prizeLabel=e=>e.prize||(Number.isFinite(e.prize_usd)?'≈ $'+Math.round(e.prize_usd).toLocaleString('en-US'):null);
const scoreText=e=>e.score==null?'<span aria-hidden="true">--</span><span class="sr-only">Not enough info</span>':`${e.score_confidence==='low'?'~':''}${esc(e.score)}`;
const tags=e=>{const c=(e.categories||[]).slice(0,3);return c.length?`<span class="q-tags">${c.map(id=>`<span class="q-tag">${esc(categoryNames[id]||id)}</span>`).join('')}</span>`:'';};
// One table row. `lead` is extra leading cells (the distance column on /near).
export function rowHtml(e,{selected=null,lead=''}={}){const on=live(e),dr=dateRange(e),pl=place(e),pz=prizeLabel(e)||'—',src=sourceLabel(e.source);
return `<tr tabindex="0" data-url="${esc(e.url)}" aria-controls="detail"${e.url===selected?' aria-current="true"':''}>${lead}<td class="c-st"><i class="q-dot${on?' live':''}" aria-hidden="true"></i><span class="sr-only">${on?'Live now':'Upcoming'}</span></td><td class="c-id">${shortId(e)}</td><td class="c-ev"><span class="q-ev" title="${esc(e.title)}">${esc(e.title)}</span>${tags(e)}<span class="q-sub">${esc(dr)} · ${esc(pl)}${pz==="—"?"":" · "+esc(pz)}</span></td><td class="c-dt"><span title="${esc(dr)}">${esc(dr)}</span></td><td class="c-pl"><span title="${esc(pl)}">${esc(pl)}</span></td><td class="c-fm">${formatCell(e.format)}</td><td class="c-pz"><span title="${esc(pz)}">${esc(pz)}</span></td><td class="c-src"><span title="${esc(src)}">${esc(src)}</span></td><td class="c-sc${e.score>=70?' hi':''}">${scoreText(e)}</td></tr>`;}
function describe(e){const days=e.start&&e.end?Math.max(1,Math.round((Date.parse(e.end)-Date.parse(e.start))/864e5)):0,kind=(kindLabels[e.kind]||e.kind||'event').toLowerCase(),fmt=e.format&&e.format!=='unknown'?formatName(e.format).toLowerCase()+' ':'',cats=(e.categories||[]).slice(0,2).map(c=>categoryNames[c]||c);return `${days?`${days}-day `:''}${fmt}${kind}`.replace(/^./,c=>c.toUpperCase())+(cats.length?` · ${cats.join(', ')}`:'');}
export function detailHtml(e,{sponsorName=id=>id}={}){const d=e.score_detail||{},lenses=Array.isArray(d.lenses)?d.lenses:[['beginner','beginner'],['cash_prize','prizes'],['career','career'],['learning','learning']].filter(([f])=>(e.flags||[]).includes(f)).map(([,l])=>l),srcs=[e.source,...(e.also_on||[])].filter(Boolean).map(sourceLabel).join(', '),kv=[['Distance',Number.isFinite(e.distance_km)?distance(e.distance_km):null],['Dates',dateRange(e)],['Apply by',utc(e.registration_deadline)?.toUTCString()],['First seen',utc(e.first_seen)?.toUTCString()],['Place',place(e)],['Format',formatName(e.format)],['Kind',kindLabels[e.kind]||e.kind],['Prize',prizeLabel(e)],['People',e.participants!=null?number(e.participants):null],['Topics',(e.categories||[]).map(c=>categoryNames[c]||c).join(', ')],['Sponsors',(e.sponsors||[]).map(sponsorName).join(', ')],['Sources',srcs]].filter(([,v])=>v);
return `<h2 id="detail-title" class="q-d-title"><a href="${esc(safeURL(e.url))}" target="_blank" rel="noopener noreferrer">${esc(e.title)}</a></h2><p class="q-d-desc">${esc(describe(e))}</p><dl class="q-kv">${kv.map(([k,v])=>`<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl><div class="q-label q-break">HACKFINDER SCORE <span>${e.score==null?'NOT ENOUGH INFO':`${esc(e.score)}/100 · ${esc((e.score_confidence||'low').toUpperCase())}`}</span></div>${lenses.length?`<ul class="q-lenses" aria-label="Good for">${lenses.map(l=>`<li>${esc(lensNames[l]||l)}</li>`).join('')}</ul>`:''}<div class="q-actions"><button class="q-save" type="button" data-save aria-pressed="false">Save</button><a class="q-register" href="${esc(safeURL(e.url))}" target="_blank" rel="noopener noreferrer">Register on ${esc(host(e.url))}<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3h7v7M13 3 4 12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></a></div><p class="q-save-note" role="status" aria-live="polite"></p>`;}
export const skeletonRows=(cols,n=7)=>Array.from({length:n},()=>`<tr><td colspan="${cols}"><div class="skeleton" style="height:18px;margin:0"></div></td></tr>`).join('');

// Row selection, the detail panel (a bottom sheet on phones) and the filter drawer (below 1101px).
export function initQueue({find,sponsorName,empty=()=>'No event selected'}){
  let selected=null,lastRow=null;const phone=matchMedia('(max-width:760px)'),body=$('events-body');
  function select(e,open){if(!e){selected=null;$('detail-id').textContent='----';$('detail-body').innerHTML=`<h2 id="detail-title" class="q-d-title">${esc(empty())}</h2>`;return;}selected=e.url;$('detail-id').textContent=shortId(e);$('detail-body').innerHTML=detailHtml(e,{sponsorName});preserveMockLinks();markSaved(e);body.querySelectorAll('tr[data-url]').forEach(tr=>tr.dataset.url===e.url?tr.setAttribute('aria-current','true'):tr.removeAttribute('aria-current'));if(open&&(phone.matches||$('detail').showModal))sheet(true);}
  function sheet(open){const d=$('detail');if(d.showModal){
      if(open){d.showModal();d.scrollTop=0;}else d.close();
      return;
    }
    d.classList.toggle('open',open);$('sheet-backdrop').hidden=!open;document.body.classList.toggle('q-locked',open);if(open){d.setAttribute('role','dialog');d.setAttribute('aria-modal','true');requestAnimationFrame(()=>$('detail-close').focus());}else{d.removeAttribute('role');d.removeAttribute('aria-modal');lastRow?.focus();}}
  function drawer(open,focus){
    const panel=$('filter-drawer');
    if(panel.showModal){
      $('filters-open').setAttribute('aria-expanded',String(open));
      if(open){panel.showModal();panel.querySelector('.filter-scroll').scrollTop=0;}else panel.close();
      return;
    }
    $('filter-drawer').classList.toggle('open',open);$('drawer-backdrop').hidden=!open;$('filters-open').setAttribute('aria-expanded',String(open));document.body.classList.toggle('q-locked',open);requestAnimationFrame(()=>(focus||(open?$('filters-close'):$('filters-open'))).focus());}
  const pick=(tr,open)=>{lastRow=tr;select(find(tr.dataset.url),open);};
  body.addEventListener('click',e=>{if(e.target.closest('a'))return;const tr=e.target.closest('tr[data-url]');if(tr)pick(tr,true);});
  body.addEventListener('keydown',e=>{if(e.target.closest('a'))return;const tr=e.target.closest('tr[data-url]');if(!tr)return;if(e.key==='Enter'||e.key===' '){e.preventDefault();pick(tr,true);}else if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();const next=e.key==='ArrowDown'?tr.nextElementSibling:tr.previousElementSibling;if(next?.dataset.url){next.focus();pick(next,false);}}});
  let currentEvent;
  function markSaved(event) {
    currentEvent = event;
    const button = $('detail-body').querySelector('[data-save]');
    if (!button) return;
    let on = false;
    try { on = favorites().some(item => item.url === event.url); } catch {}
    button.setAttribute('aria-pressed', String(on));
    button.textContent = on ? 'Saved' : 'Save';
    button.title = on ? 'Remove from favorites' : 'Save to favorites on this device';
  }
  function syncFavorite() {
    if (currentEvent && currentEvent.url === selected) markSaved(currentEvent);
  }
  window.addEventListener('storage', syncFavorite);
  window.addEventListener('favoriteschange', syncFavorite);
  $('detail-body').addEventListener('click', ev => {
    const button = ev.target.closest('[data-save]');
    if (!button || !selected || currentEvent?.url !== selected) return;
    const note = $('detail-body').querySelector('.q-save-note');
    const save = button.getAttribute('aria-pressed') !== 'true';
    try {
      setFavorite(currentEvent, save);
      note.textContent = save ? 'Saved to favorites in this browser.' : 'Removed from favorites.';
    } catch { note.textContent = 'Could not update favorites. Check browser storage.'; }
  });
  $('detail-close').addEventListener('click',()=>sheet(false));$('sheet-backdrop').addEventListener('click',()=>sheet(false));
  $('filters-open').addEventListener('click',()=>drawer(true));$('filters-close').addEventListener('click',()=>drawer(false));$('drawer-backdrop').addEventListener('click',()=>drawer(false));
  document.addEventListener('keydown',e=>{if(e.key!=='Escape'||e.defaultPrevented)return;if($('detail').classList.contains('open'))sheet(false);else if($('filter-drawer').classList.contains('open'))drawer(false);});
  phone.addEventListener('change',()=>{if(!phone.matches&&$('detail').classList.contains('open'))sheet(false);});
  return {select,sheet,drawer,get selected(){return selected;},drawerMode:()=>matchMedia('(max-width:1100px)').matches};
}
