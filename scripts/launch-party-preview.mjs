import { spawn } from "node:child_process"
import { fileURLToPath } from "node:url"
import { setTimeout as delay } from "node:timers/promises"

const origin = `http://127.0.0.1:${Number(process.env.PARTY_PREVIEW_PORT || 8788)}`
const guest = `${origin}/ruffevents/`, bot = `${origin}/_preview/`
const preview = fileURLToPath(new URL("./preview-party.mjs",import.meta.url))

async function isPreviewReady() {
  try {
    const response = await fetch(guest,{signal:AbortSignal.timeout(1000),cache:"no-store"})
    return response.ok && (await response.text()).includes("LOCAL TEST ONLY")
  } catch { return false }
}

async function openPage(url) {
  // The helper console is hidden; Windows opens the user's default browser.
  await new Promise((resolve,reject)=>{
    const p = spawn("powershell.exe",["-NoProfile","-NonInteractive","-Command",`Start-Process '${url}'`],{windowsHide:true,stdio:"ignore"})
    p.once("error",reject)
    p.once("exit",code=>code===0?resolve():reject(new Error(`Could not open ${url}`)))
  })
}

async function openPages(){
  await openPage(guest)
  await openPage(bot)
}

if (await isPreviewReady()) {
  console.log("Ruff Events preview is already running. Opening both pages.")
  await openPages()
} else {
  console.log("Starting Ruff Events local preview. Keep this window open while testing.")
  const child = spawn(process.execPath,["--watch",preview],{stdio:"inherit"})
  let exited = false, exitCode = null
  const finished = new Promise(resolve=>{
    child.once("error",error=>{console.error(error.message);exited=true;exitCode=1;resolve()})
    child.once("exit",code=>{exited=true;exitCode=code;resolve()})
  })
  // Ctrl+C is also delivered to the foreground Node watcher by the console.
  process.on("SIGINT",()=>{if(!exited) child.kill("SIGINT")})
  let ready = false
  for(let attempt=0;attempt<40&&!exited;attempt++){
    if(await isPreviewReady()){ready=true;break}
    await delay(500)
  }
  if(!ready){
    console.error("Preview did not become ready. Check whether port 8788 is already in use.")
    if(!exited)child.kill()
    await finished
    process.exitCode=1
  } else {
    try { await openPages() }
    catch(error){console.error(`${error.message}. Open these links manually:\n${guest}\n${bot}`)}
    console.log("Both preview pages are ready. Press Ctrl+C to stop the server.")
    await finished
    process.exitCode=exitCode??0
  }
}
