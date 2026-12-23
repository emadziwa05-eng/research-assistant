# AI, Peace & Security Monitor

A personal research platform for work on armament, disarmament and the governance of artificial intelligence. It runs as a static site on GitHub Pages.

- **Literature**: search open research indexes, add papers from PDFs, DOIs, Zotero, Mendeley or EndNote, search inside every PDF at once, compare sources in a table, and write cited syntheses.
- **OSINT**: log evidence, grade it, check it, and test it against competing explanations. Includes a search builder and a tool directory.
- **Monitor**: a weekly brief built from public feeds, all recent updates by topic, horizon scanning of nine technologies, and upcoming events.
- **Assistant**: prepares requests for the Claude app and saves the answers. With an optional API key, answers appear on the page.

## Where data lives

This repository is public. It holds only the site and the public news items the monitor collects. Sources, notes, investigations, chats, drafts and keys stay in the browser that created them. Use Settings to back up and to move work between devices.

## How the monitor updates

`.github/workflows/monitor.yml` runs `scripts/collect.py` three times a day. It reads the feeds in `data/sources.json`, tags items with the keywords in `data/topics.json`, and writes the results to `data/`. To add a source, add an entry to `data/sources.json`. Events are kept by hand in `data/events.json`. The notes behind Horizon scanning are in `data/horizon.json`; update its `checked` date whenever you check them.

## Run it locally

```
python3 -m http.server 8000
```

Bundled libraries are in `vendor/`: the Anthropic SDK and PDF.js, both Apache 2.0.

## Credits

The pictures in `assets/img/` were rendered for this site in Blender. The satellite and the drone are NASA 3D models, and the Earth imagery is NASA Blue Marble and Black Marble. The walking figures use a Mixamo character. NASA does not endorse this site.
