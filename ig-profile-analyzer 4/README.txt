IG Profile Analyzer v1.0.0 (Chrome MV3)

INSTALL
1. Unzip. Open chrome://extensions. Enable Developer mode.
2. Load unpacked -> select this folder.
3. Open https://www.instagram.com/<username>/ (logged in).

USE
- Scroll down a little, just until Instagram loads a few more posts (one batch).
  NOT all posts. Extension copies that one request. Then press Collect History.
  It loads the rest itself.
- Problems: open Log (top right of bar) -> Copy full log -> send it.
- Pick a sort. A sorted grid appears where Instagram's grid was. Native grid is
  hidden, never edited (editing it made Instagram slow and black).
- "Show all captured posts" off = only posts Instagram already rendered.
- "Restore native grid" brings Instagram's own grid back.
- Download TXT Report exports the full analysis.

LIMITS
- Replays only requests Instagram itself made. Stops on HTTP 429. No evasion.
- Reordering moves live Instagram nodes. If page glitches, press Restore or reload.
- Thumbnail URLs for filled posts expire over time.
- Untested on live Instagram. Send back errors for fixes.
