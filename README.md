# Ulaanbaatar company carpool: clickable demo

Coworkers share cars to work. Drivers post rides, coworkers ask for a seat, the driver accepts, and two lights on the map become one line.

**This is build A, a demo.** Everything is stored in the visitor's own browser. No person, car or ride in it is real, and it cannot connect two phones.

> **Do not put real employee data in this demo.** Hidden phone numbers, hidden plates, women-only rides and company separation are shown on screen, but a technical person could read around them. The real version (below) has a server that enforces these rules.

## Run it

You need Node.js (nodejs.org).

**Easiest:** double-click `start.bat`. It installs what it needs the first time, then opens **http://127.0.0.1:5196** in your browser. Keep its black window open while you use the site; closing it stops the site.

Or, in this folder:

```powershell
npm install
```
```powershell
npm start
```

**If the page opens but the map is missing:** the window that runs the site was closed. The page can still open from the browser's saved copy, but the map needs the running site. Start it again and reload the page.

To change the code and see edits at once, use `npm run dev` and open the address it prints. In the demo the invite code is `DEMO` and the verification code is `0000`.

Other commands: `npm run build` makes the finished site in `dist/`, `npm run preview` shows that finished site (stop it before you build again), and `npm test` checks the matching and privacy rules.

## Fill in the gaps

Open `src/company.ts` and replace each `[gap]`:

| Line | What it is |
|---|---|
| `productName` | The product's name |
| `name` | The pilot company |
| `siteAddress` | Its work address |
| `employees` | How many people work there |
| `shiftTimes` | When shifts start and end |
| `reward` | What the company gives its drivers |
| `reportPerson` | Who reads private reports |
| `site.at` | The work site's position: east number, then north number |

Also unknown, and easy to miss:

- **Name on a phone's home screen and browser tab:** `public/manifest.webmanifest` and the `title` line in `index.html` both say `[gap]`.
- **Logo:** the small road mark is only a placeholder. It is in `public/icons/` and at the top of `src/App.tsx`.

The demo uses the **Central Post Office** as a stand-in for the work site, because the real one is unknown.

## Change things

- **Text:** `src/i18n/mn.ts` (Mongolian) and `src/i18n/en.ts` (English). Keep the parts in curly brackets, like `{name}`.
- **Mongolian lines to check:** `MONGOLIAN-CHECK.md`.
- **Matching rules** (20 minutes, 10-minute walk, groups under 5, 90 days): `src/settings.ts`. These numbers are starting guesses.
- **Colours:** the top of `src/style.css`. Map colours: `src/map/style.ts`.
- **Sample people and rides:** `src/data/sample.ts`.

### Add a pickup point

Add a line to `src/data/stops.json`:

```json
{"id":"mypoint","mn":"Нэр","en":"Name","area":{"mn":"Дүүргийн хэсэг","en":"Area"},"at":[106.9155,47.9173]}
```

`at` is the east number first, then the north number. Use public places only, never someone's home. Then run `npm test`; it fails if a point is outside the city.

The points in the demo are schools, markets and shopping centres from OpenStreetMap. **There are no bus stops**, because the OpenStreetMap server that lists them was down on the day of the build. Check with real drivers that it is safe and legal to stop at each point.

### Change the map area

