# Customer accounts, card payments and automatic publishing

This folder holds the parts of the site that run on servers. The website itself stays plain files.

| Piece | Where it runs | What it does |
| --- | --- | --- |
| `supabase/migrations/0001_sites.sql` | Supabase project **site-builder** (already applied) | Customer accounts and one row per customer site: design, published page, address, own domain and plan. Customers can only see and change their own sites, and can never change their own plan. |
| `supabase/migrations/0003_free_plan.sql` | Supabase (run once, see "Free plan" below) | The Free plan: a free site can go online at its free address with a starter design and a small badge. The limits live in `free_limits()` and are checked by the database, so they hold for the website and the app alike. |
| `supabase/migrations/0004_integrations.sql` | Supabase (run once, see "Integrations" below) | Integrations customers switch on for their own site, the Pro tier, and the contact form inbox. Decides which integrations each plan includes (`site_addons()`), so nothing can be unlocked from the browser. |
| `supabase/migrations/0005_download_owned_only.sql` | Supabase (run once, **after** the website update that goes with it is live) | Downloading a site is only for sites bought outright (Owned). Customers can no longer read the published page from the database directly; the download comes from `site_download()`, which checks the plan on the server. |
| `supabase/migrations/0006_keep_owned_and_new_address.sql` | Supabase (run once, see "Update of December 2026") | A site bought outright stays downloadable when a later monthly plan ends, and the free badge links to the real website address. |
| `supabase/migrations/0007_safety.sql` | Supabase (run once, see "Safety") | Keeps scam pages off customer sites: blocks look-alike addresses, holds pages that ask for passwords or payment details, limits brand-new accounts, and only serves sites that passed review. |
| `supabase/migrations/0008_quotes.sql` | Supabase (run once, see "Custom quotes") | Quote requests from "Get a quote" and the priced quotes you send to studio clients. Private: only the functions can read them. |
| `supabase/functions/quotes` | Supabase Edge Function (deploy once) | Receives "Get a quote" requests from the website and the app and emails you, lets your own account build and send quotes, and runs the client's quote page (view, accept, decline). |
| `supabase/functions/safety` | Supabase Edge Function (deploy once) | Checks each newly published page's links with Google Safe Browsing and switches new free sites on, receives "Report this site", and emails you Approve / Take down buttons. |
| `supabase/functions/forms` | Supabase Edge Function (deploy once) | Receives contact form messages from customer sites, keeps out spam, saves them to the customer's inbox, emails the site owner about each new one, and on Pro passes them on to the customer's Zapier or webhook. |
| `supabase/functions/stripe` | Supabase Edge Function (already deployed) | All card payments. Opens Stripe's card checkout for every package and plan, switches a site's plan on after payment, opens Stripe's billing page, handles cancellations, and deletes a customer's account when they ask (cancelling their plans first). Prices are set in this file. |
| `cloudflare/worker.js` | Cloudflare Worker | Serves `<name>.seasidehavenllc.com` and connected customer domains. It only serves sites on an active plan, and adds the integrations each site has switched on as the page goes out. |

On the website: `account.html` (sign in), `dashboard.html` (the customer's sites), `assets/cloud.js` (accounts), `assets/pay.js` (checkout buttons), `paid.html` (where the phone app's checkout lands) and the editor's Publish button. The phone app is in `../app`.

## How it works for a customer

1. They design in the editor for free and press **Get my site**.
2. They create an account, pick a free address such as `joesbakery.seasidehavenllc.com`, and choose a plan. **Free** puts it online straight away at that address, if it uses one of the starter designs.
3. They pay by card, Apple Pay or Google Pay on Stripe's secure page, and the plan switches on by itself.
4. **Monthly:** they press **Publish** and the site is live within a minute. They can edit and publish again any time, change their address or connect their own domain in Settings, and change their card or cancel in Billing. Cancelling takes the site offline at the end of the paid month.
5. **Buy outright:** they press **Save for download** in the editor, then **Download** in their dashboard.

Studio packages (Launch, Business, Growth, Polish, Revamp, care plans) use the same checkout from the pricing pages, then land on the onboarding form.

## Setup (what is left)

