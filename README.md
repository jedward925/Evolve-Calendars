# Evolve Calendars

A shared calendar for the web and the desktop, modelled on how CalendarWiz works: a full month grid, highlighted events, and a color legend along the bottom.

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

Install the Mac or Windows app from the `release` folder after packaging. While the app is running, the same calendar is at http://localhost:4280 in any browser on that computer.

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
| `npm run package:mac` | Make the Mac installers |
| `npm run package:win` | Make the Windows installer |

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

The first account created is the administrator, so create yours before sharing the address. In the desktop app, choose **Calendar address…** in the menu and enter the domain.

Phone alerts need the hosted HTTPS address. On an iPhone, add the site to the Home Screen first.
