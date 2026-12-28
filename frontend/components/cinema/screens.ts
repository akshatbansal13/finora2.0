import * as THREE from "three";
import prices from "./prices.json";

/* What the phone and the floating cards show, drawn from the same data the app uses. */

const INK = "#f6f1e6", DIM = "#a7a39a", GOLD = "#d8b46a", UP = "#4bd07a", DOWN = "#f47577", CARD = "#16181b";
type Draw = CanvasRenderingContext2D;

function texture(w: number, h: number, paint: (c: Draw) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  paint(canvas.getContext("2d")!);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

export function screens(font: string) {
  const text = (c: Draw, value: string, x: number, y: number, size: number, color = INK, weight = 400, align: CanvasTextAlign = "left") => {
    c.font = `${weight} ${size}px ${font}`;
    c.fillStyle = color;
    c.textAlign = align;
    c.fillText(value, x, y);
  };
  const wrap = (c: Draw, value: string, x: number, y: number, width: number, size: number, color = INK) => {
    c.font = `400 ${size}px ${font}`;
    let line = "";
    for (const word of value.split(" ")) {
      if (c.measureText(`${line} ${word}`).width > width) {
        text(c, line, x, y, size, color);
        y += size * 1.4;
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    text(c, line, x, y, size, color);
    return y + size * 1.4;
  };
  const chart = (c: Draw, values: number[], x: number, y: number, w: number, h: number) => {
    const low = Math.min(...values), high = Math.max(...values);
    const at = (v: number, i: number) => [x + (i / (values.length - 1)) * w, y + h - ((v - low) / (high - low)) * h] as const;
    c.beginPath();
    values.forEach((v, i) => c.lineTo(...at(v, i)));
    c.strokeStyle = GOLD;
    c.lineWidth = 5;
    c.lineJoin = "round";
    c.stroke();
    c.lineTo(x + w, y + h);
    c.lineTo(x, y + h);
    const fill = c.createLinearGradient(0, y, 0, y + h);
    fill.addColorStop(0, "rgba(216,180,106,.3)");
    fill.addColorStop(1, "rgba(216,180,106,0)");
    c.fillStyle = fill;
    c.fill();
  };
  const card = (c: Draw, x: number, y: number, w: number, h: number, color = CARD) => {
    c.fillStyle = color;
    c.beginPath();
    c.roundRect(x, y, w, h, 36);
    c.fill();
  };
  const year = (ticker: keyof typeof prices.series) => {
    const v = prices.series[ticker];
    return { values: v, last: v[v.length - 1], change: (v[v.length - 1] / v[0] - 1) * 100 };
  };
  const signed = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(1)}%`;

  const phone = texture(840, 1760, (c) => {
    c.fillStyle = "#0b0c0e";
    c.fillRect(0, 0, 840, 1760);
    const apple = year("AAPL");
    text(c, "Apple", 60, 210, 64, INK, 600);
    text(c, "AAPL", 60, 262, 32, DIM);
    text(c, `$${apple.last.toFixed(2)}`, 60, 390, 100, INK, 600);
    text(c, `${signed(apple.change)} in 12 months`, 60, 446, 34, apple.change >= 0 ? UP : DOWN, 500);
    chart(c, apple.values, 60, 510, 720, 400);
    text(c, "Also watching", 60, 1030, 36, DIM, 500);
    ([["MSFT", "Microsoft", "$"], ["NVDA", "Nvidia", "$"], ["RELIANCE.NS", "Reliance", "₹"], ["TCS.NS", "TCS", "₹"]] as const).forEach(([ticker, name, sign], i) => {
      const s = year(ticker), y = 1070 + i * 158;
      card(c, 40, y, 760, 136);
      text(c, name, 80, y + 82, 40, INK, 500);
      text(c, `${sign}${s.last.toLocaleString("en-US", { maximumFractionDigits: 0 })}`, 760, y + 62, 38, INK, 500, "right");
      text(c, signed(s.change), 760, y + 106, 28, s.change >= 0 ? UP : DOWN, 500, "right");
    });
  });

  const report = texture(1000, 760, (c) => {
    c.fillStyle = CARD;
    c.fillRect(0, 0, 1000, 760);
    text(c, "Sample report: Microsoft", 64, 96, 32, DIM);
    text(c, "Buy", 64, 196, 88, INK, 600);
    text(c, "78% confidence", 936, 190, 36, GOLD, 500, "right");
    text(c, "The case for", 64, 290, 34, UP, 600);
    let y = wrap(c, "Net income rose 31.3% and the net margin reached 40.3%. [2][3]", 64, 344, 860, 36);
    text(c, "The case against", 64, y + 48, 34, DOWN, 600);
    y = wrap(c, "Free cash flow fell 6.5%, so the company made less cash than the year before. [8]", 64, y + 102, 860, 36);
    text(c, "20 claims checked against their sources", 64, 700, 30, DIM);
  });

  const filing = texture(1000, 700, (c) => {
    c.fillStyle = CARD;
    c.fillRect(0, 0, 1000, 700);
    card(c, 64, 64, 872, 150, "#24272b");
    wrap(c, "How did long-term debt change last year?", 104, 152, 800, 38);
    wrap(c, "It fell by $1,099.6 million, or 34.5%, from 2024 to 2025.", 64, 310, 860, 46);
    c.strokeStyle = GOLD;
    c.lineWidth = 3;
    c.beginPath();
    c.roundRect(64, 480, 600, 92, 46);
    c.stroke();
    text(c, "Annual report, page 6", 112, 538, 34, GOLD, 500);
    text(c, "Example filing", 64, 650, 30, DIM);
  });

  const alert = texture(1000, 420, (c) => {
    c.fillStyle = CARD;
    c.fillRect(0, 0, 1000, 420);
    const nvidia = year("NVDA");
    text(c, "Nvidia", 64, 110, 48, INK, 600);
    text(c, `$${nvidia.last.toFixed(2)}`, 936, 110, 48, INK, 600, "right");
    chart(c, nvidia.values, 64, 160, 872, 200);
  });

  return { phone, report, filing, alert };
}
