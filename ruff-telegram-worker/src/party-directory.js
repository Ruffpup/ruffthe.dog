import { BASE_URL, API_PREFIX, LEGACY_EVENT_ID, eventEnv, registryCall, validSlug } from "./event-registry.js"
import { eventCall } from "./event-welcome.js"

const headers={"Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow, noarchive","Referrer-Policy":"no-referrer"}
const escapeHtml=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))
function dateLabel(value){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value||""))return "Date to be announced"
  const date=new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime())?new Intl.DateTimeFormat("en-US",{dateStyle:"full",timeZone:"UTC"}).format(date):"Date to be announced"
}
export async function listedEvents(env){
  const registry=await registryCall(env)
  const states=await Promise.all(registry.events.filter(e=>e.published&&validSlug(e.slug)).map(async e=>({e,s:await eventCall(eventEnv(env,e),"status")})))
  // Only expose titles, slugs, dates and public RSVP status. Never return owner-state objects.
  return states.filter(({s})=>s.listed===true&&s.partyStatus!=="ended").map(({e,s})=>({slug:e.slug,title:s.title==="Welcome"?e.title:s.title,date:s.eventDate,status:!s.rsvpOpen?"RSVPs closed":s.atCapacity||s.partyStatus==="full"?"Waitlist open":"RSVPs open"})).sort((a,b)=>(a.date||"9999-99-99").localeCompare(b.date||"9999-99-99")||a.title.localeCompare(b.title))
}
const css=`
  .directory-intro { margin-bottom: 22px; }
  .directory-intro h1 { margin: 0 0 10px; }
  .directory-intro p { margin: 0; }
  .directory-event { display: grid; gap: 13px; }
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
      if(typeof eventLink==="string"&&/^\\/ruffparty\\/[a-z0-9-]+$/.test(eventLink)){link.href=eventLink;link.hidden=false;}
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
  const cards=events.length?events.map(e=>`<article class="card directory-event"><h2>${escapeHtml(e.title)}</h2><p class="muted">${escapeHtml(dateLabel(e.date))}</p><p class="event-status">${escapeHtml(e.status)}</p><a class="event-link" href="/ruffparty/${escapeHtml(e.slug)}" aria-label="View event: ${escapeHtml(e.title)}">View event</a></article>`).join("\n"):'<div class="card directory-empty"><p>No upcoming events at the moment. Check back soon!</p></div>'
  const main=`<main><div class="directory-intro"><h1>Ruff Party</h1><p class="muted">Upcoming events</p></div><section id="directory-events" aria-label="Upcoming events">${cards}</section><a id="previous-rsvp" hidden>Manage an existing RSVP</a></main>${script}`
  return template.replace(/<title>[\s\S]*?<\/title>/,"<title>Ruff Party | Ruff the Dog</title>")
    .replace(/<script\b[^>]*src="\/js\/event-welcome\.js[^"\n]*"[^>]*><\/script>/g,"")
    .replace(/<(?:script|link)\b[^>]*(?:src|href)="https:\/\/unpkg\.com\/leaflet[^"\n]*"[^>]*>(?:<\/script>)?/g,"")
    .replace(/<body\s+data-event-api="[^"]+">/,"<body>")
    .replace("</style>",css+"</style>")
    .replace(/<main>\s*[\s\S]*?<\/main>/,()=>main)
}
export async function routedDirectoryPage(request,env,loadTemplate=()=>fetch(BASE_URL,{headers:{Accept:"text/html"}})){
  if(!["GET","HEAD"].includes(request.method))return new Response("Method not allowed",{status:405,headers})
  try{
    const [template,events]=await Promise.all([loadTemplate(),listedEvents(env)])
    if(!template.ok)throw Error("Template unavailable")
    const html=renderDirectory(await template.text(),events)
    return new Response(request.method==="HEAD"?null:html,{headers:{...headers,"Content-Type":"text/html; charset=utf-8"}})
  }catch{return new Response("Ruff Party is temporarily unavailable. Please try again shortly.",{status:503,headers})}
}
