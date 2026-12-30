// Local-only Ruff Events preview. No Cloudflare credentials, database or Telegram calls.
import http from "node:http"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { EventWelcomeState, EVENT_API } from "../ruff-telegram-worker/src/event-welcome.js"
import { routedDirectoryPage } from "../ruff-telegram-worker/src/party-directory.js"
import { routedEventApi, routedEventPage, eventPageRedirect } from "../ruff-telegram-worker/src/event-routing.js"
import { LEGACY_EVENT_ID, API_PREFIX, registryCall } from "../ruff-telegram-worker/src/event-registry.js"
import { partyWebhook } from "../ruff-telegram-worker/src/party-bot.js"

const port = Number(process.env.PARTY_PREVIEW_PORT || 8788)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Invalid PARTY_PREVIEW_PORT")
const origin = `http://127.0.0.1:${port}`
const db = new Map([["event", {title:"Ruff Events — LOCAL TEST",message:"Welcome to the local preview! 🐾\n\nAll RSVPs here are test data.",location:"Demo hotel",address:"Example address",room:"TEST",roomReleased:true,eventDate:"2027-01-22",schedule:{start:1200,end:null}}]])
const storage = {kv:{get:key=>structuredClone(db.get(key)),put:(key,value)=>db.set(key,structuredClone(value)),delete:key=>db.delete(key),list:({prefix=""}={})=>new Map([...db].filter(([key])=>key.startsWith(prefix)))},transactionSync:fn=>fn()}
const objects=new Map([[LEGACY_EVENT_ID,new EventWelcomeState({storage})]])
function object(name){if(!objects.has(name)){const data=new Map();objects.set(name,new EventWelcomeState({storage:{kv:{get:k=>structuredClone(data.get(k)),put:(k,v)=>data.set(k,structuredClone(v)),delete:k=>data.delete(k),list:({prefix=""}={})=>new Map([...data].filter(([k])=>k.startsWith(prefix)))},transactionSync:fn=>fn()}}))}return objects.get(name)}
const env = {
  EVENT_WELCOME:{idFromName:name=>name,get:name=>({fetch:(url,init)=>object(name).fetch(new Request(url,init))})},
  TELEGRAM_ALLOWED_CHAT_ID:"42",PARTY_TELEGRAM_BOT_TOKEN:"local-fake-token",
  PARTY_TELEGRAM_WEBHOOK_SECRET:"local-path",PARTY_TELEGRAM_WEBHOOK_HEADER_SECRET:"local-header"
}
const messages = []
let messageId = 0
function log(text, keyboard = [], kind = "bot") {
  messages.push({id:++messageId,text,keyboard,kind})
  if (messages.length > 200) messages.shift()
}
// Only the fake Telegram endpoint is allowed. Even geocoding is disabled in the preview.
const groupFor=e=>({id:-10012344-Number(e.id),type:"supergroup"})
const demoInvite=id=>`https://t.me/+local_preview_${Math.abs(id)}`
const selectedEvent=async()=>{const r=await registryCall(env);return r.events.find(e=>e.id===r.active)}
const demoUsers=new Map()
globalThis.fetch = async (url,init) => {
  if(String(url)==="https://api.telegram.org/file/botlocal-fake-token/photos/demo.png")return new Response(await readFile(new URL("../static/ruffevents/logo.png",import.meta.url)),{headers:{"Content-Type":"image/png"}})
  const method = String(url).match(/^https:\/\/api\.telegram\.org\/botlocal-fake-token\/(sendMessage|answerCallbackQuery|getFile|setWebhook|createChatInviteLink|revokeChatInviteLink|approveChatJoinRequest|declineChatJoinRequest)$/)?.[1]
  if (!method) throw new Error("External requests disabled in local preview")
  const body = JSON.parse(init.body)
  if(method==="getFile")return Response.json({ok:true,result:{file_path:"photos/demo.png",file_size:14507}})
  if (method === "sendMessage") log(body.text,body.reply_markup?.inline_keyboard || body.reply_markup?.keyboard?.map(row=>row.map(b=>({text:b.request_chat?`${b.text} (demo group)`:b.text,callback_data:b.request_chat?`preview:group:${b.request_chat.request_id}`:undefined}))) || [])
  else if (method === "createChatInviteLink") return Response.json({ok:true,result:{invite_link:demoInvite(body.chat_id),creates_join_request:true}})
  else if (body.text) log(body.text,[],"notice")
  return Response.json({ok:true,result:{message_id:messageId}})
}

