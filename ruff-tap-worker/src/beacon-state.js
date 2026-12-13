const PREFIXES = ["all_scan_", "session_scan_"];
const META = ["current_selection", "current_city", "current_venue", "current_event", "current_url", "current_label", "last_scan_at", "last_scan_url", "last_scan_label", "beacon_v2_favorites", "beacon_v2_recent"];
const FALLBACK = {cityKey:"tapfallback", venueKey:"tap", eventKey:"fallback", currentUrl:"https://ruffthe.dog/places/tap/", currentLabel:"Tap Fallback"};
const keyOf = x => [x.cityKey,x.venueKey,x.eventKey].join(":");
const parse = (value, fallback) => {try {return JSON.parse(value) ?? fallback;} catch {return fallback;}};
const count = value => { const n = Number(value ?? 0); if (!Number.isSafeInteger(n) || n < 0) throw new Error("Invalid legacy counter"); return n; };
const validSelection = s => s && [s.cityKey,s.venueKey,s.eventKey].every(k => typeof k === "string" && /^[a-z0-9_]+$/.test(k)) && typeof s.currentLabel === "string" && s.currentLabel.length <= 500 && typeof s.currentUrl === "string" && s.currentUrl.startsWith("https://ruffthe.dog/places/");
const slim = ({cityKey,venueKey,eventKey}) => ({cityKey,venueKey,eventKey});
const list = value => Array.isArray(value) ? value.filter(x => x && [x.cityKey,x.venueKey,x.eventKey].every(k => typeof k === "string" && /^[a-z0-9_]+$/.test(k))).map(slim) : [];

// Read the entire legacy counter namespace, including retired/unmapped keys.
// No writes/deletes to KV are made by the new engine.
export async function importLegacy(kv, now = Date.now()) {
  const keys = new Set(META);
  for (const prefix of PREFIXES) {
    let cursor;
    do {
      const page = await kv.list({prefix, ...(cursor ? {cursor} : {})});
      for (const item of page.keys) keys.add(item.name);
      if (page.list_complete) break;
      if (!page.cursor || page.cursor === cursor) throw new Error("Invalid KV pagination");
      cursor = page.cursor;
    } while (true);
  }
  const values = Object.create(null), allKeys = [...keys];
  for (let i=0;i<allKeys.length;i+=100) {
    const batch = allKeys.slice(i,i+100), result = await kv.get(batch);
    for (const k of batch) values[k] = result.get(k);
  }
  const counters = Object.create(null);
  for (const k of allKeys) if (PREFIXES.some(p => k.startsWith(p))) counters[k] = count(values[k]);
  for (const k of ["all_scan_total","session_scan_total"]) counters[k] ??= 0;
  const legacy = {cityKey:values.current_city,venueKey:values.current_venue,eventKey:values.current_event,currentUrl:values.current_url,currentLabel:values.current_label};
  const candidate = parse(values.current_selection, legacy);
  // Preserve a safe legacy URL even if its destination keys are no longer known.
  const selection = validSelection(candidate) ? candidate : validSelection(legacy) ? legacy : {
    ...FALLBACK,
    ...(typeof legacy.currentUrl === "string" && legacy.currentUrl.startsWith("https://ruffthe.dog/places/") ? {currentUrl:legacy.currentUrl,currentLabel:legacy.currentLabel || FALLBACK.currentLabel} : {})
  };
  return {selection, counters, last:{at:values.last_scan_at,label:values.last_scan_label,url:values.last_scan_url},
    favorites:list(parse(values.beacon_v2_favorites,[])).slice(0,12),recent:list(parse(values.beacon_v2_recent,[])).slice(0,8),
    importedAt:new Date(now).toISOString(), sessionId:1, sessionStartedAt:null, schedule:null, confirmation:null};
}

function changeSelection(state, selection) {
  if (!validSelection(selection)) throw new Error("Invalid destination");
  if (keyOf(state.selection) !== keyOf(selection)) {
    const next = [slim(state.selection), ...state.recent].filter(x=>keyOf(x)!==keyOf(selection));
    state.recent = [...new Map(next.map(x=>[keyOf(x),x])).values()].slice(0,8);
  }
  state.selection = selection;
}
function applyDue(state, now) {
  if (state.schedule && state.schedule.at <= now) {
    changeSelection(state,state.schedule.selection);
    state.schedule = null;
  }
}
const sessionCounts = state => Object.fromEntries(Object.entries(state.counters).filter(([k])=>k.startsWith("session_scan_")));
const session = (state, endedAt = null) => ({id:state.sessionId,startedAt:state.sessionStartedAt,endedAt,counts:sessionCounts(state)});
const csvCell = value => { let s=String(value ?? ""); if (/^[\s]*[=+@\-]/.test(s)) s="'"+s; return '"'+s.replaceAll('"','""')+'"'; };
export function exportCsv(state, sessions) {
  const rows = [["scope","session_id","started_utc","ended_utc","counter","count"]];
  for (const [k,v] of Object.entries(state.counters).filter(([k])=>k.startsWith("all_scan_")).sort()) rows.push(["all_time","","","",k,v]);
  for (const item of [...sessions,session(state)]) for (const [k,v] of Object.entries(item.counts).sort()) rows.push([item.endedAt?"closed_session":"current_session",item.id,item.startedAt,item.endedAt,k,v]);
  return rows.map(row=>row.map(csvCell).join(",")).join("\r\n")+"\r\n";
}

