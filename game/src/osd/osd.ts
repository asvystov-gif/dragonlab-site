// Betaflight-style on-screen display, plain DOM over the canvas.
import dragonUrl from './badges/dragon.svg?url';
import chevronUrl from './badges/chevron.svg?url';
const css = `
#osd{position:fixed;inset:0;pointer-events:none;font:700 clamp(13px,2.1vmin,22px)/1.15 "Lucida Console","Courier New",monospace;color:#fff;
  text-shadow:1px 1px 0 #000,-1px -1px 0 #000,1px -1px 0 #000,-1px 1px 0 #000;letter-spacing:.04em;z-index:5}
#osd .o{position:absolute;white-space:pre}
#osd .tl{left:4%;top:5%}#osd .tc{left:50%;top:5%;transform:translateX(-50%);text-align:center}
#osd .tr{right:4%;top:5%;text-align:right}#osd .ml{left:4%;top:50%;transform:translateY(-50%)}
#osd .mr{right:4%;top:50%;transform:translateY(-50%);text-align:right}
#osd .bl{left:4%;bottom:6%}#osd .bc{left:50%;bottom:6%;transform:translateX(-50%);text-align:center}
#osd .br{right:4%;bottom:6%;text-align:right}
#osd .warn{left:50%;top:62%;transform:translateX(-50%);text-align:center;color:#ff4040;animation:bl .6s steps(2) infinite}
@keyframes bl{50%{opacity:0}}
#osd .big{font-size:1.5em}
#osd .armtip{position:absolute;left:50%;top:56%;transform:translateX(-50%);width:min(460px,88vw);box-sizing:border-box;padding:12px 18px;
  background:rgba(10,12,10,.82);border:2px solid #ffd400;border-radius:10px;color:#fff;text-align:center;white-space:normal;
  font:600 15px/1.4 system-ui,sans-serif;text-shadow:none;box-shadow:0 0 24px #ffd40044;display:none}
#osd .armtip b{color:#ffd400}#osd .armtip .key{display:inline-block;margin:6px 0 4px;padding:6px 26px;border:2px solid #ffd400;border-radius:8px;
  font-size:1.15em;color:#ffd400;animation:tip 1s ease-in-out infinite}
#osd .armtip.touch{top:calc(max(6px,env(safe-area-inset-top)) + 128px)}
#osd .armtip.touch:before{content:'▲';position:absolute;left:var(--arm-x,50%);top:-26px;transform:translateX(-50%);color:#ffd400;font-size:22px;
  animation:tip 1s ease-in-out infinite}
@keyframes tip{50%{opacity:.35}}
#osd{--badge:clamp(40px,9vmin,90px)}
#osd .badge{position:absolute;top:max(2%,env(safe-area-inset-top));height:var(--badge);opacity:.5}
#osd .badge.l{left:max(1.5%,env(safe-area-inset-left))}#osd .badge.r{right:max(1.5%,env(safe-area-inset-right))}
#osd .tl{left:calc(1.5% + var(--badge) + 14px)}#osd .tr{right:calc(1.5% + var(--badge) + 14px)}
#osd .cross{left:50%;top:50%;width:0;height:0}
#osd .cross i{position:absolute;background:#fff;box-shadow:0 0 0 1px #000}
#horizon{position:absolute;left:50%;top:50%;width:0;height:0}
#horizon i{position:absolute;background:#fff;height:2px;box-shadow:0 0 0 1px #000}
#arrow{position:absolute;width:30px;height:30px;margin:-15px 0 0 -15px;font-size:26px;text-align:center;color:#ffd400;display:none}
#panel{position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.55);color:#fff;
  font:500 clamp(14px,2.2vmin,20px)/1.5 system-ui,sans-serif;text-align:center;z-index:10;cursor:pointer}
#panel .card{background:rgba(12,14,12,.92);border:1px solid #ffffff44;border-radius:10px;padding:28px 40px;max-width:min(560px,92vw)}
#panel .cards{display:flex;flex-direction:column;gap:12px;align-items:center;max-width:96vw;max-height:96vh;overflow-x:hidden;overflow-y:auto;padding:4px;touch-action:pan-y;-webkit-overflow-scrolling:touch;
  scrollbar-width:none}
#panel .cards::-webkit-scrollbar,#panel .bookcard::-webkit-scrollbar{display:none}
#panel .bookcard{scrollbar-width:none}
#panel .cards .card{width:min(620px,92vw);box-sizing:border-box}
#panel .mission{border:2px solid #ffd400;box-shadow:0 0 24px #ffd40044;padding:20px 30px}
#panel .mission h1{font-size:1.6em}
#panel .mission .target{font-size:1.25em;margin:6px 0}
#panel .ctrl{padding:10px 22px;font-size:.82em;line-height:1.35;background:rgba(12,14,12,.8);border-color:#ffffff2a}
#panel .ctrl h2{font-size:1em;color:#cfcfcf;margin:0 0 4px}
#panel .ctrl .fold{cursor:pointer;margin:0;padding:2px 0}#panel .ctrl .fold:hover{color:#ffd400}#panel .ctrl .fold small{font-weight:400;letter-spacing:0;color:#999;margin-left:6px}
#panel .ctrl table{margin-top:4px}
#panel .ctrl table{margin:0 auto}#panel .ctrl td{padding:1px 8px}
#panel .levels{display:flex;gap:6px;justify-content:center;margin:10px 0 6px}
#panel .levels span{width:2em;height:2em;line-height:2em;border-radius:50%;border:2px solid #ffffff55;color:#ffffffaa;font-weight:700;font-size:.95em}
#panel .levels .done{border-color:#4caf50;color:#8fe08f}
#panel .levels .cur{background:#ffd400;border-color:#ffd400;color:#111;transform:scale(1.18)}
#panel h2{margin:0 0 8px;font-size:1.15em;letter-spacing:.06em;color:#ffd400}
#panel .go{margin-top:14px;font-weight:700}
#panel .cert{border-color:#ffd400;box-shadow:0 0 30px #ffd40055}
#panel input{font:600 1.2em system-ui,sans-serif;padding:8px 12px;width:12em;max-width:80%;border-radius:6px;border:2px solid #ffd400;
  background:#111;color:#fff;text-align:center;user-select:text;-webkit-user-select:text;touch-action:manipulation}
#panel button{font:700 .95em system-ui,sans-serif;color:#111;background:#ffd400;border:0;border-radius:6px;padding:8px 16px;margin:4px;cursor:pointer;
  touch-action:manipulation}
#panel button.ghost{background:transparent;color:#ffd400;border:1px solid #ffd40088;padding:3px 10px;font-size:.85em}
#panel .err{color:#ff8080;min-height:1.2em;margin:4px 0}
#panel .bookcard{width:min(760px,94vw);max-height:92vh;overflow:auto;touch-action:pan-y}
#panel table.book{margin:4px auto 10px}#panel table.book td{padding:1px 8px}#panel .who{font-weight:700}#panel .when{color:#aaa;font-size:.85em}
#panel .booktabs{margin:4px 0 10px}#panel .bookcard .levels span{cursor:pointer}#panel .bookcard table.book{font-size:1.05em}
#panel h3{margin:8px 0 2px;font-size:1em;color:#ffd400}#panel .none{color:#999;margin:2px 0 8px}
#panel h1{margin:0 0 6px;font-size:1.7em;letter-spacing:.05em}
#panel kbd{background:#333;border:1px solid #666;border-radius:4px;padding:1px 6px;font:inherit;font-size:.9em}
#panel table{margin:10px auto;text-align:left;border-collapse:collapse}#panel td{padding:2px 10px}
#panel a{color:#ffd400;pointer-events:auto}
@media (max-height:820px){#panel .mission{padding:12px 26px}#panel .mission h1{font-size:1.4em;margin:0}#panel .mission p{margin:7px 0}
  #panel .levels{margin:6px 0 4px}#panel .levels span{width:1.8em;height:1.8em;line-height:1.8em}#panel .go{margin-top:6px}
  #panel .ctrl{padding:6px 18px;line-height:1.25}#panel .ctrl td{padding:1px 8px}#panel .ctrl kbd{padding:0 5px;font-size:.85em}#panel .cards{gap:8px}}
`;

