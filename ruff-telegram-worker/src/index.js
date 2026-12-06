import { authorizeRequest } from "./auth.js"
import { getCity, getVenue, getEvent, getSelectionParts } from "./config.js"
import { replyKeyboards, cityKeyboard, venueKeyboard, eventKeyboard, cityPanelText, venuePanelText, eventPanelText, selectionSavedText } from "./keyboards.js"
import { createTelegram } from "./telegram.js"
import { createStorage } from "./storage.js"
import { createStats } from "./stats.js"
import {
  WORKER_VERSION,
  DEPLOYED_AT
} from "./version.generated.js"

export default {
  async fetch(request, env) {
    const authorization = authorizeRequest(request, env)
    if (authorization instanceof Response) return authorization
    const { isOwner } = authorization

    const { sendMessage, editMessage, answerCallback } = createTelegram(env)
    const { getCurrentSelection, saveSelection, saveFallbackSelection, readList, changeFavorite } = createStorage(env)
    const { getStatsData, buildStatsTable, resetSessionCounts } = createStats(env)
    const sendStats = async chatId => {
      for (const page of buildStatsTable(await getStatsData())) await sendMessage(chatId, page, undefined, "HTML")
    }
    const showList = async (chatId, kind) => {
      const items = await readList(kind)
      const title = kind === "favorites" ? "⭐ Favorites" : "🕓 Recent destinations"
      if (!items.length) return sendMessage(chatId, title + "\n\n" + (kind === "favorites" ? "No favorites yet. Use /favorite to save your current destination." : "No previous destinations yet. Select a different destination first."))
      const buttons = items.map(({cityKey, venueKey, eventKey}) => {
        const {city, venue, event} = getSelectionParts(cityKey, venueKey, eventKey)
        return [{text: `${city.label} · ${venue.label} · ${event.label}`, callback_data: `event:${cityKey}:${venueKey}:${eventKey}`}]
      })
      return sendMessage(chatId, title + "\nChoose a destination:", {inline_keyboard: buttons})
    }

    const renderSavedSelection = async (
      chatId,
      messageId,
      text
    ) =>
      editMessage(
        chatId,
        messageId,
        text,
        replyKeyboards.postSelection
      )

    let update
    try {
      update = await request.json()
    } catch {
      return new Response("Invalid JSON", { status: 400 })
    }
    if (!update || typeof update !== "object" || Array.isArray(update)) {
      return new Response("Invalid update", { status: 400 })
    }

    try {
      const incoming = update.message
      const callback = update.callback_query
      if (incoming && callback) return new Response("Invalid update", { status: 400 })
      if (incoming && !isOwner(incoming.chat, incoming.from)) {
        return new Response("Forbidden", { status: 403 })
      }
      if (callback && (!isOwner(callback.message?.chat, callback.from) ||
          !Number.isSafeInteger(callback.message?.message_id) || callback.message.message_id <= 0 ||
          typeof callback.id !== "string" || !callback.id ||
          typeof callback.data !== "string" || !callback.data)) {
        return new Response("Forbidden", { status: 403 })
      }
      const message = typeof incoming?.text === "string" ? incoming.text.trim() : ""
      const chatId = incoming?.chat?.id
      const callbackData = callback?.data
      const callbackChatId = callback?.message?.chat?.id
      const callbackMessageId = callback?.message?.message_id
      const callbackId = callback?.id

      if (callbackData) {
        const parts = callbackData.split(":")
        const validStatic = new Set(["refresh", "nav:cities", "set:fallback", "show_counts",
          "reset_counts_prompt", "reset_counts_confirm", "reset_counts_cancel", "show:favorites", "show:recent"])
        const valid = validStatic.has(callbackData) ||
          (parts.length === 2 && parts[0] === "city" && getCity(parts[1])) ||
          (parts.length === 3 && parts[0] === "venue" && getVenue(parts[1], parts[2])) ||
          (parts.length === 3 && parts[0] === "nav" && parts[1] === "venues" && getCity(parts[2])) ||
          (parts.length === 4 && parts[0] === "event" && getEvent(parts[1], parts[2], parts[3]))
        if (!valid) {
          await answerCallback(callbackId, "Unknown or expired option. Open /beacon again.")
          return new Response("ok")
        }
        const current =
          await getCurrentSelection()

        if (callbackData === "show:favorites" || callbackData === "show:recent") {
          await showList(callbackChatId, callbackData.split(":")[1])
        } else if (
          callbackData === "refresh" ||
          callbackData === "nav:cities"
        ) {
          if (
            callbackChatId &&
            callbackMessageId
          ) {
            await editMessage(
              callbackChatId,
              callbackMessageId,
              cityPanelText(
                current.currentLabel
              ),
              cityKeyboard()
            )
          }
        } else if (
          callbackData ===
          "set:fallback"
        ) {
          const saved =
            await saveFallbackSelection()

          if (
            saved &&
            callbackChatId &&
            callbackMessageId
          ) {
            await renderSavedSelection(
              callbackChatId,
              callbackMessageId,
              selectionSavedText(
                saved.city,
                saved.venue,
                saved.event,
                saved.label
              )
            )
          }
        } else if (
          callbackData.startsWith(
            "city:"
          )
        ) {
          const [, cityKey] =
            callbackData.split(":")

          if (
            getCity(cityKey) &&
            callbackChatId &&
            callbackMessageId
          ) {
            await editMessage(
              callbackChatId,
              callbackMessageId,
              venuePanelText(
                cityKey,
                current.currentLabel
              ),
              venueKeyboard(cityKey)
            )
          }
        } else if (
          callbackData.startsWith(
            "venue:"
          )
        ) {
          const [
            ,
            cityKey,
            venueKey
          ] = callbackData.split(":")

          if (
            getVenue(
              cityKey,
              venueKey
            ) &&
            callbackChatId &&
            callbackMessageId
          ) {
            await editMessage(
              callbackChatId,
              callbackMessageId,
              eventPanelText(
                cityKey,
                venueKey,
                current.currentLabel
              ),
              eventKeyboard(
                cityKey,
                venueKey
              )
            )
          }
        } else if (
          callbackData.startsWith(
            "nav:venues:"
          )
        ) {
          const [, , cityKey] =
            callbackData.split(":")

          if (
            getCity(cityKey) &&
            callbackChatId &&
            callbackMessageId
          ) {
            await editMessage(
              callbackChatId,
              callbackMessageId,
              venuePanelText(
                cityKey,
                current.currentLabel
              ),
              venueKeyboard(cityKey)
            )
          }
        } else if (
          callbackData.startsWith(
            "event:"
          )
        ) {
          const [
            ,
            cityKey,
            venueKey,
            eventKey
          ] = callbackData.split(":")

          const saved =
            await saveSelection(
              cityKey,
              venueKey,
              eventKey
            )

          if (
            saved &&
            callbackChatId &&
            callbackMessageId
          ) {
            await renderSavedSelection(
              callbackChatId,
              callbackMessageId,
              selectionSavedText(
                saved.city,
                saved.venue,
                saved.event,
                saved.label
              )
            )
          }
        } else if (
          callbackData ===
          "show_counts"
        ) {
          if (callbackChatId) await sendStats(callbackChatId)
        } else if (
          callbackData ===
          "reset_counts_prompt"
        ) {
          if (callbackChatId) {
            await sendMessage(
              callbackChatId,
              "⚠️ Reset session counters?\n\n" +
                "This will reset the session total plus all session city, venue, and event counters back to 0.\n" +
                "All-time counters will remain unchanged.",
              replyKeyboards.resetConfirm
            )
          }
        } else if (
          callbackData ===
          "reset_counts_confirm"
        ) {
          await resetSessionCounts()

          if (callbackChatId) {
            await sendMessage(
              callbackChatId,
              "🧹 Session counters reset to 0. All-time counters were kept."
            )
          }
        } else if (
          callbackData ===
          "reset_counts_cancel"
        ) {
          if (callbackChatId) {
            await sendMessage(
              callbackChatId,
              "Reset canceled."
            )
          }
        }

        if (callbackId) {
          let callbackText =
            "🐾 Updated"

          if (
            callbackData ===
            "set:fallback"
          ) {
            callbackText =
              "🐾 Fallback selected"
          }

          if (
            callbackData ===
            "show_counts"
          ) {
            callbackText =
              "📊 Displaying stats"
          }

          if (
            callbackData ===
            "reset_counts_prompt"
          ) {
            callbackText =
              "⚠️ Confirm reset in chat"
          }

          if (
            callbackData ===
            "reset_counts_confirm"
          ) {
            callbackText =
              "🧹 Session reset"
          }

          if (
            callbackData ===
            "reset_counts_cancel"
          ) {
            callbackText =
              "Reset canceled"
          }

          await answerCallback(
            callbackId,
            callbackText
          )
        }

        return new Response("ok")
      }

      if (!chatId || !message) {
        return new Response("ok")
      }

      if (
        message === "/start" ||
        message === "/beacon"
      ) {
        const current =
          await getCurrentSelection()

        await sendMessage(
          chatId,
          cityPanelText(
            current.currentLabel
          ),
          cityKeyboard()
        )

        return new Response("ok")
      }

      if (message === "/favorites" || message === "/recent") {
        await showList(chatId, message.slice(1))
        return new Response("ok")
      }
      if (message === "/favorite" || message === "/unfavorite") {
        await sendMessage(chatId, await changeFavorite(message === "/unfavorite"))
        return new Response("ok")
      }
      if (message === "/last") {
        const previous = (await readList("recent"))[0]
        if (!previous) await sendMessage(chatId, "No previous destination yet.")
        else {
          const saved = await saveSelection(previous.cityKey, previous.venueKey, previous.eventKey)
          if (saved) await sendMessage(chatId, selectionSavedText(saved.city, saved.venue, saved.event, saved.label), replyKeyboards.postSelection)
        }
        return new Response("ok")
      }
      if (message === "/status") {
        const current =
          await getCurrentSelection()

        const lastScanAt =
          await env.RUFF_KV.get(
            "last_scan_at"
          )

        await sendMessage(
          chatId,
          "🐾 Ruff Beacon Control\n\n" +
            `Version: ${WORKER_VERSION}\n` +
            `Deployed (UTC): ${DEPLOYED_AT}\n\n` +
            `Current redirect:\n${current.currentLabel}\n\n` +
            `URL:\n${current.currentUrl}\n\n` +
            `Last scan (Zulu): ${
              lastScanAt || "None"
            }`
        )

        return new Response("ok")
      }

      if (message === "/count") {
        const [
          allTotalRaw,
          sessionTotalRaw
        ] = await Promise.all([
          env.RUFF_KV.get(
            "all_scan_total"
          ),
          env.RUFF_KV.get(
            "session_scan_total"
          )
        ])

        await sendMessage(
          chatId,
          "🐾 Ruff Scan Totals\n\n" +
            `All-time: ${parseInt(
              allTotalRaw || "0",
              10
            )}\n` +
            `Session: ${parseInt(
              sessionTotalRaw || "0",
              10
            )}`
        )

        return new Response("ok")
      }

      if (message === "/stats") {
        await sendStats(chatId)

        return new Response("ok")
      }

      if (message === "/reset") {
        await sendMessage(
          chatId,
          "⚠️ Reset session counters?\n\n" +
            "This will reset the session total plus all session city, venue, and event counters back to 0.\n" +
            "All-time counters will remain unchanged.",
          replyKeyboards.resetConfirm
        )

        return new Response("ok")
      }

      await sendMessage(
        chatId,
        "Commands:\n\n" +
          "/beacon - open the city/venue/event selector\n" +
          "/status - show current redirect and last scan\n" +
          "/count - show all-time and session totals\n" +
          "/stats - show all counters\n" +
          "/reset - reset session counters only\n" +
          "/favorites - choose a saved destination\n" +
          "/favorite - save current destination\n" +
          "/unfavorite - remove current destination\n" +
          "/recent - choose a previous destination\n" +
          "/last - return to previous destination"
      )

      return new Response("ok")
    } catch (error) {
      // Network errors can contain the bot-token URL; never log raw exceptions.
      console.error("Worker request failed", { name: error?.name || "Error" })

      return new Response(
        "Internal error",
        {
          status: 500
        }
      )
    }
  }
}