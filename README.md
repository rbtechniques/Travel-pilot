<!-- coderabbit-ai-generated:v1 -->

# TravelPilot

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:3b04b0b5bf30455515d59ae4c3334d6ff068729736766755d6564bfcbf03344f -->

A local trip planning dashboard for building and adjusting an itinerary.

For team workflows, supplier configuration, OCR, and pilot metrics, see the [Pilot operations guide](ops-guide.md).

<!-- /coderabbit-ai-generated:v1 -->

## Run

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:48e39b9f5db28f3aa7e024488e4f08cdcbf073da6ce138b70d30451440fa47da -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:b4a19949350f76e9a3ebedce8be1b6a2cd33b185a71019ea7062f1fbf1e52baa -->

Requires Node.js 18 or later. Run `npm ci` to install the local OCR assets, then `npm start` and open `http://localhost:3000`. Run `npm test` to verify the planner, assistant, and pilot workflows. Local planning and document checks require no API keys.

<!-- /coderabbit-ai-generated:v1 -->

### Enable AI

Open **Profile → AI connection**, choose OpenAI, Anthropic, or Gemini, enter that provider's API key, and save it. **Use AI** automatically uses the key already set for this page; if no key is set, it opens Profile so you can configure one. The key stays in page memory and is cleared on reload or sign-out. Switching trips turns AI off; choose **Use AI** to re-enable the configured provider. Use HTTPS on remote deployments.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:84bdb30c099e5f7b1daa92c36d3a1d2b607155111afc0c885a5492fae71402b5 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:2a0c90f0102dc608d952684952ab8017d1522b89bd7e6f7370e0fac13b90d774 -->

The server sends the current question, up to six recent chat messages, and a reduced trip summary to the selected provider. Booking references, booking notes, individual expenses, and packing items are excluded from that summary. Keep sensitive details out of chat messages and planning preferences. The key and chat stay in page memory. If the provider is unavailable, the app labels and shows a local answer.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:99c171689ea90e009832599316d28ac99b022ec5355a429638493e82e2e5b979 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:96f2a8a66774240c318f6d142ee2fc3705ad2302ecf93345211da495b1763d18 -->

Alternatively, open **Profile** to choose OpenAI, Anthropic, or Gemini and enter your own API key. You can optionally enter a model available to your account; otherwise the server uses its configured OpenAI model, `claude-sonnet-4-5` for Anthropic, or `gemini-3.5-flash-lite` for Gemini. Provider data policies apply. The key stays in page memory until cleared or the page reloads, and is sent to the TravelPilot server with AI requests; use HTTPS on remote servers. The key is never included in profile storage or trip backups. Switching trips turns AI off; use the profile key again to re-enable it. Profile name, home city, default timezone, interests, and AI idea preferences are stored separately on this device. The timezone and interests prefill new trips; check the timezone for each destination. AI idea preferences are editable before being sent to the selected provider.

<!-- /coderabbit-ai-generated:v1 -->

Under **Travel details → Manage nightly stays**, set a different place, area, and cost for each night. Other nights use the default accommodation from **Edit trip**. Nightly stays keep their dates when trip dates change; reset any nights outside the new range before shortening the trip. Daily estimates, total budgets, the itinerary export, AI summary, and trip backups include nightly stays. Record actual expenses separately in the spending log and choose the day for each expense.

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:6c0a8d1fe5a58b4cb2413aff40defd89782eea81144c1def827494dfc0a1fb18 -->

Creating a trip starts with the boarding city and destination. The next step collects a start date, trip length, budget, travelers, interests, and separate outbound/return modes. Domestic routes can use air, train, or bus; international or unclear country pairs show air only. With a provider key configured, TravelPilot then requests a day-by-day plan and separate rough USD estimates for both travel legs. Each known leg estimate has a $5 minimum; unknown prices remain marked TBD. These are AI estimates, not live fares. If no key is set, Profile opens and saving the key continues the request. If recommendations fail, choose **Go with starter plan** or **Try again** to repeat the same request.

Review suggestions with none selected initially. Suggestions include local food ideas and Wikimedia thumbnails with source links when available. Toggle a suggestion to add or remove it; the estimated-total meter includes travel costs, updates against the trip budget, and turns red with a **Budget overloaded** message when over. For existing trips, choose **AI ideas** to request up to 12 activities; accepted ideas are added without changing existing activities or bookings.

