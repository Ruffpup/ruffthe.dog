export function authorizeRequest(request, env) {
  const url = new URL(request.url)

  const configuredChatId = env.TELEGRAM_ALLOWED_CHAT_ID ?? "1806066012"
  const allowedChatId = Number(configuredChatId)

  // Reject missing configuration before handling any update or touching KV.
  if (!env.TELEGRAM_WEBHOOK_SECRET || !env.TELEGRAM_WEBHOOK_HEADER_SECRET ||
      !env.TELEGRAM_BOT_TOKEN || !Number.isSafeInteger(allowedChatId) || allowedChatId <= 0) {
    return new Response("Service unavailable", { status: 503 })
  }
  if (url.pathname !== `/telegram/${env.TELEGRAM_WEBHOOK_SECRET}`) {
    return new Response("Not found", { status: 404 })
  }
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } })
  }
  if (request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.TELEGRAM_WEBHOOK_HEADER_SECRET) {
    return new Response("Forbidden", { status: 403 })
  }

  return { isOwner: (chat, sender) => chat?.type === "private" && chat.id === allowedChatId && sender?.id === allowedChatId }
}
