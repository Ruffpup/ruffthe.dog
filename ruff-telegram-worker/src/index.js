import { createScheduling } from "./scheduling.js"
import { beaconCall } from "./beacon-client.js"
import { config, buildSelectionLabel } from "./config.js"
import { authorizeRequest, partyCredentials, PARTY_WEBHOOK_PREFIX } from "./auth.js"
import { partyWebhook } from "./party-bot.js"
import { getCity, getVenue, getEvent, getSelectionParts } from "./config.js"
import { replyKeyboards, cityKeyboard, venueKeyboard, eventKeyboard, cityPanelText, venuePanelText, eventPanelText, selectionSavedText } from "./keyboards.js"
import { createTelegram } from "./telegram.js"
import { createStorage } from "./storage.js"
import { createStats } from "./stats.js"
import { publicMapStats } from "./map-stats.js"
import { handleEventCommand, handleEventCallback } from "./event-welcome.js"
import { routedEventApi, routedEventPage, eventPageRedirect } from "./event-routing.js"
import { routedDirectoryPage } from "./party-directory.js"
import { API_PREFIX, EVENT_PATH, LEGACY_PATH } from "./event-registry.js"
export { EventWelcomeState } from "./event-welcome.js"
import {
  WORKER_VERSION,
  DEPLOYED_AT
} from "./version.generated.js"

// Date.parse accepts invalid calendar dates by normalizing them. Reject those
// rather than scheduling an unintended day; require an explicit time zone.
function scheduleTime(value) {
  const match=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:\d{2})$/.exec(value||"")
  if(!match)return NaN
  const [year,month,day,hour,minute,second]=match.slice(1,7).map(v=>Number(v||0))
  const calendar=new Date(0);calendar.setUTCFullYear(year,month-1,day);calendar.setUTCHours(hour,minute,second,0)
  if(calendar.getUTCFullYear()!==year||calendar.getUTCMonth()!==month-1||calendar.getUTCDate()!==day||calendar.getUTCHours()!==hour||calendar.getUTCMinutes()!==minute||calendar.getUTCSeconds()!==second)return NaN
  return Date.parse(value)
}

