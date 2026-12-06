const own = (object, key) => Object.hasOwn(object ?? {}, key) ? object[key] : null

const config = {
  tapfallback: {
    label: "Tap Fallback",
    emoji: "🐾",
    venues: {
      tap: {
        label: "Tap",
        emoji: "📱",
        type: "fallback",
        events: {
          fallback: {
            label: "Generic Redirect",
            emoji: "🐾",
            url: "https://ruffthe.dog/places/tap/"
          }
        }
      }
    }
  },

  atlanta: {
    label: "Atlanta",
    emoji: "🍑",
    venues: {
      atleagle: {
        label: "Eagle Atlanta",
        emoji: "🦅",
        type: "bar",
        events: {
          general: {
            label: "General",
            emoji: "🌙",
            url: "https://ruffthe.dog/places/atlanta/atleagle/generic/"
          },
          puptea: {
            label: "Pup Tea",
            emoji: "🐾",
            url: "https://ruffthe.dog/places/atlanta/atleagle/puptea/"
          },
          bluf_night: {
            label: "BLUF Night",
            emoji: "🪖",
            url: "https://ruffthe.dog/places/atlanta/atleagle/bluf-night/"
          },
          kds_gearnight: {
            label: "KDS and Gear Night",
            emoji: "🔥",
            url: "https://ruffthe.dog/places/atlanta/atleagle/kds_gear_night/"
          },
          atl_leather_pride: {
            label: "ALP",
            emoji: "🥾",
            url: "https://ruffthe.dog/places/atlanta/atleagle/atlantaleatherpride/"
          },
          black_and_blue: {
            label: "Black & Blue",
            emoji: "💙",
            url: "https://ruffthe.dog/places/atlanta/atleagle/sebb/"
          }
        }
      },
       tre: {
        label: "River's Edge",
        emoji: "🦅",
        type: "camp",
        events: {
          general: {
            label: "General",
            emoji: "🌙",
            url: "https://ruffthe.dog/places/atlanta/tre/tre/"
             }
            }
          },
      heretic: {
        label: "Heretic",
        emoji: "🔥",
        type: "bar",
        events: {
          general: {
            label: "General",
            emoji: "🌙",
            url: "https://ruffthe.dog/places/atlanta/heretic/heretic/"
          },
          pupnight: {
            label: "Pup Night",
            emoji: "🐶",
            url: "https://ruffthe.dog/places/atlanta/heretic/pupnight/"
          },
          bearacuda: {
            label: "Bearacuda",
            emoji: "🐻",
            url: "https://ruffthe.dog/places/atlanta/heretic/bearacuda/"
          }
        }
      },

      conventions: {
        label: "Atlanta Conventions",
        emoji: "🦊",
        type: "convention",
        events: {
          fwa: {
            label: "Furry Weekend Atlanta",
            emoji: "🎪",
            url: "https://ruffthe.dog/places/atlanta/conventions/fwa/"
          }
        }
      }
    }
  },

  london: {
    label: "London",
    emoji: "🇬🇧",
    venues: {
      centralstationpublichouse: {
        label: "Central Station Public House",
        emoji: "🚉",
        type: "bar",
        events: {
          collared: {
            label: "Collared",
            emoji: "⛓️",
            url: "https://ruffthe.dog/places/london/centralstationpublichouse/collared-lhr/"
          }
        }
      },

      comptons: {
        label: "Comptons",
        emoji: "🍻",
        type: "bar",
        events: {
          general: {
            label: "General",
            emoji: "🌙",
            url: "https://ruffthe.dog/places/london/comptons/comptons/"
          }
        }
      },

      dukeofwellington: {
        label: "The Duke of Wellington",
        emoji: "🏳️‍🌈",
        type: "bar",
        events: {
          general: {
            label: "General",
            emoji: "🌙",
            url: "https://ruffthe.dog/places/london/dukeofwellington/dukeofwellington/"
          },
          busy_lady: {
            label: "Busy Lady Bingo",
            emoji: "🎱",
            url: "https://ruffthe.dog/places/london/dukeofwellington/busy-lady/"
          }
        }
      },

      lhreagle: {
        label: "Eagle London",
        emoji: "🦅",
        type: "bar",
        events: {
          general: {
            label: "General",
            emoji: "🌙",
            url: "https://ruffthe.dog/places/london/lhreagle/lhr-eagle/"
          }
        }
      },

      rvt: {
        label: "Royal Vauxhall Tavern",
        emoji: "🎭",
        type: "bar",
        events: {
          general: {
            label: "General",
            emoji: "🌙",
            url: "https://ruffthe.dog/places/london/rvt/rvt/"
          },
          beefmince: {
            label: "Beefmince",
            emoji: "🐻",
            url: "https://ruffthe.dog/places/london/rvt/rvtbeefmince/"
          }
        }
      },

      steelyard: {
        label: "The Steel Yard",
        emoji: "🔊",
        type: "club",
        events: {
          general: {
            label: "General",
            emoji: "🌙",
            url: "https://ruffthe.dog/places/london/steelyard/steelyard/"
          },
          beefmince: {
            label: "Beefmince",
            emoji: "🐻",
            url: "https://ruffthe.dog/places/london/steelyard/sybeefmince/"
          }
        }
      }
    }
  },

  manchester: {
    label: "Manchester",
    emoji: "🇬🇧",
    venues: {
      maneagle: {
        label: "Manchester Eagle",
        emoji: "🦅",
        type: "bar",
        events: {
          collared_man: {
            label: "Collared Manchester",
            emoji: "⛓️",
            url: "https://ruffthe.dog/places/manchester/maneagle/collared-man/"
          }
        }
      }
    }
  },

  augusta: {
    label: "Augusta",
    emoji: "🌲",
    venues: {
      parliamentresort: {
        label: "Parliament Resort",
        emoji: "🏝️",
        type: "resort",
        events: {
          spring_training: {
            label: "Spring Training",
            emoji: "🐶",
            url: "https://ruffthe.dog/places/augusta/parliamentresort/spring-training/"
          },
          dog_days: {
            label: "Dog Days",
            emoji: "🏆",
            url: "https://ruffthe.dog/places/augusta/parliamentresort/dog-days/"
          }
        }
      }
    }
  },

  cruise: {
    label: "Cruise",
    emoji: "🚢",
    venues: {
      brilliant_lady: {
        label: "Brilliant Lady",
        emoji: "🛳️",
        type: "ship",
        events: {
          virgin_voyages_alaska: {
            label: "Virgin Voyages Alaska",
            emoji: "❄️",
            url: "https://ruffthe.dog/places/miscellaneous/cruises/virgin_voyages/"
          }
        }
      }
    }
  },

  saltlakecity: {
    label: "Salt Lake City",
    emoji: "🧂",
    venues: {
      club_tryangles: {
        label: "Club Try-Angles",
        emoji: "🌈",
        type: "bar",
        events: {
          general: {
            label: "General",
            emoji: "🌙",
            url: "https://ruffthe.dog/places/saltlakecity/tryangles/generic/"
          }
        }
      }
    }
  }
}

