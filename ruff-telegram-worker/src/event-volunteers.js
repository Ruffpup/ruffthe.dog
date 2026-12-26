export const volunteerIds = guest => guest?.volunteerPositions || []
const key = name => name.normalize("NFKC").toLowerCase().replace(/\s+/g," ")
const active = s => s.guests.filter(g => !g.waiting && volunteerIds(g).length)
export function parsePositions(raw) {
  if (typeof raw !== "string") return {error:"Enter one position | slots per line."}
  if (raw.trim() === "-") return {positions:[]}
  const lines = raw.trim().split(/\r\n?|\n/).filter(l=>l.trim())
  const positions = []
  if (!lines.length || lines.length > 12) return {error:"Enter 1–12 positions."}
  for (const line of lines) {
    const parts=line.split("|").map(p=>p.trim()),[name,slots]=parts
    if(parts.length!==2 || !name || name.length>60 || /[\x00-\x1f\x7f]/.test(name) || !/^\d+$/.test(slots) || Number(slots)<1 || Number(slots)>500) return {error:"Use Position | slots (1–500), one per line; names up to 60 characters."}
    const id=key(name)
    if(positions.some(p=>p.id===id))return {error:"Position names must be unique."}
    positions.push({id,name,limit:Number(slots)})
  }
  return {positions}
}
export function volunteerOptions(s, excludeId) {
  const positions=s.volunteerPositions||[], guests=active(s).filter(g=>g.id!==excludeId)
  const limit=s.volunteerLimit??positions.reduce((n,p)=>n+p.limit,0)
  return {enabled:Boolean(s.volunteerEnabled && positions.length && s.partyStatus!=="ended"),limit,filled:guests.length,remaining:Math.max(0,limit-guests.length),positions:positions.map(p=>{
    const filled=guests.filter(g=>volunteerIds(g).includes(p.id)).length
    return {...p,filled,remaining:Math.max(0,p.limit-filled)}
  })}
}
export function volunteerNames(s,g) {
  return (s.volunteerPositions||[]).filter(p=>volunteerIds(g).includes(p.id)).map(p=>p.name)
}
export function volunteerSelection(s,raw,g,waiting) {
  if(raw===undefined)return {ids:volunteerIds(g)}
  if(!Array.isArray(raw)||raw.length>12||new Set(raw).size!==raw.length||!raw.every(id=>typeof id==="string"))return {error:"Invalid volunteer selection."}
  if(!s.volunteerEnabled)return g?{ids:volunteerIds(g)}:raw.length?{error:"Volunteer signup is closed. You can still RSVP without volunteering."}:{ids:[]}
  if(!raw.length)return {ids:[]}
  if(waiting)return {error:"Volunteer signup is available to confirmed guests only. You can still join the waitlist."}
  const options=volunteerOptions(s,g?.id)
  if(raw.some(id=>!options.positions.some(p=>p.id===id)))return {error:"A volunteer position has changed. Please review the current options."}
  if(!options.remaining||raw.some(id=>!options.positions.find(p=>p.id===id).remaining))return {error:"A volunteer slot is full. Please choose an available position or RSVP without volunteering."}
  return {ids:options.positions.filter(p=>raw.includes(p.id)).map(p=>p.id)}
}
export function validateVolunteerConfig(s,positions,limit) {
  const guests=active(s)
  if((limit??positions.reduce((n,p)=>n+p.limit,0))<guests.length)return "The total must accommodate existing volunteers."
  for (const old of s.volunteerPositions||[]) {
    const filled=guests.filter(g=>volunteerIds(g).includes(old.id)).length
    if(filled>(positions.find(p=>p.id===old.id)?.limit??0))return "A position cannot be removed or reduced below its current volunteer count. Ask those volunteers to update their RSVP first."
  }
  return null
}
export const volunteerSummary = v => [`Volunteers: ${v.filled} / ${v.limit}`,...v.positions.map(p=>`${p.name}: ${p.filled} / ${p.limit}`)].join("\n")