export default {
  async fetch(request, env, ctx) {
    const pathname = new URL(request.url).pathname
    if (pathname.startsWith(API_PREFIX)) return routedEventApi(request, env, ctx)
    const redirect=eventPageRedirect(request)
    if(redirect)return redirect
    if(pathname===LEGACY_PATH+"logo.png"||pathname===EVENT_PATH+"logo.png")return fetch(request)
    if (pathname.startsWith(EVENT_PATH)) {
      if (pathname===EVENT_PATH) return routedDirectoryPage(request,env)
      return routedEventPage(request,env)
    }
    if (pathname.startsWith(PARTY_WEBHOOK_PREFIX)) return partyWebhook(request,env)
    if (["GET", "HEAD"].includes(request.method) && new URL(request.url).pathname === "/telegram/beacon-map-stats") {
      return publicMapStats(request, env)
    }
    const authorization = authorizeRequest(request, env)
    if (authorization instanceof Response) return authorization
    const { isOwner } = authorization
    if (!env.BEACON_STATE && !env.BEACON_LEGACY_TEST) return new Response("Service unavailable",{status:503})
    const v2=!!env.BEACON_STATE
    const call=(op,payload)=>beaconCall(env,op,payload)

    const { sendMessage, editMessage, answerCallback, sendDocument } = createTelegram(env)
    const { getCurrentSelection, saveSelection, saveFallbackSelection, readList, changeFavorite } = createStorage(env)
    const { getStatsData, buildStatsTable, resetSessionCounts } = createStats(env)
    const scheduling=createScheduling({call,sendMessage,editMessage,answerCallback,readList})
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

    const promptReset = async chatId => {
      const prompt=await call("reset_prompt")
      await sendMessage(chatId,"Close the current session and start a new one? Existing counts will be archived and all-time totals preserved. Confirm within five minutes.", {inline_keyboard:[[{text:"Confirm reset",callback_data:`reset:yes:${prompt.token}`}],[{text:"Cancel",callback_data:`reset:no:${prompt.token}`}]]})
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
        if (partyCredentials(env)) {
          if (callbackData.startsWith("ew:")) {
            await answerCallback(callbackId,"Ruff Events controls have moved to the Ruff Events bot.")
            return new Response("ok")
          }
        } else if (await handleEventCallback(callbackData, env, sendMessage, answerCallback, callbackChatId, callbackId)) return new Response("ok")
        if(v2 && callbackData.startsWith("sc:")) {
          await scheduling.handle(callbackChatId,callbackMessageId,callbackId,callbackData)
          return new Response("ok")
        }
        if(v2 && (callbackData === "reset_counts_confirm" || callbackData === "reset_counts_cancel")) {
          await answerCallback(callbackId,"Old confirmation expired. Use /reset again.")
          return new Response("ok")
        }
        if(v2 && callbackData === "reset_counts_prompt") {
          await promptReset(callbackChatId)
          await answerCallback(callbackId,"Confirm in chat")
          return new Response("ok")
        }
        const resetMatch=v2 && /^reset:(yes|no):([a-f0-9-]{36})$/.exec(callbackData)
        if(resetMatch) {
          const confirm=resetMatch[1]==="yes"
          const result=await call(confirm?"reset_confirm":"reset_cancel",{token:resetMatch[2]})
          const feedback=result.ok?(confirm?"Session archived and new session started.":"Reset canceled."):"Confirmation expired or already used."
          await answerCallback(callbackId,feedback)
          await sendMessage(callbackChatId,feedback)
          return new Response("ok")
        }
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

      if (partyCredentials(env)) {
        if (/^\/event(?:_\w+)?(?:\s|$|@)/.test(message)) {
          await sendMessage(chatId,"Ruff Events controls have moved to the separate Ruff Events bot. Type /event there.")
          return new Response("ok")
        }
      } else if (await handleEventCommand(message, env, sendMessage, chatId)) return new Response("ok")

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
        const snapshot = v2 ? await call("status") : null
        const current = snapshot ? snapshot.selection : await getCurrentSelection()
        const lastScanAt = snapshot ? snapshot.last.at : await env.RUFF_KV.get("last_scan_at")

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
        ] = v2 ? await (async()=>{const {counters}=await call("counters");return [counters.all_scan_total,counters.session_scan_total]})() : await Promise.all([env.RUFF_KV.get("all_scan_total"),env.RUFF_KV.get("session_scan_total")])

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
        if(v2) {await promptReset(chatId);return new Response("ok")}
        await sendMessage(
          chatId,
          "⚠️ Reset session counters?\n\n" +
            "This will reset the session total plus all session city, venue, and event counters back to 0.\n" +
            "All-time counters will remain unchanged.",
          replyKeyboards.resetConfirm
        )

        return new Response("ok")
      }

      if(v2 && (message === "/schedule" || message.startsWith("/schedule "))) {
        const args=message.split(/\s+/)
        if(args.length===1) {
          await scheduling.open(chatId)
        } else {
          const [cityKey,venueKey,eventKey,...extra]=(args[2]||"").split(":")
          const event=getEvent(cityKey,venueKey,eventKey), at=scheduleTime(args[1])
          if(args.length!==3 || extra.length || !Number.isFinite(at) || at<=Date.now()+1000 || !event) {
            await sendMessage(chatId,"Invalid date or destination. Use /schedule for the interactive menu or /destinations for codes. Include a time zone offset or Z.")
          } else {
            const selection={cityKey,venueKey,eventKey,currentUrl:event.url,currentLabel:buildSelectionLabel(cityKey,venueKey,eventKey)}
            const result=await call("schedule",{at,selection})
            await sendMessage(chatId,result.ok?`Scheduled at ${new Date(at).toISOString()}\n${selection.currentLabel}`:result.message)
          }
        }
        return new Response("ok")
      }
      if(v2 && message==="/cancel_schedule") {
        await sendMessage(chatId,await call("cancel_schedule")?"Scheduled redirect canceled.":"No scheduled redirect.")
        return new Response("ok")
      }
      if(v2 && message==="/destinations") {
        let page="Destination codes:\n"
        for(const [c,city] of Object.entries(config)) for(const [v,venue] of Object.entries(city.venues)) for(const [e,event] of Object.entries(venue.events)) {
          const line=`${c}:${v}:${e} - ${city.label} / ${venue.label} / ${event.label}\n`
          if(page.length+line.length>3800) {await sendMessage(chatId,page);page="Destination codes (continued):\n"}
          page+=line
        }
        await sendMessage(chatId,page)
        return new Response("ok")
      }
      if(v2 && (message==="/session" || /^\/history(?: \d+)?$/.test(message))) {
        const before=Number(message.split(" ")[1])||undefined
        const {sessions,next,current}=await call("history",{before})
        const lines=[`Current session #${current.id}`,`Started: ${current.startedAt||"Unknown (imported legacy session)"}`,`Scans: ${current.counts.session_scan_total||0}`]
        if(message!=="/session") {
          lines.push("","Closed sessions:",...sessions.map(s=>`#${s.id}: ${s.counts.session_scan_total||0} scans | ${s.startedAt||"Unknown"} to ${s.endedAt}`))
          if(!sessions.length)lines.push("No completed sessions yet.")
          if(next)lines.push(`More: /history ${next}`)
        }
        await sendMessage(chatId,lines.join("\n"))
        return new Response("ok")
      }
      if(v2 && /^\/export(?: \d+)?$/.test(message)) {
        const before=Number(message.split(" ")[1])||undefined
        const {csv,next}=await call("export",{before})
        await sendDocument(chatId,csv,"Ruff Beacon statistics (UTC)."+(next?` More closed sessions: /export ${next}`:""))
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
          "/last - return to previous destination\n"+
          "/schedule - schedule a future redirect\n/cancel_schedule - cancel scheduled redirect\n/destinations - list destination codes\n/session - current session\n/history - closed sessions\n/export - CSV statistics\n/event - separate event welcome page"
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
