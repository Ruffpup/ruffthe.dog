import { config, getCity, getVenue, FALLBACK_CITY, TAP_URL } from "./config.js"

const replyKeyboards = {
  resetConfirm: {
    inline_keyboard: [
      [
        {
          text: "⚠️ Yes, Reset Session Counts",
          callback_data: "reset_counts_confirm"
        }
      ],
      [
        {
          text: "❌ Cancel",
          callback_data: "reset_counts_cancel"
        }
      ]
    ]
  },

  postSelection: {
    inline_keyboard: [
      [
        {
          text: "🔁 Change Selection",
          callback_data: "nav:cities"
        },
        {
          text: "📍 Refresh Status",
          callback_data: "refresh"
        }
      ],
      [
        {
          text: "📊 Show Stats",
          callback_data: "show_counts"
        },
        {
          text: "🧹 Reset Session",
          callback_data: "reset_counts_prompt"
        }
      ],
      [
        {
          text: "🌐 Open tap URL",
          url: TAP_URL
        }
      ]
    ]
  }
}


replyKeyboards.postSelection.inline_keyboard.push([{text: "⭐ Favorites", callback_data: "show:favorites"}, {text: "🕓 Recent", callback_data: "show:recent"}])
replyKeyboards.postSelection.inline_keyboard.push([{text: "📅 Schedule Redirect", callback_data: "sc:start"}])
const chunkButtons = (
  buttons,
  size = 2
) => {
  const rows = []

  for (
    let i = 0;
    i < buttons.length;
    i += size
  ) {
    rows.push(buttons.slice(i, i + size))
  }

  return rows
}

const buildKeyboard = (
  buttons,
  extraRows = [],
  size = 2
) => ({
  inline_keyboard: [
    ...chunkButtons(buttons, size),
    ...extraRows
  ]
})

const panelText = (
  step,
  currentLabel,
  prompt
) =>
  "🐾 Ruff Beacon Setup\n\n" +
  `Current redirect:\n${currentLabel}\n\n` +
  `Step ${step}: ${prompt}`

const cityKeyboard = () => {
  const buttons = Object.entries(config)
    .filter(
      ([cityKey]) =>
        cityKey !== FALLBACK_CITY
    )
    .map(([cityKey, city]) => ({
      text: `${city.emoji} ${city.label}`,
      callback_data: `city:${cityKey}`
    }))

  return buildKeyboard(buttons, [
    [{text: "📅 Schedule Redirect", callback_data: "sc:start"}],
    [{text: "⭐ Favorites", callback_data: "show:favorites"}, {text: "🕓 Recent", callback_data: "show:recent"}],
    [
      {
        text: "🐾 Tap Fallback",
        callback_data: "set:fallback"
      }
    ],
    [
      {
        text: "📊 Show Stats",
        callback_data: "show_counts"
      },
      {
        text: "🧹 Reset Session",
        callback_data: "reset_counts_prompt"
      }
    ],
    [
      {
        text: "📍 Refresh Status",
        callback_data: "refresh"
      },
      {
        text: "🌐 Open tap URL",
        url: TAP_URL
      }
    ]
  ])
}

const venueKeyboard = (cityKey) => {
  const city = getCity(cityKey)

  if (!city) {
    return cityKeyboard()
  }

  const buttons = Object.entries(
    city.venues
  ).map(([venueKey, venue]) => ({
    text: `${venue.emoji} ${venue.label}`,
    callback_data: `venue:${cityKey}:${venueKey}`
  }))

  return buildKeyboard(buttons, [
    [
      {
        text: "⬅️ Back to Cities",
        callback_data: "nav:cities"
      }
    ]
  ])
}

const eventKeyboard = (
  cityKey,
  venueKey
) => {
  const venue = getVenue(
    cityKey,
    venueKey
  )

  if (!venue) {
    return venueKeyboard(cityKey)
  }

  const buttons = Object.entries(
    venue.events
  ).map(([eventKey, event]) => ({
    text: `${event.emoji} ${event.label}`,
    callback_data: `event:${cityKey}:${venueKey}:${eventKey}`
  }))

  return buildKeyboard(buttons, [
    [
      {
        text: "⬅️ Back to Venues",
        callback_data: `nav:venues:${cityKey}`
      }
    ],
    [
      {
        text: "🏠 Back to Cities",
        callback_data: "nav:cities"
      }
    ]
  ])
}

const cityPanelText = (
  currentLabel
) =>
  panelText(
    1,
    currentLabel,
    "Choose a city."
  )

const venuePanelText = (
  cityKey,
  currentLabel
) => {
  const city = getCity(cityKey)

  return panelText(
    2,
    currentLabel,
    `Choose a venue in ${
      city?.emoji || ""
    } ${city?.label || cityKey}.`
  )
}

const eventPanelText = (
  cityKey,
  venueKey,
  currentLabel
) => {
  const venue = getVenue(
    cityKey,
    venueKey
  )

  return panelText(
    3,
    currentLabel,
    `Choose an event for ${
      venue?.emoji || ""
    } ${venue?.label || venueKey}.`
  )
}

const selectionSavedText = (
  city,
  venue,
  event,
  label
) =>
  "✅ Ruff beacon updated\n\n" +
  `City: ${city.emoji} ${city.label}\n` +
  `Venue: ${venue.emoji} ${venue.label}\n` +
  `Event: ${event.emoji} ${event.label}\n\n` +
  `Redirect:\n${event.url}\n\n` +
  `${label}`


export { replyKeyboards, cityKeyboard, venueKeyboard, eventKeyboard, cityPanelText, venuePanelText, eventPanelText, selectionSavedText }
