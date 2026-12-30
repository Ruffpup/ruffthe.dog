export function createTelegram(env) {
  const telegram = async (method, body) => {
    const res = await fetch(
      `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`,
      {
        method: "POST",
        ...(body instanceof FormData ? {body} : {headers:{"content-type":"application/json"},body:JSON.stringify(body)})
      }
    )

    const data = await res.json().catch(() => null)

    const unchangedEdit =
      method === "editMessageText" &&
      data?.error_code === 400 &&
      data?.description?.includes(
        "message is not modified"
      )

    if (unchangedEdit) {
      return {
        ...data,
        ok: true,
        unchanged: true
      }
    }

    if (!res.ok || !data?.ok) {
      console.error("Telegram API error", {
        method,
        status: res.status,
        errorCode: data?.error_code
      })

      throw new Error(`Telegram API failed for ${method}`)
    }

    return data
  }

  const sendMessage = (
    chatId,
    text,
    reply_markup,
    parse_mode,
    options = {}
  ) =>
    telegram("sendMessage", {
      chat_id: chatId,
      text,
      ...(reply_markup
        ? { reply_markup }
        : {}),
      ...(parse_mode ? { parse_mode } : {}),
      ...(options.link_preview_options ? {link_preview_options:options.link_preview_options} : {})
    })

  const editMessage = (
    chatId,
    messageId,
    text,
    reply_markup,
    parse_mode
  ) =>
    telegram("editMessageText", {
      chat_id: chatId,
      message_id: messageId,
      text,
      ...(reply_markup
        ? { reply_markup }
        : {}),
      ...(parse_mode ? { parse_mode } : {})
    })

  const answerCallback = (
    callbackId,
    text
  ) =>
    telegram("answerCallbackQuery", {
      callback_query_id: callbackId,
      text
    })

  const sendDocument = (chatId, csv, caption) => {
    const form = new FormData()
    form.append("chat_id",String(chatId))
    form.append("document",new Blob([csv],{type:"text/csv;charset=utf-8"}),"ruff-beacon-stats.csv")
    form.append("caption",caption)
    return telegram("sendDocument",form)
  }
  return { sendMessage, editMessage, answerCallback, sendDocument,
    getFile:fileId=>telegram("getFile",{file_id:fileId}),
    enablePartyJoinRequests:()=>telegram("setWebhook",{url:`https://ruffthe.dog/telegram/party/${env.TELEGRAM_WEBHOOK_SECRET}`,secret_token:env.TELEGRAM_WEBHOOK_HEADER_SECRET,allowed_updates:["message","callback_query","chat_join_request"]}),
    createGroupInvite:chatId=>telegram("createChatInviteLink",{chat_id:chatId,name:"Ruff Events RSVPs",creates_join_request:true}),
    revokeGroupInvite:(chatId,invite)=>telegram("revokeChatInviteLink",{chat_id:chatId,invite_link:invite}),
    decideGroupRequest:(chatId,userId,approve)=>telegram(approve?"approveChatJoinRequest":"declineChatJoinRequest",{chat_id:chatId,user_id:userId})
  }
}
