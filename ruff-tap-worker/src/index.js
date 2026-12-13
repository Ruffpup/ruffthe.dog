import { beaconCall } from "./beacon-client.js";
export { BeaconState } from "./beacon-state.js";

const FALLBACK_URL="https://ruffthe.dog/places/tap/";
export default {
  async fetch(request,env) {
    const path=new URL(request.url).pathname;
    if (path==="/tap/status" || path==="/tap-test/status") {
      // Keep the status endpoint available but do not expose live locations or scan times.
      return new Response("Ruff Beacon is online",{headers:{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"}});
    }
    if (!["GET","HEAD"].includes(request.method)) return new Response("Method not allowed",{status:405});
    try {
      const selection=request.method==="HEAD"?(await beaconCall(env,"status")).selection:await beaconCall(env,"scan");
      let location = selection.currentUrl;
      if (request.method === "GET" && Number.isSafeInteger(selection.scanNumber) && selection.scanNumber > 0) {
        const destination = new URL(location);
        destination.searchParams.set("beacon_scan", selection.scanNumber);
        location = destination.href;
      }
      return new Response(null,{status:302,headers:{location,"cache-control":"no-store"}});
    } catch {
      console.error("Beacon scan service unavailable; redirecting without counting");
      // No legacy counter writes after cutover. Preserve an available NFC redirect.
      let target=FALLBACK_URL;
      try {const old=await env.RUFF_KV.get("current_url");if(old?.startsWith("https://ruffthe.dog/places/")) target=old;} catch {}
      return new Response(null,{status:302,headers:{location:target,"cache-control":"no-store"}});
    }
  }
};
