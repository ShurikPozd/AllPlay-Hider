// «Видео» без файла: рисуем на холсте и отдаём потоком в <video>
function makeVideo(v, w = 1280, h = 720) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d");
  setInterval(() => {
    const k = g.createLinearGradient(0, 0, w, h);
    k.addColorStop(0, "#27566b"); k.addColorStop(1, "#c98a5a");
    g.fillStyle = k; g.fillRect(0, 0, w, h);
    g.fillStyle = "#f3e2b8"; g.beginPath(); g.arc(w * 0.7, h * 0.3, h * 0.12, 0, 7); g.fill();
    g.fillStyle = "#1d3540"; g.beginPath(); g.moveTo(0, h); g.lineTo(w * 0.3, h * 0.45); g.lineTo(w * 0.55, h * 0.8); g.lineTo(w * 0.8, h * 0.5); g.lineTo(w, h); g.fill();
  }, 100);
  v.muted = true;
  v.srcObject = c.captureStream(10);
}
// Короткий ролик настоящим файлом (3 с тишины в WAV) — у него, в отличие от потока, есть длина
async function shortClip() {
  const n = 8000 * 3, b = new DataView(new ArrayBuffer(44 + n));
  const str = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); b.setUint32(4, 36 + n, true); str(8, "WAVEfmt "); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, 8000, true); b.setUint32(28, 8000, true); b.setUint16(32, 1, true); b.setUint16(34, 8, true); str(36, "data"); b.setUint32(40, n, true);
  for (let i = 0; i < n; i++) b.setUint8(44 + i, 128);
  return URL.createObjectURL(new Blob([b], { type: "audio/wav" }));
}
