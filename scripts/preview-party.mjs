// Local-only Ruff Party preview. No Cloudflare credentials, database or Telegram calls.
import http from "node:http"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { EventWelcomeState, EVENT_API, publicEvent } from "../ruff-telegram-worker/src/event-welcome.js"
import { partyWebhook } from "../ruff-telegram-worker/src/party-bot.js"

const port = Number(process.env.PARTY_PREVIEW_PORT || 8788)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Invalid PARTY_PREVIEW_PORT")
const origin = `http://127.0.0.1:${port}`
const db = new Map([["event", {title:"Ruff Party — LOCAL TEST",message:"Welcome to the local preview! 🐾\n\nAll RSVPs here are test data.",location:"Demo hotel",address:"Example address",room:"TEST",roomReleased:true,schedule:{start:1200,end:null}}]])
const storage = {kv:{get:key=>structuredClone(db.get(key)),put:(key,value)=>db.set(key,structuredClone(value)),delete:key=>db.delete(key),list:({prefix=""}={})=>new Map([...db].filter(([key])=>key.startsWith(prefix)))},transactionSync:fn=>fn()}
const state = new EventWelcomeState({storage})
const env = {
  EVENT_WELCOME:{idFromName:name=>name,get:()=>({fetch:(url,init)=>state.fetch(new Request(url,init))})},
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
const demoGroup={id:-10012345,type:"supergroup"}, demoInvite="https://t.me/+local_preview_only"
const demoUsers=new Map()
globalThis.fetch = async (url,init) => {
  const method = String(url).match(/^https:\/\/api\.telegram\.org\/botlocal-fake-token\/(sendMessage|answerCallbackQuery|setWebhook|createChatInviteLink|approveChatJoinRequest|declineChatJoinRequest)$/)?.[1]
  if (!method) throw new Error("External requests disabled in local preview")
  const body = JSON.parse(init.body)
  if (method === "sendMessage") log(body.text,body.reply_markup?.inline_keyboard || body.reply_markup?.keyboard?.map(row=>row.map(b=>({text:b.request_chat?`${b.text} (demo group)`:b.text,callback_data:b.request_chat?`preview:group:${b.request_chat.request_id}`:undefined}))) || [])
  else if (method === "createChatInviteLink") return Response.json({ok:true,result:{invite_link:demoInvite,creates_join_request:true}})
  else if (body.text) log(body.text,[],"notice")
  return Response.json({ok:true,result:{message_id:messageId}})
}

const files = new Map([
  ["/ruffparty/",["../static/ruffparty/index.html","text/html; charset=utf-8"]],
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
    if (path === "/" || path === "/ruffparty") {res.writeHead(302,{Location:"/ruffparty/"});return res.end()}
    if (path === EVENT_API && ["GET","POST"].includes(req.method)) {
      const options = req.method === "POST" ? {method:"POST",headers:{Origin:"https://ruffthe.dog","Content-Type":"application/json"},body:await bodyText(req)} : {}
      return forward(res,await publicEvent(new Request(`https://ruffthe.dog${EVENT_API}`,options),env))
    }
    if (path === "/_preview/messages" && req.method === "GET") return reply(res,200,JSON.stringify(messages),"application/json")
    if (path === "/_preview/bot" && req.method === "POST") {
      const input=JSON.parse(await bodyText(req))
      let update
      if (typeof input.text === "string" && input.text.trim()) {
        log(input.text,[],"user")
        const previewJoin=/^\/preview_join\s+@?([A-Za-z0-9_]{1,32})$/.exec(input.text)
        if(previewJoin){
          const username=previewJoin[1].toLowerCase();if(!demoUsers.has(username))demoUsers.set(username,1000+demoUsers.size)
          update={chat_join_request:{chat:demoGroup,from:{id:demoUsers.get(username),username},invite_link:{invite_link:demoInvite}}}
        }else update={message:{chat:input.text.trim()==="/event_connect"?demoGroup:localChat,from:sender,text:input.text}}
      } else if (typeof input.callback === "string" && Number.isSafeInteger(input.id)) {
        const message=messages.find(m=>m.id===input.id)
        const button=message?.keyboard.flat().find(b=>b.callback_data===input.callback)
        if (!button) return reply(res,400,"Unknown button")
        log(button.text,[],"user")
        const groupSelection=/^preview:group:(\d+)$/.exec(input.callback)
        update=groupSelection?{message:{chat:localChat,from:sender,chat_shared:{request_id:Number(groupSelection[1]),chat_id:demoGroup.id}}}:{callback_query:{id:String(++messageId),data:input.callback,from:sender,message:{chat:localChat,message_id:input.id}}}
      } else return reply(res,400,"Enter a command or click a button")
      const response=await partyWebhook(new Request("https://ruffthe.dog/telegram/party/local-path",{method:"POST",headers:{"X-Telegram-Bot-Api-Secret-Token":"local-header"},body:JSON.stringify(update)}),env)
      return forward(res,response)
    }
    const entry=files.get(path)
    if (entry && req.method === "GET") {
      const [filename,type]=entry
      let body=await readFile(fileURLToPath(new URL(filename,import.meta.url)))
      if (path === "/ruffparty/") {
        body=body.toString().replace("</body>",'<aside style="position:fixed;bottom:0;left:0;right:0;padding:8px;text-align:center;background:#ffcf44;color:#212121;z-index:2000;font:600 14px system-ui">LOCAL TEST ONLY · <a href="/_preview/" target="_blank" rel="noopener">Open simulated Telegram chat</a></aside></body>')
      } else if (path === "/js/event-welcome.js") {
        // The copy-link button must copy the local test URL rather than the live invitation.
        body=body.toString().replaceAll("https://ruffthe.dog/ruffparty/",`${origin}/ruffparty/`)
        body=body.replace('const groupDestination = url => url;', 'const groupDestination = url => "/_preview/";')
      }
      return reply(res,200,body,type)
    }
    return reply(res,404,"This preview serves only Ruff Party and its local bot chat.")
  } catch(error) {console.error("Preview request failed:",error.message);if (!res.headersSent) reply(res,400,"Preview request failed.");else res.end()}
}

// Exercise the same request handler without needing a network socket in CI.
async function selfTest(){
  async function call(url,body){
    const req={url,method:body?"POST":"GET",headers:{host:`127.0.0.1:${port}`,origin},async *[Symbol.asyncIterator](){if(body)yield Buffer.from(JSON.stringify(body))}}
    return new Promise((resolve,reject)=>{
      let status
      handleRequest(req,{writeHead(code){status=code},end(data){resolve({status,text:String(data||"")})}}).catch(reject)
    })
  }
  assert.match((await call("/ruffparty/")).text,/LOCAL TEST ONLY/)
  assert.match((await call("/_preview/")).text,/local bot preview/)
  assert.equal((await call("/_preview/bot",{text:"/event"})).status,200)
  const last=messages.at(-1),button=last.keyboard.flat().find(b=>b.callback_data)
  assert.ok(button)
  assert.equal((await call("/_preview/bot",{id:last.id,callback:button.callback_data})).status,200)
  const receipts=Array.from({length:3},()=>randomUUID())
  for(let i=0;i<receipts.length;i++){
    const response=await call(EVENT_API,{action:"rsvp",name:`Test ${i+1}`,receipt:receipts[i],rolePreferences:["Vers"]})
    assert.equal(JSON.parse(response.text).attendance,"confirmed")
  }
  const cancellation=await call(EVENT_API,{action:"attendance_group_cancel",receipts:[receipts[1]],crewReceipts:receipts})
  assert.equal(JSON.parse(cancellation.text).confirmed,3)
  assert.match(messages.at(-1).text,/Partial crew cancellation/)
  assert.match(messages.at(-1).text,/Crew guest #3: Test 3 - Still coming/)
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
  console.log("Local preview self-test passed: guest page, bot commands/buttons, RSVP and crew cancellation alerts.")
}

if(process.argv.includes("--self-test")) await selfTest()
else http.createServer(handleRequest).listen(port,"127.0.0.1",()=>{
  console.log(`\nRuff Party local preview (temporary data only)\nGuest page: ${origin}/ruffparty/\nBot chat:   ${origin}/_preview/\nCtrl+C to stop. Restarting clears test data.\n`)
})