For an unavailable activity, open **Change plan** and choose **AI alternatives**. Review one replacement at a time against the remaining schedule and budget. Replacing an activity does not change or cancel any linked bookings; review those records manually. Saved backups keep the original time but require their location, availability, and cost to be confirmed. The model cannot verify live availability, hours, routes, or prices, so confirm those details before booking.

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:27f24f954164a942fd138b05afb63945d830af09a4441c70b35ca4b9460bc9fe -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:e106b10a6c18e4d3b24a3afce85443b4ca164514498df4cfcfc1e436e7b2bea8 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:402e8238a39173d10a1509b352be65fa0953241b57218e7e87a927e67de16982 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:df91f5f239d330fe8618a76eeb63dc36a6ba6e0341b392a834a976d89b7ee80e -->

Trip data is stored in the browser's local storage. Use **My trips** to create, open, or delete separate trips. Existing single-trip data stays available when you create another trip. Switching trips clears the current chat, turns AI off, and clears the in-memory forecast; choose **Use AI** to reactivate the key already set in Profile. Export a JSON backup from each trip to move or retain it; restoring a backup replaces only the current trip. Reload any older TravelPilot tabs before managing multiple trips.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:ff407349048f31b2ffe12a26525d6403d50929b1101cda7485e2024dd89b0e97 -->

The trip banner looks up the destination name on Wikipedia when signed out. Image requests go to Wikimedia; the photo links to its attribution. A neutral background appears when a matching photo is unavailable.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:bb2d0483431168bb6bb19d5ef4dfa887f9484c0b2438023d3228bb26ea070e3a -->

For InfinityFree PHP/MySQL hosting and cloud storage, see [PHP deployment instructions](php/README.md).

### Accounts and destination photos

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:7e3175ba86ded14cc224ef8694b78b623cd4a3cf923541223f68f384d73c2841 -->

Use **Log in / Sign up** to create an email and password account or log in. Choose OpenAI, Claude (Anthropic), or Gemini and enter that provider's API key. The app sends the destination to the selected AI to identify its Wikipedia article, then looks up an attributed photo on Wikimedia. AI can select an incorrect article; verify the title in the photo credit. AI requests may incur provider charges. Unsplash remains available as a provider for existing access keys and searches Unsplash directly.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:e2ee3dbe26bdbdfdc577e2a8a5266bba66095f23aee843a46b3328be2e7943ed -->

The account API key stays in server memory for the eight-hour session and is discarded on logout, expiry, or server restart; enter it again when logging in. An OpenAI, Anthropic, or Gemini key entered at login or signup is also available in Profile for this page and is used automatically when you choose **Use AI**. This page copy is cleared on sign out or reload; Unsplash keys are only used for photos. Passwords are stored as salted scrypt hashes in `~/.travelpilot/accounts` (override with `TRAVELPILOT_ACCOUNT_DIR`). Back up that directory to preserve accounts. Sessions are local to one server process; this simple file store is intended for a single server instance. Use HTTPS for remote deployment and set `NODE_ENV=production` or `TRAVELPILOT_SECURE_COOKIES=1` to require secure session cookies. Accounts do not sync or isolate trips: trip and profile data still belong to the browser on this device. Email verification and password recovery are not provided.

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

Edit trip details or choose **Rebuild suggestions** to refresh suggestions around added and edited activities, which stay in place. The planner reserves their known costs, uses estimated travel times and opening hours, and reports suggestions that did not fit. Unknown costs remain excluded. An explicit rebuild can be undone until another change or reload. Use **Change plan** to remove an activity or replace it with its saved backup. Move or remove custom activities on affected days before shortening a trip.

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:f4610d26b3146b41b8ee07f54dcd672ce53b26a7f7ed6f57f596398239880d0b -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:dee6772d7a2ee891da4889fbc1770a1349af522f009f5e89505d6e3a48b95f11 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:3139667c9b45a7a653c45d23934871934e59168093cf4ec01de898ac25ef7085 -->

The dashboard includes a packing checklist, a downloadable text itinerary, daily estimates, and a spending log. The daily estimate assigns accommodation to each night and transportation to the first day, so the daily amounts add up to the trip total. Unknown costs are excluded. Actual expenses are recorded separately and do not change estimated costs.

In **Spending log → Split expenses**, add your travel companions and choose who paid and who shares each expense. You can edit an existing expense to add a split. Shares are equal, with any spare cents assigned in the order shown on the expense form. Suggested reimbursements net the group's balances; use **Record as paid** after paying outside TravelPilot. Reimbursements do not count toward trip spending. Splits, traveler names, and recorded reimbursements are included in the trip's JSON backup and excluded from the AI trip summary.

