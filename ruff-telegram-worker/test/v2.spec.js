import { describe,it,expect,vi } from "vitest";
import { BeaconState,importLegacy } from "../../ruff-tap-worker/src/beacon-state.js";
import tap from "../../ruff-tap-worker/src/index.js";
import telegram from "../src/index.js";
import { getEvent,buildSelectionLabel } from "../src/config.js";

const dest=(cityKey,venueKey,eventKey)=>({cityKey,venueKey,eventKey,currentUrl:getEvent(cityKey,venueKey,eventKey).url,currentLabel:buildSelectionLabel(cityKey,venueKey,eventKey)});
const eagle=dest("atlanta","atleagle","puptea"), heretic=dest("atlanta","heretic","pupnight");
const legacy=()=>new Map(Object.entries({current_selection:JSON.stringify(eagle),current_url:eagle.currentUrl,all_scan_total:"42",session_scan_total:"5",all_scan_city_retired:"7",session_scan_city_retired:"2",last_scan_at:"2026-12-01T00:00:00Z",beacon_v2_favorites:JSON.stringify([eagle]),beacon_v2_recent:JSON.stringify([heretic])}));
function harness(seed=legacy()) {
  const kv={get:vi.fn(async keys=>Array.isArray(keys)?new Map(keys.map(k=>[k,seed.get(k)??null])):seed.get(keys)??null),list:vi.fn(async({prefix})=>({keys:[...seed.keys()].filter(k=>k.startsWith(prefix)).map(name=>({name})),list_complete:true})),put:vi.fn()};
  const data=new Map(); let initialized;
  const storage={kv:{get:k=>structuredClone(data.get(k)),put:(k,v)=>data.set(k,structuredClone(v)),list:({start,end,reverse,limit})=>{let rows=[...data].filter(([k])=>k>=start&&k<end).sort(([a],[b])=>a.localeCompare(b));if(reverse)rows.reverse();return new Map(rows.slice(0,limit))}},transactionSync:fn=>{const prev=structuredClone(data);try{return fn()}catch(e){data.clear();for(const [k,v] of prev)data.set(k,v);throw e}},setAlarm:vi.fn(async()=>{})};
  const ctx={storage,blockConcurrencyWhile:fn=>{initialized=fn();}};
  const obj=new BeaconState(ctx,{RUFF_KV:kv});
  const stub={fetch:async(url,init)=>{await initialized;return obj.fetch(new Request(url,init));}};
  return {obj,ctx,kv,data,ready:initialized,env:{RUFF_KV:kv,BEACON_STATE:{idFromName:n=>n,get:()=>stub},TELEGRAM_WEBHOOK_SECRET:"path",TELEGRAM_WEBHOOK_HEADER_SECRET:"header",TELEGRAM_BOT_TOKEN:"fake",TELEGRAM_ALLOWED_CHAT_ID:"42"}};
}
const chat={id:42,type:"private"},from={id:42};
function tgRequest(text,callbackData) {
  const body=callbackData?{callback_query:{id:"cb",from,message:{chat,message_id:1},data:callbackData}}:{message:{chat,from,text}};
  return new Request("https://example.test/telegram/path",{method:"POST",headers:{"X-Telegram-Bot-Api-Secret-Token":"header"},body:JSON.stringify(body)});
}

