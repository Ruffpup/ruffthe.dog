import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
const url="https://ruffthe.dog/places/atlanta/atleagle/puptea/";
function setup(fail=false){const ops=[];let writes=0;const env={RUFF_KV:{get:async()=>url,put:async()=>{writes++}},BEACON_STATE:{idFromName:n=>n,get:()=>({fetch:async(_url,init)=>{const {op}=JSON.parse(init.body);ops.push(op);if(fail)throw Error("unavailable");return Response.json(op==="status"?{selection:{currentUrl:url}}:{currentUrl:url})}})}};return{env,ops,writes:()=>writes};}
test("tap counts through the shared state, not KV",async()=>{const h=setup();const r=await worker.fetch(new Request("https://ruffthe.dog/tap"),h.env);assert.equal(r.status,302);assert.equal(r.headers.get("location"),url);assert.deepEqual(h.ops,["scan"]);assert.equal(h.writes(),0);});
test("HEAD and public health requests do not count",async()=>{const h=setup();await worker.fetch(new Request("https://ruffthe.dog/tap",{method:"HEAD"}),h.env);const r=await worker.fetch(new Request("https://ruffthe.dog/tap/status"),h.env);assert.equal(await r.text(),"Ruff Beacon is online");assert.deepEqual(h.ops,["status"]);});
test("service outage redirects without writing stale counters",async()=>{const h=setup(true);const r=await worker.fetch(new Request("https://ruffthe.dog/tap"),h.env);assert.equal(r.status,302);assert.equal(r.headers.get("location"),url);assert.equal(h.writes(),0);});