The city outline is one file: `src/data/city.json`. You can edit it by hand at [geojson.io](https://geojson.io). The outline was drawn from built-up land, so a few edges are judgement calls (see `MONGOLIAN-CHECK.md`).

- **Smaller area:** edit the outline and you are done.
- **Bigger area:** the map file must also be cut again, because it holds only Ulaanbaatar. `map-tools/` has the scripts: `dump.mjs` reads the map, `outline.py` draws the outline, `graph.py` rebuilds the roads used for the light trails. This is a job for a developer.

## Put it online

Nothing has been published. When you are ready:

1. Run `npm run build`.
2. Upload the `dist` folder to any host for plain websites, for example Cloudflare Pages.
3. Open it on a phone and check that the map appears.

The page asks search engines not to list it. To change that, remove the `robots` line in `index.html`.

## What it costs each month

| | Demo (this) | Real pilot (build B) |
|---|---|---|
| Website | Free plan is enough: Cloudflare Pages allows files up to 25 MiB and the largest here is about 3 MB | Same |
| Map | $0: the map file is part of the site, with no map company to pay | Same |
| Database and login | None | Supabase: free plan pauses after a week without use; Pro is $25 a month |
| Verification SMS | None | [gap] needs a quote from a Mongolian provider. Work email avoids this cost |
| Domain name | Optional, [gap] | [gap] |

Prices looked up on 22 December 2026: [Supabase](https://supabase.com/pricing), [Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits/). Check them again before you decide.

## Check with a lawyer before launch

1. **Carpool or taxi:** when does sharing a ride count as passenger transport that needs a licence? Does a reward from the company change the answer?
2. **Accidents:** who is liable if a coworker is hurt, and does the driver's ordinary insurance cover passengers?
3. **The employer:** is the company responsible for rides it promotes? Is a ride to work counted as working time or a work accident?
4. **Personal data:** what consent is needed, where may the data be stored, and who may see reports?

The site makes no legal claims.

## Two-minute demo for the CEO

To show it on a phone before the site is online: put the phone and this computer on the same Wi-Fi, run `npm run build`, then `npm run preview -- --host`, and open the "Network" address it prints. Windows may ask to allow it through the firewall. Try this the day before; it has not been tested on a real phone.

Before you start: open the site on a phone, tap **Жишээ мэдээлэл**, then **Бүгдийг анхны байдалд оруулах**. Stay on the first screen.

| Time | Do this | Say this |
|---|---|---|
| 0:00 | Show the first screen | "This is Ulaanbaatar in the morning. Each light is one of your employees driving to work. The light moves the way the car goes. Brighter means more empty seats." |
| 0:15 | Point to the sample label | "These people are made up. The roads and places are real." |
| 0:20 | Tap **Надад унаа хэрэгтэй**, choose **105-р сургууль** | "I live near Bayankhoshuu. I never type my home address, I only pick a public place. The cars that don't fit me fade away." |
| 0:40 | Tap **Суудал хүсэх**. Join with `DEMO`, `0000`, your name | "Only people from your company can join, with your code." |
| 0:55 | Tap **Суудал хүсэх** again and wait | "Now the driver decides." |
| 1:00 | Let the lights join. Say nothing for three seconds | "My light and Bold's light are now one line. Only now do I see his plate and phone number." |
| 1:20 | Tap **Жишээ мэдээлэл**, then **Байгууллагын хэсгийг үзэх** | "This is all you see: totals. Never who, never where they live. Groups under five are hidden." |
| 1:40 | Stop at the survey table | "Before we build the real version, one question to your staff: who drives, and who would share? It takes a minute." |
| 1:50 | Put the phone down | "The pilot is free. May we send your employees the survey this week?" |

**If the CEO asks:**

- *"Will it save time or fix traffic?"* No promise. It offers a certain, warm seat with someone from the same company.
- *"Can I see who came late?"* No, and that is on purpose. People will not join if it watches them.
- *"Is it live?"* No. Lights are planned rides, not tracked cars.
- *"What does it cost?"* The pilot is free. The price afterwards is [gap].

## The real version

The same screens can run on a real server, so employees share real rides from their own phones. The demo stays separate: `start.bat` always opens the demo with sample people.

| Command | What opens |
|---|---|
| `start.bat` or `npm start` | The demo to show people, at http://127.0.0.1:5196 |
| `npm run live` | The real version, at http://127.0.0.1:5199. First follow `SUPABASE-SETUP.md` |
| `npm run test:live` | The real version with a stand-in server on this computer only, at http://127.0.0.1:5200. No account needed; closing it forgets everything |

What the server does: signs people in with an emailed code, keeps companies apart, shows phone and plate only while a ride is confirmed, counts seats under a lock so the last one is given once, refuses men on women-only rides, hides groups under 5 from the company, and deletes ride details after 90 days. The rules are in `supabase/migrations/001_init.sql` and `npm test` checks them. `src/data/remote.ts` talks to the server; `src/data/store.ts` is the demo.

Not built, on purpose: relatives, payments, live location, public sign-up, phone-store apps, trips between cities. Also not built yet: phone notifications, and a screen for reading private reports.

## Credits

Map data © OpenStreetMap contributors (ODbL), map file by Protomaps, drawn with MapLibre. Font: Onest (SIL Open Font License).
