# Intent: desktop layout (issue #286)

- **Problem:** on a computer the site is the phone column in a narrow strip.
  On the home page the drawing fills the first screen and the next boat is
  barely visible.
- **Outcome:** every page uses the width well. Part 1 (this folder's first
  change) covers the shared widths, the home page and a place's page. The
  other pages follow.
- **Affected users and systems:** web visitors on tablets and computers. Not
  the native apps, and not phones.
- **Constraints:** no change below 768 px; the pages are exported as HTML
  without knowing the width and must not jump when JavaScript starts; no new
  dependency; no visual baseline update; locales en/pt-BR/es/fr/nl/de.
- **Open questions:**
  - The owner has not yet seen designs at 768, 1024 and 1440 px (the issue
    asks for approval). Screenshots go with the pull request.
  - The large card that follows the scroll (#259) on the places list is
    decided with that page.

## Part 3: the places list and its map

On a tablet or a computer the places list and its map still look like a phone's
page stretched out, or a narrow column. A visitor there has room to compare
places side by side and to see where they are. The phone stays as it is.