const getCity = (cityKey) =>
  own(config, cityKey)

const getVenue = (cityKey, venueKey) =>
  own(getCity(cityKey)?.venues, venueKey)

const getEvent = (
  cityKey,
  venueKey,
  eventKey
) =>
  own(getVenue(cityKey, venueKey)?.events, eventKey)

const getSelectionParts = (
  cityKey,
  venueKey,
  eventKey
) => ({
  city: getCity(cityKey),
  venue: getVenue(cityKey, venueKey),
  event: getEvent(cityKey, venueKey, eventKey)
})

const FALLBACK_CITY = "tapfallback"
const FALLBACK_VENUE = "tap"
const FALLBACK_EVENT = "fallback"

const FALLBACK_URL = getEvent(
  FALLBACK_CITY,
  FALLBACK_VENUE,
  FALLBACK_EVENT
).url

const buildSelectionLabel = (
  cityKey,
  venueKey,
  eventKey
) => {
  const { city, venue, event } =
    getSelectionParts(
      cityKey,
      venueKey,
      eventKey
    )

  if (!city || !venue || !event) {
    return "🐾 Tap Fallback"
  }

  return `${city.emoji} ${city.label} → ${venue.emoji} ${venue.label} → ${event.emoji} ${event.label}`
}

const FALLBACK_LABEL = buildSelectionLabel(
  FALLBACK_CITY,
  FALLBACK_VENUE,
  FALLBACK_EVENT
)


export { config, getCity, getVenue, getEvent, getSelectionParts, FALLBACK_CITY, FALLBACK_VENUE, FALLBACK_EVENT, FALLBACK_URL, FALLBACK_LABEL, buildSelectionLabel }
export const TAP_URL = "https://ruffthe.dog/tap"
