<!-- coderabbit-ai-generated:v1 -->

# Pilot operations

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:948cd6712aac3346e879889d13732cf506cb3b9af2c7357888d165c307296a71 -->

Open **Team tools** and choose a task. Check documents and create briefings on this device. For flight checks, quotes, reviews, and measurements, sign in and enter your staff access code.

<!-- /coderabbit-ai-generated:v1 -->

## Staff workflow

- **Disruptions:** Enter the airline flight number, origin and destination airport codes, departure date, and traveler count from the affected booking. Check immediately or watch the flight from the server. Delays and cancellations create cases with an affected traveler count, alternatives that exclude the disrupted flight, and a traveler message for review. Staff match the case to the real travelers in their booking system. The worker only checks the queue and records drafts. Staff confirm the supplier's terms and make booking changes or send messages in their own systems.
- **Quotes:** Paste email text to extract criteria on the device. Use labels such as `Service:`, `From:`, `Destination:`, `Date:`, `Return:`, `Travelers:`, and `Currency:`. Common one-line flight requests are supported. Confirm all fields and resolve conflicts before looking up inventory. The quote covers the submitted party in one currency.
- **Current rules:** Request an entry or closure check with country codes and a travel date. The source adapter must query the relevant authority for those criteria; country-only closure checks may need further location-specific verification. The case shows the source, check time and evidence cutoff. Use the cited authority to confirm the result.
- **Approvals:** Live prices and rebooking drafts require an independent reviewer. Request a separate decision for a price change, payment, refund or policy exception when needed. Use the case ID to link your external record. An approved decision is a record of sign-off; TravelPilot does not transact. Reviewers verify evidence and select the exact offer before approval. If an offer or flight check expires, rerun the lookup and request a new review.
- **Document checks:** Use an English PNG, JPEG or WebP image up to 10 MB, or paste extracted text. The browser checks TD3 passport MRZ, machine-readable visas (MRV-A/MRV-B), and labeled booking/visa text such as `Passenger: …` or `Valid until: YYYY-MM-DD`. Expect human review of eligibility, OCR errors, differing names or expiry flags. Passport numbers, raw OCR and ticket names do not appear in the check results or team queue. Close the document panel and use **Clear document** on shared devices.
- **Briefings:** Paste supplier contract text to extract relevant clauses with line numbers. Include the current trip schedule and select relevant cases for a downloadable staff draft. A pack includes approved fares or verified rule summaries only while their evidence is current. Review contract excerpts in context and check the draft before distributing it. Downloads are ordinary local files and can contain the contract excerpts and trip information you include.

If a source, region check, citation, or offer cannot be verified, use the escalated case to route the issue to a supervisor and check the supplier, airline or official authority manually. The queue shows the most recent 100 cases and audit events. Each source attempt has a linked start and result event, using a case ID and a staff identifier instead of a request body. A start without a result can indicate an interrupted request. Scheduled monitoring is in-app only. The worker takes one due flight every 30 seconds and schedules each flight about 15 minutes after its last attempt. Repeated identical statuses on the same monitor do not create duplicate cases. Monitors check flights through their submitted UTC calendar date; review the airline for disruptions continuing into a later day.

## Pilot setup