const files = new Map([
  ["/ruffevents/logo.png",["../static/ruffevents/logo.png","image/png"]],
  ["/ruffparty/logo.png",["../static/ruffparty/logo.png","image/png"]],
  ["/js/event-welcome.js",["../static/js/event-welcome.js","text/javascript; charset=utf-8"]],
  ["/_preview/",["./party-preview.html","text/html; charset=utf-8"]]
])
const localChat = {id:42,type:"private"}, sender = {id:42}
async function bodyText(req) {
  let size=0; const chunks=[]
  for await (const chunk of req) { size+=chunk.length; if (size>4096) throw new Error("Request too large"); chunks.push(chunk) }
  return Buffer.concat(chunks).toString("utf8")
}
function reply(res,status,data,type="text/plain; charset=utf-8") {
  res.writeHead(status,{"Content-Type":type,"Cache-Control":"no-store","X-Robots-Tag":"noindex","X-Content-Type-Options":"nosniff"})
  res.end(data)
}
async function forward(res,response) {
  reply(res,response.status,Buffer.from(await response.arrayBuffer()),response.headers.get("Content-Type")||"text/plain")
}

async function handleRequest(req,res){
  try {
    // Refuse non-local hosts and cross-origin POSTs, including browser requests from websites.
    if (req.headers.host !== `127.0.0.1:${port}`) return reply(res,403,"Use the printed local URL.")
    if (req.method === "POST" && req.headers.origin !== origin) return reply(res,403,"Local origin required.")
    const path = new URL(req.url,origin).pathname
    if (path === "/") {res.writeHead(302,{Location:"/ruffevents/"});return res.end()}
    const redirect=eventPageRedirect(new Request(`${origin}${req.url}`,{method:req.method}))
    if(redirect){res.writeHead(redirect.status,Object.fromEntries(redirect.headers));return res.end()}
    if (path.startsWith(API_PREFIX) && ["GET","POST"].includes(req.method)) {
      const options = req.method === "POST" ? {method:"POST",headers:{Origin:"https://ruffthe.dog","Content-Type":"application/json"},body:await bodyText(req)} : {}
      const query=new URL(req.url,origin).search;
      const response=await routedEventApi(new Request(`https://ruffthe.dog${path}${query}`,options),env)
      if(response.headers.get("Content-Type")?.startsWith("text/calendar")){
        res.setHeader("Content-Disposition","attachment; filename=ruff-party-local-test.ics")
        return reply(res,response.status,(await response.text()).replaceAll("https://ruffthe.dog/ruffevents/",`${origin}/ruffevents/`),"text/calendar; charset=utf-8")
      }
      return forward(res,response)
    }
    if (path === "/_preview/messages" && req.method === "GET") return reply(res,200,JSON.stringify(messages),"application/json")
    if (path === "/_preview/bot" && req.method === "POST") {
      const input=JSON.parse(await bodyText(req))
      let update
      if (typeof input.text === "string" && input.text.trim()) {
        log(input.text,[],"user")
        const previewJoin=/^\/preview_join\s+@?([A-Za-z0-9_]{1,32})$/.exec(input.text)
        if(input.text.trim()==="/preview_artwork"){update={message:{chat:localChat,from:sender,photo:[{file_id:"demo",width:512,height:512,file_size:14507}]}}}
        else if(previewJoin){
          const username=previewJoin[1].toLowerCase();if(!demoUsers.has(username))demoUsers.set(username,1000+demoUsers.size)
          const group=groupFor(await selectedEvent());update={chat_join_request:{chat:group,from:{id:demoUsers.get(username),username},invite_link:{invite_link:demoInvite(group.id)}}}
        }else update={message:{chat:input.text.trim()==="/event_connect"?groupFor(await selectedEvent()):localChat,from:sender,text:input.text}}
      } else if (typeof input.callback === "string" && Number.isSafeInteger(input.id)) {
        const message=messages.find(m=>m.id===input.id)
        const button=message?.keyboard.flat().find(b=>b.callback_data===input.callback)
        if (!button) return reply(res,400,"Unknown button")
        log(button.text,[],"user")
        const groupSelection=/^preview:group:(\d+)$/.exec(input.callback)
        update=groupSelection?{message:{chat:localChat,from:sender,chat_shared:{request_id:Number(groupSelection[1]),chat_id:groupFor(await selectedEvent()).id}}}:{callback_query:{id:String(++messageId),data:input.callback,from:sender,message:{chat:localChat,message_id:input.id}}}
      } else return reply(res,400,"Enter a command or click a button")
      const response=await partyWebhook(new Request("https://ruffthe.dog/telegram/party/local-path",{method:"POST",headers:{"X-Telegram-Bot-Api-Secret-Token":"local-header"},body:JSON.stringify(update)}),env)
      return forward(res,response)
    }
    if(path.startsWith("/ruffevents/")&&(path==="/ruffevents/"||!files.has(path))){
      const handler=path==="/ruffevents/"?routedDirectoryPage:routedEventPage
      const response=await handler(new Request(`${origin}${path}`),env,async()=>new Response(await readFile(fileURLToPath(new URL("../static/ruffevents/index.html",import.meta.url)),"utf8")))
      if(!response.ok)return forward(res,response)
      const body=(await response.text()).replace("</body>",'<aside style="position:fixed;bottom:0;left:0;right:0;padding:8px;text-align:center;background:#ffcf44;color:#212121;z-index:2000;font:600 14px system-ui">LOCAL TEST ONLY — <a href="/_preview/" target="_blank" rel="noopener">Open simulated Telegram chat</a></aside></body>')
      return reply(res,200,body,"text/html; charset=utf-8")
    }
    const entry=files.get(path)
    if (entry && req.method === "GET") {
      const [filename,type]=entry
      let body=await readFile(fileURLToPath(new URL(filename,import.meta.url)))
      if (path === "/js/event-welcome.js") {
        // The copy-link button must copy the local test URL rather than the live invitation.
        body=body.toString().replaceAll("https://ruffthe.dog/ruffevents/",`${origin}/ruffevents/`)
        body=body.replace('const groupDestination = url => url;', 'const groupDestination = url => "/_preview/";')
      }
      return reply(res,200,body,type)
    }
    return reply(res,404,"This preview serves only Ruff Events and its local bot chat.")
  } catch(error) {console.error("Preview request failed:",error.message);if (!res.headersSent) reply(res,400,"Preview request failed.");else res.end()}
}

