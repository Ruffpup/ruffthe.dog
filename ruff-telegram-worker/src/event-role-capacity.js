/** Per-event role allocation. Flexible attendees consume exactly one slot. */
export function roleBucket(roles = []) {
  const top=roles.includes("Top"),bottom=roles.includes("Bottom")
  return roles.includes("Vers")||(top&&bottom)?"flexible":top?"top":"bottom"
}
export function parseRoleCapacity(raw) {
  const value=String(raw??"").trim()
  if(value==="-")return {value:null}
  const match=/^(\d{1,3})%?\s*(?:[,/| ]\s*)(\d{1,3})%?$/.exec(value)
  if(!match)return {error:"Enter Top and Bottom percentages, such as 60 40, or - to turn off limits."}
  const top=Number(match[1]),bottom=Number(match[2])
  if(top>100||bottom>100||top+bottom>100||top+bottom===0)return {error:"Use whole percentages from 0 to 100, adding up to 1–100."}
  return {value:{top,bottom}}
}
export function roleLimits(capacity, percentages) {
  const exactTop=capacity*percentages.top/100,exactBottom=capacity*percentages.bottom/100
  let top=Math.floor(exactTop),bottom=Math.floor(exactBottom)
  // Round the combined allocation to a whole person, then give remainder seats
  // to the largest fractional share (Top wins an exact tie).
  let remaining=Math.round(exactTop+exactBottom)-top-bottom
  if(remaining>0){if(exactTop-top>=exactBottom-bottom)top++;else bottom++;remaining--}
  if(remaining>0){if(top===Math.floor(exactTop))top++;else bottom++}
  return {top,bottom}
}
export const topOnlyMode = percentages => percentages?.top===100 && percentages?.bottom===0
export function roleAllocation(capacity, percentages, roles, hostRoles = []) {
  if(!Number.isInteger(capacity)||capacity<1||!percentages)return null
  const exclusive=topOnlyMode(percentages)
  const limits=roleLimits(exclusive?capacity-1:capacity,percentages)
  const counts={top:0,bottom:0,flexible:0}
  for(const selected of exclusive?roles:[hostRoles,...roles])counts[roleBucket(selected)]++
  return {limits,counts,exclusive}
}
function overflow({limits,counts}) {
  return Math.max(0,counts.top-limits.top)+Math.max(0,counts.bottom-limits.bottom)+
    Math.max(0,counts.flexible-Math.max(0,limits.top-counts.top)-Math.max(0,limits.bottom-counts.bottom))
}
export function roleFits(allocation, roles) {
  if(!allocation)return true
  const bucket=roleBucket(roles)
  if(allocation.exclusive&&bucket==="bottom")return false
  const counts={...allocation.counts,[bucket]:allocation.counts[bucket]+1}
  // Existing confirmed guests are grandfathered; only prevent new overage.
  return overflow({...allocation,counts})<=overflow(allocation)
}
export function roleCapacityText(allocation, percentages) {
  if(!percentages)return "Role capacity limits: Off"
  if(!allocation)return `Role capacity limits: ${percentages.top}% Top / ${percentages.bottom}% Bottom (paused; set an event capacity and enable preferences)`
  const {limits,counts,exclusive}=allocation
  if(exclusive){
    const remaining=Math.max(0,limits.top-counts.top-counts.flexible-counts.bottom)
    return [
      `Role capacity: 100% Top guests (${limits.top} guest slots); 1 separate host spot for Ruff`,
      `Confirmed guests: ${counts.top} Top, ${counts.flexible} flexible, ${counts.bottom} grandfathered Bottom/Side/unspecified`,
      `Top-capable guest slots remaining: ${remaining}`,
      ...(overflow(allocation)?["Existing confirmed guests outside the allocation retain their spots."]:[])
    ].join("\n")
  }
  const freeTop=Math.max(0,limits.top-counts.top),freeBottom=Math.max(0,limits.bottom-counts.bottom)
  return [
    `Role capacity: Top ${percentages.top}% (${limits.top} slots) / Bottom ${percentages.bottom}% (${limits.bottom} slots)`,
    `Confirmed: ${counts.top} Top-only, ${counts.bottom} Bottom allocation (Bottom/Side/unspecified), ${counts.flexible} flexible (including Ruff)`,
    `Role slots still available (before overall capacity): Top ${Math.max(0,freeTop-Math.max(0,counts.flexible-freeBottom))}, Bottom ${Math.max(0,freeBottom-Math.max(0,counts.flexible-freeTop))}, either ${Math.max(0,freeTop+freeBottom-counts.flexible)}`,
    ...(overflow(allocation)?["Existing confirmed guests exceed the allocation; no one has been removed."]:[])
  ].join("\n")
}


// Show the actual mix, independently of the configured capacity target.
// Keep flexible selections separate and apportion rounded tenths to total 100%.
export function roleMixText(roles, label="Current confirmed mix (including Ruff)") {
  const counts={top:0,bottom:0,flexible:0}
  for(const selected of roles)counts[roleBucket(selected)]++
  if(!roles.length)return label+": No confirmed guests yet."
  const rows=Object.entries(counts).map(([bucket,count],i)=>{
    const exact=count*1000/roles.length
    return {bucket,count,i,tenths:Math.floor(exact),remainder:exact-Math.floor(exact)}
  })
  let spare=1000-rows.reduce((total,row)=>total+row.tenths,0)
  for(const row of [...rows].sort((a,b)=>b.remainder-a.remainder||a.i-b.i)){
    if(spare<=0)break
    row.tenths++;spare--
  }
  const names={top:"Top",bottom:"Bottom/Side/unspecified",flexible:"Flexible"}
  return `${label} (${roles.length}): ${rows.map(r=>`${names[r.bucket]} ${r.tenths/10}% (${r.count})`).join(" | ")}`
}
