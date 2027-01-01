<!-- coderabbit-ai-generated:v1 -->

# TravelPilot

A local trip planning dashboard for building and adjusting an itinerary.

## Run

Requires Node.js 18 or later. Run `npm start` and open `http://localhost:3000`. Run `npm test` for the planner tests. No dependencies or API keys are required.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:27f24f954164a942fd138b05afb63945d830af09a4441c70b35ca4b9460bc9fe -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:e106b10a6c18e4d3b24a3afce85443b4ca164514498df4cfcfc1e436e7b2bea8 -->

Trip data is stored in the browser's local storage. Edit trip details or choose **Rebuild suggestions** to refresh suggestions around added and edited activities, which stay in place. The planner reserves their known costs, uses estimated travel times and opening hours, and reports suggestions that did not fit. Unknown costs remain excluded. An explicit rebuild can be undone until another change or reload. Use **Change plan** to remove an activity or replace it with its saved backup. Move or remove custom activities on affected days before shortening a trip.

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:f4610d26b3146b41b8ee07f54dcd672ce53b26a7f7ed6f57f596398239880d0b -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:dee6772d7a2ee891da4889fbc1770a1349af522f009f5e89505d6e3a48b95f11 -->

The dashboard includes a packing checklist, a downloadable text itinerary, daily estimates, and a spending log. The daily estimate assigns accommodation to each night and transportation to the first day, so the daily amounts add up to the trip total. Unknown costs are excluded. Actual expenses are recorded separately and do not change estimated costs.

Use the booking hub to manually track transport, stays, and activities. Linking an activity keeps it in place during rebuilds. Cancelled bookings and missing or mismatched activity links appear as alerts; review the plan and mark cancellations resolved yourself. Bookings and their linked activities keep their calendar dates when the trip start changes. Booking details do not change budget estimates. The JSON backup includes booking references and notes; the text itinerary omits them.

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:e5c501af19f46dd2629a9a5185cbe837b5a3ad3e82419c4bdd2df08131bf7edc -->

Use **Delay** on an activity to preview changes to later stops. The preview respects estimated travel times and known opening hours, and only applies changes when confirmed. These times and hours are estimates, so verify availability yourself. Logged expenses on days outside a shorter trip must be removed before shortening it.

In the activity editor, **Find available times** suggests gaps between 09:00 and 20:00 with a 15-minute travel buffer. Verify opening hours and routes yourself. **Trip files** exports a text itinerary, an iCalendar file, or a JSON backup. Calendar events use floating destination-local times; check your calendar application's timezone handling. The JSON backup includes the trip, expenses, and packing list. Restoring a validated backup replaces the trip in this browser after confirmation; backups are limited to 2 MB.

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

<!-- /coderabbit-ai-generated:v1 -->

## Planning assumptions

The Lisbon itinerary uses a small built-in sample catalog. Other destinations get generic prompts to customize. Times, location groupings, travel durations, and prices are planning estimates; check opening hours, routes, prices, and availability before booking. Amounts are in USD, and unknown activity costs are excluded from totals.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:7f47b687bdbf5c5476fdccd4299b4fa25db221914a6303ee5e2e6f03c31dc58a -->

The assistant answers a limited set of questions using local rules and the saved itinerary. Ask for a duration, day, and optionally a time to check a potential activity; checks use a 15-minute travel buffer and do not verify opening hours or actual routes. Set the trip timezone in Edit trip using an IANA name such as `Europe/Lisbon`. Today and tomorrow use that timezone; a blank value uses the device timezone. Changing the timezone keeps existing clock times as entered. Calendar exports remain floating local times, so check your calendar's timezone handling. The assistant does not call an AI model or monitor live bookings, weather, or disruptions. Changes must be entered by the traveler.

<!-- /coderabbit-ai-generated:v1 -->
