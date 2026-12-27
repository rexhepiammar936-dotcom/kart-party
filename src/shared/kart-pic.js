import './kart-pic.css';
import { KARTS, cleanKart, kartStats } from './config.js';
/** HTML for a small picture of a kart. `color` may be any CSS colour, also a variable such as var(--me). */
export const kartPic = (id, color, cls = '') => { const k = cleanKart(id); return `<span class="kp ${cls}" role="img" aria-label="${KARTS[k].name}" style="--img:url(/karts/${k}.webp);--mask:url(/karts/${k}-paint.webp);--kc:${color}"></span>`; };

/** How a kart drives: four bars and its special ability. Colours come from the page (currentColor, --me). */
export const kartInfo = (id) => { const k = KARTS[cleanKart(id)]; return `<dl class="ki-stats">${kartStats(cleanKart(id)).map(([n, v]) => `<div><dt>${n}</dt><dd aria-label="${v} of 5">${'<i class="on"></i>'.repeat(v)}${'<i></i>'.repeat(5 - v)}</dd></div>`).join('')}</dl><p class="ki-special"><b>${k.special}</b> ${k.does}</p>`; };
