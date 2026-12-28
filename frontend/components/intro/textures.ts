import * as THREE from "three";

function draw(w: number, h: number, paint: (c: CanvasRenderingContext2D) => void, color = true) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  paint(canvas.getContext("2d")!);
  const texture = new THREE.CanvasTexture(canvas);
  if (color) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Height map for the coin face: white is raised. */
export function coinBump(font: string) {
  return draw(
    512,
    512,
    (c) => {
      c.fillStyle = "#555";
      c.fillRect(0, 0, 512, 512);
      c.translate(256, 256);
      c.fillStyle = c.strokeStyle = "#fff";
      for (let i = 0; i < 60; i++) {
        c.rotate((Math.PI * 2) / 60);
        c.beginPath();
        c.arc(0, -228, 6, 0, Math.PI * 2);
        c.fill();
      }
      c.lineWidth = 5;
      c.beginPath();
      c.arc(0, 0, 204, 0, Math.PI * 2);
      c.stroke();
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.font = `800 290px ${font}`;
      c.fillText("F", 6, 18);
    },
    false,
  );
}

/** Soft round falloff, used for floors and glows. */
export function glowTexture() {
  return draw(256, 256, (c) => {
    const g = c.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.45, "rgba(255,255,255,.42)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, 256, 256);
  });
}

/** Fine weave used as a bump map so cloth does not look like plastic. */
export function weaveTexture() {
  const texture = draw(
    128,
    128,
    (c) => {
      for (let y = 0; y < 128; y += 2)
        for (let x = 0; x < 128; x += 2) {
          const v = 110 + (((x + y) / 2) % 4 < 2 ? 50 : 0) + ((x * 7 + y * 13) % 11) * 5;
          c.fillStyle = `rgb(${v},${v},${v})`;
          c.fillRect(x, y, 2, 2);
        }
    },
    false,
  );
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(14, 10);
  return texture;
}

export function pinstripeTexture() {
  const texture = draw(128, 16, (c) => {
    c.fillStyle = "#4a4d55";
    c.fillRect(0, 0, 128, 16);
    c.fillStyle = "#b9bcc4";
    for (let x = 4; x < 128; x += 16) c.fillRect(x, 0, 2, 16);
  });
  texture.wrapS = THREE.RepeatWrapping;
  texture.repeat.set(2, 1);
  return texture;
}

/** Woven gold brocade for the waistcoat. */
export function brocadeTexture() {
  const texture = draw(128, 128, (c) => {
    c.fillStyle = "#a5803a";
    c.fillRect(0, 0, 128, 128);
    c.strokeStyle = c.fillStyle = "#d9b566";
    c.lineWidth = 2.5;
    for (const [x, y] of [[64, 64], [0, 0], [128, 0], [0, 128], [128, 128]]) {
      for (let k = 0; k < 4; k++) {
        c.save();
        c.translate(x, y);
        c.rotate((k * Math.PI) / 2);
        c.beginPath();
        c.ellipse(0, -20, 8, 17, 0, 0, Math.PI * 2);
        c.stroke();
        c.restore();
      }
      c.beginPath();
      c.arc(x, y, 5, 0, Math.PI * 2);
      c.fill();
    }
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(16, 7);
  return texture;
}