<!-- /coderabbit-ai-generated:v1 -->

Use the booking hub to manually track transport, stays, and activities. Linking an activity keeps it in place during rebuilds. Cancelled bookings and missing or mismatched activity links appear as alerts; review the plan and mark cancellations resolved yourself. Bookings and their linked activities keep their calendar dates when the trip start changes. Booking details do not change budget estimates. The JSON backup includes booking references and notes; the text itinerary omits them.

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:e5c501af19f46dd2629a9a5185cbe837b5a3ad3e82419c4bdd2df08131bf7edc -->

Use **Delay** on an activity to preview changes to later stops. The preview respects estimated travel times and known opening hours, and only applies changes when confirmed. These times and hours are estimates, so verify availability yourself. Logged expenses on days outside a shorter trip must be removed before shortening it.

In the activity editor, **Find available times** suggests gaps between 09:00 and 20:00 with a 15-minute travel buffer. Verify opening hours and routes yourself. **Trip files** exports a text itinerary, an iCalendar file, or a JSON backup. Calendar events use floating destination-local times; check your calendar application's timezone handling. The JSON backup includes the trip, expenses, and packing list. Restoring a validated backup replaces the trip in this browser after confirmation; backups are limited to 2 MB.

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:782c814d9501230086f5386a4e11234bff99f6f8eff652cec733d5005589cf81 -->

## Travel alerts and toolkit

Travel alerts show forecast advisories for trip dates, newly appearing advisories after a forecast refresh, and issues in saved bookings and schedules. Select a forecast location and refresh it to check weather; forecasts expire after 30 minutes and only cover the dates supplied by Open-Meteo. Changes are compared only while this page remains open. <!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:b759c665983ada1310bce380cba3e49e854e41089df618f5c683c75ec9fed909 -->

Booking status in the trip dashboard is entered manually. Scheduled flight checks and staff review are available in [Pilot operations](ops-guide.md).

<!-- /coderabbit-ai-generated:v1 -->

The travel toolkit includes a countdown and clock using the trip timezone, a currency calculator using a rate you provide, and an equal bill and tip splitter. Set the destination timezone in Edit trip. Currency rates are not live, and split amounts are rounded for display.

## Planning assumptions

<!-- /coderabbit-ai-generated:v1 -->

The Lisbon itinerary uses a small built-in sample catalog. Other destinations get generic prompts to customize. Times, location groupings, travel durations, and prices are planning estimates; check opening hours, routes, prices, and availability before booking. Amounts are in USD, and unknown activity costs are excluded from totals.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:7f47b687bdbf5c5476fdccd4299b4fa25db221914a6303ee5e2e6f03c31dc58a -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:6078e9c787068c719d9f91705641d04453bdd904f9229b86cbcd24bd3c6d2082 -->

The assistant answers a limited set of questions using local rules and the saved itinerary. Ask for a duration, day, and optionally a time to check a potential activity; checks use a 15-minute travel buffer and do not verify opening hours or actual routes. Set the trip timezone in Edit trip using an IANA name such as `Europe/Lisbon`. Today and tomorrow use that timezone; a blank value uses the device timezone. Changing the timezone keeps existing clock times as entered. Calendar exports remain floating local times, so check your calendar's timezone handling. <!-- coderabbit-ai-generated:v1 -->

## Live inventory and price watches

Sign in and open **Live inventory & price watches**. Choose a connected source, enter your dates and travelers, then use **Search live prices** or save a watch with a target and check frequency. Quotes are shown in the requested currency with the source and check time. Confirm the final price and availability with the supplier. The itinerary, bookings, budget estimates, and AI answers are separate from this feature.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:999223247528ceff1be27f7d127985d8935d23394af620e70c62614a8df5eb0e -->

Watches are private to your account across trips. The server checks them every 1, 6, or 24 hours. New and resumed watches are checked promptly. If a supplier fails, the server retries after five minutes. An in-app alert is stored when a matching total first meets your target or goes above your target and later meets it again. Empty results and provider errors do not rearm an alert. Select **Edit** to change the search, target, or frequency, including dates for an ended watch. Changing the search or target starts a new alert comparison; earlier alerts remain in your history. You can also check a watch manually, pause it, or remove it and its alerts. Watches stop after their travel date (UTC); the latest 50 alerts are retained per account. No browser tab needs to stay open, and no email or push notification is sent.

<!-- /coderabbit-ai-generated:v1 -->

### Configure live suppliers

