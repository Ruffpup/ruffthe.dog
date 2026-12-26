// The registry uses its own Durable Object; the original event identity never changes.
export const LEGACY_EVENT_ID = "7a8e28fb9c05fee6c7d3ee1c9d9bfbc0"
export const EVENT_PATH = "/ruffevents/"
export const LEGACY_PATH = "/ruffparty/"
export const BASE_URL = "https://ruffthe.dog"+EVENT_PATH
export const LEGACY_BASE_URL = "https://ruffthe.dog"+LEGACY_PATH
export const API_PREFIX = "/telegram/event-welcome/"
const REGISTRY_ID = "ruff-party-registry-v1"
const seed = () => ({active:"1",creating:false,next:3,events:[{id:"1",slug:"borkday",aliases:[],title:"Ruff's Borkday After Dark",published:true},{id:"2",slug:"gunge500",aliases:[],title:"Gunge 500",published:false,rolePreferencesEnabled:false}]})
export const validSlug = value => typeof value==="string" && /^[a-z0-9][a-z0-9-]{0,30}[a-z0-9]$|^[a-z0-9]$/.test(value)
const occupied=(r,slug)=>r.events.some(e=>e.slug===slug||e.aliases.includes(slug))
export function registryOperate(kv,op,data={}){
  const r=kv.get("registry")||seed()
  if(op==="registry_get")return r
  const event=r.events.find(e=>e.id===data.id)
  if(op==="registry_delete_prompt"){
    if(!event)return {error:"Event not found."}
    event.deletePrompt={token:crypto.randomUUID(),expires:Date.now()+5*60*1000}
    kv.put("registry",r);return event.deletePrompt
  }else if(op==="registry_delete_cancel"||op==="registry_delete_begin"){
    if(!event?.deletePrompt||event.deletePrompt.token!==data.token||event.deletePrompt.expires<=Date.now())return {error:"Confirmation expired. Open Delete event again."}
    delete event.deletePrompt
    if(op==="registry_delete_begin"){
      event.deleting=true;event.published=false
      if(r.active===event.id)r.active=r.events.find(e=>!e.deleting)?.id||null
      r.creating=false
    }
    kv.put("registry",r);return event
  }else if(op==="registry_delete_finish"){
    if(!event?.deleting)return {error:"Event is not pending deletion."}
    r.events=r.events.filter(e=>e.id!==event.id)
    if(r.active===event.id||!r.events.some(e=>e.id===r.active&&!e.deleting))r.active=r.events.find(e=>!e.deleting)?.id||null
    kv.put("registry",r);return {deleted:true}
  }
  if(event?.deleting)return {error:"Event deletion is pending."}
  if(op==="registry_select") {if(!event)return {error:"Event not found."};r.active=event.id;r.creating=false}
  else if(op==="registry_create_prompt")r.creating=Boolean(data.value)
  else if(op==="registry_create"){
    const slug=String(data.slug||"").trim().toLowerCase(),title=String(data.title||"").trim()
    if(!validSlug(slug)||occupied(r,slug))return {error:"Use an unused short slug: letters, numbers and hyphens."}
    if(!title||title.length>100||/[\x00-\x1f\x7f]/.test(title))return {error:"Enter an event title of 1–100 characters."}
    if(r.events.length>=50)return {error:"Event limit reached (50)."}
    if(!Number.isSafeInteger(r.next)||r.next>999999999)return {error:"Event ID limit reached."}
    const created={id:String(r.next++),slug,title,aliases:[],published:false};r.events.push(created);r.active=created.id;r.creating=false;kv.put("registry",r);return created
  }else if(op==="registry_slug"){
    const slug=String(data.slug||"").trim().toLowerCase()
    if(!event||!validSlug(slug)||(slug!==event.slug&&occupied(r,slug)))return {error:"Use an unused short slug: letters, numbers and hyphens."}
    if(slug!==event.slug){if(event.aliases.length>=20)return {error:"Alias limit reached."};event.aliases.push(event.slug);event.slug=slug;delete event.deletePrompt}
  }else if(op==="registry_publish") {if(!event)return {error:"Event not found."};if(event.id==="1"&&!data.value)return {error:"The original invitation must stay available. Close RSVPs using Live controls instead."};event.published=Boolean(data.value)}
  else return {error:"Unknown registry operation."}
  kv.put("registry",r);return event||r
}
export async function registryCall(env,op="registry_get",data){
  const stub=env.EVENT_WELCOME.get(env.EVENT_WELCOME.idFromName(REGISTRY_ID))
  const response=await stub.fetch("https://event.internal/",{method:"POST",body:JSON.stringify({op,data})});if(!response.ok)throw Error("Event registry unavailable");return response.json()
}
export const eventIdentity=env=>env.PARTY_EVENT?.id&&env.PARTY_EVENT.id!=="1"?`ruff-party-event:${env.PARTY_EVENT.id}`:LEGACY_EVENT_ID
export const eventUrl=env=>env.PARTY_EVENT?`${BASE_URL}${env.PARTY_EVENT.slug}`:BASE_URL
export const eventApi=event=>API_PREFIX+(event.id==="1"?LEGACY_EVENT_ID:`e${event.id}`)
export const eventEnv=(env,event)=>({...env,PARTY_EVENT:event})
export function scopeKeyboard(env,markup){
  if(!markup?.inline_keyboard)return markup
  const e=env.PARTY_EVENT
  return {...markup,inline_keyboard:markup.inline_keyboard.map(row=>row.map(b=>{
    if((b.url===BASE_URL||b.url===LEGACY_BASE_URL)&&e)return {...b,url:eventUrl(env)}
    if(e&&e.id!=="1"&&b.callback_data?.startsWith("ew:")){
      const callback_data=`e${e.id}:${b.callback_data}`
      if(new TextEncoder().encode(callback_data).length>64)throw Error("Event callback too long")
      return {...b,callback_data}
    }
    return b
  }))}
}
export function scopedSend(env,send){return (chat,text,markup,...rest)=>send(chat,(env.PARTY_EVENT?`Event: ${env.PARTY_EVENT.slug}\n\n`:"")+text.replace(/https:\/\/ruffthe\.dog\/(?:ruffevents|ruffparty)\/(?![a-z0-9-])/gi,eventUrl(env)),scopeKeyboard(env,markup),...rest)}
