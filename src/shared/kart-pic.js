import './kart-pic.css';
import { KARTS, cleanKart } from './config.js';
/** HTML for a small picture of a kart. `color` may be any CSS colour, also a variable such as var(--me). */
export const kartPic = (id, color, cls = '') => { const k = cleanKart(id); return `<span class="kp ${cls}" role="img" aria-label="${KARTS[k].name}" style="--img:url(/karts/${k}.webp);--mask:url(/karts/${k}-paint.webp);--kc:${color}"></span>`; };
