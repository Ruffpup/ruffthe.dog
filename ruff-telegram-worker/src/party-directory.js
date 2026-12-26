import { EVENT_PATH, API_PREFIX, LEGACY_EVENT_ID, eventEnv, registryCall, validSlug } from "./event-registry.js"
import { loadEventTemplate } from "./event-routing.js"
import { eventCall } from "./event-welcome.js"

const headers={"Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow, noarchive","Referrer-Policy":"no-referrer"}
const escapeHtml=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))
function validDate(value){
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null
  const date=new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value?date:null
}
function calendarBadge(value){
  const date=validDate(value)
  if(!date)return '<div class="event-calendar event-calendar-tbd" aria-label="Date to be determined"><span class="calendar-month">DATE</span><span class="calendar-day">TBD</span></div>'
  const month=new Intl.DateTimeFormat("en-US",{month:"short",timeZone:"UTC"}).format(date)
  const label=new Intl.DateTimeFormat("en-US",{dateStyle:"full",timeZone:"UTC"}).format(date)
  return `<time class="event-calendar" datetime="${escapeHtml(value)}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}"><span class="calendar-month">${escapeHtml(month)}</span><span class="calendar-day">${date.getUTCDate()}</span><span class="calendar-year">${date.getUTCFullYear()}</span></time>`
}
const startMinute=s=>Number.isInteger(s.schedule?.start)&&s.schedule.start>=0&&s.schedule.start<1440?s.schedule.start:1440
export async function listedEvents(env){
  const registry=await registryCall(env)
  const states=await Promise.all(registry.events.filter(e=>e.published&&!e.deleting&&validSlug(e.slug)).map(async e=>({e,s:await eventCall(eventEnv(env,e),"status")})))
  // Sort actual calendar dates before TBD, then known start times (venue-local), then title.
  // Keep owner-state objects out of the returned directory data.
  return states.filter(({s})=>s.listed===true&&s.partyStatus!=="ended").map(({e,s})=>({slug:e.slug,title:s.title==="Welcome"?e.title:s.title,date:validDate(s.eventDate)?s.eventDate:null,sortStart:startMinute(s),status:!s.rsvpOpen?"RSVPs closed":s.atCapacity||s.partyStatus==="full"?"Waitlist open":"RSVPs open"}))
    .sort((a,b)=>(a.date||"9999-99-99").localeCompare(b.date||"9999-99-99")||(a.date&&b.date?a.sortStart-b.sortStart:0)||a.title.localeCompare(b.title)||a.slug.localeCompare(b.slug))
    .map(({sortStart,...event})=>event)
}
const css=`
  .directory-intro { margin-bottom: 22px; }
  .directory-intro h1 { margin: 0 0 10px; }
  .directory-intro p { margin: 0; }
  .directory-event { display: grid; grid-template-columns: 86px minmax(0,1fr); align-items: start; gap: 16px; }
  .directory-event-details { display: grid; min-width: 0; gap: 12px; }
  .event-calendar { display: flex; flex-direction: column; align-items: stretch; text-align: center; border: 1px solid var(--border); border-radius: 10px; overflow: hidden; background: var(--field); min-height: 100px; font-variant-numeric: tabular-nums; }
  .calendar-month { display: block; background: #ffcf44; color: #17130d; padding: 6px 2px; font-size: .8rem; font-weight: 800; letter-spacing: .05em; text-transform: uppercase; }
  .calendar-day { display: block; color: var(--ink); font-size: 2rem; font-weight: 800; line-height: 1; padding: 9px 2px 4px; }
  .calendar-year { display: block; color: var(--muted); font-size: .75rem; padding: 2px 2px 8px; }
  .event-calendar-tbd .calendar-day { font-size: 1.25rem; flex: 1; display: grid; place-items: center; padding: 8px 2px; color: var(--accent); }
  @media (max-width: 380px) { .directory-event { grid-template-columns: 68px minmax(0,1fr); gap: 12px; padding: 14px; } .calendar-day { font-size: 1.75rem; } }
  .directory-event h2 { font-size: 1.35rem; margin: 0; overflow-wrap: anywhere; }
  .directory-event p { margin: 0; }
  .event-status { color: var(--accent); font-weight: 700; font-size: .9rem; }
  .event-link { display: block; text-align: center; background: #ff9e38; color: #17130d; font-weight: 750; padding: 12px; border-radius: 9px; text-decoration: none; }
  .event-link:hover { background: #ffcf44; }
  .directory-empty { text-align: center; padding: 30px 20px; line-height: 1.5; }
  #previous-rsvp { display: block; text-align: center; color: var(--accent); font-weight: 600; margin: 20px 0; }
`
const script=`<script>
(() => {
  const api=${JSON.stringify(API_PREFIX+LEGACY_EVENT_ID)};
  const link=document.getElementById("previous-rsvp");
  async function legacyReceiptLink(){
    try {
      let saved; try { saved=JSON.parse(localStorage.getItem(api+":rsvps")||"[]"); } catch { saved=[]; }
      const receipts=[...new Set([...(Array.isArray(saved)?saved:[]),localStorage.getItem(api+":rsvp")].filter(r=>typeof r==="string"&&/^[a-f0-9-]{36}$/i.test(r)).map(r=>r.toLowerCase()))].slice(0,32);
      if(!receipts.length)return;
      const response=await fetch(api,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"attendance_link",receipts}),cache:"no-store"});
      if(!response.ok)return;
      const {eventLink}=await response.json();
      if(typeof eventLink==="string"&&/^\\/(?:ruffevents|ruffparty)\\/[a-z0-9-]+$/.test(eventLink)){link.href=eventLink;link.hidden=false;}
    } catch {}
  }
  legacyReceiptLink();
  async function refreshDirectory(){
    if(document.hidden)return;
    try {
      const response=await fetch(location.pathname,{cache:"no-store"});if(!response.ok)return;
      const next=new DOMParser().parseFromString(await response.text(),"text/html").getElementById("directory-events");
      const current=document.getElementById("directory-events");
      if(next&&next.innerHTML!==current.innerHTML)current.replaceChildren(...Array.from(next.childNodes,n=>document.importNode(n,true)));
    } catch {}
  }
  setInterval(refreshDirectory,60000);
  document.addEventListener("visibilitychange",refreshDirectory);
})();
</script>`
export function renderDirectory(template,events){
  // Reuse the site's existing theme and header without ever running the guest RSVP JS.
  if(!/<main>\s*[\s\S]*?<\/main>/.test(template)||!template.includes(`data-event-api="${API_PREFIX+LEGACY_EVENT_ID}"`))throw Error("Invalid welcome template")
  const cards=events.length?events.map(e=>`<article class="card directory-event">${calendarBadge(e.date)}<div class="directory-event-details"><h2>${escapeHtml(e.title)}</h2><p class="event-status">${escapeHtml(e.status)}</p><a class="event-link" href="${EVENT_PATH}${escapeHtml(e.slug)}" aria-label="View event: ${escapeHtml(e.title)}">View event</a></div></article>`).join("\n"):'<div class="card directory-empty"><p>No upcoming events at the moment. Check back soon!</p></div>'
  const main=`<main><div class="directory-intro"><h1>Ruff Events</h1><p class="muted">Upcoming events</p></div><section id="directory-events" aria-label="Upcoming events">${cards}</section><a id="previous-rsvp" hidden>Manage an existing RSVP</a></main>${script}`
  return template.replace(/<title>[\s\S]*?<\/title>/,"<title>Ruff Events | Ruff the Dog</title>")
    .replace(/<script\b[^>]*src="\/js\/event-welcome\.js[^"\n]*"[^>]*><\/script>/g,"")
    .replace(/<(?:script|link)\b[^>]*(?:src|href)="https:\/\/unpkg\.com\/leaflet[^"\n]*"[^>]*>(?:<\/script>)?/g,"")
    .replace(/<body\s+data-event-api="[^"]+">/,"<body>")
    .replace("</style>",css+"</style>")
    .replace(/<main>\s*[\s\S]*?<\/main>/,()=>main)
}
export async function routedDirectoryPage(request,env,loadTemplate=loadEventTemplate){
  if(!["GET","HEAD"].includes(request.method))return new Response("Method not allowed",{status:405,headers})
  try{
    const [template,events]=await Promise.all([loadTemplate(),listedEvents(env)])
    if(!template.ok)throw Error("Template unavailable")
    const html=renderDirectory(await template.text(),events)
    return new Response(request.method==="HEAD"?null:html,{headers:{...headers,"Content-Type":"text/html; charset=utf-8"}})
  }catch{return new Response("Ruff Events is temporarily unavailable. Please try again shortly.",{status:503,headers})}
}