export interface OsdData {
  mode: string; armed: boolean; flightTime: number; targetTime: number;
  voltage: number; mah: number; throttle: number; speedKmh: number; alt: number;
  lq: number; roll: number; pitch: number; score: number; round: number; roundName: string; best: number;
  pilot: string;
  targetDist: number; targetBearing: { x: number; y: number; onScreen: boolean } | null;
  warnings: string[]; message: string;
  /** Before take-off: explain arming (keyboard or touch), or '' to hide. */
  armTip: '' | 'desk' | 'touch';
}

const fmt = (t: number) => {
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
};

export class Osd {
  private el: Record<string, HTMLElement> = {};
  private horizon: HTMLElement;
  private arrow: HTMLElement;
  panel: HTMLElement;
  private armTip: HTMLElement;
  private armTipMode = '';
  private lastHtml = '';

  constructor() {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    const root = document.createElement('div');
    root.id = 'osd';
    root.innerHTML = ['tl', 'tc', 'tr', 'ml', 'mr', 'bl', 'bc', 'br', 'warn']
      .map((k) => `<div class="o ${k}" data-k="${k}"></div>`).join('') +
      `<div class="o cross"><i style="left:-14px;top:-1px;width:10px;height:2px"></i><i style="left:4px;top:-1px;width:10px;height:2px"></i>
       <i style="left:-1px;top:-14px;width:2px;height:10px"></i><i style="left:-1px;top:4px;width:2px;height:10px"></i></div>
       <div id="horizon"></div><div id="arrow">▲</div><div class="armtip"></div>
       <img class="badge l" src="${dragonUrl}" alt=""><img class="badge r" src="${chevronUrl}" alt="">`;
    document.body.appendChild(root);
    root.querySelectorAll<HTMLElement>('[data-k]').forEach((e) => (this.el[e.dataset.k!] = e));
    this.horizon = root.querySelector('#horizon')!;
    this.arrow = root.querySelector('#arrow')!;
    this.armTip = root.querySelector('.armtip')!;
    this.horizon.innerHTML = [-2, -1, 1, 2].map((i) => `<i data-p="${i}" style="left:-${i < 0 ? 70 : 70}px;width:${i % 2 ? 140 : 90}px"></i>`).join('');
    this.panel = document.createElement('div');
    this.panel.id = 'panel';
    document.body.appendChild(this.panel);
  }

