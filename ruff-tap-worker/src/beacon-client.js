export async function beaconCall(env, op, payload = {}) {
  const stub = env.BEACON_STATE.get(env.BEACON_STATE.idFromName("ruff-beacon-v2"));
  const response = await stub.fetch("https://beacon.internal/operation", {method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({op,payload})});
  if (!response.ok) throw new Error("Beacon state unavailable");
  return response.json();
}
