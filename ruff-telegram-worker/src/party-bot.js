import { authorizeRequest, partyCredentials, PARTY_WEBHOOK_PREFIX } from "./auth.js"
import { createTelegram } from "./telegram.js"
import { eventCall, handleEventCommand, handleEventCallback } from "./event-welcome.js"

async function connectGroup(env,telegram,owner,chatId) {
  const s=await eventCall(env,"owner"),removeKeyboard={remove_keyboard:true}
  if(s.groupChat){await telegram.sendMessage(owner,"An event group is already connected. Archive this event before connecting another group.",removeKeyboard);return}
  try {
    const invite=await telegram.createGroupInvite(chatId)
    const result=await eventCall(env,"group_configure",{chatId,invite:invite.result?.invite_link})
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
    if (update.chat_join_request && !message && !callback) {
      const join=update.chat_join_request
      if (!["group","supergroup"].includes(join.chat?.type) || join.from?.is_bot || !Number.isSafeInteger(join.from?.id)) return new Response("ok")
      const result=await eventCall(env,"group_request",{chatId:join.chat.id,invite:join.invite_link?.invite_link,userId:join.from.id,username:join.from.username})
      if (result.decline) await telegram.decideGroupRequest(join.chat.id,join.from.id,false)
      else if (result.token) await sendMessage(credentials.TELEGRAM_ALLOWED_CHAT_ID,`👥 Telegram group join request\n\nGuest #${result.number}: ${result.name} (${result.telegram}) has requested to join the event group chat.\n\nApprove only if you recognize this RSVP.`,{inline_keyboard:[[{text:"✅ Add to group",callback_data:`ew:join:approve:${result.token}`},{text:"❌ Deny",callback_data:`ew:join:deny:${result.token}`}],[{text:"👥 Group requests",callback_data:"ew:group"}]]})
      return new Response("ok")
    }
    if (message && /^[\/]event_connect(?:@\w+)?\s*$/i.test(message.text||"") && ["group","supergroup"].includes(message.chat?.type) && message.from?.id === credentials.TELEGRAM_ALLOWED_CHAT_ID) {
      await connectGroup(env,telegram,credentials.TELEGRAM_ALLOWED_CHAT_ID,message.chat.id)
      return new Response("ok")
    }
    if (message && !auth.isOwner(message.chat,message.from)) return new Response("Forbidden",{status:403})
    if(message?.chat_shared){
      const claim=await eventCall(env,"group_picker_claim",{requestId:message.chat_shared.request_id,chatId:message.chat_shared.chat_id})
      if(claim.error)await sendMessage(credentials.TELEGRAM_ALLOWED_CHAT_ID,claim.error,{remove_keyboard:true})
      else await connectGroup(env,telegram,credentials.TELEGRAM_ALLOWED_CHAT_ID,claim.chatId)
      return new Response("ok")
    }
    if (callback) {
      if (!auth.isOwner(callback.message?.chat,callback.from) ||
          !Number.isSafeInteger(callback.message?.message_id) || callback.message.message_id <= 0 ||
          typeof callback.id !== "string" || !callback.id ||
          typeof callback.data !== "string" || !callback.data) return new Response("Forbidden",{status:403})
      if (!await handleEventCallback(callback.data,env,sendMessage,answerCallback,callback.message.chat.id,callback.id)) {
        await answerCallback(callback.id,"Use /event for Ruff Party controls.")
      }
    } else if (message && typeof message.text === "string" && message.text.trim()) {
      const value = message.text.trim().replace(/^(\/\w+)@\w+(?=\s|$)/,"$1")
      const command = /^\/(start|help)(?:\s|$)/.test(value) ? "/event" : value
      if (!await handleEventCommand(command,env,sendMessage,message.chat.id)) {
        await sendMessage(message.chat.id,"Use /event to open Ruff Party controls.")
      }
    }
    return new Response("ok")
  } catch (error) {
    console.error("Party bot request failed",{name:error?.name || "Error"})
    return new Response("Internal error",{status:500})
  }
}