  /** One window, or several one above another (an array of [html, class]), or none (null). */
  showPanel(html: string | [string, string][] | null, cls = '') {
    this.panel.style.display = html ? 'flex' : 'none';
    if (!html) { this.lastHtml = ''; return; }
    const out = Array.isArray(html)
      ? `<div class="cards">${html.map(([h, c]) => `<div class="card ${c}">${h}</div>`).join('')}</div>`
      : `<div class="card ${cls}">${html}</div>`;
    if (this.lastHtml !== out) { this.panel.innerHTML = out; this.lastHtml = out; }
  }

  update(d: OsdData) {
    // top left: throttle and flight time, the battery right under them; top centre: the name and the arming state;
    // bottom left: altitude over speed
    this.el.tl.textContent = `ГАЗ ${String(Math.round(d.throttle * 100)).padStart(3)}%\nПОЛІТ ${fmt(d.flightTime)}\n${d.voltage.toFixed(1)}V\n${Math.round(d.mah)}MAH`;
    this.el.tc.textContent = `DRAGONLAB\n${d.pilot.toUpperCase()}\n${d.armed ? 'ARMED' : 'DISARMED'}  ${d.mode}`;
    this.el.tr.textContent = `LQ ${String(Math.round(d.lq)).padStart(3)}\nRSSI ${Math.round(d.lq * 0.9)}%`;
    this.el.ml.textContent = '';
    this.el.mr.textContent = '';
    this.el.bl.textContent = `ВИС ${d.alt.toFixed(0).padStart(3)} М\n${String(Math.round(d.speedKmh)).padStart(3)} КМ/Г`;
    this.el.bc.textContent = `ЦІЛЬ ${Number.isFinite(d.targetDist) ? Math.round(d.targetDist) + ' М' : '---'}  ⏱ ${fmt(d.targetTime)}`;
    this.el.br.textContent = `РІВЕНЬ ${d.round} ${d.roundName}\nОЧКИ ${d.score}\nРЕКОРД ${d.best}`;
    this.el.warn.textContent = d.message || d.warnings.join('\n');
    this.el.warn.classList.toggle('big', !!d.message);
    this.el.warn.style.animation = d.message ? 'none' : '';
    this.el.warn.style.color = d.message ? '#fff' : '#ff4040';
    if (d.armTip !== this.armTipMode) {
      this.armTipMode = d.armTip;
      this.armTip.style.display = d.armTip ? 'block' : 'none';
      this.armTip.classList.toggle('touch', d.armTip === 'touch');
      this.armTip.innerHTML = d.armTip === 'touch'
        ? `Щоб злетіти, <b>заармте дрон</b> – натисніть кнопку <b>ARM</b> угорі.<br>
           Арм – це увімкнення моторів: поки дрон не заармлений, пропелери не крутяться.<br>
           Потім лівий палець угору – дрон піде вгору.`
        : `Щоб злетіти, <b>заармте дрон</b> – натисніть<br><span class="key">ПРОБІЛ</span><br>
           Арм – це увімкнення моторів: поки дрон не заармлений, пропелери не крутяться.<br>
           Потім <b>W</b> – вгору, мишею – нахил.`;
    }

    // artificial horizon: bars shift with pitch, rotate with roll
    const px = 6; // pixels per degree
    const pitchDeg = (d.pitch * 180) / Math.PI;
    this.horizon.style.transform = `rotate(${(-d.roll * 180) / Math.PI}deg)`;
    this.horizon.querySelectorAll<HTMLElement>('i').forEach((b) => {
      const p = Number(b.dataset.p) * 10;
      b.style.top = `${(pitchDeg - p) * px}px`;
    });

    const b = d.targetBearing;
    if (b && !b.onScreen) {
      this.arrow.style.display = 'block';
      this.arrow.style.left = `${b.x}px`;
      this.arrow.style.top = `${b.y}px`;
      this.arrow.style.transform = `rotate(${Math.atan2(b.y - innerHeight / 2, b.x - innerWidth / 2) * 180 / Math.PI + 90}deg)`;
    } else this.arrow.style.display = 'none';
  }
}
