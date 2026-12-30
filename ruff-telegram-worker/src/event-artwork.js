import { createTelegram } from "./telegram.js"

export const MAX_ARTWORK_BYTES = 1024 * 1024
const TTL = 15 * 60 * 1000

function imageType(bytes) {
  if (bytes.length >= 12 && bytes[0]===137 && bytes[1]===80 && bytes[2]===78 && bytes[3]===71 && bytes[4]===13 && bytes[5]===10 && bytes[6]===26 && bytes[7]===10) return "image/png"
  if (bytes.length >= 4 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255) return "image/jpeg"
  if (bytes.length >= 12 && String.fromCharCode(...bytes.subarray(0,4))==="RIFF" && String.fromCharCode(...bytes.subarray(8,12))==="WEBP") return "image/webp"
  return null
}
function encode(bytes) {
  let binary=""
  for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384))
  return btoa(binary)
}
export function decodeArtwork(data) {
  if(typeof data!=="string"||data.length>Math.ceil(MAX_ARTWORK_BYTES/3)*4)return null
  try {
    const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0))
    return bytes.length<=MAX_ARTWORK_BYTES&&imageType(bytes)?{bytes,type:imageType(bytes)}:null
  } catch {return null}
}
// Only the authenticated owner can request these internal storage operations.
export function artworkOperation(kv,s,op,data) {
  const draft=kv.get("artworkDraft")
  const pending=draft&&draft.expires>Date.now()?draft:null
  if(op==="artwork_status")return {version:s.artworkVersion||null,pending:pending?.token||null}
  if(op==="artwork_start"){
    const token=crypto.randomUUID()
    kv.put("artworkDraft",{token,expires:Date.now()+TTL})
    return {token}
  }
  if(op==="artwork_cancel"){
    if(!pending||pending.token!==data.token)return {error:"That artwork prompt expired."}
    kv.delete("artworkDraft");return {canceled:true}
  }
  if(op==="artwork_save"){
    if(!pending||pending.token!==data.token)return {error:"Artwork upload expired or was canceled. Start again."}
    const image=decodeArtwork(data.image)
    if(!image)return {error:"Unsupported or oversized image. Try JPEG, PNG or WebP under 1 MB."}
    const version=crypto.randomUUID()
    kv.put("artwork",{image:data.image,version})
    s.artworkVersion=version;kv.put("event",s);kv.delete("artworkDraft")
    return {version}
  }
  if(op==="artwork_remove"){
    if(!s.artworkVersion||s.artworkVersion!==data.version)return {error:"Artwork changed. Open the artwork menu again."}
    kv.delete("artwork");kv.delete("artworkDraft");s.artworkVersion=null;kv.put("event",s)
    return {removed:true}
  }
  if(op==="artwork_read"){
    const artwork=kv.get("artwork")
    return artwork?.version===s.artworkVersion?artwork:{error:"Artwork not found."}
  }
  return {error:"Unknown artwork action."}
}
export async function downloadArtwork(credentials,message) {
  const acceptable=f=>typeof f?.file_id==="string"&&(!Number.isFinite(f.file_size)||f.file_size<=MAX_ARTWORK_BYTES)
  const photo=Array.isArray(message.photo)?message.photo.filter(acceptable).sort((a,b)=>(b.width*b.height)-(a.width*a.height))[0]:null
  const doc=message.document
  const file=photo||(acceptable(doc)&&["image/jpeg","image/png","image/webp"].includes(doc.mime_type)?doc:null)
  if(!file)throw Error("Send a JPEG, PNG or WebP image under 1 MB.")
  const result=await createTelegram(credentials).getFile(file.file_id)
  const path=result.result?.file_path
  if(typeof path!=="string"||!/^([A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.[A-Za-z0-9]+$/.test(path)||result.result?.file_size>MAX_ARTWORK_BYTES)throw Error("Artwork is too large or unavailable.")
  const response=await fetch("https://api.telegram.org/file/bot"+credentials.TELEGRAM_BOT_TOKEN+"/"+path,{redirect:"error"})
  if(!response.ok||!response.body||Number(response.headers.get("Content-Length"))>MAX_ARTWORK_BYTES)throw Error("Could not download artwork under 1 MB.")
  const reader=response.body.getReader(),chunks=[]
  let size=0
  while(true){
    const {value,done}=await reader.read()
    if(done)break
    size+=value.byteLength
    if(size>MAX_ARTWORK_BYTES){await reader.cancel();throw Error("Artwork is too large. Use an image under 1 MB.")}
    chunks.push(value)
  }
  const bytes=new Uint8Array(size)
  let offset=0
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
  if(!imageType(bytes))throw Error("Unsupported image format.")
  return encode(bytes)
}
