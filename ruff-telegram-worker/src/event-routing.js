import { API_PREFIX, BASE_URL, LEGACY_EVENT_ID, eventApi, eventEnv, registryCall, validSlug } from "./event-registry.js"
import { publicEvent } from "./event-welcome.js"
const privateHeaders={"Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow, noarchive","Referrer-Policy":"no-referrer"}
export function renderEventPage(html,event,origin="https://ruffthe.dog"){
  return html.replace(`data-event-api="${API_PREFIX}${LEGACY_EVENT_ID}"`,`data-event-api="${eventApi(event)}" data-event-url="${origin}/ruffparty/${event.slug}"`)
}
export async function routedEventApi(request,env,ctx){
  const path=new URL(request.url).pathname
  if(path===API_PREFIX+LEGACY_EVENT_ID)return publicEvent(request,env,ctx)
  const match=new RegExp(`^${API_PREFIX}e([2-9]|[1-9][0-9])$`).exec(path)
  if(!match)return new Response("Event not found",{status:404,headers:privateHeaders})
  try{
    const r=await registryCall(env),event=r.events.find(e=>e.id===match[1]&&e.published)
    if(!event)return new Response("Event not found",{status:404,headers:privateHeaders})
    return publicEvent(request,eventEnv(env,event),ctx)
  }catch{return new Response("Event unavailable",{status:503,headers:privateHeaders})}
}
export async function routedEventPage(request,env,loadTemplate=()=>fetch(BASE_URL,{headers:{"Accept":"text/html"}})){
  const url=new URL(request.url)
  if(!["GET","HEAD"].includes(request.method))return new Response("Method not allowed",{status:405,headers:privateHeaders})
  const slug=url.pathname.slice("/ruffparty/".length).replace(/\/$/,"").toLowerCase()
  if(!validSlug(slug))return new Response("Event not found",{status:404,headers:privateHeaders})
  try{
    const r=await registryCall(env),event=r.events.find(e=>e.published&&(e.slug===slug||e.aliases.includes(slug)))
    if(!event)return new Response("Event not found",{status:404,headers:privateHeaders})
    const template=await loadTemplate()
    if(!template.ok)return new Response("Event unavailable",{status:503,headers:privateHeaders})
    const html=renderEventPage(await template.text(),event,url.origin)
    if(!html.includes(`data-event-url="${url.origin}/ruffparty/${event.slug}"`))return new Response("Event unavailable",{status:503,headers:privateHeaders})
    return new Response(request.method==="HEAD"?null:html,{headers:{...privateHeaders,"Content-Type":"text/html; charset=utf-8"}})
  }catch{return new Response("Event unavailable",{status:503,headers:privateHeaders})}
}