describe("v2 state engine",()=>{
  it("imports all legacy counts and shortcuts once, including retired keys",async()=>{
    const h=harness();await h.ready;
    const {result}=h.obj.operate("counters");expect(result.counters).toMatchObject({all_scan_total:42,session_scan_total:5,all_scan_city_retired:7,session_scan_city_retired:2});
    expect(h.obj.operate("status").result.selection).toEqual(eagle);
    expect(h.obj.operate("favorites").result[0].eventKey).toBe("puptea");
    expect(h.obj.operate("recent").result[0].eventKey).toBe("pupnight");
    expect(h.kv.put).not.toHaveBeenCalled();
  });
  it("fails migration without silently zeroing malformed counters",async()=>{
    const seed=legacy();seed.set("all_scan_total","bad");
    const h=harness(seed);await expect(h.ready).rejects.toThrow("Invalid legacy counter");expect(h.data.has("state")).toBe(false);
  });
  it("imports counters across multiple KV listing pages",async()=>{
    const seed=legacy();const h=harness(seed);await h.ready;
    h.kv.list.mockImplementation(async({prefix,cursor})=>prefix==="all_scan_"&&!cursor?{keys:[{name:"all_scan_total"}],list_complete:false,cursor:"page2"}:prefix==="all_scan_"?{keys:[{name:"all_scan_city_retired"}],list_complete:true}:{keys:[{name:"session_scan_total"}],list_complete:true});
    const state=await importLegacy(h.kv);expect(state.counters.all_scan_city_retired).toBe(7);
  });
  it("serializes concurrent taps and updates every level without writing old KV",async()=>{
    const h=harness();await h.ready;
    const results=await Promise.all(Array.from({length:100},()=>tap.fetch(new Request("https://ruffthe.dog/tap"),h.env)));
    const scanNumbers = results.map(response => {
      expect(response.status).toBe(302);
      const destination = new URL(response.headers.get("location"));
      const scanNumber = Number(destination.searchParams.get("beacon_scan"));
      destination.searchParams.delete("beacon_scan");
      expect(destination.href).toBe(eagle.currentUrl);
      return scanNumber;
    });
    expect(scanNumbers.sort((a,b)=>a-b)).toEqual(Array.from({length:100},(_,i)=>i+1));
    const c=h.obj.operate("counters").result.counters;
    expect(c.all_scan_total).toBe(142);expect(c.session_scan_total).toBe(105);expect(c.all_scan_event_atlanta_atleagle_puptea).toBe(100);expect(h.kv.put).not.toHaveBeenCalled();
  });
  it("keeps HEAD and status requests out of counters and hides location from status",async()=>{
    const h=harness();await h.ready;
    const head=await tap.fetch(new Request("https://ruffthe.dog/tap",{method:"HEAD"}),h.env);expect(head.status).toBe(302);
    expect(await (await tap.fetch(new Request("https://ruffthe.dog/tap/status"),h.env)).text()).toBe("Ruff Beacon is online");
    expect(h.obj.operate("counters").result.counters.all_scan_total).toBe(42);
  });
  it("archives reset sessions exactly once, including legacy unmapped counts",async()=>{
    const h=harness();await h.ready;const now=Date.now();const token=h.obj.operate("reset_prompt",{},now).result.token;
    expect(h.obj.operate("reset_confirm",{token},now+1).result.ok).toBe(true);
    h.obj.operate("scan",{},now+2);
    expect(h.obj.operate("reset_confirm",{token},now+3).result.ok).toBe(false);
    const history=h.obj.operate("history",{},now+4).result;
    expect(history.sessions[0]).toMatchObject({id:1,startedAt:null,counts:{session_scan_total:5,session_scan_city_retired:2}});
    expect(history.current.counts.session_scan_total).toBe(1);
    expect(h.obj.operate("counters").result.counters.all_scan_total).toBe(43);
    const csv=h.obj.operate("export").result.csv;expect(csv).toContain('"closed_session","1"');expect(csv).toContain('"session_scan_city_retired","2"');expect(csv).toContain('"all_scan_total","43"');
  });
  it("rejects expired and superseded reset confirmations",async()=>{
    const h=harness();await h.ready;const now=Date.now();const a=h.obj.operate("reset_prompt",{},now).result.token;const b=h.obj.operate("reset_prompt",{},now+1).result.token;
    expect(h.obj.operate("reset_confirm",{token:a},now+2).result.ok).toBe(false);
    expect(h.obj.operate("reset_confirm",{token:b},now+300002).result.ok).toBe(false);
    expect(h.obj.operate("counters").result.counters.session_scan_total).toBe(5);
  });
  it("applies scheduled redirects atomically at the due time, and supports cancel",async()=>{
    const h=harness();await h.ready;const now=Date.now();
    expect(h.obj.operate("schedule",{at:now+1000,selection:heretic},now).result.ok).toBe(true);
    expect(h.obj.operate("schedule",{at:now+2000,selection:eagle},now).result.ok).toBe(false);
    expect(h.obj.operate("scan",{},now+999).result.currentUrl).toBe(eagle.currentUrl);
    expect(h.obj.operate("scan",{},now+1000).result.currentUrl).toBe(heretic.currentUrl);
    expect(h.obj.operate("status",{},now+1001).result.schedule).toBe(null);
    expect(h.obj.operate("recent",{},now+1001).result[0].eventKey).toBe("puptea");
    h.obj.operate("schedule",{at:now+2000,selection:eagle},now+1001);h.obj.operate("cancel_schedule",{},now+1002);
    expect(h.obj.operate("status",{},now+3000).result.selection.currentUrl).toBe(heretic.currentUrl);
  });
});

