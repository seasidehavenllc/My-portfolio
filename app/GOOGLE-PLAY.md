# Android app on Google Play

The Android app is the same app as the iPhone one (same pages, same account). Every time a pull
request that changes the app or the website pages is merged into `main`, GitHub builds it as a signed
App Bundle and sends it to Google Play's **internal testing** track, the same way the iPhone app goes
to TestFlight. Watch it under **Actions**, "Android app to Google Play" (about 8 to 12 minutes).

- The version people see matches the iPhone app (the Version set in Xcode). Build numbers count up
  by themselves.
- To build without merging anything: **Actions**, "Android app to Google Play", **Run workflow**.
- Until the secrets below are in, the build still runs to check the Android project, but nothing is
  uploaded.

## One-time setup (about 30 minutes, plus Google's review)

### 1. A Google Play developer account
Sign up at [play.google.com/console](https://play.google.com/console) as an organization
(Seaside Haven LLC). It costs a one-time $25, and Google verifies the business, which can take a few days.

### 2. Make the upload key (once, on your Mac)
In Terminal:

```sh
keytool -genkeypair -v -keystore seaside-upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
```

Choose a password and answer the questions (your name and Seaside Haven LLC are fine). Keep
`seaside-upload.jks` and the password somewhere safe, such as your password manager. Then copy the
file as text for GitHub:

```sh
base64 -i seaside-upload.jks | pbcopy
```

### 3. Save the key in GitHub
In the repository, **Settings**, **Secrets and variables**, **Actions**, **New repository secret**:

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | what you just copied |
| `ANDROID_KEYSTORE_PASSWORD` | the password you chose |
| `ANDROID_KEY_ALIAS` | `upload` |

### 4. Create the app in Play Console and upload the first build by hand
Google only lets the first build of a new app be uploaded in the browser.
1. Play Console, **Create app**: name *Seaside Studios*, App, Free.
2. In GitHub, **Actions**, "Android app to Google Play", **Run workflow**. When it's done, open the
   run and download the bundle under **Artifacts** (unzip it to get `app-release.aab`).
3. Play Console, **Testing**, **Internal testing**, **Create new release**, keep **Play App Signing**
   on, upload `app-release.aab`, and save. Add yourself under **Testers**.
4. Fill in the **App content** pages Google asks for. The privacy policy address is
   `https://studios.seasidehavenllc.com/privacy.html`. For data safety: the app collects email address
   (account), user content (sites, messages) and purchase history (through Stripe); data is encrypted in
   transit and users can delete their account in the app.

### 5. Let GitHub upload from then on
1. In [Google Cloud](https://console.cloud.google.com), pick or create a project, enable the
   **Google Play Android Developer API**, then **IAM & Admin**, **Service accounts**, **Create service
   account** (name it `github`). Open it, **Keys**, **Add key**, JSON. A file downloads.
2. Play Console, **Users and permissions**, **Invite new users**, paste the service account's email,
   and give it **Release to testing tracks** for Seaside Studios.
3. In GitHub add one more secret, `PLAY_SERVICE_ACCOUNT_JSON`, and paste the whole JSON file.

New builds now arrive in internal testing as drafts. Once Google has reviewed your first release, add
a repository **variable** (same page, Variables tab) named `PLAY_RELEASE_STATUS` with the value
`completed`, so each build goes straight to your testers. Moving a build to production stays a button
in Play Console.

## Good to know
- **Card payments.** The app opens Stripe's checkout like the iPhone app does. Google allows this in the
  United States; in other countries Google may require its own billing for in-app plans. Starting with the
  United States only (Play Console, **Production**, **Countries / regions**) avoids that question.
- Never upload the `.jks` file or the passwords anywhere but GitHub secrets. If the upload key is ever
  lost, Google can reset it from Play Console (Play App Signing keeps the real signing key).
