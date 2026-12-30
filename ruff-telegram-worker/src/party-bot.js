import { authorizeRequest, partyCredentials, PARTY_WEBHOOK_PREFIX } from "./auth.js"
import { downloadArtwork } from "./event-artwork.js"
import { createTelegram } from "./telegram.js"
import { eventCall, handleEventCommand, handleEventCallback } from "./event-welcome.js"
import { registryCall, eventEnv, eventUrl, scopedSend, scopeKeyboard } from "./event-registry.js"
const button=(text,callback_data)=>({text,callback_data})
const keys=(...rows)=>({inline_keyboard:rows})
const activeEvent=r=>r.events.find(e=>e.id===r.active&&!e.deleting)||r.events.find(e=>!e.deleting)
async function showEvents(env,send,chatId){
  const r=await registryCall(env),rows=[]
  for(const e of r.events){if(e.deleting){rows.push([button(`⚠️ Deletion pending · ${e.slug}`,`ep:delete:${e.id}`)]);continue}const s=await eventCall(eventEnv(env,e),"status");rows.push([button(`${e.id===r.active?"✓ ":""}${e.published?(s.partyStatus==="ended"?"🏁":s.listed?"🟢":"🔒"):"📝"} ${s.title==="Welcome"?e.title:s.title} · ${e.slug}`,`ep:select:${e.id}`)])}
  await send(chatId,"🐾 Ruff Events — Your private events\nChoose an event to manage. 🟢 Listed · 🔒 Unlisted · 📝 Draft · 🏁 Ended",keys(...rows,[button("➕ Create event","ep:create"),button("📊 All event statistics","ep:summary")]))
}
async function showSelected(env,event,send,chatId){
  const scoped=eventEnv(env,event),s=await eventCall(scoped,"status")
  await scopedSend(scoped,send)(chatId,`🐾 ${s.title==="Welcome"?event.title:s.title}
${event.published?"Published":"Draft — private to host"}
${eventUrl(scoped)}\nDirectory: ${!event.published?"Not published":s.partyStatus==="ended"?"Hidden (event ended)":s.listed?"Listed":"Unlisted"}`,keys([button("⚙️ Manage event","ew:menu")],[button("🔗 Change link",`ep:slug:${event.id}`),...(!event.published?[button("🚀 Publish event",`ep:publish:${event.id}`)]:[])],...(event.published&&s.partyStatus!=="ended"?[[button(s.listed?"🙈 Hide from directory":"📋 List on directory",`ep:listing_${s.listed?"off":"on"}:${event.id}`)]]:[]),...(event.published&&event.id!=="1"?[[button("🙈 Unpublish event",`ep:unpublish:${event.id}`)]]:[]),[button("🗑️ Delete event",`ep:delete:${event.id}`)],[button("🗂 All events","ep:list")]))
}
async function createEvent(env,send,chatId,raw){
  const [slug,...parts]=raw.split("|");const result=await registryCall(env,"registry_create",{slug,title:parts.join("|").trim()})
  if(result.error){await send(chatId,result.error+"\nUse: slug | Event title");return}
  await showSelected(env,result,send,chatId)
}
async function handleRegistryCallback(data,env,telegram,send,answer,chatId,callbackId){
  if(!data.startsWith("ep:"))return false
  await answer(callbackId,"Ruff Events")
  if(data==="ep:list"){await registryCall(env,"registry_create_prompt",{value:false});await showEvents(env,send,chatId);return true}
  if(data==="ep:summary"){
    const r=await registryCall(env),lines=["Ruff Events — Private event statistics"]
    for(const e of r.events){if(e.deleting){lines.push(`${e.slug} - Deletion pending`);continue}const s=await eventCall(eventEnv(env,e),"summary");lines.push(`${e.slug} (${e.published?"Published":"Draft / unpublished"}) — ${s.confirmed} confirmed incl. Ruff, ${s.waitlisted} waiting, ${s.visits} visits`)}
    for(let i=0;i<lines.length;i+=20)await send(chatId,lines.slice(i,i+20).join("\n"),keys([button("🗂 All events","ep:list")]))
    return true
  }
  if(data==="ep:create"){await registryCall(env,"registry_create_prompt",{value:true});await send(chatId,"Create a private draft. Send the short slug and title separated by |, for example: summer | Summer Party\nUse /events to cancel.");return true}
  const confirmation=/^ep:delete_(yes|no):([1-9][0-9]{0,8}):([a-f0-9-]{36})$/.exec(data)
  if(confirmation){
    const [,choice,id,token]=confirmation
    const result=await registryCall(env,choice==="yes"?"registry_delete_begin":"registry_delete_cancel",{id,token})
    if(result.error){await send(chatId,result.error);return true}
    if(choice==="no"){await send(chatId,"Deletion canceled. No further changes made.");await showEvents(env,send,chatId);return true}
    const scoped=eventEnv(env,result)
    try{
      const prepared=await eventCall(scoped,"delete_prepare")
      if(prepared.error)throw Error("Deletion preparation failed")
      if(prepared.groupChat)await telegram.revokeGroupInvite(prepared.groupChat.chatId,prepared.groupChat.invite)
      const wiped=await eventCall(scoped,"delete_finish")
      if(!wiped.deleted)throw Error("Event cleanup failed")
      const removed=await registryCall(env,"registry_delete_finish",{id})
      if(!removed.deleted)throw Error("Registry cleanup failed")
    }catch{
      await send(chatId,`Deletion pending for ${result.slug}. The public page is hidden, but cleanup is not complete. If a Telegram group is connected, check that the bot can manage invite links, then retry.`,keys([button("Retry deletion",`ep:delete:${id}`)],[button("All events","ep:list")]))
      return true
    }
    await send(chatId,`🗑️ ${result.slug} permanently deleted. No archive was created. Its slug and previous aliases are available for reuse. Other events and Ruff Beacon were not changed.`)
    await showEvents(env,send,chatId);return true
  }
  const match=/^ep:(select|slug|publish|publish_yes|unpublish|unpublish_yes|listing_on|listing_off|delete):([1-9][0-9]{0,8})$/.exec(data)
  if(!match)return true
  const r=await registryCall(env),event=r.events.find(e=>e.id===match[2]);if(!event){await send(chatId,"Event not found.");return true}
  const action=match[1],scoped=eventEnv(env,event)
  if(action==="delete"){
    const prompt=await registryCall(env,"registry_delete_prompt",{id:event.id})
    if(prompt.error){await send(chatId,prompt.error);return true}
    await send(chatId,`Permanently delete ${event.slug}?\n\nThis removes all event settings, RSVPs, waitlists, volunteers, visit counts and any existing archive records for this event. The bot-generated Telegram invite will be revoked. The Telegram group and its members remain untouched. No archive will be created. The slug and its aliases will become available for a new event.\n\nThis cannot be undone.`,keys([button("Yes, permanently delete",`ep:delete_yes:${event.id}:${prompt.token}`)],[button("Cancel",`ep:delete_no:${event.id}:${prompt.token}`)]))
    return true
  }
  if(event.deleting){await send(chatId,"Event deletion is pending.",keys([button("Retry deletion",`ep:delete:${event.id}`)]));return true}
  if(action==="select"){await registryCall(env,"registry_select",{id:event.id});await showSelected(env,event,send,chatId)}
  else if(action==="listing_on"||action==="listing_off"){
    const state=await eventCall(scoped,"status");if(action==="listing_on"&&(!event.published||state.partyStatus==="ended")){await send(chatId,"Publish an active event before listing it.");return true}
    await eventCall(scoped,"directory_listing",{value:action==="listing_on"});await showSelected(env,event,send,chatId)
  }
  else if(action==="slug"){await registryCall(env,"registry_select",{id:event.id});await send(chatId,`Change the link for ${event.slug} with /event_slug newslug. Old links will still work.`)}
  else if(action==="publish"||action==="unpublish"){await send(chatId,`${action==="publish"?"Publish and open RSVPs for":"Unpublish (retain all guest records for)"} ${event.slug}?`,keys([button("Confirm",`ep:${action}_yes:${event.id}`),button("Cancel",`ep:select:${event.id}`)]))}
  else {const publish=action==="publish_yes";if(!publish&&event.id==="1"){await send(chatId,"The original invitation must remain available.");return true}if(publish&&!event.published)await eventCall(scoped,"rsvp_open",{value:true});const result=await registryCall(env,"registry_publish",{id:event.id,value:publish});if(result.error)await send(chatId,result.error);else await showSelected(env,result,send,chatId)}
  return true
}