// Exercise the same request handler without needing a network socket in CI.
async function selfTest(){
  async function call(url,body){
    const req={url,method:body?"POST":"GET",headers:{host:`127.0.0.1:${port}`,origin},async *[Symbol.asyncIterator](){if(body)yield Buffer.from(JSON.stringify(body))}}
    return new Promise((resolve,reject)=>{
      let status,headers
      handleRequest(req,{setHeader(){},writeHead(code,value){status=code;headers=value},end(data){resolve({status,headers,text:String(data||"")})}}).catch(reject)
    })
  }
  assert.match((await call("/ruffevents/")).text,/LOCAL TEST ONLY/)
  assert.match((await call("/ruffevents/borkday")).text,/id="waitlist-help"/)
  assert.match((await call("/js/event-welcome.js?v=22")).text,/Bookmark this page and check back regularly/)
  assert.match((await call("/ruffevents/borkday")).text,/id="arrival-contact" hidden/)
  assert.match((await call("/ruffevents/borkday")).text,/id="arrival-instructions" hidden/)
  assert.match((await call("/js/event-welcome.js?v=22")).text,/sms:/)
  const legacy=await call("/ruffparty/borkday?from=bookmark");assert.equal(legacy.status,308);assert.equal(legacy.headers.location,`${origin}/ruffevents/borkday?from=bookmark`)
  assert.equal((await call("/ruffparty/")).status,308)
  assert.equal(JSON.parse((await call(EVENT_API)).text).room,"")
  const calendar=await call(`${EVENT_API}?calendar=1`)
  assert.match(calendar.text,/BEGIN:VCALENDAR/)
  assert.ok(!calendar.text.includes("Room: TEST"))
  assert.match((await call("/_preview/")).text,/local bot preview/)
  assert.equal((await call("/_preview/bot",{text:"/event"})).status,200)
  const last=messages.at(-1),button=last.keyboard.flat().find(b=>b.callback_data)
  assert.ok(button)
  assert.equal((await call("/_preview/bot",{id:last.id,callback:button.callback_data})).status,200)
  await call("/_preview/bot",{text:"/event_artwork"})
  let artMenu=messages.at(-1)
  await call("/_preview/bot",{id:artMenu.id,callback:"ew:artwork:start"})
  await call("/_preview/bot",{text:"/preview_artwork"})
  const artVersion=JSON.parse((await call(EVENT_API)).text).artworkVersion
  assert.ok(artVersion)
  assert.equal((await call(EVENT_API+"/artwork?v="+artVersion)).headers["Content-Type"],"image/png")
  assert.equal((await call("/telegram/event-welcome/e2/artwork?v="+artVersion)).status,404)
  await call("/_preview/bot",{text:"/event_day"})
  assert.match(messages.at(-1).text,/Tracked occupancy: 1/)
  const receipts=Array.from({length:3},()=>randomUUID())
  for(let i=0;i<receipts.length;i++){
    const response=await call(EVENT_API,{action:"rsvp",name:`Test ${i+1}`,receipt:receipts[i],rolePreferences:["Vers"]})
    assert.equal(JSON.parse(response.text).attendance,"confirmed")
  }
  await call("/_preview/bot",{text:"/event_phone 2025550147"})
  let phoneMenu=messages.at(-1);await call("/_preview/bot",{id:phoneMenu.id,callback:phoneMenu.keyboard.flat().find(b=>b.text==="Save").callback_data})
  assert.equal(JSON.parse((await call(EVENT_API,{action:"attendance_status",receipt:receipts[0]})).text).hostPhone,"")
  phoneMenu=messages.at(-1);await call("/_preview/bot",{id:phoneMenu.id,callback:"ew:field:arrival"})
  await call("/_preview/bot",{text:"8th floor\n\nNo elevator key card needed."})
  phoneMenu=messages.at(-1);await call("/_preview/bot",{id:phoneMenu.id,callback:phoneMenu.keyboard.flat().find(b=>b.text==="Save").callback_data})
  assert.equal(JSON.parse((await call(EVENT_API,{action:"attendance_status",receipt:receipts[0]})).text).arrival,"")
  phoneMenu=messages.at(-1);await call("/_preview/bot",{id:phoneMenu.id,callback:"ew:room:show"})
  assert.equal(JSON.parse((await call(EVENT_API,{action:"attendance_status",receipt:receipts[0]})).text).arrival,"8th floor\n\nNo elevator key card needed.")
  assert.equal(JSON.parse((await call(EVENT_API)).text).arrival,"")
  assert.equal(JSON.parse((await call(EVENT_API)).text).hostPhone,"")
  assert.equal(JSON.parse((await call(EVENT_API,{action:"attendance_status",receipt:receipts[0]})).text).hostPhone,"+12025550147")
  const details=await call(EVENT_API,{action:"attendance_edit_details",receipt:receipts[0]})
  assert.equal(JSON.parse(details.text).room,"TEST")
  const edited=await call(EVENT_API,{action:"attendance_edit",receipt:receipts[0],name:"Updated test",rolePreferences:["Side"]})
  assert.equal(JSON.parse(edited.text).attendanceRecords[0].name,"Updated test")
  const cancellation=await call(EVENT_API,{action:"attendance_group_cancel",receipts:[receipts[1]],crewReceipts:receipts})
  assert.equal(JSON.parse(cancellation.text).confirmed,3)
  assert.match(messages.at(-1).text,/Partial crew cancellation/)
  assert.match(messages.at(-1).text,/Crew guest #3: Test 3 - Still coming/)
  assert.equal((await call("/_preview/bot",{text:"/event_summary"})).status,200)
  assert.match(messages.at(-1).text,/Guest cancellations: 1/)
  assert.equal((await call("/_preview/bot",{text:"/event_group"})).status,200)
  const groupMenu=messages.at(-1),connect=groupMenu.keyboard.flat().find(b=>b.callback_data==="ew:group_picker")
  assert.ok(connect)
  assert.equal((await call("/_preview/bot",{id:groupMenu.id,callback:connect.callback_data})).status,200)
  const picker=messages.at(-1),selection=picker.keyboard.flat().find(b=>b.callback_data?.startsWith("preview:group:"))
  assert.ok(selection)
  assert.equal((await call("/_preview/bot",{id:picker.id,callback:selection.callback_data})).status,200)
  assert.match(messages.at(-1).text,/Event group connected/)
  const groupReceipt=randomUUID()
  await call(EVENT_API,{action:"rsvp",name:"Group test",telegram:"@localguest",receipt:groupReceipt})
  const groupOptIn=await call(EVENT_API,{action:"attendance_group_opt_in",receipt:groupReceipt})
  assert.equal(JSON.parse(groupOptIn.text).attendanceRecords[0].groupJoinStatus,"awaiting")
  assert.equal((await call("/_preview/bot",{text:"/preview_join @localguest"})).status,200)
  const request=messages.at(-1), approve=request.keyboard.flat().find(b=>b.callback_data?.startsWith("ew:join:approve:"))
  assert.ok(approve)
  assert.equal((await call("/_preview/bot",{id:request.id,callback:approve.callback_data})).status,200)
  const groupStatus=await call(EVENT_API,{action:"attendance_group_status",receipts:[groupReceipt]})
  assert.equal(JSON.parse(groupStatus.text).attendanceRecords[0].groupJoinStatus,"approved")
  // Named alias preserves the original browser's receipt namespace.
  assert.match((await call("/ruffevents/borkday")).text,new RegExp(EVENT_API))
  assert.equal((await call("/ruffevents/gunge500")).status,404)
  assert.equal((await call("/telegram/event-welcome/e2")).status,404)
  await call("/_preview/bot",{text:"/events"})
  let menu=messages.at(-1);await call("/_preview/bot",{id:menu.id,callback:"ep:select:2"})
  menu=messages.at(-1);assert.match(menu.text,/Gunge 500/)
  await call("/_preview/bot",{id:menu.id,callback:"ep:publish:2"})
  menu=messages.at(-1);await call("/_preview/bot",{id:menu.id,callback:"ep:publish_yes:2"})
  assert.match((await call("/ruffevents/gunge500")).text,/data-event-api="\/telegram\/event-welcome\/e2"/)
  const g=await call("/telegram/event-welcome/e2",{action:"rsvp",name:"Gunge test",receipt:randomUUID(),rolePreferences:["Top"]})
  assert.equal(JSON.parse(g.text).confirmed,2)
  assert.equal(JSON.parse(g.text).rolePreferencesEnabled,false)
  assert.equal(JSON.parse((await call(EVENT_API)).text).confirmed,4)
  assert.equal(JSON.parse((await call("/telegram/event-welcome/e2",{action:"attendance_status",receipt:receipts[0]})).text).attendance,"none")
  const directory=await call("/ruffevents/");assert.match(directory.text,/href="\/ruffevents\/borkday"/);assert.ok(!directory.text.includes('href="/ruffevents/gunge500"'))
  await call("/_preview/bot",{text:"/events"});menu=messages.at(-1);await call("/_preview/bot",{id:menu.id,callback:"ep:select:2"});menu=messages.at(-1);await call("/_preview/bot",{id:menu.id,callback:"ep:listing_on:2"})
  assert.match((await call("/ruffevents/")).text,/href="\/ruffevents\/gunge500"/)
  menu=messages.at(-1);await call("/_preview/bot",{id:menu.id,callback:"e2:ew:menu"});menu=messages.at(-1);await call("/_preview/bot",{id:menu.id,callback:"e2:ew:controls"});menu=messages.at(-1);await call("/_preview/bot",{id:menu.id,callback:"e2:ew:party:ended"})
  assert.ok(!(await call("/ruffevents/")).text.includes('href="/ruffevents/gunge500"'))
  assert.equal(JSON.parse((await call("/telegram/event-welcome/e2")).text).confirmed,2)
  assert.equal(JSON.parse((await call(EVENT_API,{action:"attendance_link",receipts:[receipts[0]]})).text).eventLink,"/ruffevents/borkday")
  await call("/_preview/bot",{text:"/event_message"});await call("/_preview/bot",{text:"First line\nSecond line\n\nNew paragraph"});menu=messages.at(-1)
  await call("/_preview/bot",{id:menu.id,callback:menu.keyboard.flat().find(b=>b.text==="Review welcome text").callback_data});menu=messages.at(-1)
  await call("/_preview/bot",{id:menu.id,callback:menu.keyboard.flat().find(b=>b.text==="Save").callback_data});assert.equal(JSON.parse((await call("/telegram/event-welcome/e2")).text).message,"First line\nSecond line\n\nNew paragraph")
  await call("/_preview/bot",{text:"/event_delete"});menu=messages.at(-1)
  assert.match(menu.text,/Permanently delete gunge500/)
  await call("/_preview/bot",{id:menu.id,callback:menu.keyboard.flat().find(b=>b.callback_data.startsWith("ep:delete_yes:")).callback_data})
  assert.equal((await call("/ruffevents/gunge500")).status,404)
  assert.equal((await call("/telegram/event-welcome/e2")).status,404)
  await call("/_preview/bot",{text:"/event_create gunge500 | Reused slug"})
  assert.match(messages.at(-1).text,/Reused slug/)
  assert.equal(JSON.parse((await call(EVENT_API)).text).confirmed,4)
  const tap=async label=>{const m=messages.at(-1),b=m.keyboard.flat().find(b=>b.text===label);assert.ok(b,`Missing button ${label}`);assert.equal((await call("/_preview/bot",{id:m.id,callback:b.callback_data})).status,200)}
  menu=messages.at(-1);await call("/_preview/bot",{id:menu.id,callback:"ep:publish:3"});menu=messages.at(-1);await call("/_preview/bot",{id:menu.id,callback:"ep:publish_yes:3"})
  await call("/_preview/bot",{text:"/event_capacity 1"});await tap("Save")
  const thirdApi="/telegram/event-welcome/e3",firstWaiting=randomUUID(),secondWaiting=randomUUID()
  for(const [name,receipt] of [["First waiting",firstWaiting],["Second waiting",secondWaiting]])assert.equal(JSON.parse((await call(thirdApi,{action:"rsvp",name,receipt,...(receipt===firstWaiting?{telegram:"@preview_waiting"}:{})})).text).attendance,"waitlisted")
  await call("/_preview/bot",{text:"/event_guests"});await tap("✅ Clear waitlist");await tap("🕒 First come, first served");await tap("1");assert.match(messages.at(-1).text,/First waiting/);await tap("Confirm promotion")
  assert.ok(messages.at(-1).keyboard.flat().some(b=>b.url==="https://t.me/preview_waiting"))
  assert.equal(JSON.parse((await call(thirdApi,{action:"attendance_status",receipt:firstWaiting})).text).attendance,"confirmed")
  assert.equal(JSON.parse((await call(thirdApi,{action:"attendance_status",receipt:secondWaiting})).text).attendance,"waitlisted")
  assert.equal(JSON.parse((await call(EVENT_API)).text).confirmed,4)
  console.log("Local preview self-test passed: event artwork, Event Day, guest page, bot commands/buttons, RSVP and crew cancellation alerts, separate event pages, draft publishing, isolated guest records, dynamic event directory, permanent deletion, slug reuse, and manual waitlist promotion.")
}

if(process.argv.includes("--self-test")) await selfTest()
else http.createServer(handleRequest).listen(port,"127.0.0.1",()=>{
  console.log(`\nRuff Events local preview (temporary data only)\nDirectory: ${origin}/ruffevents/\nBirthday:  ${origin}/ruffevents/borkday\nBot chat:   ${origin}/_preview/\nCtrl+C to stop. Restarting clears test data.\n`)
})