describe("v2 Telegram integration with local state engine",()=>{
  it("uses shared counters, schedules, rejects stale reset buttons and uploads CSV only to owner",async()=>{
    const h=harness();await h.ready;const calls=[];
    const mocked=vi.spyOn(globalThis,"fetch").mockImplementation(async(url,init)=>{calls.push({method:String(url).split("/").pop(),body:init.body instanceof FormData?init.body:JSON.parse(init.body)});return Response.json({ok:true});});
    try {
      const run=(text,cb)=>telegram.fetch(tgRequest(text,cb),h.env);
      expect((await run("/count")).status).toBe(200);expect(calls.at(-1).body.text).toContain("All-time: 42");
      expect((await run("/stats")).status).toBe(200);expect(calls.filter(c=>c.body.parse_mode==="HTML")).toHaveLength(1);
      expect((await run("/beacon")).status).toBe(200);
      expect(calls.at(-1).body.reply_markup.inline_keyboard.flat().some(b=>b.callback_data==="sc:start")).toBe(true);
      expect((await run("/schedule")).status).toBe(200);
      expect(calls.at(-1).body.reply_markup.inline_keyboard.flat().some(b=>b.callback_data==="sc:zone:A")).toBe(true);
      expect((await run(null,"sc:start")).status).toBe(200);
      expect(calls.at(-2).body.text).toContain("Schedule redirect");
      expect((await run(null,"event:atlanta:heretic:pupnight")).status).toBe(200);
      expect(h.obj.operate("status").result.selection.currentUrl).toBe(heretic.currentUrl);
      expect((await run(null,"reset_counts_confirm")).status).toBe(200);expect(h.obj.operate("counters").result.counters.session_scan_total).toBe(5);
      expect((await run("/reset")).status).toBe(200);const token=calls.at(-1).body.reply_markup.inline_keyboard[0][0].callback_data;
      expect((await run(null,token)).status).toBe(200);expect(h.obj.operate("counters").result.counters.session_scan_total).toBe(0);
      expect((await run("/history")).status).toBe(200);expect(calls.at(-1).body.text).toContain("#1: 5 scans");
      expect((await run("/export")).status).toBe(200);expect(calls.at(-1).method).toBe("sendDocument");expect(await calls.at(-1).body.get("document").text()).toContain('"closed_session"');
      expect((await run("/schedule 2027-02-30T12:00:00-05:00 atlanta:atleagle:puptea")).status).toBe(200);
      expect(calls.at(-1).body.text).toContain("Invalid date");
      const time=new Date(Date.now()+3600000).toISOString().replace(/\.\d+Z$/,"Z");
      expect((await run(`/schedule ${time} atlanta:atleagle:puptea`)).status).toBe(200);expect(h.ctx.storage.setAlarm).toHaveBeenCalledTimes(1);
      expect((await run("/cancel_schedule")).status).toBe(200);expect(h.obj.operate("status").result.schedule).toBe(null);
      expect(h.kv.put).not.toHaveBeenCalled();
    } finally {mocked.mockRestore();}
  });
});
