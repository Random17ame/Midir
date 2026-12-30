# Optional temporary report sharing

## First-time setup (browser only)

1. **Create a Cloudflare account.**
   - Open the [Cloudflare Dashboard](https://dash.cloudflare.com/).
   - Create a free Cloudflare account or sign in to an existing account.

   *Choose your account name carefully, as it may appear in your generated share links.*

2. **Create storage for your reports.**
   - In the sidebar, navigate to **Storage & databases → R2 Object Storage**.
   - If prompted, activate R2 and complete the billing setup.

     *Under normal usage, even several links a week should remain within the free monthly allowance. Excessive storage or traffic may incur charges.*

   - Click **Create Bucket**.
   - Enter `exports` as the bucket name (or choose your own name).
   - Select **Standard** storage and leave the location on Automatic.
   - Click **Create Bucket**.
   - Leave public access disabled.

3. **Create your Worker.**
   - In the sidebar, navigate to **Compute → Workers & Pages**.
   - Click **Create application**.
   - Select **Hello World**.
   - Name your Worker `share-links` (or choose your own name).
   - Click **Deploy**.

4. **Install Midir's sharing code.**
   - In Midir, open **Settings → Share Links**, and click **Copy Worker Code**. If using the downloaded setup ZIP instead, open `worker.mjs` in a text editor and copy its entire contents (do not execute it).
   - Return to Cloudflare and navigate to **Compute → Workers & Pages → share-links** (or your chosen Worker name).
   - Click **Edit code** in the upper-right corner.
   - Click inside the code editor and press **Ctrl+A**, followed by **Ctrl+V** (Cmd+A and Cmd+V on macOS).
   - Click **Deploy**.

5. **Connect your storage.**
   - Navigate to **Compute → Workers & Pages → share-links**.
   - On the **Overview** page, locate the **Bindings** section.
   - Click **Add a binding**.
   - Select **R2 bucket**.
   - Enter the following:

     | Setting | Value |
     |---|---|
     | Variable name | `REPORTS` |
     | R2 bucket | `exports` (or the bucket created in Step 2) |

   - Save and deploy your changes.

6. **Create your private upload key.**
   - Return to Midir.
   - Click **Generate Upload Key**, then **Copy Upload Key** below the instructions.
   - Return to Cloudflare and navigate to **Compute → Workers & Pages → share-links → Settings**.
   - Find **Variables and Secrets** and click **Add**.
   - Enter the following:

     | Setting | Value |
     |---|---|
     | Type | Secret |
     | Variable name | `UPLOAD_KEY` |
     | Value | Paste your copied key |

   - Click **Deploy**.

   *Keep this key private. It prevents unauthorized uploads to your storage.*

7. **Enable automatic cleanup.**
   - Navigate to **Compute → Workers & Pages → share-links → Settings**.
   - Find **Triggers** or **Trigger Events**.
   - Add a **Cron Trigger**.
   - Enter the following schedule: `15 * * * *`
   - Save your changes.

   *This automatically removes expired reports every hour.*

8. **Connect Midir to Cloudflare.**
   - Navigate to **Compute → Workers & Pages → share-links**.
   - On the **Overview** page, copy the website address displayed near the top (not a preview URL). It should look similar to `https://share-links.example.workers.dev`.
   - Return to Midir and paste this address into **Service URL**.
   - Click **Save**, then **Test Connection**.
   - Once connected successfully, try sharing a saved session.

**Already connected?** If a Worker code update is needed, repeat Step 4 using your existing Worker. Keep your existing storage, binding and upload key.

The storage and Worker names are only suggestions. If you choose different names, select those when following the steps. Only `REPORTS` and `UPLOAD_KEY` must match exactly.

[Storage pricing](https://developers.cloudflare.com/r2/pricing/) · [Worker pricing](https://developers.cloudflare.com/workers/platform/pricing/). Free allowances are not a hard spending limit. 

No terminal, GitHub, AI onboarding or programming is needed for these browser steps. Use Midir on the capture computer via localhost. Never paste the upload key into the Worker source, enable a public R2 URL, or enter R2 API credentials into Midir. The generated upload key must match the Worker secret. Links enforce expiry even if the cleanup trigger has not yet run; the trigger reclaims storage. The default cap of 100 active reports needs no setting; optionally set the text variable `MAX_REPORTS` to a lower positive integer.

This service belongs to the individual Midir user and remains available after upload without a running capture computer. It serves standalone session and leaderboard/TS Burstboard HTML unchanged, or multiple session reports from a single batch ZIP. ZIP and CSV sharing remain available through Discord or local downloads; CSV is not hosted.

Official Cloudflare resources: [Worker creation](https://developers.cloudflare.com/workers/versions-and-deployments/gradual-deployments/#via-the-cloudflare-dashboard), [R2 storage](https://developers.cloudflare.com/r2/get-started/workers-api/), [bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/), [secrets](https://developers.cloudflare.com/workers/configuration/secrets/), [cron triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/).

## Remove your username from share URLs

The middle label in a `worker.account-subdomain.workers.dev` URL is the account-wide Workers subdomain. In Cloudflare → Compute → Workers & Pages, select Change next to Your subdomain and choose an available neutral label. This changes the default address of all Workers in that account; existing links may stop working. Pages project addresses are separate. Keep the same Worker, private bucket and upload key. In Midir update Service URL, re-enter the existing upload key (required when the URL changes), then Save and Test connection. Existing reports can be listed again at the new address. See [Cloudflare workers.dev configuration](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/). Custom domains are not accepted by this release of Midir; no domain purchase is needed.

## Batch Share Links

In Batch Export select sessions and optionally Split Report, then **Create Share Link**. The share dialog shows the count of reports prepared; choose an expiration and upload. The landing page lists each individual report for selection, displays it in the same isolated viewer, and offers **Download HTML** for the selection and **Download All (ZIP)** for the exact original Companion-compatible session bundle. A link counts as one active report, and expiration or revocation applies to the entire batch. Limits: 48 MiB compressed archive, 500 HTML files, 48 MiB uncompressed per HTML. If any source session was skipped, Midir displays that count before upload; verify the selected reports.

**Existing deployment upgrade:** Midir Settings → Share Links → open setup instructions → **Copy Worker Code**. In Cloudflare, edit the existing Worker, replace its code and Deploy; retain its existing URL, `REPORTS` R2 binding, `UPLOAD_KEY` secret and cron trigger. Do not run the new-install scripts (which rotate the key). Test connection should say batch links are available (service v2). Existing single HTML links are unchanged; older Workers still support single links. No changes to the Companion bundle contract. This release has not been deployed to your Cloudflare account.

## First report and troubleshooting

Export a non-private saved-session or leaderboard comparison and choose **Create Share Link**. Select 24 hours, 7 days or 30 days; upload and copy the URL. Open it in a browser to verify viewing and downloading, then paste it into a Discord DM or other message. The link has a compact title/clear/participant preview when the messaging client fetches Open Graph metadata. It is not a screenshot or an interactive Discord embed. Discord controls preview caching and display. Recipients can download the exact original HTML from the small Download Report control; downloaded reports remain usable after expiration.

If Test connection fails, verify the production URL, deployed code and matching `UPLOAD_KEY` secret. If uploading fails after a successful test, verify that the `REPORTS` R2 binding points to the private bucket, and that the report fits the size limit. A plain “Report not found” at the Worker root is normal; use Midir's Test connection. Confirm the cleanup trigger is listed in Cloudflare; changes may take up to 15 minutes to propagate. Existing deployments need no new key, bucket or Worker; batch sharing requires the code upgrade above.

## Optional command-line setup

For users who prefer Wrangler automation, the original `setup.ps1` (Windows) and `setup.sh` (macOS/Linux) scripts remain in the deployment ZIP. Install a supported [Node.js LTS](https://nodejs.org/) first. In the extracted folder run `powershell -ExecutionPolicy Bypass -File .\setup.ps1` or `sh setup.sh`. Authorize the intended account. After the browser opens, return to the terminal and wait for the deployment and secret-installation commands to finish; copy the printed Worker URL and upload key into Midir. Ignore unrelated Cloudflare AI onboarding. These scripts are for new deployments; rerunning them rotates the key. The optional CLI scripts continue to use the existing defaults from `wrangler.toml` rather than the suggested browser-only names. If R2 provisioning fails, create the private bucket named in `wrangler.toml` first. Do not rerun against an existing working deployment just to update these instructions.

## Privacy and management

Anyone with the URL can access or download the entire report until expiry or revocation. Names and embedded evidence are included. Local Private display masking is not anonymization, so Midir does not offer hosted Private session exports. Split scopes retain their existing evidence contract. Confirm consent before sharing. On the host, open Settings → Share Links to automatically load all active links for the configured service, including earlier uploads and bot-created reports. Search, copy, open or revoke links; expired entries disappear and Refresh rechecks Cloudflare. New uploads through Midir retain their original filename in local metadata; older or directly uploaded reports may display only the service title. Copy an existing link instead of re-exporting; explicit new uploads are not deduplicated. A code redeployment is required only to enable new batch links. Revocation cannot recall previously downloaded reports or cached previews. Disconnecting removes local service settings but does not revoke existing links.

The Worker keeps the bucket private, uses random 192-bit report IDs, requires an upload key for administrative routes, rejects uploads other than HTML or validated Midir ZIP bundles and oversized uploads, serves an isolated sandboxed HTML iframe without same-origin privileges, and denies expired view/download requests even before hourly cleanup deletes the object. Default limits are 48 MiB per upload and 100 active links; the active count is a best-effort cap, not a billing guarantee. The service does not create public listings or automatically upload combat data. The `MAX_REPORTS` variable can be lowered before deployment. Monitor actual Cloudflare usage. Deleting the Worker alone does not delete R2 data; revoke active reports and remove the dedicated bucket if retiring the service.

Developer test: `node worker.test.mjs` in the service package exercises the Worker against an in-memory R2 mock. A real Cloudflare deployment and browser/Discord end-to-end test are separate validation steps.
