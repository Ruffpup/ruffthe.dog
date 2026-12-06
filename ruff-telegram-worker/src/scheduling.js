import { config, getSelectionParts, buildSelectionLabel } from "./config.js"

const zones={A:{name:"Atlanta",id:"America/New_York"},L:{name:"London",id:"Europe/London"},U:{name:"UTC",id:"UTC"}}
const dayMs=86400000
const pad=n=>String(n).padStart(2,"0")
const dateKey=d=>`${d.getUTCFullYear()}${pad(d.getUTCMonth()+1)}${pad(d.getUTCDate())}`
const dateFromKey=k=>{
  if(!/^\d{8}$/.test(k||""))return null
  const d=new Date(Date.UTC(+k.slice(0,4),+k.slice(4,6)-1,+k.slice(6,8)))
  return dateKey(d)===k?d:null
}
const partFormatters=new Map(),displayFormatters=new Map()
const isZone=z=>Object.hasOwn(zones,z)
function parts(at,zone){
  if(!partFormatters.has(zone)) partFormatters.set(zone,new Intl.DateTimeFormat("en-GB",{timeZone:zones[zone].id,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"}))
  return Object.fromEntries(partFormatters.get(zone).formatToParts(at).filter(p=>p.type!=="literal").map(p=>[p.type,+p.value]))
}
function localDay(at,zone){const p=parts(at,zone);return new Date(Date.UTC(p.year,p.month-1,p.day))}
// Resolve a wall-clock time to UTC. A DST gap has zero results; a repeated hour
// has two, and the user explicitly chooses which offset before continuing.
export function resolveLocal(date,hour,minute,zone){
  const d=dateFromKey(date)
  if(!d||!isZone(zone)||!Number.isInteger(hour)||hour<0||hour>23||!Number.isInteger(minute)||minute<0||minute>59)return []
  const wall=d.getTime()+hour*3600000+minute*60000
  const offsets=new Set()
  for(const shift of [-2,-1,0,1,2]){
    const sample=wall+shift*dayMs,p=parts(sample,zone)
    offsets.add(Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second)-sample)
  }
  return [...offsets].map(o=>wall-o).filter(at=>{
    const p=parts(at,zone)
    return `${p.year}${pad(p.month)}${pad(p.day)}`===date&&p.hour===hour&&p.minute===minute
  }).sort((a,b)=>a-b)
}
function format(at,zone){if(!displayFormatters.has(zone))displayFormatters.set(zone,new Intl.DateTimeFormat("en-US",{timeZone:zones[zone].id,weekday:"short",month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit",timeZoneName:"short"}));return displayFormatters.get(zone).format(at)}
let dateFormatter
function id(key){let h=2166136261;for(const ch of key){h^=ch.charCodeAt(0);h=Math.imul(h,16777619)}return (h>>>0).toString(36)}
const cityMap=new Map(),venueMap=new Map(),eventMap=new Map()
function add(map,key,value){const token=id(key);if(map.has(token))throw Error("Schedule destination ID collision");map.set(token,value);return token}
for(const [c,city] of Object.entries(config)){
  const cityId=add(cityMap,c,{c,city,venues:[]})
  for(const [v,venue] of Object.entries(city.venues)){
    const venueId=add(venueMap,`${c}:${v}`,{c,v,venue,events:[]});cityMap.get(cityId).venues.push(venueId)
    for(const [e,event] of Object.entries(venue.events)){
      const eventId=add(eventMap,`${c}:${v}:${e}`,{c,v,e,event});venueMap.get(venueId).events.push(eventId)
    }
  }
}
const btn=(text,...args)=>({text,callback_data:["sc",...args].join(":")})
const rows=(buttons,size=2)=>Array.from({length:Math.ceil(buttons.length/size)},(_,i)=>buttons.slice(i*size,(i+1)*size))
const panel=(text,buttons)=>({text,markup:{inline_keyboard:buttons}})
const cancel=[btn("Cancel draft","discard")]
const epoch=at=>Math.floor(at/60000).toString(36)
const fromEpoch=key=>/^[0-9a-z]{1,10}$/.test(key||"")?parseInt(key,36)*60000:NaN
function zonePanel(){return panel("Schedule redirect — choose the time zone for your event.",[[btn("Atlanta (Eastern)","zone","A")],[btn("London (UK)","zone","L")],[btn("UTC","zone","U")],cancel])}
function dates(zone,offset,now){
  const base=localDay(now,zone),dates=[]
  dateFormatter ??= new Intl.DateTimeFormat("en-US",{timeZone:"UTC",weekday:"short",month:"short",day:"numeric"})
  for(let i=offset;i<Math.min(offset+14,366);i++){
    const d=new Date(base.getTime()+i*dayMs),label=dateFormatter.format(d)
    dates.push(btn(i===0?`Today · ${label}`:i===1?`Tomorrow · ${label}`:label,"day",zone,dateKey(d)))
  }
  const nav=[];if(offset>0)nav.push(btn("Previous 2 weeks","dates",zone,Math.max(0,offset-14)));if(offset+14<366)nav.push(btn("Next 2 weeks","dates",zone,offset+14))
  const quick=[]
  if(offset===0)for(const [name,weekday] of [["This Friday",5],["This Saturday",6]]){const d=new Date(base.getTime()+((weekday-base.getUTCDay()+7)%7)*dayMs);quick.push(btn(name,"day",zone,dateKey(d)))}
  return panel(`Choose a date — ${zones[zone].name}.`,[...(quick.length?[quick]:[]),...rows(dates),nav,[btn("Change time zone","start")],cancel].filter(r=>r.length))
}
function hours(z,d){return panel(`Choose an hour (local time) — ${d.slice(0,4)}-${d.slice(4,6)}-${d.slice(6,8)}, ${zones[z].name}.`,[...rows(Array.from({length:24},(_,h)=>btn(`${h%12||12} ${h<12?"AM":"PM"}`,"hour",z,d,h)),4),[btn("Back to dates","zone",z)],cancel])}
function minutes(z,d,h){return panel(`Choose minutes — ${h%12||12} ${h<12?"AM":"PM"}.`,[...rows(Array.from({length:12},(_,i)=>btn(`:${pad(i*5)}`,"minute",z,d,h,i*5)),4),[btn("Back to hours","day",z,d)],cancel])}
function destinations(z,t){return panel(`Scheduled time: ${format(fromEpoch(t),z)}\nChoose a destination.`,[[btn("Favorites","fav",z,t)],...rows([...cityMap].map(([token,{city}])=>btn(city.label,"city",z,t,token))),[btn("Change date/time","start")],cancel])}
function confirm(z,t,eid){const {c,v,e,event}=eventMap.get(eid);return panel(`Confirm scheduled redirect\n\n${buildSelectionLabel(c,v,e)}\n${format(fromEpoch(t),z)}\nUTC: ${new Date(fromEpoch(t)).toISOString()}\n\nYour current redirect will not change until that time.`,[[btn("Confirm schedule","ok",z,t,eid)],[btn("Change destination","dest",z,t),btn("Change date/time","start")],cancel])}
function home(schedule){
  if(!schedule)return panel("Schedule redirect\nNo pending redirect. Choose a time zone to begin.",zonePanel().markup.inline_keyboard)
  return panel(`Pending redirect:\n${schedule.selection.currentLabel}\n${new Date(schedule.at).toISOString()} (UTC)`,[[btn("Cancel scheduled redirect","cancelask",schedule.at.toString(36),id(`${schedule.selection.cityKey}:${schedule.selection.venueKey}:${schedule.selection.eventKey}`))],[btn("Close","discard")]])
}
export function createScheduling({call,sendMessage,editMessage,answerCallback,readList,now=Date.now}){
  const display=(chatId,messageId,p)=>messageId?editMessage(chatId,messageId,p.text,p.markup):sendMessage(chatId,p.text,p.markup)
  async function open(chatId){const {schedule}=await call("status");await display(chatId,null,home(schedule))}
  async function handle(chatId,messageId,callbackId,data){
    const [,action,z,x,y,m]=data.split(":");let p;const stamp=now()
    const expired=()=>panel("That scheduling option is invalid or expired. Open scheduling again.",[[btn("Start again","start")],cancel])
    if(action==="start"){const {schedule}=await call("status");p=home(schedule)}
    else if(action==="discard")p=panel("Scheduling closed. No changes made.",[])
    else if(action==="cancelask"||action==="cancelok"){
      const {schedule}=await call("status");const matches=schedule&&schedule.at.toString(36)===z&&id(`${schedule.selection.cityKey}:${schedule.selection.venueKey}:${schedule.selection.eventKey}`)===x
      if(!matches)p=expired()
      else if(action==="cancelask")p=panel("Cancel the pending scheduled redirect?",[[btn("Yes, cancel schedule","cancelok",z,x)],[btn("Keep schedule","start")]])
      else {await call("cancel_schedule");p=panel("Scheduled redirect canceled.",[[btn("Schedule another","start")]])}
    } else if(!isZone(z))p=expired()
    else if(action==="zone")p=dates(z,0,stamp)
    else if(action==="dates"&&/^\d{1,3}$/.test(x)&&+x<366)p=dates(z,+x,stamp)
    else if(["day","hour","minute"].includes(action)){
      const date=dateFromKey(x),offset=date?(date-localDay(stamp,z))/dayMs:-1
      if(offset<0||offset>365)p=expired()
      else if(action==="day")p=hours(z,x)
      else if(!/^\d{1,2}$/.test(y)||+y>23)p=expired()
      else if(action==="hour")p=minutes(z,x,+y)
      else if(!/^\d{1,2}$/.test(m)||+m>59)p=expired()
      else {
        const possible=resolveLocal(x,+y,+m,z).filter(at=>at>stamp+1000)
        if(!possible.length)p=panel("That local time is in the past or does not exist because of a daylight-saving change. Choose another time.",[[btn("Choose another hour","day",z,x)],cancel])
        else if(possible.length===1)p=destinations(z,epoch(possible[0]))
        else p=panel("That hour occurs twice during the daylight-saving change. Which time do you mean?",[...possible.map(at=>[btn(`${format(at,z)} · ${new Date(at).toISOString().slice(11,16)} UTC`,"dest",z,epoch(at))]),cancel])
      }
    } else if(!Number.isFinite(fromEpoch(x))||fromEpoch(x)<=stamp+1000||fromEpoch(x)>stamp+367*dayMs)p=expired()
    else if(action==="dest")p=destinations(z,x)
    else if(action==="fav"){
      const favorites=await readList("favorites"),buttons=favorites.map(({cityKey,venueKey,eventKey})=>{const token=id(`${cityKey}:${venueKey}:${eventKey}`),entry=eventMap.get(token);return entry&&entry.c===cityKey&&entry.v===venueKey&&entry.e===eventKey?btn(buildSelectionLabel(cityKey,venueKey,eventKey),"event",z,x,token):null}).filter(Boolean)
      p=panel(buttons.length?"Choose a favorite destination.":"No favorites yet. Choose a city instead.",[...rows(buttons,1),[btn("Back to destinations","dest",z,x)],cancel])
    } else if(action==="city"&&cityMap.has(y)){
      const {city,venues}=cityMap.get(y);p=panel(`Choose a venue in ${city.label}.`,[...rows(venues.map(token=>btn(venueMap.get(token).venue.label,"venue",z,x,token))),[btn("Back to cities","dest",z,x)],cancel])
    } else if(action==="venue"&&venueMap.has(y)){
      const {c,venue,events}=venueMap.get(y);p=panel(`Choose an event at ${venue.label}.`,[...rows(events.map(token=>btn(eventMap.get(token).event.label,"event",z,x,token))),[btn("Back to venues","city",z,x,id(c))],cancel])
    } else if(action==="event"&&eventMap.has(y))p=confirm(z,x,y)
    else if(action==="ok"&&eventMap.has(y)){
      const {c,v,e,event}=eventMap.get(y);const selection={cityKey:c,venueKey:v,eventKey:e,currentUrl:event.url,currentLabel:buildSelectionLabel(c,v,e)}
      const result=await call("schedule",{at:fromEpoch(x),selection})
      p=panel(result.ok?`Scheduled!\n${selection.currentLabel}\n${format(fromEpoch(x),z)}`:result.message,[[btn("View schedule","start")]])
    } else p=expired()
    await display(chatId,messageId,p);await answerCallback(callbackId);
  }
  return {open,handle}
}