async function connectGroup(env,telegram,owner,chatId,baseEnv=env) {
  const r=await registryCall(baseEnv);for(const event of r.events){if(event.id===env.PARTY_EVENT?.id)continue;const other=await eventCall(eventEnv(baseEnv,event),"owner");if(other.groupChat?.chatId===chatId){await telegram.sendMessage(owner,"This Telegram group is already connected to another event.",{remove_keyboard:true});return}}
  const s=await eventCall(env,"owner"),removeKeyboard={remove_keyboard:true}
  if(s.groupChat){await telegram.sendMessage(owner,"An event group is already connected. Archive this event before connecting another group.",removeKeyboard);return}
  try {
    const invite=await telegram.createGroupInvite(chatId)
    const result=await eventCall(env,"group_configure",{chatId,invite:invite.result?.invite_link})
    if(result.error&&invite.result?.invite_link)await telegram.revokeGroupInvite(chatId,invite.result.invite_link)
    await telegram.sendMessage(owner,result.error||"✅ Event group connected. Confirmed guests who opt in can request to join; you approve or deny each request.",removeKeyboard)
  } catch {await telegram.sendMessage(owner,"Couldn't connect the event group. Make sure the bot is an administrator with permission to invite users, then try Connect Telegram group again.",removeKeyboard)}
}

