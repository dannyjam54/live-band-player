# Live Band Player — shared six-digit PIN edition

This edition keeps the audio bucket private and puts all library operations behind a Supabase Edge Function. There are no individual accounts. Everyone uses one shared six-digit PIN.

## What the PIN protects
- The website asks for a six-digit PIN.
- A successful check issues a signed session token, remembered on that device for 30 days.
- Five incorrect attempts from the same IP within a 15-minute window trigger a 15-minute lockout.
- The Edge Function checks the session before listing tracks, creating upload permissions, issuing short-lived audio links, changing BPM/order, or deleting tracks.
- Audio links expire after one hour. Uploads use one-time signed upload permissions.
- The PIN and session-signing secret are server-side Supabase secrets. They are not included in GitHub or browser JavaScript.

## 1. Create / prepare the Supabase project
1. Open https://supabase.com/dashboard and select your project.
2. In **Project Settings → API**, copy the Project URL and the public anon/publishable key.
3. Do not put a service-role or secret key in `config.js` or GitHub.

## 2. Apply the database and storage setup
1. In Supabase, open **SQL Editor → New query**.
2. Paste the complete contents of `schema.sql` and run it.
3. The `backing-tracks` bucket is made **private**. The browser no longer has direct table or bucket permissions; the Edge Function uses the service role server-side.

If you previously ran the public-library SQL, this script changes the bucket to private and removes the known public/authenticated policies from earlier versions.

## 3. Configure the website
Edit `config.js` and replace the placeholders:
- `SUPABASE_URL` with your Project URL.
- `SUPABASE_ANON_KEY` with your public anon/publishable key.
- Leave the bucket and function names unchanged.

The public key is designed to be visible in the browser. Never use a service-role/secret key here.

## 4. Install / use the Supabase CLI
From the extracted project folder, open PowerShell or a terminal. If you do not already have the Supabase CLI, use the official instructions: https://supabase.com/docs/guides/cli

Run:

```powershell
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
```

The project ref is the short ID in your Supabase Project URL, for example the part before `.supabase.co`.

## 5. Set your private PIN and session secret
Choose your own six-digit PIN. Do not send it to anyone or commit it to GitHub. In PowerShell, generate a strong session-signing secret and set both secrets (replace `654321` with your own PIN):

```powershell
$bytes = New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
$secret = [Convert]::ToBase64String($bytes)
npx supabase secrets set ACCESS_PIN=654321 SESSION_SECRET="$secret"
```

The PIN above is only an example. Use your own six digits. Supabase supplies the service-role key to the Edge Function automatically; do not copy it into the website.

## 6. Deploy the PIN gate
From the same project folder, run:

```powershell
npx supabase functions deploy band-gate
```

The included `supabase/config.toml` disables Supabase's normal JWT check for this one function because it validates the app's own signed PIN session token. All data operations inside it are checked server-side.

## 7. Publish the website on GitHub Pages
Upload the contents of this package (not the outer folder) into the root of your GitHub repository. Make sure `index.html`, `app.js`, `config.js`, `styles.css`, `schema.sql`, `SETUP.md`, `manifest.webmanifest`, `service-worker.js`, `icon.svg`, and the `supabase` folder are included.

In GitHub: **Settings → Pages → Deploy from a branch → main → /(root) → Save**. Open the HTTPS Pages address.

## Changing the PIN later
In Supabase Edge Function secrets, change `ACCESS_PIN` to the new six-digit value **and rotate `SESSION_SECRET` at the same time**. Rotating both invalidates all previously issued sessions. Existing sessions otherwise remain valid until their 30-day expiry.

## Notes
- Anyone who knows the PIN can upload, change BPM, reorder, and delete tracks for the whole band.
- This is shared access, not individual identity: actions are not attributed to a named band member.
- Keep original MP3 backups. A PIN does not prevent an authorised band member from deleting the library.
- The Edge Function issues one-hour signed playback URLs. They are temporary links, not permanent public URLs.
- The upload path uses signed uploads, so typical 10 MB MP3s do not need to be sent through the Edge Function itself.
- Internet access is required. The app shell may be cached, but the cloud audio is not available offline.
- iOS Safari may suspend audio when the device locks or the browser is backgrounded. Test on the actual gig device.
