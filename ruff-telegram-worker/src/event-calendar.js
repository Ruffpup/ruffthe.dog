export const DEFAULT_EVENT_TIMEZONE = "America/New_York"
export function validTimeZone(value) {
  if (typeof value !== "string" || !/^[A-Za-z_+-]+(?:\/[A-Za-z0-9_+-]+)*$/.test(value) || value.length>100) return false
  try { new Intl.DateTimeFormat("en-US",{timeZone:value}); return true } catch { return false }
}
const utcStamp = date => date.toISOString().replace(/[-:]/g,"").replace(/\.\d{3}Z$/,"Z")
const escapeText = value => String(value??"").replace(/\\/g,"\\\\").replace(/\r\n|\r|\n/g,"\\n").replace(/[,;]/g,c=>`\\${c}`)

// Convert venue-local dates and times to UTC, checking round trips around DST.
function localInstant(date,minutes,zone) {
  const base=new Date(`${date}T00:00:00Z`).getTime()+minutes*60000
  const formatter=new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"})
  const asLocal=instant=>{
    const p=Object.fromEntries(formatter.formatToParts(new Date(instant)).filter(part=>part.type!=="literal").map(part=>[part.type,Number(part.value)]))
    return Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second)
  }
  const candidates=[-86400000,0,86400000].map(delta=>{const probe=base+delta;return base-(asLocal(probe)-probe)}).filter(candidate=>asLocal(candidate)===base).sort((a,b)=>a-b)
  if(!candidates.length)throw new Error("The configured event time does not exist in the venue time zone. Ask the host to check it.")
  return new Date(candidates[0])
}
function fold(line) {
  const encoder=new TextEncoder();let result="",bytes=0
  for(const c of line){const n=encoder.encode(c).length;if(bytes+n>75){result+="\r\n ";bytes=1}result+=c;bytes+=n}
  return result
}
export function eventCalendar(s,eventUrl,defaultUid,now=new Date()) {
  const date=s.eventDate,parsed=new Date(`${date}T00:00:00Z`)
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date||"") || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10)!==date)throw new Error("The event date has not been set yet.")
  const zone=validTimeZone(s.timezone)?s.timezone:DEFAULT_EVENT_TIMEZONE
  const schedule=s.schedule
  const start=Number.isInteger(schedule?.start)&&schedule.start>=0&&schedule.start<1440
  const end=Number.isInteger(schedule?.end)&&schedule.end>=0&&schedule.end<1440
  const lines=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//ruffthe.dog//Ruff Events//EN","CALSCALE:GREGORIAN","BEGIN:VEVENT",`UID:${s.calendarUid||defaultUid}@ruffthe.dog`,`DTSTAMP:${utcStamp(now)}`,`SUMMARY:${escapeText(s.title||"Welcome")}`]
  if(start){
    const startInstant=localInstant(date,schedule.start,zone)
    lines.push(`DTSTART:${utcStamp(startInstant)}`)
    if(end){const endInstant=localInstant(date,schedule.end+(schedule.end<=schedule.start?1440:0),zone);lines.push(`DTEND:${utcStamp(endInstant)}`)}
  }else lines.push(`DTSTART;VALUE=DATE:${date.replace(/-/g,"")}`)
  const description=["Check the event page for the latest details and any private room number." ,...(!start?["Start and end times: TBD."]:!end?[schedule.endTbd?"End time: TBD.":"End time: until we finish."]:[]),eventUrl].join("\n")
  lines.push(`LOCATION:${escapeText([s.location,s.address].filter(Boolean).join(", "))}`,`DESCRIPTION:${escapeText(description)}`,`URL:${eventUrl}`,"CLASS:PRIVATE","END:VEVENT","END:VCALENDAR")
  return lines.map(fold).join("\r\n")+"\r\n"
}
