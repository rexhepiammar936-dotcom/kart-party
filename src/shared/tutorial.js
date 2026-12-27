// The short "how to drift and use items" card for a player's first race: pictures in SVG, shown on the TV
// and on that player's phone. Styles (.tut-*) are in tutorial.css, animations are CSS/SVG only.
import './tutorial.css';

const PATH = 'M12 104 H92 Q150 104 150 52 V4';
const driftArt = `<svg viewBox="0 0 200 116" aria-hidden="true">
  <path d="${PATH}" fill="none" stroke="#4a4d55" stroke-width="40"/><path d="${PATH}" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="9 9" opacity=".45"/>
  <g class="tut-car"><g class="tut-sparks"><circle cx="-13" cy="8" r="3"/><circle cx="-19" cy="11" r="2.2"/><circle cx="-15" cy="13" r="1.8"/></g>
    <path class="tut-flame" d="M-11 -4 L-26 0 L-11 4Z"/><rect x="-11" y="-7" width="24" height="14" rx="4" fill="#e6402e"/><rect x="-1" y="-4" width="7" height="8" rx="2" fill="#fff"/>
    <g fill="#17181b"><rect x="-10" y="-10" width="7" height="4"/><rect x="6" y="-10" width="7" height="4"/><rect x="-10" y="6" width="7" height="4"/><rect x="6" y="6" width="7" height="4"/></g></g>
</svg>`;
const itemArt = `<svg viewBox="0 0 200 116" aria-hidden="true">
  <g class="tut-box"><rect x="24" y="30" width="54" height="54" rx="9" fill="#a24be0" stroke="#fff" stroke-width="5"/><text x="51" y="71" text-anchor="middle" font-size="40" font-weight="900" fill="#fff">?</text></g>
  <path d="M92 57 H116 M108 47 L119 57 L108 67" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" opacity=".8"/>
  <text class="tut-got" x="157" y="76" text-anchor="middle" font-size="52">🚀</text>
</svg>`;

const DRIFT_TEXT = 'Hold DRIFT in corners, release for boost!';
const ITEM_TEXT = 'Drive through a ? box, then tap ITEM to use what you got.';

export const TUTORIAL_HTML = (items) => `<div class="tut-card">
  <section>${driftArt}<span class="tut-btn drift">DRIFT</span><p>${DRIFT_TEXT}</p></section>
  ${items ? `<section>${itemArt}<span class="tut-btn item">ITEM</span><p>${ITEM_TEXT}</p></section>` : ''}
</div>`;