Run one always-on Node process with a persistent disk. Keep the watch store outside the public directory; it defaults to `~/.travelpilot/inventory` and can be set with `TRAVELPILOT_INVENTORY_DIR`. Back up this directory along with your account store. Run only one inventory worker per directory. The scheduler runs within `npm start`; no separate cron job is needed. Feed credentials belong in server configuration, never in a browser or trip backup.

- **Flights:** Set `TRAVELPILOT_DUFFEL_TOKEN` to a live [Duffel API](https://duffel.com/docs/api/offer-requests/create-offer-request) access token. Set `TRAVELPILOT_DUFFEL_CURRENCY` to the currency your Duffel account quotes in (default `USD`). The integration searches economy fares for adults by IATA airport codes, one way or round trip. The total includes taxes and excludes optional extras. Test mode offers are rejected. Your supplier agreement and charges apply.
- **Hotels, transfers, activities, visa services, or an alternative flight supplier:** Set `TRAVELPILOT_<CATEGORY>_FEED_URL` to a trusted HTTPS endpoint that implements the contract below. Supported category names in configuration are `FLIGHT`, `HOTEL`, `TRANSFER`, `ACTIVITY`, and `VISA`. Set `TRAVELPILOT_<CATEGORY>_FEED_NAME` for the source displayed in the app and `TRAVELPILOT_<CATEGORY>_FEED_TOKEN` if the endpoint requires bearer authorization. A configured flight endpoint takes precedence over Duffel. When a supplier uses a different API, run a small adapter to map these fields to the supplier and normalize its live response.

### Feed contract

TravelPilot sends a JSON `POST` with `category` (lowercase), `destination`, `start` (YYYY-MM-DD), `party` (1–9), and `currency` (three-letter code), plus the fields below. Only the search criteria go to the feed. Fields such as pickup and dropoff are shared with the travel supplier; avoid entering personal details.

| Category | Additional search criteria | Total price covers |
| --- | --- | --- |
| Flight | `origin` and `destination` are IATA codes; `end` is optional | All adults for the full itinerary, including taxes |
| Hotel | `end` is the check-out date | One room for all guests and nights, including mandatory fees |
| Transfer | `origin` is pickup, `destination` is dropoff, `pickupTime` is local HH:MM | One transfer for all passengers, including mandatory fees |
| Activity | Optional `detail` is an activity name or keyword | All participants, including mandatory fees |
| Visa | `nationality` and `destination` are country codes (two letters); `start` is planned arrival | All applicants, including mandatory service fees; quote data only |

Example successful response from a supplier adapter:

```json
{
  "observedAt": "2027-01-02T14:00:00Z",
  "offers": [
    {
      "title": "Central Station Hotel",
      "amount": 315.50,
      "currency": "USD",
      "detail": "Three nights · double room",
      "expiresAt": "2027-01-02T14:10:00Z",
      "url": "https://supplier.example/reservation"
    }
  ]
}
```

Set `observedAt` to the actual quote time in UTC. TravelPilot rejects results older than 15 minutes; a connector should query current inventory on each request. Each offer requires `title`, a nonnegative numeric `amount` with up to three decimal places, and `currency`; `detail`, `expiresAt` (UTC), and `url` (HTTPS) are optional. Return only currently bookable offers that match the full search and use the same pricing basis over time. Send an empty `offers` array for a successful lookup with no availability; use an HTTP error for provider failures. TravelPilot filters by currency without converting rates and discards expired offers. Visa listings show service pricing only; verify entry eligibility and official requirements separately.

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:1344cfabbf4a1298425e15f13840841528ee7ba5d5518223f8ce06f7057bcbca -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:972f735e42005f925af2dc46c26419dafa58c07e6fc11b78d00e1a4ca1cfc898 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:b1c1ee3eae120d1c8861e5637794ce197cd50cde557f78697492576fb8fb7f92 -->

Booking and disruption status must be entered by the traveler. The optional **Trip forecast** uses [Open-Meteo](https://open-meteo.com/) location search and daily forecasts. Searching sends the entered place name to Open-Meteo; choosing a result sends its coordinates. Forecasts cover up to 16 days, are shown only where they overlap trip dates, and expire after 30 minutes. A fresh forecast is included in the AI trip summary. Changing the destination clears the selected forecast location. Forecasts are estimates, not live observations; check conditions and routes before travel. The free Open-Meteo endpoints used here are for non-commercial use; see its [terms](https://open-meteo.com/en/terms) for commercial use.

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->
