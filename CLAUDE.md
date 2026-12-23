# Working on this site

A static site with no build step. GitHub Pages serves `main` from the root, so a push to `main` goes live within a few minutes.

## Making a change

1. `git pull --rebase origin main` first. A scheduled job commits to `data/`, so `main` moves without you.
2. Run `python3 -m http.server 8000` and check the page at phone size (390 px) and desktop size.
3. Commit and push to `main`.

## Where things are

- `assets/js/app.js`: page list, banners and routing. Each page is a module of the same name in `assets/js/`.
- `assets/js/about.js`: name, title and biography.
- `assets/js/db.js`: what is saved in the browser. `zotero.js` and `formats.js`: reference managers.
- `assets/css/style.css`: all styling. The page's security policy blocks inline styles.
- `data/events.json`: events, kept by hand. `data/sources.json` and `data/topics.json`: feeds and keywords. `data/horizon.json`: notes and keywords for each technology in Horizon scanning; check the facts and move the `checked` date when you change them. A source without a feed can use `page` (`url`, and an `item` pattern with the groups link, title, date, summary); `require` keeps only matching items, `default` is the topic for items that match none; `pages` also reads older pages of a WordPress feed. A topic with `groups` applies only to sources in those groups.
- `data/monitor.json`, `data/source-status.json` and `data/briefs/`: written by `scripts/collect.py`. Do not edit.

## Rules

- The repository and the site are public. Never commit papers, notes, keys, email addresses or anything about the owner's employment. The biography gives title and field, not current workplace.
- Everything must work without a Claude API key.
- Grey, blue and white, in Times New Roman.