// One SQLite-backed Durable Object owns every selection and scan counter. All
// mutations, including closing a session and incrementing a scan, are synchronous
// storage transactions. No in-memory counters are authoritative.
export class BeaconState {
  constructor(ctx, env) {
    this.ctx=ctx; this.env=env;
    ctx.blockConcurrencyWhile(async()=>{
      if (!ctx.storage.kv.get("state")) {
        const initial=await importLegacy(env.RUFF_KV);
        ctx.storage.transactionSync(()=>{if (!ctx.storage.kv.get("state")) ctx.storage.kv.put("state",initial);});
      }
    });
  }
  operate(op, payload={}, now=Date.now()) {
    const storage=this.ctx.storage;
    return storage.transactionSync(()=>{
      const state=storage.kv.get("state");
      if (!state) throw new Error("Beacon not initialized");
      const year = new Date(now).getUTCFullYear();
      if (op === "map_counts") {
        const all = {};
        const annual = {};
        const annualPrefix = `year_${year}_scan_`;
        for (const [key, value] of Object.entries(state.counters)) {
          if (key.startsWith("all_scan_")) all[key.slice("all_scan_".length)] = value;
          if (key.startsWith(annualPrefix)) annual[key.slice(annualPrefix.length)] = value;
        }
        return {result: {year, all, annual: year === 2026 ? all : annual}, alarm: null};
      }
      const wasScheduled=state.schedule;
      applyDue(state,now);
      let dirty=wasScheduled!==state.schedule, result;
      const stamp=new Date(now).toISOString();
      switch(op) {
        case "status": result={selection:state.selection,last:state.last,schedule:state.schedule,session:session(state),importedAt:state.importedAt}; break;
        case "scan": {
          const s=state.selection;
          const levels=["total",`city_${s.cityKey}`,`venue_${s.cityKey}_${s.venueKey}`,`event_${s.cityKey}_${s.venueKey}_${s.eventKey}`];
          for (const prefix of [...PREFIXES, `year_${year}_scan_`]) for (const level of levels) {const k=prefix+level; state.counters[k]=count((state.counters[k]??0)+1);}
          const scanNumber = state.counters[`all_scan_event_${s.cityKey}_${s.venueKey}_${s.eventKey}`];
          state.last={at:stamp,url:s.currentUrl,label:s.currentLabel}; dirty=true; result={...s, scanNumber}; break;
        }
        case "select": changeSelection(state,payload.selection); dirty=true; result=state.selection; break;
        case "counters": result={counters:state.counters,last:state.last}; break;
        case "favorites": case "recent": result=state[op]; break;
        case "favorite": {
          const current=slim(state.selection), exists=state.favorites.some(x=>keyOf(x)===keyOf(current));
          if (payload.remove) { if (!exists) result="This destination is not a favorite."; else {state.favorites=state.favorites.filter(x=>keyOf(x)!==keyOf(current));dirty=true;result="Favorite removed.";} }
          else if(exists) result="This destination is already a favorite.";
          else if(state.favorites.length>=12) result="Favorites are full (12). Remove one first with /unfavorite.";
          else {state.favorites=[current,...state.favorites];dirty=true;result="Current destination added to favorites.";}
          break;
        }
        case "schedule": {
          if (!validSelection(payload.selection) || !Number.isSafeInteger(payload.at) || payload.at<=now) throw new Error("Invalid schedule");
          if (state.schedule) {result={ok:false,message:"A redirect is already scheduled. Use /cancel_schedule first."};break;}
          state.schedule={at:payload.at,selection:payload.selection}; dirty=true; result={ok:true,schedule:state.schedule};break;
        }
        case "cancel_schedule": result=!!state.schedule; state.schedule=null; dirty=true;break;
        case "reset_prompt": state.confirmation={token:crypto.randomUUID(),expires:now+300000,sessionId:state.sessionId};dirty=true;result=state.confirmation;break;
        case "reset_cancel": case "reset_confirm": {
          const c=state.confirmation;
          if (!c || c.token!==payload.token || c.expires<=now || c.sessionId!==state.sessionId) {result={ok:false};break;}
          state.confirmation=null;dirty=true;
          if(op==="reset_confirm") {
            const closed=session(state,stamp);
            storage.kv.put(`session:${String(closed.id).padStart(12,"0")}`,closed);
            for(const k of Object.keys(state.counters)) if(k.startsWith("session_scan_")) state.counters[k]=0;
            state.sessionId++;state.sessionStartedAt=stamp;
          }
          result={ok:true};break;
        }
        case "history": case "export": {
          const limit=op==="history"?10:100;
          const before=Number.isSafeInteger(payload.before)&&payload.before>0?payload.before:state.sessionId;
          const records=Array.from(storage.kv.list({start:"session:",end:`session:${String(before).padStart(12,"0")}`,reverse:true,limit:limit+1}), ([,value])=>value);
          const page=records.slice(0,limit), next=records.length>limit?page.at(-1).id:null;
          result=op==="history"?{sessions:page,next,current:session(state)}:{csv:exportCsv(state,page),next};break;
        }
        default: throw new Error("Unknown operation");
      }
      if(dirty) storage.kv.put("state",state);
      return {result,alarm:state.schedule?.at??null};
    });
  }
  async fetch(request) {
    if(request.method!=="POST") return new Response("Not found",{status:404});
    const {op,payload}=await request.json();
    const {result,alarm}=this.operate(op,payload);
    // Reconciliation on every operation makes the redirect correct even if an
    // alarm delivery is delayed. Alarm delivery also applies it with no traffic.
    if(op==="schedule" && alarm!==null) {
      try {await this.ctx.storage.setAlarm(alarm);} catch {console.error("Beacon alarm registration failed; schedule will apply on next request");}
    }
    return Response.json(result);
  }
  async alarm() {
    const {alarm}=this.operate("status");
    if(alarm!==null) await this.ctx.storage.setAlarm(alarm);
  }
}
