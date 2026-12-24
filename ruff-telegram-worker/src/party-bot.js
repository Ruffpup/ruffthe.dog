import { authorizeRequest, partyCredentials, PARTY_WEBHOOK_PREFIX } from "./auth.js"
import { createTelegram } from "./telegram.js"
import { handleEventCommand, handleEventCallback } from "./event-welcome.js"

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
  const { sendMessage, answerCallback } = createTelegram(credentials)
  try {
    const message = update.message, callback = update.callback_query
    if (message && !auth.isOwner(message.chat,message.from)) return new Response("Forbidden",{status:403})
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
