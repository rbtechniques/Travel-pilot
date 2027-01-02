<!-- coderabbit-ai-generated:v1 -->

# InfinityFree PHP and MySQL setup

The PHP deployment saves account details and an optional copy of your trips and profile in MySQL. It requires PHP 8 or later with PDO MySQL and cURL. The Node deployment remains available separately. PHP accounts are separate from the existing Node accounts; create a new account on the PHP site. The PHP signup password must be 8–72 bytes.

1. Create a MySQL database in the InfinityFree control panel. Note the MySQL hostname, database name, username and password shown there.
2. Open phpMyAdmin, select that database, open **SQL**, and run the complete contents of `php/schema.sql`. Do not create a database through the SQL editor; use the database provided by InfinityFree.
3. Upload the app files to your site's `htdocs` directory. <!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:69bf3c159b77b9d5813e8e8b79141c679dec3104f71f86bf225256220ceed369 -->

Include `index.php`, `index.html`, `api.php`, `styles.css`, the browser JavaScript files, the `php/` directory, and `.htaccess`.

<!-- /coderabbit-ai-generated:v1 --> Open the site's `index.php` (or its directory). The PHP entry point chooses the PHP API; opening `index.html` directly uses the Node API instead.
4. Copy `php/config.example.php` to `travelpilot-config.php` in the directory **above** `htdocs` (not in the public web directory). Edit the copy with the MySQL hostname, database name, username and password from the control panel. Do not paste credentials into SQL or share them in chat.
5. Enable HTTPS for the site. Sign up with an email, password and supported image-provider key. Open **Account**, then **Save to cloud** to copy this browser's trips and profile to your account. On another device, sign in to the same account and select **Load from cloud**. Both actions ask for confirmation before replacing data. Cloud saves are manual; repeat Save after edits. A conflicting cloud save is rejected and can be retried after reviewing the latest copy. Export individual trip backups before replacing local data.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:d7d9e8aff3d28e450858a8b9b802c1158ce4cdb0e391c43cfc6531c8ce8266ce -->

The PHP app stores a salted password hash in MySQL. Image-provider keys are kept in PHP's server-side session storage, not in MySQL or trip backups, and must be entered again after the session ends. PHP session files are managed by the host and sessions may expire before eight hours. The provider receives destination searches; provider billing and data policies apply. PHP requires outbound HTTPS access to image and AI providers. The optional server-wide OpenAI access-code mode can be configured by adding `openai_api_key` and `ai_access_code` entries to the private config; OpenAI, Anthropic, and Gemini keys entered at login or signup are also available in Profile on that page until sign out or reload. Choose Use AI to use one for the assistant; personal provider keys can also be entered in Profile. Never publish the private config.

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:4d255e6079e7dc1d0f4d7b176fdd541671aab2cb53ec306b825f49e9c134bee7 -->

Existing local browser data is left in place until you confirm loading a cloud copy. Cloud data is tied to the PHP account and does not migrate Node account passwords. This deployment has not been tested on a live InfinityFree account; confirm that its PHP extensions and outbound provider connections are available.

## Live inventory on the PHP site

The PHP site uses the same always-on Node inventory worker as the Node app. Deploy the worker with a persistent disk, HTTPS, and at least one supplier configured as described in [Live inventory and price watches](../README.md#live-inventory-and-price-watches). Keep the worker running for scheduled checks; no cron job or MySQL migration is needed on the PHP host.

1. Create a long random secret (32–256 printable ASCII characters without spaces). Set it as `TRAVELPILOT_INVENTORY_BRIDGE_TOKEN` on the Node worker.
2. In the private PHP config outside `htdocs`, set `inventory_url` to the worker's HTTPS origin, `inventory_token` to the same secret, and `inventory_site` to a stable identifier for this PHP installation (1–50 lowercase letters, digits or hyphens). Keep the site identifier unchanged to preserve access to saved watches. Share the worker and secret only with PHP installations you control; use a different identifier for each installation.
3. Confirm your PHP host allows outbound HTTPS to the worker. Signed-in travelers can then open **Live inventory & price watches**. A PHP account’s watches are separate from its trip backup and from any Node account.

<!-- /coderabbit-ai-generated:v1 -->