export async function partyWebhook(request, env) {
  const credentials = partyCredentials(env)
  if (!credentials || !env.EVENT_WELCOME) return new Response("Service unavailable", {status:503})
  const auth = authorizeRequest(request, credentials, PARTY_WEBHOOK_PREFIX)
  if (auth instanceof Response) return auth
  let update
  try { update = await request.json() } catch { return new Response("Invalid JSON", {status:400}) }
  if (!update || typeof update !== "object" || Array.isArray(update) || (update.message && update.callback_query)) {
    return new Response("Invalid update", {status:400})
  }
  const telegram = createTelegram(credentials)
  const { sendMessage, answerCallback } = telegram
  try {
    const message = update.message, callback = update.callback_query
    const registry=await registryCall(env),active=activeEvent(registry),selected=active?eventEnv(env,active):null
    if (update.chat_join_request && !message && !callback) {
      const join=update.chat_join_request
      if (!["group","supergroup"].includes(join.chat?.type) || join.from?.is_bot || !Number.isSafeInteger(join.from?.id)) return new Response("ok")
      let result, target
      for(const e of registry.events.filter(e=>!e.deleting)){const scoped=eventEnv(env,e);const candidate=await eventCall(scoped,"group_request",{chatId:join.chat.id,invite:join.invite_link?.invite_link,userId:join.from.id,username:join.from.username});if(!candidate.ignore){result=candidate;target=scoped;break}}
      if(!result)return new Response("ok")
      if (result.decline) await telegram.decideGroupRequest(join.chat.id,join.from.id,false)
      else if (result.token) await scopedSend(target,sendMessage)(credentials.TELEGRAM_ALLOWED_CHAT_ID,`👥 Telegram group join request (${target.PARTY_EVENT.slug})\n\nGuest #${result.number}: ${result.name} (${result.telegram}) has requested to join the event group chat.\n\nApprove only if you recognize this RSVP.`,{inline_keyboard:[[{text:"✅ Add to group",callback_data:`ew:join:approve:${result.token}`},{text:"❌ Deny",callback_data:`ew:join:deny:${result.token}`}],[{text:"👥 Group requests",callback_data:"ew:group"}]]})
      return new Response("ok")
    }
    if (message && /^[\/]event_connect(?:@\w+)?\s*$/i.test(message.text||"") && ["group","supergroup"].includes(message.chat?.type) && message.from?.id === credentials.TELEGRAM_ALLOWED_CHAT_ID) {
      if(selected)await connectGroup(selected,telegram,credentials.TELEGRAM_ALLOWED_CHAT_ID,message.chat.id,env)
      else await sendMessage(credentials.TELEGRAM_ALLOWED_CHAT_ID,"Create an event first using /events.")
      return new Response("ok")
    }
    if (message && !auth.isOwner(message.chat,message.from)) return new Response("Forbidden",{status:403})
    if(message?.chat_shared){
      let claim,target
      for(const event of registry.events.filter(e=>!e.deleting)){const scoped=eventEnv(env,event);const result=await eventCall(scoped,"group_picker_claim",{requestId:message.chat_shared.request_id,chatId:message.chat_shared.chat_id});if(!result.error){claim=result;target=scoped;break}}
      if(!claim)await sendMessage(credentials.TELEGRAM_ALLOWED_CHAT_ID,"Group selection expired or is invalid. Select Connect Telegram group again.",{remove_keyboard:true})
      else await connectGroup(target,telegram,credentials.TELEGRAM_ALLOWED_CHAT_ID,claim.chatId,env)
      return new Response("ok")
    }
    if (callback) {
      if (!auth.isOwner(callback.message?.chat,callback.from) ||
          !Number.isSafeInteger(callback.message?.message_id) || callback.message.message_id <= 0 ||
          typeof callback.id !== "string" || !callback.id ||
          typeof callback.data !== "string" || !callback.data) return new Response("Forbidden",{status:403})
      if(await handleRegistryCallback(callback.data,env,telegram,sendMessage,answerCallback,callback.message.chat.id,callback.id))return new Response("ok")
      // Old unscoped buttons always refer to the original event, never the active selection.
      const match=/^e([2-9]|[1-9][0-9]{1,8}):(ew:.+)$/.exec(callback.data)
      const target=registry.events.find(e=>e.id===(match?match[1]:"1")&&!e.deleting)
      if(!target){await answerCallback(callback.id,"Event not found.");return new Response("ok")}
      const scoped=eventEnv(env,target)
      if(callback.data.startsWith("ew:")||match)await registryCall(env,"registry_select",{id:target.id})
      if((match?match[2]:callback.data)==="ew:artwork:start"){
        for(const e of registry.events.filter(e=>e.id!==target.id&&!e.deleting)){
          const other=eventEnv(env,e),status=await eventCall(other,"artwork_status")
          if(status.pending)await eventCall(other,"artwork_cancel",{token:status.pending})
        }
      }
      if (!await handleEventCallback(match?match[2]:callback.data,scoped,scopedSend(scoped,sendMessage),answerCallback,callback.message.chat.id,callback.id)) {
        await answerCallback(callback.id,"Use /event for Ruff Events controls.")
      }
    } else if(message&&(message.photo||message.document)){
      if(!selected){await showEvents(env,sendMessage,message.chat.id);return new Response("ok")}
      const send=scopedSend(selected,sendMessage),status=await eventCall(selected,"artwork_status")
      if(!status.pending){await send(message.chat.id,"Open Event details → Event artwork → Upload artwork first.",keys([button("🎨 Event artwork","ew:artwork")]));return new Response("ok")}
      try{
        const image=await downloadArtwork(credentials,message)
        const result=await eventCall(selected,"artwork_save",{token:status.pending,image})
        await send(message.chat.id,result.error||`✅ Artwork saved for ${active.slug}.`,keys([button("🎨 Event artwork","ew:artwork"),button("Event menu","ew:menu")]))
      }catch{await send(message.chat.id,"Could not upload artwork. Send JPEG, PNG or WebP under 1 MB; previous artwork is unchanged.",keys([button("🎨 Event artwork","ew:artwork")]))}
    } else if (message && typeof message.text === "string" && message.text.trim()) {
      const value = message.text.trim().replace(/^(\/\w+)@\w+(?=\s|$)/,"$1")
      const command = /^\/(start|help)(?:\s|$)/.test(value) ? "/event" : value
      const chatId=message.chat.id
      if(command==="/events"){await registryCall(env,"registry_create_prompt",{value:false});await showEvents(env,sendMessage,chatId);return new Response("ok")}
      if(command.startsWith("/event_create ")||(registry.creating&&!command.startsWith("/"))){await createEvent(env,sendMessage,chatId,command.startsWith("/event_create ")?command.slice(14):command);return new Response("ok")}
      if(!active){await showEvents(env,sendMessage,chatId);return new Response("ok")}
      if(command==="/event_delete"){await handleRegistryCallback(`ep:delete:${active.id}`,env,telegram,sendMessage,async()=>{},chatId,"");return new Response("ok")}
      if(command.startsWith("/event_slug ")){const result=await registryCall(env,"registry_slug",{id:active.id,slug:command.slice(12)});if(result.error)await sendMessage(chatId,result.error);else await showSelected(env,result,sendMessage,chatId);return new Response("ok")}
      if(command==="/event_publish"||command==="/event_unpublish"){await sendMessage(chatId,`Manage publication for ${active.slug}:`,keys([button(active.published?"Unpublish":"Publish",`ep:${active.published?"unpublish":"publish"}:${active.id}`)]));return new Response("ok")}
      if(command.startsWith("/"))await registryCall(env,"registry_create_prompt",{value:false})
      // Use the trimmed command for routing, but preserve the original reply text, including line breaks.
      const input=command.startsWith("/")?command:message.text
      if (!await handleEventCommand(input,selected,scopedSend(selected,sendMessage),message.chat.id)) {
        await sendMessage(message.chat.id,"Use /event to open Ruff Events controls.")
      }
    }
    return new Response("ok")
  } catch (error) {
    console.error("Party bot request failed",{name:error?.name || "Error"})
    return new Response("Internal error",{status:500})
  }
}