1. Run `npm ci` and `npm start` on one always-on Node worker, with HTTPS for staff traffic. Use a persistent private `TRAVELPILOT_OPS_DIR` in the approved region (default: `~/.travelpilot/ops`). Run only one worker against that directory. Records are visible to the configured pilot team. The store retains up to 90 days; pruning is committed on its next successful write. Restrict file and backup access, and apply your retention policy to backups.
2. Set `TRAVELPILOT_OPS_REGION` to your region label (for example, `region-a`). Set `TRAVELPILOT_OPS_MEMBERS` to a JSON object keyed by existing lowercase TravelPilot account emails. Each entry has `role` (`agent` or `reviewer`) and a unique randomly generated private `code` (32–256 printable nonspace characters). Provision at least two staff members, including a reviewer. Deliver codes independently through your approved staff channel and rotate them if access changes. The code is held only in page memory while the workspace is open; lock it before sharing the device.
3. Configure trusted adapters with `TRAVELPILOT_OPS_<KIND>_URL` (a fixed HTTPS endpoint), `TRAVELPILOT_OPS_<KIND>_REGION` (must match the pilot region exactly), `TRAVELPILOT_OPS_<KIND>_CITATION_ORIGINS` (comma-separated authority or supplier HTTPS origins), and optional `TRAVELPILOT_OPS_<KIND>_TOKEN` (restricted to that adapter's read-only lookups). Kinds are `STATUS`, `INVENTORY`, and `RULES`. Set `TRAVELPILOT_OPS_APPROVED_SUPPLIERS` to comma-separated inventory supplier IDs. This inventory approval list is separate from the existing price watch configuration. Keep the deployment, storage, adapters, backups and network egress in the allowed region. Region matching in the app enforces configuration; it cannot determine where a remote operator actually processes data.
4. For PHP hosting, deploy the same UI files plus `ops-ui.js`, `ops-local.js` and `php/ops.php`. Run `npm ci && npm run prepare:ocr` locally and upload the generated `ops-ocr-assets/` directory as static files; preserve the raw gzip language data. Set `ops_url` (the Node worker's HTTPS origin) and `ops_token` (a separate 32–256 character private bridge token) in the private PHP config. Set the same bridge secret as `TRAVELPILOT_OPS_BRIDGE_TOKEN` on Node. Keep host and worker in the required region. The PHP bridge derives staff identity from the session and passes the separate staff code. Node serves OCR assets directly from installed packages.

The browser loads the OCR runtime and English language model from TravelPilot. Images and document text stay on the device and are not included in trip backups, supplier requests, or the audit log. Email/contract text also stays on the device. The adapters get only travel search criteria, never booking references, document data, traveler names, or email text. Do not put credentials or identifiers in adapter return values or citation URLs. Use public source URLs that staff can open directly.

## Adapter contract

TravelPilot sends JSON `POST` over HTTPS. Every successful reply must include `criteria` matching the request and `observedAt` (UTC timestamp for the actual lookup). The adapter must fetch current data and return an HTTP error when it cannot verify it. Responses with stale evidence, altered criteria, or citations outside approved origins do not produce actionable drafts. All dates are `YYYY-MM-DD`; timestamps use UTC with a trailing `Z`.

| Kind | Request | Result, in addition to `criteria` and `observedAt` |
| --- | --- | --- |
| Status | `flight`, `origin`, `destination`, `start` | `status`: `scheduled`, `on_time`, `delayed`, `cancelled`, `departed` or `arrived`. Supply positive integer `delayMinutes` for `delayed`; include `citation`. Evidence lasts up to 10 minutes. |
| Inventory | `category`, `destination`, `start`, `party` (1–99), `currency`; flight adds `origin`, optional `end`, and `excludeFlight` for alternatives. Hotel adds `end`; transfer adds `origin`, `pickupTime`; visa adds `nationality`. Locations use three-letter codes except visa country codes. | `offers`: up to 100 entries with `supplier`, `currency`, nonnegative `amount` (up to three decimals), `availability` (`firm` or `indicative`), `expiresAt`, and `citation`. Flights also require `departsAt` and `flights` (all segment flight numbers). Return only matching itineraries and prices for the full party, with taxes and mandatory fees included. |
| Rules | `topic` (`entry` or `closures`), `destination` (country), `start`, and `nationality` (country) for entry. | Plain-text `summary` (up to 600 characters) based on a current authority lookup, and `citation`. Evidence lasts up to 60 minutes. |

Inventory evidence expires at the earliest of departure, provider expiry, or 15 minutes after observation. The offer score starts at 80 after source, criteria, currency and expiry checks. A firm offer adds 10 points; five minutes of remaining validity at lookup adds 10 points. Set `TRAVELPILOT_OPS_MIN_CONFIDENCE` to an integer from 80 to 100 (default 90). This is a rule-based evidence score. Independent review is required at every score. Use a stricter threshold when contact or downstream processing takes longer.

## Measure the pilot

Record manual baseline samples before or during the pilot and use the same definition of active handle time for pilot cases. The dashboard compares the last 90 days and displays sample counts. With no samples, it shows “No samples.”

- **Handle time:** Staff enter time actively spent handling the case, in seconds.
- **Quote accuracy:** The approved draft amount must exactly equal the confirmed supplier total in the same currency. Record the actual amount even when it differs.
- **Rebooking speed:** Record completion when the external rebooking is done. The pilot records elapsed time since the disruption case was created. Use the same start and finish points for baseline samples.
- **Unsupported claims:** Staff assess drafts for unsupported factual claims, and the rate uses recorded reviews as its denominator.
- **Escalation:** Counts cases marked for manual review, pending offers with expired evidence, and staff-reported escalations. Use one measurement per reviewed case.

Verify your actual adapters, escalation ownership and team procedures in your own pilot environment before using real traveler data.
