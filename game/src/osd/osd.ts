// Betaflight-style on-screen display, plain DOM over the canvas.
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
#osd .cross{left:50%;top:50%;width:0;height:0}
#osd .cross i{position:absolute;background:#fff;box-shadow:0 0 0 1px #000}
#horizon{position:absolute;left:50%;top:50%;width:0;height:0}
#horizon i{position:absolute;background:#fff;height:2px;box-shadow:0 0 0 1px #000}
#arrow{position:absolute;width:30px;height:30px;margin:-15px 0 0 -15px;font-size:26px;text-align:center;color:#ffd400;display:none}
#panel{position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.55);color:#fff;
  font:500 clamp(14px,2.2vmin,20px)/1.5 system-ui,sans-serif;text-align:center;z-index:10;cursor:pointer}
#panel .card{background:rgba(12,14,12,.92);border:1px solid #ffffff44;border-radius:10px;padding:28px 40px;max-width:min(560px,92vw)}
#panel .cards{display:flex;gap:18px;align-items:stretch;justify-content:center;flex-wrap:wrap;max-width:96vw;max-height:96vh;overflow:auto}
#panel .cards .card{padding:22px 28px;max-width:min(470px,94vw);flex:1 1 300px}
#panel h2{margin:0 0 8px;font-size:1.15em;letter-spacing:.06em;color:#ffd400}
#panel .go{margin-top:14px;font-weight:700}
#panel .cert{border-color:#ffd400;box-shadow:0 0 30px #ffd40055}
#panel h1{margin:0 0 6px;font-size:1.7em;letter-spacing:.05em}
#panel kbd{background:#333;border:1px solid #666;border-radius:4px;padding:1px 6px;font:inherit;font-size:.9em}
#panel table{margin:10px auto;text-align:left;border-collapse:collapse}#panel td{padding:2px 10px}
#panel a{color:#ffd400;pointer-events:auto}
`;

export interface OsdData {
  mode: string; armed: boolean; flightTime: number; targetTime: number;
  voltage: number; mah: number; throttle: number; speedKmh: number; alt: number;
  lq: number; roll: number; pitch: number; score: number; round: number; roundName: string; best: number;
  targetDist: number; targetBearing: { x: number; y: number; onScreen: boolean } | null;
  warnings: string[]; message: string;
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
       <div id="horizon"></div><div id="arrow">▲</div>`;
    document.body.appendChild(root);
    root.querySelectorAll<HTMLElement>('[data-k]').forEach((e) => (this.el[e.dataset.k!] = e));
    this.horizon = root.querySelector('#horizon')!;
    this.arrow = root.querySelector('#arrow')!;
    this.horizon.innerHTML = [-2, -1, 1, 2].map((i) => `<i data-p="${i}" style="left:-${i < 0 ? 70 : 70}px;width:${i % 2 ? 140 : 90}px"></i>`).join('');
    this.panel = document.createElement('div');
    this.panel.id = 'panel';
    document.body.appendChild(this.panel);
  }

  /** One window, or several side by side (an array), or none (null). */
  showPanel(html: string | string[] | null, cls = '') {
    this.panel.style.display = html ? 'flex' : 'none';
    if (!html) return;
    const out = Array.isArray(html)
      ? `<div class="cards">${html.map((h) => `<div class="card ${cls}">${h}</div>`).join('')}</div>`
      : `<div class="card ${cls}">${html}</div>`;
    if (this.panel.innerHTML !== out) this.panel.innerHTML = out;
  }

  update(d: OsdData) {
    // top left: throttle and flight time, the battery right under them; top centre: the name and the arming state;
    // bottom left: speed
    this.el.tl.textContent = `ГАЗ ${String(Math.round(d.throttle * 100)).padStart(3)}%\nПОЛІТ ${fmt(d.flightTime)}\n${d.voltage.toFixed(1)}V\n${Math.round(d.mah)}MAH`;
    this.el.tc.textContent = `DRAGONLAB\n${d.armed ? 'ARMED' : 'DISARMED'}  ${d.mode}`;
    this.el.tr.textContent = `LQ ${String(Math.round(d.lq)).padStart(3)}\nRSSI ${Math.round(d.lq * 0.9)}%`;
    this.el.ml.textContent = '';
    this.el.mr.textContent = `${d.alt.toFixed(0).padStart(3)} М`;
    this.el.bl.textContent = `${String(Math.round(d.speedKmh)).padStart(3)} КМ/Г`;
    this.el.bc.textContent = `ЦІЛЬ ${Number.isFinite(d.targetDist) ? Math.round(d.targetDist) + ' М' : '---'}  ⏱ ${fmt(d.targetTime)}`;
    this.el.br.textContent = `РАУНД ${d.round} ${d.roundName}\nОЧКИ ${d.score}\nРЕКОРД ${d.best}`;
    this.el.warn.textContent = d.message || d.warnings.join('\n');
    this.el.warn.classList.toggle('big', !!d.message);
    this.el.warn.style.animation = d.message ? 'none' : '';
    this.el.warn.style.color = d.message ? '#fff' : '#ff4040';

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
