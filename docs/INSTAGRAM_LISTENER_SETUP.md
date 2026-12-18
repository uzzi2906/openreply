# OpenReply: Instagram Listener Setup Log (2026-12-17/18)

> NO SECRETS IN THIS FILE. Tokens, keys and passwords live only in the places listed under "Where secrets live".

## What it does
Comment keyword `guide` on an official.uzair29 post -> server sends a DM with a link. Optional follow gate: the DM asks the person to follow, then tap "I'm following"; the link is sent only when Instagram confirms the follow.

## IDs (not secret)
- Meta app: OpenReply
- Business ID: 1280534371804404
- Facebook Page: Uzair.Titus, ID 1280530958471412
- Instagram business account ID: 17841419848005811
- Instagram username: official.uzair@29 (the @ is part of the real username)
- Server: Oracle VM `openreply-worker`, user `opc`, IP 92.4.142.179, SSH key on PC at `$HOME\.ssh\oracle.key`
- Listener: systemd service `listener`, health at `localhost:8788/health`
- Code on server: `~/publisher/src/listener.mjs`, setup script `~/publisher/scripts/setup.mjs`, env file `/etc/publisher.env`
- DB: Supabase (table `reply_rules`, column `follow_gate`)

## Where secrets live (never commit)
- Page access token: saved in Supabase by `setup.mjs`
- Meta app secret, STORE_KEY, Supabase service key, Cloudflare tunnel token: `/etc/publisher.env` and the provider dashboards
- ROTATE (they were exposed in a chat): 1) Meta app secret, 2) STORE_KEY, 3) Supabase service key, 4) Cloudflare tunnel token

## Setup steps that worked
1. Graph API Explorer, GET: `1280534371804404/instagram_business_accounts?fields=id,username`
2. SSH in (PowerShell on PC): `ssh -i $HOME\.ssh\oracle.key opc@92.4.142.179`
3. On server: `sudo bash -c 'set -a; . /etc/publisher.env; set +a; cd /home/opc/publisher && node scripts/setup.mjs'`
   - Business account ID, username, hidden Page token, keyword `guide`, DM text `Hey {username}, here is your link!`, link `https://sovrant.studio`, public reply empty, require follow `y`
4. Subscribe webhooks. In Explorer, POST: `17841419848005811/subscribed_apps?subscribed_fields=comments,messages,messaging_postbacks` -> `{"success": true}`
5. Test: comment `guide` from a DIFFERENT account (own-account comments are ignored).
6. Follow gate on, in Supabase SQL editor: `update reply_rules set follow_gate = true where 'guide' = any(keywords);`

## Follow lock fix
Code was fail-open (unknown follow status still sent the link). Changed to fail closed with `strictFollow`: link goes out only when Instagram returns `is_user_follow_business = true`. Updated `listener.mjs` uploaded with scp from PC (`scp -i $HOME\.ssh\oracle.key $HOME\Downloads\listener.mjs opc@92.4.142.179:~/publisher/src/`) then `sudo systemctl restart listener`.

## Errors and meaning
- `(#100) The page is not linked to an Instagram account...`: follow check needs a PAGE token. Fix: app dashboard > Instagram API setup with Facebook login > add required messaging permissions (pages_show_list, pages_read_engagement). Explorer: tick both, Generate Access Token, pick Page + Instagram, set "User or Page" to Uzair.Titus, copy token, rerun setup.mjs.
- `Error validating access token: Session has expired (code 190)`: Explorer token expired (about 1 hour). Generate a new Page token and rerun setup.mjs, then `sudo systemctl restart listener`.
- `events` goes up but `sent` stays 0: read the `errors` array in `/health`.
- `events` stays 0: webhook not reaching the server; resubscribe (step 4).
- `sudo` disabled / `curl` asks for Uri: you are in PowerShell on the PC, not on the server. Server prompt is `[opc@openreply-worker ~]$`.
- ssh `Unknown error` / `Connection aborted`: flaky Wi-Fi. Use `ssh -o ServerAliveInterval=15 -o ConnectTimeout=20 ...`, a phone hotspot, or the Oracle console connection.
- Running `ssh` from inside the server fails with permission denied; it only works from the PC.

## Status (2026-12-18)
- DM send works; follow lock works (re-asks until confirmed).
- Follow check blocked by expired Explorer token. Needs fresh Page token via setup.mjs.
- Old OpenReply on Vercel may send a duplicate "quick favor" DM; check it is off.

## TODO
- Get a long-lived Page token (Explorer tokens expire in hours): exchange for a long-lived user token, then request the Page token from it (never expires).
- Rotate the exposed secrets listed above.
- Shorten the follow re-check delay (currently 20s then 40s).
