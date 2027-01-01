<!-- coderabbit-ai-generated:v1 -->

# TravelPilot

A local trip planning dashboard for building and adjusting an itinerary.

## Run

Requires Node.js 18 or later. Run `npm start` and open `http://localhost:3000`. Run `npm test` for the planner tests. No dependencies or API keys are required.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:27f24f954164a942fd138b05afb63945d830af09a4441c70b35ca4b9460bc9fe -->

Trip data is stored in the browser's local storage. Edit trip details to rebuild suggestions, add and edit activities, and use **Change plan** to remove an activity or replace it with its saved backup. Edited suggestions are retained during rebuilds. Move or remove custom activities on affected days before shortening a trip.

The dashboard includes a packing checklist, a downloadable text itinerary, and daily estimates. The daily estimate assigns accommodation to each night and transportation to the first day, so the daily amounts add up to the trip total. Unknown costs are excluded.

<!-- /coderabbit-ai-generated:v1 -->

## Planning assumptions

The Lisbon itinerary uses a small built-in sample catalog. Other destinations get generic prompts to customize. Times, location groupings, travel durations, and prices are planning estimates; check opening hours, routes, prices, and availability before booking. Amounts are in USD, and unknown activity costs are excluded from totals.

The assistant answers a limited set of questions using local rules and the saved itinerary. It does not call an AI model or monitor live bookings, weather, or disruptions. Changes must be entered by the traveler.
