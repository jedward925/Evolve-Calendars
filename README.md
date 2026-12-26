# Evolve Calendars

A shared calendar for the web, the desktop, and iPhone and iPad, modelled on how CalendarWiz works: a full month grid, highlighted events, and a color legend along the bottom.

## What it does

- Month, week, day and list views, with search, printing, and drag and drop
- Accounts that each have their own calendars, shared with others as "can edit" or "can view"
- Events highlighted by color, where you name what each color means
- The order of the colors sets the order of events within each day
- A banner color for each month, which each person picks in Settings
- Font, size, bold, italic and underline per color or per event
- Repeats by day, week, month or year, on chosen weekdays, on days like "the last Friday", on hand-picked dates, and for birthdays
- Changes to a repeating event apply to one, to all later ones, or to every one
- Reminders by email and as alerts on a computer or phone

## Use it

[Download the app for Mac or Windows](https://github.com/jedward925/Evolve-Calendars/releases/latest). It updates itself after that. It opens the hosted calendar named in `shared/site.ts`, where you sign in. A copy that already keeps its own calendar on the computer goes on using that one. To switch, choose **Calendar address…** in the menu.

To run it from the code you need Node 24 or later:

```
npm install
npm start
```

| Command | Purpose |
|---|---|
| `npm start` | Build and run the web version |
| `npm run app` | Build and run the desktop version |
| `npm test` | Run the tests |
| `npm run check` | Check types |
| `npm run test:iphone` | Use the iPhone app in a simulator. Add `-- iPad` for iPad. Needs Xcode 16 or later. |
| `npm run package:mac` | Make the Mac installers |
| `npm run package:win` | Make the Windows installer |

## Updates

Every push to `main` builds the Mac and Windows apps, opens them and adds an event, updates the last published version to the new one, and publishes only if all of that works. Changes to `.md` files alone publish nothing.

Installed apps look for a new version when they open and every four hours. They install it when the window is closed, or ask to restart if it is open.

## iPhone and iPad

The app in `ios/` opens the hosted calendar, whose address is in `ios/App/Address.swift`. **Use another calendar address** on the sign-in screen, or in Settings, takes a different address or an invitation link.

Everything on screen comes from `client/`, the same code the web and desktop versions use. A change there reaches phones as soon as the hosted calendar is updated, and an open calendar reloads itself. Only `ios/App` is particular to the phone: the address, alerts, printing and links to other sites. A change there needs a new copy of the app on each phone.

The app asks the calendar for the next 60 alerts, up to 60 days ahead, and the phone shows them on time even with no internet. It asks again whenever the calendar changes while it is open, and from time to time in the background.

Every push to `main` also uses the calendar in the iPhone and iPad apps, and nothing is published if that fails.

## Where data lives

One SQLite file, `calendar.db`, on Mac in `~/Library/Application Support/Evolve Calendars/data` and on Windows in `%APPDATA%\Evolve Calendars\data`. Copy that folder to back it up while the app is closed.

## Hosting it

Run `node dist/server/main.mjs` behind a web server that provides HTTPS, with these settings:

| Setting | Meaning |
|---|---|
| `PUBLIC_URL` | The full address, such as `https://calendar.example.com`. Links and secure sign-in depend on it. |
| `HOST`, `PORT` | Where to listen. The defaults are `127.0.0.1` and `4280`. |
| `EVOLVE_DATA_DIR` | Folder for the data |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Email account for reminders. These replace the one in Settings. |
| `TRUST_PROXY` | Number of proxies in front, default 1 |
| `SETUP_CODE` | A long password you make up. The site asks for it once, before the first account can be made. |

A hosted calendar is by invitation only. On the first visit it asks for the setup code, then either takes in a copy of `calendar.db` from a computer, with its accounts and events, or starts empty. After that, only people with an invitation link can create an account.

`render.yaml` holds these settings for hosting on Render with a disk for the data. In the desktop app, choose **Calendar address…** in the menu and enter the domain.

Phone alerts in a browser need the hosted HTTPS address. On an iPhone without the app, add the site to the Home Screen first.
