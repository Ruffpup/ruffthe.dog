import { API_PREFIX, BASE_URL, LEGACY_BASE_URL, EVENT_PATH, LEGACY_PATH, LEGACY_EVENT_ID, eventApi, eventEnv, registryCall, validSlug } from "./event-registry.js"
import { decodeArtwork } from "./event-artwork.js"
import { eventCall, publicEvent } from "./event-welcome.js"
const privateHeaders={"Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow, noarchive","Referrer-Policy":"no-referrer"}
// The legacy path remains supported through FWA; the API and event identities stay unchanged.
export function eventPageRedirect(request){
  const url=new URL(request.url),path=url.pathname
  let target
  if(path===LEGACY_PATH.slice(0,-1)||path===LEGACY_PATH+"index.html")target=EVENT_PATH
  else if(path.startsWith(LEGACY_PATH)&&path!==LEGACY_PATH+"logo.png")target=EVENT_PATH+path.slice(LEGACY_PATH.length)
  else if(path===EVENT_PATH.slice(0,-1)||path===EVENT_PATH+"index.html")target=EVENT_PATH
  else return null
  if(!["GET","HEAD"].includes(request.method))return new Response("Method not allowed",{status:405,headers:privateHeaders})
  url.pathname=target
  return new Response(null,{status:308,headers:{...privateHeaders,Location:url.toString()}})
}
// During rollout the Worker is deployed first, so the new origin template may not
// yet exist. Fall back to the existing deployed template until the site publishes.
export async function loadEventTemplate(fetcher=fetch){
  for(const url of [BASE_URL,LEGACY_BASE_URL]){
    try{
      const response=await fetcher(url,{headers:{Accept:"text/html"},redirect:"manual"})
      if(!response.ok)continue
      const html=await response.text()
      if(html.includes(`data-event-api="${API_PREFIX+LEGACY_EVENT_ID}"`)&&/<main>\s*[\s\S]*?<\/main>/.test(html))return new Response(html,{headers:{"Content-Type":"text/html; charset=utf-8"}})
    }catch{}
  }
  return new Response("Template unavailable",{status:503})
}
export function renderEventPage(html,event,origin="https://ruffthe.dog"){
  return html.replace(`data-event-api="${API_PREFIX}${LEGACY_EVENT_ID}"`,`data-event-api="${eventApi(event)}" data-event-url="${origin}${EVENT_PATH}${event.slug}"`)
}
export async function routedEventApi(request,env,ctx){
  const url=new URL(request.url),artwork=url.pathname.endsWith("/artwork")
  const path=artwork?url.pathname.slice(0,-8):url.pathname
  const legacy=path===API_PREFIX+LEGACY_EVENT_ID
  const match=new RegExp(`^${API_PREFIX}e([2-9]|[1-9][0-9]{1,8})$`).exec(path)
  if(!legacy&&!match)return new Response("Event not found",{status:404,headers:privateHeaders})
  try{
    const r=await registryCall(env),event=r.events.find(e=>e.id===(legacy?"1":match[1])&&e.published&&!e.deleting)
    if(!event)return new Response("Event not found",{status:404,headers:privateHeaders})
    if(artwork){
      if(!["GET","HEAD"].includes(request.method))return new Response("Method not allowed",{status:405,headers:privateHeaders})
      const result=await eventCall(eventEnv(env,event),"artwork_read")
      const image=decodeArtwork(result?.image)
      if(!image||url.searchParams.get("v")!==result.version)return new Response("Artwork not found",{status:404,headers:privateHeaders})
      return new Response(request.method==="HEAD"?null:image.bytes,{headers:{...privateHeaders,"Content-Type":image.type,"X-Content-Type-Options":"nosniff"}})
    }
    return publicEvent(request,eventEnv(env,event),ctx)
  }catch{return new Response("Event unavailable",{status:503,headers:privateHeaders})}
}
export async function routedEventPage(request,env,loadTemplate=loadEventTemplate){
  const url=new URL(request.url)
  if(!["GET","HEAD"].includes(request.method))return new Response("Method not allowed",{status:405,headers:privateHeaders})
  if(!url.pathname.startsWith(EVENT_PATH))return new Response("Event not found",{status:404,headers:privateHeaders})
  const slug=url.pathname.slice(EVENT_PATH.length).replace(/\/$/,"").toLowerCase()
  if(!validSlug(slug))return new Response("Event not found",{status:404,headers:privateHeaders})
  try{
    const r=await registryCall(env),event=r.events.find(e=>e.published&&!e.deleting&&(e.slug===slug||e.aliases.includes(slug)))
    if(!event)return new Response("Event not found",{status:404,headers:privateHeaders})
    const template=await loadTemplate()
    if(!template.ok)return new Response("Event unavailable",{status:503,headers:privateHeaders})
    const html=renderEventPage(await template.text(),event,url.origin)
    if(!html.includes(`data-event-url="${url.origin}${EVENT_PATH}${event.slug}"`))return new Response("Event unavailable",{status:503,headers:privateHeaders})
    return new Response(request.method==="HEAD"?null:html,{headers:{...privateHeaders,"Content-Type":"text/html; charset=utf-8"}})
  }catch{return new Response("Event unavailable",{status:503,headers:privateHeaders})}
}