### 1. Connect Stripe (2 minutes)
1. In Stripe, open Developers, [API keys](https://dashboard.stripe.com/apikeys), and copy the **Secret key**.
2. In Supabase, open [Edge Functions, Secrets](https://supabase.com/dashboard/project/sspihydntrcmdaxjxjnu/settings/functions), add a secret named `STRIPE_SECRET_KEY`, and paste the key.

That's all. There are no products or payment links to create: the prices are in `supabase/functions/stripe/index.ts`. The first checkout registers the Stripe webhook by itself, and the billing page is set up by itself the first time someone opens it. Until the key is in, every Buy button falls back to the quote form.

To test without real money, paste a `sk_test_` key first and pay with card `4242 4242 4242 4242`, then swap in the `sk_live_` key.

### 2. Move the domain's DNS to Cloudflare (free; the domain, website and email stay at IONOS)
1. In Cloudflare, **Add a domain**, enter `seasidehavenllc.com`, choose the **Free** plan. Cloudflare copies the existing records.
2. Check the list includes the **MX** records (email) and the current website's records.
3. In IONOS, Domains & SSL, seasidehavenllc.com, **Nameservers**, choose custom nameservers and paste Cloudflare's two.
4. Wait for Cloudflare's "active" email, usually within an hour.

### 3. Customer sites on Cloudflare
1. Workers & Pages, **Create**, Worker, paste in `cloudflare/worker.js`, Deploy. Under Settings, Variables add `SUPABASE_URL` = `https://sspihydntrcmdaxjxjnu.supabase.co`, `SUPABASE_KEY` = the publishable key from `assets/config.js`, `BASE_DOMAIN` = `seasidehavenllc.com`, `HOME_URL` = your website. Optional: `APPLE_TEAM_ID` = your 10-character Team ID (Apple Developer, Membership details). It lets the iPhone app fill in saved passwords; the Worker answers `https://app.seasidehavenllc.com/.well-known/apple-app-site-association` with it.
2. In DNS, add a **proxied** `AAAA` record named `*` pointing to `100::`. Records you already have (like `www`) keep working, because a named record always wins over `*`.
3. On the Worker, Settings, Domains & Routes, add the route `*.seasidehavenllc.com/*`.

Every new customer address now works the moment they publish, with no work from you.

### 4. Sign-in emails
Sign-up and password reset use a 6-digit code typed into the app or site, so nobody is sent to a browser. Supabase's default emails only hold a link, so the code has to be added to the templates. In Supabase, Authentication, Emails, Templates:

**Confirm signup**, subject `Your Seaside Haven Studios code`, body:

```html
<h2>Your Seaside Haven Studios code</h2>
<p>Enter this code in the app or on the website to finish creating your account:</p>
<p style="font-size:32px;font-weight:700;letter-spacing:6px">{{ .Token }}</p>
<p>Or <a href="{{ .ConfirmationURL }}">tap here to confirm your email</a>, then go back to the app.</p>
<p>The code expires in one hour. If you didn't sign up, you can ignore this email.</p>
```

**Reset password**, subject `Your Seaside Haven Studios password code`, body:

```html
<h2>Reset your Seaside Haven Studios password</h2>
<p>Enter this code in the app or on the website to choose a new password:</p>
<p style="font-size:32px;font-weight:700;letter-spacing:6px">{{ .Token }}</p>
<p>It expires in one hour. If you didn't ask for it, you can ignore this email.</p>
```

Under Authentication, Sign In / Providers, Email, keep **Email OTP Length** at 6.

Passwords for new accounts need at least 6 characters, a capital letter, a number and a special character. The app and site check this as people type. To have Supabase enforce it too, in the same Email settings set **Minimum password length** to 6 and **Password requirements** to "Lowercase, uppercase letters, digits and symbols" (Supabase has no option without lowercase, so this also asks for one lowercase letter. Almost every password has one; if not, the app explains what's missing).

In Supabase, Authentication, URL Configuration, set **Site URL** to your website and add `<your website>/*` under Redirect URLs. Before launch, add your own email sender under Authentication, Emails, SMTP Settings, because Supabase's built-in email only sends a few an hour. For Resend: host `smtp.resend.com`, port `465`, username `resend`, password = your Resend API key, sender email `hello@mail.seasidehavenllc.com`, sender name `Seaside Haven Studios`.

### 5. Customer domains (optional, later)
For customers who connect their own domain, turn on **SSL for SaaS / Custom Hostnames** for the zone (first 100 hostnames are free), set the fallback origin to any address on the domain, and route the Worker to it. Each customer domain is then added as a custom hostname.

### 6. Free plan (one time, 1 minute)
1. Open [Supabase, SQL Editor](https://supabase.com/dashboard/project/sspihydntrcmdaxjxjnu/sql/new).
2. Paste the whole of `supabase/migrations/0003_free_plan.sql` and press **Run**. It should say "Success. No rows returned."

To change what Free includes, edit the numbers in `free_limits()` in that file and run it again, and change `CONFIG.free` in `assets/config.js` to match (that copy only changes what the screens say).

| Free | Paid ($5 a month) |
| --- | --- |
| 1 site online at `<name>.seasidehavenllc.com` | Every site you pay for |
| 9 starter designs (all 54 free to try in the editor) | All 54 designs |
| Small "Made with Seaside Haven Studios" badge | No badge |
| No custom domain | Connect your own domain |

If a paid plan is cancelled, the site drops back to Free: it stays online with the badge if it fits Free, and goes offline (nothing is deleted) if it doesn't. Paying again brings it straight back.

### 7. Integrations and the Pro plan (one time, about 5 minutes)
1. Open [Supabase, SQL Editor](https://supabase.com/dashboard/project/sspihydntrcmdaxjxjnu/sql/new), paste the whole of `supabase/migrations/0004_integrations.sql` and press **Run**. It should say "Success. No rows returned." (Run 0003 first if you haven't.)
2. Redeploy the `stripe` function with the new file, so checkout knows the $15 Pro plan.
3. Deploy the new `forms` function from `supabase/functions/forms/index.ts`, with **Verify JWT** turned off (the same as the `stripe` function).
4. In Cloudflare, open the customer-sites Worker, **Edit code**, replace everything with `cloudflare/worker.js`, and **Deploy**. No new variables are needed.

That's all. From then on customers switch integrations on themselves in **My sites, Integrations**, on the website and in the app, and they show on their live site within a minute.

| Integration | What the customer adds | Plan |
| --- | --- | --- |
| Contact form inbox | Nothing: messages appear under **Messages** on their site card | Website ($5) |
| Google Maps | Their address | Website ($5) |
| Online booking | Their Calendly, Cal.com, Acuity, Square, Setmore, SimplyBook, zcal or TidyCal link | Website ($5) |
| Google Analytics | Their G- measurement ID | Pro ($15) |
| Meta Pixel | Their Pixel ID | Pro ($15) |
| Buy button | A Stripe, Square, PayPal or Gumroad payment link | Pro ($15) |
| Mailchimp newsletter | Their Mailchimp sign-up form link | Pro ($15) |
| Live chat | Their Tawk.to direct chat link or Crisp website ID | Pro ($15) |
| Custom embed | Any embed code (YouTube, Google Forms, Typeform...) | Pro ($15) |
| Zapier and webhooks | A webhook address; every form message is sent there too | Pro ($15) |

**Safety:** customers only ever paste their own links and IDs. The Worker checks each one (for example a booking link must be on a booking site) and escapes everything, and custom embed code runs in a sealed frame that can't reach the rest of the page, visitors' cookies or your domain. Webhook addresses are never shown on the public site.

**Switching plans:** moving between Website and Pro is a new checkout. When it goes through, the site's old subscription is cancelled and the unused days are credited to the customer's next bill, all automatically. Cancelling Pro (or Website) in Billing takes the site back to Free as before; the integration settings are kept for if they come back.

**Moving an integration to another plan:** change the lists in `site_addons()` in `0004_integrations.sql` (run it again) and the `tier` in `assets/integrations.js`.

### 8. Update of December 2026 (one time, about 10 minutes)
1. **Database.** [Supabase, SQL Editor](https://supabase.com/dashboard/project/sspihydntrcmdaxjxjnu/sql/new): paste the whole of `supabase/migrations/0006_keep_owned_and_new_address.sql` and press **Run**.
2. **Functions.** Redeploy `stripe` (account deletion, and bought-outright sites keep their download) and `forms` (new-message emails) from this folder, both with **Verify JWT** off as before.
3. **New-message emails.** Make a free account at [resend.com](https://resend.com), add and verify the sending domain `mail.seasidehavenllc.com` (it gives you DNS records to add in Cloudflare; the root `seasidehavenllc.com` is already verified in another Resend team, so don't add it here), and create an API key. In Supabase, Edge Functions, Secrets, add `RESEND_API_KEY` (the key) and `MAIL_FROM` (for example `Seaside Haven Studios <hello@mail.seasidehavenllc.com>`). The same Resend account can be the SMTP sender for sign-up and password emails (step 4), which also lifts Supabase's few-emails-an-hour limit. Until the key is in, messages still land in the inbox, just without the email.
4. **Website address.** In Supabase, Authentication, URL Configuration, set **Site URL** to `https://studios.seasidehavenllc.com` and add `https://studios.seasidehavenllc.com/*` under Redirect URLs (keep the old github.io entry until everyone is on the new app build). In the Cloudflare Worker, set `HOME_URL` to `https://studios.seasidehavenllc.com/`.

Account deletion needs nothing else: customers find it in the app and dashboard under their account, **Delete account**. It cancels their monthly plans straight away, then deletes the account, its sites and messages.

### 9. Moving customer sites to their own domain (recommended)
Customer pages are written by customers, so a bad actor on the free plan could put a scam page at `<name>.seasidehavenllc.com`, the same domain as your website and email. Google Safe Browsing and email filters judge a whole domain, so one bad page could hurt both. Big builders keep customer sites on a separate domain for this reason (Wix uses wixsite.com). Everything here is ready for it:
1. Buy a short domain only for customer sites (for example `seasidesites.com`) and add it to Cloudflare (Free plan).
2. In its DNS add a **proxied** `AAAA` record `*` pointing to `100::`, and on the Worker add the route `*.<new domain>/*` (keep the old `*.seasidehavenllc.com/*` route).
3. Worker variables: `BASE_DOMAIN` = the new domain, `OLD_DOMAIN` = `seasidehavenllc.com`, `APP_DOMAIN` = `seasidehavenllc.com`. Old addresses now forward to the same name on the new domain, and the bare new domain sends people to `HOME_URL`.
4. In `assets/config.js` set `CONFIG.cloud.domain` to the new domain, and merge.
5. Customers' own domains keep working. New ones are shown the new address for their DNS records.

### 10. Safety (one time, about 15 minutes)
What it does, without any work from you day to day:
- **Every customer page is cleaned as it goes out** (Worker). Forms, password and card fields, scripts, frames and redirects are removed, so a page can't collect anyone's login or card, even if someone bypasses the editor. Your own integrations (contact form, booking, chat...) are added after the clean-up, as before.
- **Look-alike addresses are refused**, such as `paypal-help`, `secure-login-bank` or `apple-verify`.
- **Pages that ask for passwords, bank, card or wallet details are held** offline, and you get an email with **Approve** and **Take down** buttons.
- **Every link on a newly published page is checked** against Google Safe Browsing. A page linking to a known scam site is taken down by itself, and you get an email.
- **"Report this site"**: a small Report link on free sites' badge, `<any site>/__report`, and `report.html` on your website. You get an email for every report, and three reports from different people in a day take a free site offline until you decide.
- **Brand-new accounts** must confirm their email before publishing and can make 3 new sites a day.

Setup, in this order:
1. **Deploy the function.** Supabase, Edge Functions, **Deploy a new function**, name it `safety`, paste in `supabase/functions/safety/index.ts`, turn **Verify JWT** off, Deploy.
2. **Its secrets** (Edge Functions, Secrets): `SAFETY_SECRET` = any long random text (40+ characters; it signs the Approve / Take down buttons), `ADMIN_EMAIL` = where reports go (for example `info@seasidehavenllc.com`). It uses the same `RESEND_API_KEY` and `MAIL_FROM` as the forms function to send email. Optional but recommended: `SAFE_BROWSING_KEY`, a free Google Safe Browsing API key ([Google Cloud](https://console.cloud.google.com), enable **Safe Browsing API**, Credentials, Create API key).
3. **Then the database.** SQL Editor, paste the whole of `supabase/migrations/0007_safety.sql`, **Run**. (Function first: after this step, free sites go online only once the function has checked them, which takes a second.)
4. **The Worker.** Cloudflare, the customer-sites Worker, **Edit code**, replace everything with `cloudflare/worker.js`, **Deploy**.

To bring back a site you took down, or take one down without an email, run in the SQL Editor:
`update sites set review = 'ok' where slug = 'joesbakery';` (or `review = 'suspended'`).
To change which addresses or words are blocked, edit `lookalike_slug()` and `page_looks_unsafe()` in 0007 and run it again.

### 11. Custom quotes (one time, about 5 minutes)
What it does:
- **Anyone can ask for a quote.** "Get a free quote" on the website, and **Get a quote for a custom website** in the app's account menu, now send the request straight to you instead of opening the visitor's email app. Each one lands in **Studio quotes** and, once Resend is set up, in your email with a **Make a quote** button.
- **Only you build quotes.** `quotes.html` (in the app: account menu, **Studio quotes**; it only shows for your account) lists requests and quotes. Build a quote from the price list (packages, add-ons, rush, discounts) or custom lines, pick the deposit (50% by default), an optional monthly care plan and an expiry date, then **Save and send**.
- **The client needs no account.** They get a private link (`quote.html?q=...`): a clean, printable quote with your logo. They type their name to accept, can tick the optional care plan, and pay the deposit by card on Stripe. You see Sent, Viewed, Accepted and Deposit paid on each quote.
- **At launch,** press **Ask for balance** on the quote. The client pays the rest from the same link, and a care plan they picked starts as a monthly subscription with that payment. Paid by cash or check? **Mark deposit paid** / **Mark balance paid**.
- Until Resend is set up, nothing is emailed: copy, share, email or text the link from the **Send quote** sheet yourself.

Setup, in this order:
1. **Database.** SQL Editor, paste the whole of `supabase/migrations/0008_quotes.sql`, **Run**.
2. **New function.** Edge Functions, **Deploy a new function**, name it `quotes`, paste in `supabase/functions/quotes/index.ts`, turn **Verify JWT** off, Deploy. It uses the secrets you already have (`ADMIN_EMAIL`, `SAFETY_SECRET`, and `RESEND_API_KEY` / `MAIL_FROM` once Resend is set up).
3. **Your sign-in.** Quotes open for the account whose email is `ADMIN_EMAIL` (and, after step 12, for managers and customer service you add on the Staff page). If you sign in to the app with a different email, add a secret `ADMIN_ACCOUNTS` with that email (several are fine, separated by commas).
4. **Redeploy `stripe`** with the new file, so it can take quote deposits and balances (Verify JWT off, as before).

Prices in the quote builder's price list are in `assets/quotes.js` (`CATALOG` and `CARE`); keep them in step with `pricing.html`. Amounts are always worked out on the server from the quote's lines, so a client can't change what they pay.

### 12. Staff roles (one time, about 5 minutes)

Give your team their own sign-ins instead of sharing yours. Everyone signs in with their own account; what they see depends on their role:

| | Customer service | Manager | Admin |
|---|---|---|---|
| Find members by email or site, see their sites, plan and reports | ✓ | ✓ | ✓ |
| Send a member a password reset, leave notes on their account | ✓ | ✓ | ✓ |
| See reported and held sites, read a page's text safely | ✓ | ✓ | ✓ |
| See quote requests and quotes, close a request | ✓ | ✓ | ✓ |
| Approve or take down a site, open a member's billing in Stripe | | ✓ | ✓ |
| Build, send and withdraw quotes, mark them paid | | ✓ | ✓ |
| Add, change and remove staff, see the activity log | | | ✓ |

`ADMIN_EMAIL` (and anyone in `ADMIN_ACCOUNTS`) is always an admin, the owner, and can't be removed from the app, so you can never lock yourself out. Everyone else is added on the **Staff** page (account menu, **Staff tools**, **Team**): type the email they sign in with and pick a role. If they don't have an account yet, they make one with that email; the role works once the email is confirmed. Once Resend is set up, they get a welcome email.

Setup, in this order:
1. **Database.** SQL Editor, paste the whole of `supabase/migrations/0009_staff.sql`, **Run**.
2. **New function.** Edge Functions, **Deploy a new function**, name it `staff`, paste in `supabase/functions/staff/index.ts`, turn **Verify JWT** off, Deploy. It uses the secrets you already have.
3. **Redeploy `quotes`** with the new file (Verify JWT off, as before), so managers and customer service can open Quotes.

## Good to know

- **Limits:** 20 sites per account, about 8 MB of design and 10 MB of published page per site.
- **Website statistics:** paste a Cloudflare Web Analytics token into `CONFIG.analytics.cloudflare` in `assets/config.js` (no cookies, no banner needed).
- **Download lock:** the editor builds pages in the browser, so a technical customer on the free plan could still copy their own design. Hosting is fully enforced on the server.
- **Changing a price:** change it in `supabase/functions/stripe/index.ts` and redeploy the function, and change the number shown on the site (`CONFIG.editorPrice`, or the pricing pages for studio packages).
- **Phone app:** see `../app/README.md`. The website is also installable from the browser (Add to Home Screen).
