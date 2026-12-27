// 나만의 캐릭터 만들기 — 첫 화면 → 캐릭터 고르기 → 꾸미기 → 완성
// 모든 캐릭터 레이어는 1024×1024 투명 PNG이며 (0,0)에 같은 크기로 그린다 (CLAUDE.md).
import { resolveSkinLayers, resolveEffect, makeTintedExpression, DEFAULT_TONE } from './avatar-color-effects.mjs';

const SIZE = 1024;
const [P, C, BOUNDS, DECOR, HAIR_FIT] = await Promise.all(
  ['./asset-plan.json', './assets/color-effects-catalog.json', './assets/layer-bounds.json', './assets/expression-decor.json', './assets/hair-fit.json'].map(u =>
    fetch(u).then(r => { if (!r.ok) throw new Error(u + ' 를 읽지 못했습니다'); return r.json(); }))
);

const BASE_LABEL = { boy: '남자 캐릭터', girl: '여자 캐릭터' };
const STEP_LABEL = {
  faceShapes: '얼굴형', colors: '피부색', hair: '머리 스타일', expressions: '얼굴 표정', tops: '상의',
  bottoms: '하의', shoes: '신발', accessories: '액세서리', effects: '감정 효과', backgrounds: '배경',
};
const STEPS = P.flow.filter(s => STEP_LABEL[s]);

const defaults = () => ({
  faceShapeId: 'round', faceColorId: DEFAULT_TONE, bodyColorId: DEFAULT_TONE,
  hair: 0, expression: 0, top: 0, bottom: 0, shoes: 0, accessories: [], accColors: {}, hatAdjust: { scale: 1, dy: 0 }, effect: 'none',
  background: { type: 'color', index: 0 },
});
const state = { base: 'boy', step: 0, ...defaults() };

const $ = id => document.getElementById(id);

// ---------- 이미지 로딩 ----------
const imgCache = new Map();
function load(src) {
  if (!imgCache.has(src)) imgCache.set(src, new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => { imgCache.delete(src); rej(new Error('이미지를 읽지 못했어요: ' + src)); };
    img.src = src;
  }));
  return imgCache.get(src);
}
const tintCache = new Map();
async function tintedExpression(src, tone, base) {
  if (!tone || tone.id === DEFAULT_TONE) return load(src);
  const key = src + '|' + tone.id;
  if (!tintCache.has(key)) tintCache.set(key, load(src).then(img => makeTintedExpression(img, tone, base)));
  return tintCache.get(key);
}

// ---------- 현재 선택 해석 ----------
// 액세서리는 여러 개를 고를 수 있고, 같은 자리(slot)끼리는 하나만 남는다.
const ACC_SLOT_LABEL = { head: '모자·왕관', eyes: '안경', ears: '헤드셋', earring: '귀걸이', hairpin: '헤어핀' };
function accSlot(it) {
  if (it.layerOrder === 'beforeHair') return 'earring';
  if (it.anchor === 'head') return 'head';
  if (it.anchor === 'eyes') return 'eyes';
  if (it.anchor === 'hair') return 'hairpin';
  return 'ears';
}
// 머리 뒤 → 머리 → 헤어핀 → 안경 → 모자 → 헤드셋 순서로 그린다
const ACC_ORDER_AFTER_HAIR = ['hairpin', 'eyes', 'head', 'ears'];
function toggleAccessory(i) {
  const items = P.accessoriesByBase[state.base].items;
  if (state.accessories.includes(i)) state.accessories = state.accessories.filter(x => x !== i);
  else {
    const slot = accSlot(items[i]);
    state.accessories = [...state.accessories.filter(x => accSlot(items[x]) !== slot), i];
  }
}

function resolve(s) {
  const b = s.base;
  const skin = resolveSkinLayers(C, b, s.faceColorId, s.bodyColorId, s.faceShapeId);
  const bottom = P.bottomsByBase[b].items[s.bottom];
  const shoe = P.shoesByBase[b].items[s.shoes];
  const accs = s.accessories.map(i => P.accessoriesByBase[b].items[i]).filter(Boolean);
  return {
    skin, bottom, accs,
    hair: P.hairByBase[b][s.hair],
    expression: P.expressionsByBase[b].items[s.expression],
    top: P.topsByBase[b].items[s.top],
    // 발목 길이 긴바지와 함께일 때는 바지 안으로 들어가는 신발 PNG 사용
    shoeSrc: bottom.length === 'ankle' && shoe.underLongPantsSrc ? shoe.underLongPantsSrc : shoe.src,
    effect: resolveEffect(C, s.effect),
  };
}

// 배경 → 몸 → 얼굴 → 신발 → 하의 → 상의 → 표정 → beforeHair 액세서리 → 머리 → 나머지 액세서리 → 효과
async function compose(ctx, s, { background = true } = {}) {
  const r = resolve(s);
  const bgImg = background && s.background.type === 'image'
    ? load(P.backgroundImages.find(x => x.id === s.background.id).src) : null;
  const refFace = C.faceShapesByBase[s.base].items.find(x => x.id === 'round').faceSrcByTone.peach;
  const [bg, body, face, shoes, bottom, top, expr, hair, effect, mask, refHair, refFaceImg, ...accImgs] = await Promise.all([
    bgImg, load(r.skin.body), load(r.skin.face), load(r.shoeSrc), load(r.bottom.src), load(r.top.src),
    tintedExpression(r.expression.src, r.skin.tone, s.base), load(r.hair.fitted),
    r.effect ? load(r.effect.src) : null,
    load(`assets/avatars/${s.base}/base/undershirt-mask.png`),
    load(P.hairByBase[s.base][0].fitted), load(refFace),
    ...r.accs.map(a => Promise.all([load(a.src), a.hairMaskSrc ? load(a.hairMaskSrc) : null])),
  ]);
  const bodyTone = C.skinColorsByBase[s.base].items.find(t => t.id === s.bodyColorId);
  const accs = r.accs.map((item, i) => ({
    item, slot: accSlot(item), hairMask: accImgs[i][1],
    img: s.accColors[item.src] ? recolorAccessory(accImgs[i][0], item.src, s.accColors[item.src]) : accImgs[i][0],
  }));
  // 얼굴형에 맞춰 머리 폭을 맞춘다 (머리 PNG는 동그란 얼굴 기준으로 그려져 있음)
  // + 머리마다 앞머리가 눈썹 바로 위에서 끝나도록 위로 올린다 (hair-fit.json, scripts/build-layer-bounds.py)
  const fitHair = fittedHairLayer(hair, faceRowRatios(face, refFaceImg), HAIR_FIT[r.hair.fitted] || 0);
  const refHairFit = fittedHairLayer(refHair, null, HAIR_FIT[P.hairByBase[s.base][0].fitted] || 0);   // 모자 맞춤 기준도 같은 보정
  const layers = { bg, body, face, shoes, bottom, top, expr, hair: fitHair, effect, mask, accs, refHair: refHairFit, refFaceImg,
    decor: DECOR[r.expression.src] || [], shoeSrcPath: r.shoeSrc, hatAdjust: s.hatAdjust, skinColor: bodyTone?.color || '#F9BA93' };
  return () => paint(ctx, s, layers, background);
}

// ---------- 액세서리 색 바꾸기 ----------
// 모자·헤드셋·헤드폰·헬멧은 색을 고를 수 있다. PNG에서 가장 많이 쓰인 '주 색상'(채도 있는 색의 색상환 최빈값)
// 근처 픽셀만 고른 색의 색상·채도로 바꾸고 밝기(입체감)는 그대로 둔다. 별·보석·금색 장식처럼 다른 색은 유지.
const ACC_COLORS = [
  { id: 'red', name: '빨강', hex: '#e2574c' }, { id: 'orange', name: '주황', hex: '#f0913a' },
  { id: 'yellow', name: '노랑', hex: '#f2c94c' }, { id: 'green', name: '초록', hex: '#6fbf73' },
  { id: 'mint', name: '민트', hex: '#7fd6c2' }, { id: 'blue', name: '파랑', hex: '#4f86d9' },
  { id: 'purple', name: '보라', hex: '#9b7fd6' }, { id: 'pink', name: '분홍', hex: '#f08fb5' },
  { id: 'black', name: '검정', hex: '#3a3a40' }, { id: 'white', name: '흰색', hex: '#f4f1ea' },
];
const ACC_COLOR_SLOTS = new Set(['head', 'ears', 'earring']);   // 모자·왕관·헬멧, 헤드셋·헤드폰, 귀걸이·피어싱
function rgb2hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function hsl2rgb(h, s, l) {
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}
const recolorCache = new Map();
function recolorAccessory(img, src, hex) {
  const key = src + '|' + hex;
  if (recolorCache.has(key)) return recolorCache.get(key);
  const c = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, SIZE, SIZE);
  const b = BOUNDS[src] || [0, 0, SIZE, SIZE];
  const w = b[2] - b[0] + 1, h = b[3] - b[1] + 1;
  const id = g.getImageData(b[0], b[1], w, h), d = id.data;
  // 주 색상 찾기 (36칸 색상환 히스토그램, 채도·밝기 가중)
  const hist = new Float32Array(36);
  let opaque = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) {           // 반투명 테두리는 제외
    opaque++;
    const [hh, ss, ll] = rgb2hsl(d[i], d[i + 1], d[i + 2]);
    if (ss > 0.1 && ll > 0.12 && ll < 0.95) hist[Math.floor(hh / 10) % 36] += ss;   // 파스텔 보석도 잡히게
  }
  let best = 0; for (let i = 1; i < 36; i++) if (hist[i] > hist[best]) best = i;
  const domH = best * 10 + 5;
  // 무채색 위주(흰·검정 모자)면 밝기 기준으로 칠한다
  const achromatic = hist[best] < opaque * 0.04;   // 크기와 상관없이 비율로 판단
  const [tH, tS, tL] = rgb2hsl(...[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)));
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 8) continue;
    const [hh, ss, ll] = rgb2hsl(d[i], d[i + 1], d[i + 2]);
    let dh = Math.abs(hh - domH); dh = Math.min(dh, 360 - dh);
    const pick = achromatic ? ss < 0.2 : (dh < 30 && ss > 0.08);
    if (!pick) continue;
    // 밝기는 원래 입체감을 살리되 고른 색 쪽으로 옮긴다 (흰색·검정도 표현되도록)
    const nl = Math.min(0.97, Math.max(0.05, ll + (tL - 0.55) * 0.8));
    const [r, gg, bb] = hsl2rgb(tH, tS, nl);
    d[i] = r; d[i + 1] = gg; d[i + 2] = bb;
  }
  g.putImageData(id, b[0], b[1]);
  c.src = key;
  if (recolorCache.size > 40) recolorCache.clear();
  recolorCache.set(key, c);
  return c;
}

// ---------- 얼굴형별 머리 맞춤 ----------
// 머리 PNG는 동그란 얼굴 기준이라, 얼굴형마다 이마·관자놀이·볼 폭이 다르면 얼굴 윤곽이 머리 밖으로 튀어나오거나
// 머리가 떠 보인다. 줄(y)마다 지금 얼굴과 동그란 얼굴의 폭(가운데 덩어리) 비율을 구해 부드럽게 다듬고,
// 머리 레이어를 줄 단위로 얼굴 중심(x=512) 기준으로 넓히거나 줄인다.
//  - 얼굴 위(정수리 위 머리): 얼굴 맨 윗부분 비율을 이어 씀
//  - 얼굴 아래(긴 머리): 턱 부근 비율에서 60줄에 걸쳐 1로 돌아감
const faceRowCache = new Map();
function faceRowWidths(img) {
  if (!faceRowCache.has(img.src)) {
    const c = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, SIZE, SIZE);
    const d = g.getImageData(0, 0, SIZE, SIZE).data, w = new Float32Array(SIZE);
    for (let y = 0; y < SIZE; y++) {
      if (d[(y * SIZE + 512) * 4 + 3] <= 60) continue;
      let l = 512, r = 512;
      while (l > 300 && d[(y * SIZE + l - 1) * 4 + 3] > 60) l--;
      while (r < 724 && d[(y * SIZE + r + 1) * 4 + 3] > 60) r++;
      w[y] = r - l;
    }
    faceRowCache.set(img.src, w);
  }
  return faceRowCache.get(img.src);
}
const ratioCache = new Map();
function faceRowRatios(face, refFace) {
  const key = face.src + '|' + refFace.src;
  if (ratioCache.has(key)) return ratioCache.get(key);
  const a = faceRowWidths(face), b = faceRowWidths(refFace), raw = new Float32Array(SIZE).fill(NaN);
  let top = -1, bot = -1;
  for (let y = 0; y < SIZE; y++) if (a[y] > 40 && b[y] > 40) { raw[y] = a[y] / b[y]; if (top < 0) top = y; bot = y; }
  const out = new Float32Array(SIZE).fill(1);
  if (top >= 0) {
    // 귀 높이처럼 갑자기 튀는 줄은 앞뒤 15줄 평균으로 다듬는다
    for (let y = top; y <= bot; y++) {
      let s = 0, n = 0;
      for (let k = -15; k <= 15; k++) { const v = raw[y + k]; if (v === v) { s += v; n++; } }
      out[y] = Math.min(1.18, Math.max(0.86, n ? s / n : 1));
    }
    for (let y = 0; y < top; y++) out[y] = out[top + 8];
    const last = out[bot - 10];
    for (let y = bot - 9; y < SIZE; y++) { const t = Math.min(1, Math.max(0, (y - (bot - 9)) / 60)); out[y] = last + (1 - last) * t; }
  }
  const same = out.every(v => Math.abs(v - 1) < 0.004);
  const res = same ? null : out;
  ratioCache.set(key, res);
  return res;
}
const hairFitCache = new Map();
function fittedHairLayer(hair, ratios, dy = 0) {
  if (!ratios && !dy) return hair;
  const key = hair.src + '|' + (ratios ? Array.from(ratios.filter((_, i) => i % 32 === 0), v => v.toFixed(3)).join(',') : '1') + '|y' + dy;
  if (!hairFitCache.has(key)) {
    const c = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
    const g = c.getContext('2d');
    if (!ratios) g.drawImage(hair, 0, dy, SIZE, SIZE);
    else for (let y = 0; y < SIZE; y++) {
      const sy = y - dy; if (sy < 0 || sy >= SIZE) continue;
      const r = ratios[y];
      g.drawImage(hair, 0, sy, SIZE, 1, SIZE / 2 - SIZE * r / 2, y, SIZE * r, 1);
    }
    c.src = key;                                   // 모자 맞춤 캐시 키로 쓰임
    if (hairFitCache.size > 30) hairFitCache.clear();
    hairFitCache.set(key, c);
  }
  return hairFitCache.get(key);
}

let hairScratch, figScratch, fxScratch;
const scratch = () => Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });

// 대상 레이어 아래로 부드러운 접촉 그림자를 드리운다 (받는 쪽 캔버스의 불투명 영역에만)
function contactShadow(target, receiver, img, { dy = 5, blur = 3, color = 'rgba(70,35,20,.38)' } = {}) {
  const fx = fxScratch.getContext('2d');
  fx.clearRect(0, 0, SIZE, SIZE);
  fx.filter = `blur(${blur}px)`;
  fx.drawImage(img, 0, dy, SIZE, SIZE);
  fx.filter = 'none';
  fx.globalCompositeOperation = 'source-in';
  fx.fillStyle = color; fx.fillRect(0, 0, SIZE, SIZE);
  fx.globalCompositeOperation = 'destination-in';
  fx.drawImage(receiver, 0, 0);
  fx.globalCompositeOperation = 'source-over';
  target.drawImage(fxScratch, 0, 0);
}

function paint(ctx, s, L, background) {
  ctx.clearRect(0, 0, SIZE, SIZE);
  if (background) {
    if (L.bg) drawCover(ctx, L.bg);
    else { ctx.fillStyle = P.backgroundPresets[s.background.index].color; ctx.fillRect(0, 0, SIZE, SIZE); }
  }
  // 캐릭터는 별도 캔버스에서 조립해, 그림자가 배경이 아닌 캐릭터 위에만 떨어지게 한다
  figScratch ??= scratch(); fxScratch ??= scratch(); hairScratch ??= scratch();
  const fig = figScratch.getContext('2d', { willReadFrequently: true });
  fig.clearRect(0, 0, SIZE, SIZE);
  fig.drawImage(L.body, 0, 0, SIZE, SIZE);
  fig.drawImage(L.face, 0, 0, SIZE, SIZE);

  // 1) 옷을 몸에 맞춘다: 기본 속옷·반바지 정리 + 소매 밖으로 비치는 팔 피부 정리
  const fittedTop = extendSleeves(L.top, s.base, L.body);
  const erasedTop = fitClothes(fig, L.mask, fittedTop, L.bottom, L.skinColor);
  // 옷은 (소매만 맞춘) 원본 그림으로 그리고, 목은 아래 neckOverlay로 부드럽게 덮는다 → 깎인 조각·계단 없음
  const neck = buildNeckOverlay(fittedTop, erasedTop);
  const topLayer = fittedTop;

  // 여자 신발은 발목이 이미 신발 안으로 들어가게 그려져 있어 남자 신발만 맞춘다
  const shoeFit = s.base === 'boy' ? fittedShoes(L.shoes, L.body) : { canvas: L.shoes, inside: null };
  fig.drawImage(shoeFit.canvas, 0, 0, SIZE, SIZE);
  shadeInsideShoes(fig, shoeFit);
  fig.drawImage(L.bottom, 0, 0, SIZE, SIZE);
  contactShadow(fig, figScratch, topLayer);           // 2) 소매 끝·목둘레·밑단 아래 접촉 그림자
  const neckSnap = neck ? fig.getImageData(0, NECK_Y0, SIZE, NECK_H) : null;   // 옷을 그리기 전의 목 피부
  fig.drawImage(topLayer, 0, 0, SIZE, SIZE);
  if (neck) drawNeckOverlay(fig, neckSnap, neck);
  fig.drawImage(L.expr, 0, 0, SIZE, SIZE);

  for (const a of L.accs) if (a.slot === 'earring') drawEarring(fig, a.img, s.base);

  // 3) 머리: 모자를 쓰면 모자 아래 윤곽선 위쪽의 머리만 가린다
  const hatAcc = L.accs.find(a => a.slot === 'head');
  const helmet = hatAcc?.item.helmet ? hatAcc : null;
  const hat = hatAcc && !helmet ? fittedHat(hatAcc.img, hatAcc.item, L) : null;
  const h = hairScratch.getContext('2d');
  h.clearRect(0, 0, SIZE, SIZE);
  h.drawImage(L.hair, 0, 0, SIZE, SIZE);
  if (helmet?.hairMask) {
    // 헬멧: 머리카락은 얼굴 입구 안쪽에서만 보이게 (껍데기 밖으로 삐져나오지 않게)
    h.globalCompositeOperation = 'destination-in';
    h.drawImage(helmet.hairMask, 0, 0, SIZE, SIZE);
    h.globalCompositeOperation = 'source-over';
  }
  if (hat?.clip) for (let x = 0; x < SIZE; x++) {
    const limit = hat.bottom[x] >= 0 ? hat.bottom[x] : hat.clipY;
    if (limit > 0) h.clearRect(x, 0, 1, limit);
  }
  fig.drawImage(hairScratch, 0, 0);

  for (const slot of ACC_ORDER_AFTER_HAIR) for (const a of L.accs) {
    if (a.slot !== slot) continue;
    if (slot === 'head' && helmet) {
      contactShadow(fig, figScratch, a.img, { dy: 6, blur: 6, color: 'rgba(50,40,30,.35)' });
      fig.drawImage(a.img, 0, 0, SIZE, SIZE);
    } else if (slot === 'head') {
      // 모자 챙 아래 머리·이마에 그림자를 드리워 머리에 얹힌 게 아니라 씌워진 느낌을 낸다
      contactShadow(fig, figScratch, hat.canvas, { dy: 9, blur: 6, color: 'rgba(50,25,15,.45)' });
      fig.drawImage(hat.canvas, 0, 0);
    } else if (slot === 'eyes') drawResizedEyewear(fig, a.img, s.base, a.item);
    else fig.drawImage(a.img, 0, 0, SIZE, SIZE);
  }
  // 4) 표정의 기호(물음표·한숨·땀 등)는 머리·모자에 가려지지 않게 맨 위에 다시 그린다
  for (const [x0, y0, x1, y1] of L.decor) fig.drawImage(L.expr, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
  drawGroundShadow(ctx, L.shoeSrcPath);
  ctx.drawImage(figScratch, 0, 0);
  if (L.effect) ctx.drawImage(L.effect, 0, 0, SIZE, SIZE);
}

// 모자 PNG는 원본 시안부터 머리 꼭대기에 얹힌 높이로 그려져 있어 붕 떠 보인다.
// 그리기 직전에 모자를 머리 쪽으로 내리고 키워(모자 아래 가장자리 기준) 머리를 감싸게 맞춘다.
//  - HAT_FIT: 기본 머리(1번)·동그란 얼굴에서 맞춘 기준값. 머리를 가리는 모자와 얹는 장식(왕관·썬캡)이 다르다.
//  - 자동 맞춤: 지금 머리+얼굴 실루엣의 폭·꼭대기를 기준 머리와 비교해 크기·높이를 비례 조정한다.
//  - state.hatAdjust: 사용자가 액세서리 탭에서 직접 고친 크기·높이(자동 맞춤 위에 더해짐).
//  - HAT_FIT_BY_STYLE: 모자 모양마다 머리 입구 크기·챙 높이가 달라 스타일별로 따로 맞춘 기준값
//    (액세서리 목록 순서대로 [크기, 아래로 이동 px]). 표에 없는 모자는 HAT_FIT 기본값.
const HAT_FIT = { clip: { dy: 46, scale: 1.08 }, perch: { dy: 24, scale: 1.02 } };
const HAT_FIT_BY_STYLE = {
  //        캡모자      비니        버킷햇      베레모      뉴스보이캡  페도라      해적모자    왕관
  boy:  [[1.08, 46], [1.06, 46], [1.12, 46], [1.14, 70], [1.12, 46], [1.12, 46], [1.08, 46], [1.02, 24]],
  //        썬캡        야구모자    비니        버킷햇      베레모      뉴스보이캡  해적모자    왕관
  girl: [[1.02, 24], [0.98, 46], [1.02, 46], [1.04, 46], [1.03, 46], [1.08, 46], [1.0, 46], [1.02, 24]],
};
const HAT_FIT_OVERRIDES = {};
for (const base of Object.keys(HAT_FIT_BY_STYLE)) P.accessoriesByBase[base].items.forEach((it, i) => {
  const t = HAT_FIT_BY_STYLE[base][i];
  if (t && it.anchor === 'head') HAT_FIT_OVERRIDES[it.src] = { scale: t[0], dy: t[1] };
});
const HEAD_BAND = [250, 330];       // 모자가 감싸는 머리 높이 구간(y) — 번·삐죽 끝은 제외
const headCache = new Map();
function headMetrics(hairImg, faceImg) {
  const key = hairImg.src + '|' + faceImg.src;
  if (!headCache.has(key)) {
    const c = scratch(), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(faceImg, 0, 0, SIZE, SIZE); g.drawImage(hairImg, 0, 0, SIZE, SIZE);
    const d = g.getImageData(0, 0, SIZE, HEAD_BAND[1]).data;
    let top = HEAD_BAND[1], widthSum = 0, rows = 0;
    for (let y = 0; y < HEAD_BAND[1]; y++) {
      let x0 = -1, x1 = -1;
      for (let x = 300; x < 724; x++) if (d[(y * SIZE + x) * 4 + 3] > 60) { if (x0 < 0) x0 = x; x1 = x; }
      if (x0 >= 0 && y < top) top = y;
      if (y >= HEAD_BAND[0] && x0 >= 0) { widthSum += x1 - x0; rows++; }
    }
    headCache.set(key, { top, width: rows ? widthSum / rows : 0 });
  }
  return headCache.get(key);
}
const hatCache = new Map();
function fittedHat(img, acc, L) {
  const clip = acc.hairClipAboveY != null;
  const cur = headMetrics(L.hair, L.face), ref = headMetrics(L.refHair, L.refFaceImg);
  const base = HAT_FIT_OVERRIDES[acc.src] || HAT_FIT[clip ? 'clip' : 'perch'];
  // 머리 폭이 넓으면 크게, 머리 꼭대기가 높으면 위로
  const auto = clip ? Math.min(1.12, Math.max(0.96, cur.width / (ref.width || cur.width))) : 1;
  const scale = base.scale * auto * L.hatAdjust.scale;
  const dy = Math.round(base.dy + (cur.top - ref.top) * 0.55 + L.hatAdjust.dy);
  const key = [img.src || acc.src, scale.toFixed(3), dy].join('|');   // 색을 바꾼 모자는 img.src에 색이 포함됨
  if (hatCache.has(key)) return hatCache.get(key);
  const b = BOUNDS[acc.src] || [0, 0, SIZE, 300];
  const pivotY = b[3];                                 // 모자 아래 가장자리를 기준으로 키운다
  const canvas = scratch();
  const g = canvas.getContext('2d', { willReadFrequently: true });
  const w = SIZE * scale;
  g.drawImage(img, SIZE / 2 - w / 2, pivotY - pivotY * scale + dy, w, w);
  const bottom = new Int16Array(SIZE).fill(-1);
  if (clip) {
    const d = g.getImageData(0, 0, SIZE, SIZE).data;
    for (let x = 0; x < SIZE; x++)
      for (let y = SIZE - 1; y >= 0; y--) if (d[(y * SIZE + x) * 4 + 3] > 40) { bottom[x] = y; break; }
  }
  if (clip) {
    // 모자 폭 바로 바깥(70px)도 모자 끝 높이까지 가려, 번 머리 등이 옆으로 삐져나오지 않게 한다
    let first = bottom.findIndex(v => v >= 0), last = SIZE - 1;
    while (last >= 0 && bottom[last] < 0) last--;
    if (first >= 0) for (let k = 1; k <= 70; k++) {
      if (first - k >= 0) bottom[first - k] = bottom[first];
      if (last + k < SIZE) bottom[last + k] = bottom[last];
    }
  }
  const fit = { canvas, clip, bottom, clipY: clip ? acc.hairClipAboveY + dy : 0 };
  if (hatCache.size > 40) hatCache.clear();
  hatCache.set(key, fit);
  return fit;
}

// ---------- 목 덮기 ----------
// 옷깃 정리 결과(erased)와 원본(fitted)을 비교해 '목이 옷 앞으로 지나가야 하는' 열과 그 깊이(앞깃 선)를 구하고,
// 앞깃 선을 매끈한 포물선으로 다듬어 목 모양 마스크(가장자리 1.5px 부드럽게)를 만든다.
const NECK_Y0 = 440, NECK_H = 160;
function buildNeckOverlay(fitted, erased) {
  const ga = fitted.getContext('2d', { willReadFrequently: true }).getImageData(0, NECK_Y0, SIZE, NECK_H).data;
  const gb = erased.getContext('2d', { willReadFrequently: true }).getImageData(0, NECK_Y0, SIZE, NECK_H).data;
  // 옷 윗선(가운데 열)과 목 폭: 원본 옷이 시작되는 줄 바로 위에서 옷이 없는 가운데 구간
  let first = -1; for (let y = 0; y < NECK_H; y++) if (ga[(y * SIZE + 512) * 4 + 3] > 128) { first = y; break; }
  // 열마다 지워진 가장 아래 줄 (= 앞깃이 시작되는 곳)
  const xs = [], ys = [];
  for (let x = 420; x < 604; x++) {
    let low = -1;
    for (let y = 0; y < NECK_H; y++) { const i = (y * SIZE + x) * 4 + 3; if (ga[i] > 128 && gb[i] < 60) low = y; }
    if (low >= 0) { xs.push(x); ys.push(low); }
  }
  if (xs.length < 12) return null;                 // 목이 옷 앞으로 지나갈 일이 없는 옷 (크루넥 등)
  // 포물선 y = a(x-512)^2 + c 맞춤
  let n = xs.length, su = 0, su2 = 0, sy = 0, suy = 0;
  xs.forEach((x, i) => { const u = (x - 512) ** 2; su += u; su2 += u * u; sy += ys[i]; suy += u * ys[i]; });
  const den = n * su2 - su * su, a = den ? Math.max(0, (n * suy - su * sy) / den) : 0, c = (sy - a * su) / n;
  const xmin = Math.min(...xs), xmax = Math.max(...xs);
  return { a, c, xmin, xmax, first: first < 0 ? 0 : first };
}
function drawNeckOverlay(fig, snap, nk) {
  const img = fig.getImageData(0, NECK_Y0, SIZE, NECK_H), d = img.data, s = snap.data;
  // 옷 바로 위 피부 줄(가운데에서 좌우로 이어진 피부 구간)을 기준으로 삼는다
  const ry = Math.max(0, nk.first - 3);
  const skinAt = x => { const i = (ry * SIZE + x) * 4; return s[i + 3] > 200 && s[i] - s[i + 2] > 40; };
  if (!skinAt(512)) return;
  let nl = 512, nr = 512; while (nl > 400 && skinAt(nl - 1)) nl--; while (nr < 624 && skinAt(nr + 1)) nr++;
  for (let y = ry; y < NECK_H; y++) {
    const fl = Math.max(0, y - ry) * 0.28, l = nl - fl, r = nr + fl;   // 아래로 갈수록 살짝 넓어지는 목
    for (let x = Math.floor(l) - 1; x <= Math.ceil(r) + 1; x++) {
      const yf = nk.a * (x - 512) ** 2 + nk.c + 1;  // 앞깃 선
      if (y > yf + 1) continue;
      const edge = Math.min(x - l, r - x, (yf + 1 - y) * 1.2);
      const al = Math.max(0, Math.min(1, (edge + 0.5) / 1.5));
      if (al <= 0) continue;
      // 같은 열의 기준 줄 피부색을 이어 쓰고, 아래로 갈수록·앞깃 선에 가까울수록 살짝 그늘
      const xs = Math.min(nr, Math.max(nl, x)), j = (ry * SIZE + xs) * 4, i = (y * SIZE + x) * 4;
      const shade = (1 - Math.min(0.1, (y - ry) * 0.004)) * (1 - Math.max(0, 1 - (yf - y) / 5) * 0.16);
      for (let k = 0; k < 3; k++) d[i + k] = d[i + k] * (1 - al) + s[j + k] * shade * al;
      d[i + 3] = Math.max(d[i + 3], 255 * al);
    }
  }
  fig.putImageData(img, 0, NECK_Y0);
}

// ---------- 옷 맞춤 ----------
// 몸 레이어에는 기본 속옷(민소매)과 반바지가 그려져 있어 옷 밖으로 비친다.
// undershirt-mask.png(scripts/build-layer-bounds.py): 흰색 = 속옷, 빨간색 = 어깨선 위로 튀어나온 끈 끝, 파란색 = 기본 반바지.
//  - 상의가 덮지 않는 속옷 → 원래 음영을 살린 피부색 (끈 끝은 지움)
//  - 하의·상의가 덮지 않는 반바지 → 같은 줄 양옆이 하의로 막혀 있으면 피부색, 아니면(옆선 밖) 지움
//  - 소매가 팔보다 좁아 바깥쪽으로 비치는 팔 피부 → 소매 끝(가장 바깥 점) 위쪽 줄에서 지움
const BAND_Y = 460, BAND_H = 380, SLEEVE_PAD = 12;
const bandCache = new WeakMap();
function bandData(img, asMask) {
  if (!bandCache.has(img)) {
    const c = Object.assign(document.createElement('canvas'), { width: SIZE, height: BAND_H });
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, -BAND_Y, SIZE, SIZE);
    const d = g.getImageData(0, 0, SIZE, BAND_H).data, a = new Uint8Array(SIZE * BAND_H);
    for (let i = 0; i < a.length; i++) {
      const al = d[i * 4 + 3], R = d[i * 4], G = d[i * 4 + 1];
      // 마스크: 0 없음, 1 속옷, 2 끈 끝, 3 반바지 / 옷: 알파값
      a[i] = !asMask ? al : al < 128 ? 0 : R < 128 ? 3 : G < 128 ? 2 : 1;
    }
    bandCache.set(img, a);
  }
  return bandCache.get(img);
}
// 상의의 줄별 좌우 끝과 소매 끝 줄
const sleeveCache = new WeakMap();
function sleeveInfo(topImg) {
  if (!sleeveCache.has(topImg)) {
    const top = bandData(topImg, false);
    const minX = new Int16Array(BAND_H).fill(-1), maxX = new Int16Array(BAND_H).fill(-1);
    for (let y = 0; y < BAND_H; y++) for (let x = 0; x < SIZE; x++) if (top[y * SIZE + x] > 128) {
      if (minX[y] < 0) minX[y] = x; maxX[y] = x;
    }
    let cuffL = -1, cuffR = -1, bestL = SIZE, bestR = -1;
    for (let y = 0; y < BAND_H; y++) {
      if (minX[y] >= 0 && minX[y] <= bestL) { bestL = minX[y]; cuffL = y; }
      if (maxX[y] >= 0 && maxX[y] >= bestR) { bestR = maxX[y]; cuffR = y; }
    }
    // 줄마다 상의 구간(소매·몸통)을 나눠, 소매와 몸통 사이 틈을 기록 (구간이 3개 이상인 줄만)
    const gaps = [];
    for (let y = 0; y < BAND_H; y++) {
      const segs = []; let start = -1;
      for (let x = 0; x <= SIZE; x++) {
        const on = x < SIZE && top[y * SIZE + x] > 128;
        if (on && start < 0) start = x;
        if (!on && start >= 0) { if (x - start > 3) segs.push([start, x - 1]); start = -1; }
      }
      gaps.push(segs.length >= 3 ? [[segs[0][1] + 1, segs[1][0] - 1], [segs.at(-2)[1] + 1, segs.at(-1)[0] - 1]] : []);
    }
    // 목둘레 구멍: 가운데 열마다 '뒷깃(위쪽 옷) 아래 ~ 앞깃(아래쪽 옷) 위' 의 빈 구간
    const openA = new Int16Array(SIZE).fill(-1), openB = new Int16Array(SIZE).fill(-1);
    for (let x = 400; x < 624; x++) {
      let y = 0;
      while (y < 120 && top[y * SIZE + x] <= 128) y++;          // 뒷깃
      if (y >= 120) continue;
      while (y < 160 && top[y * SIZE + x] > 128) y++;           // 뒷깃 두께
      const a = y;
      while (y < 200 && top[y * SIZE + x] <= 128) y++;          // 구멍
      if (y < 200 && y > a) { openA[x] = a; openB[x] = y; }
    }
    // 열마다 맨 위 옷 덩어리 두께 (뒷깃 두께) — 넥타이·리본처럼 아래로 이어지는 앞장식은 두껍다
    const thick = new Int16Array(SIZE).fill(-1);
    for (let x = 400; x < 624; x++) {
      let y = 0; while (y < 120 && top[y * SIZE + x] <= 128) y++;
      if (y >= 120) continue; const y0 = y; while (y < 200 && top[y * SIZE + x] > 128) y++; thick[x] = y - y0;
    }
    // 측정이 빠진 열(옷깃이 얇아 끊긴 곳)은 이웃 열 값으로 메운다 → 점선 자국 방지
    for (let pass = 0; pass < 2; pass++) for (let x = 402; x < 622; x++) if (openA[x] < 0) {
      for (const n of [x - 1, x + 1, x - 2, x + 2, x - 3, x + 3])
        if (openA[n] >= 0 && thick[x] >= 0 && Math.abs(thick[x] - thick[n]) <= 4) { openA[x] = openA[n]; openB[x] = openB[n]; break; }
    }
    const topFirst = new Int16Array(SIZE).fill(-1);
    for (let x = 0; x < SIZE; x++) for (let y = 0; y < BAND_H; y++) if (top[y * SIZE + x] > 128) { topFirst[x] = y; break; }
    sleeveCache.set(topImg, { minX, maxX, cuffL, cuffR, gaps, openA, openB, topFirst });
  }
  return sleeveCache.get(topImg);
}
// 상의 목둘레 근처(가운데 위쪽)의 평균 색 → 옷 안쪽 뒷면 색으로 쓴다
const liningCache = new WeakMap();
function topLining(topImg) {
  if (!liningCache.has(topImg)) {
    const c = Object.assign(document.createElement('canvas'), { width: 200, height: 80 });
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(topImg, 412, BAND_Y, 200, 80, 0, 0, 200, 80);
    const d = g.getImageData(0, 0, 200, 80).data;
    let r = 0, gg = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 220) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; }
    liningCache.set(topImg, n ? [r / n, gg / n, b / n] : [120, 110, 100]);
  }
  return liningCache.get(topImg);
}
// 긴소매가 손목보다 위에서 끝나는 상의는 소매만 겨드랑이 위쪽을 축으로 팔 방향으로 늘려 손목까지 닿게 한다.
// (반소매처럼 소매 끝이 팔꿈치 위인 상의는 그대로 둔다)
// 소매 끝 두 모서리가 놓일 손목 양쪽 가장자리 (몸 그림 실측, 손등이 시작되는 줄에서 팔 폭보다 4px씩 넓게)
// [왼쪽 점, 오른쪽 점] — 소매 끝이 손목을 딱 감싸고 손이 소매에서 나오게 한다
const CUFF_TARGET = {
  boy:  { L: [[319, 671], [400, 671]], R: [[625, 671], [706, 671]] },
  girl: { L: [[321, 671], [403, 671]], R: [[621, 671], [703, 671]] },
};
const SHORT_SLEEVE_Y = 615;          // 소매 끝이 이보다 위면 반소매
const LONG_SLEEVE_MIN_Y = 630;       // 소매의 가장 바깥 점 높이 기준
const sleeveExtCache = new Map();
function extendSleeves(topImg, base, bodyImg) {
  const key = topImg.src + '|' + base;
  if (sleeveExtCache.has(key)) return sleeveExtCache.get(key);
  const top = bandData(topImg, false), sl = sleeveInfo(topImg);
  const out = scratch();
  out.src = topImg.src;                          // 원본 경로 (상의별 예외 처리용)
  const g = out.getContext('2d');
  g.drawImage(topImg, 0, 0, SIZE, SIZE);
  // 몸통 좌우 끝과 겨드랑이 줄. 긴소매는 소매와 몸통 사이 틈(gaps)으로, 반소매는 밑단 줄의 좌우 끝으로 잰다
  const ls = [], rs = []; let armpit = -1;
  sl.gaps.forEach((gp, y) => { if (gp.length) { if (armpit < 0) armpit = y; ls.push(gp[0][1] + 1); rs.push(gp[1][0] - 1); } });
  const med = a => a.slice().sort((p, q) => p - q)[a.length >> 1];
  let hemBottom = -1;
  for (let y = BAND_H - 1; y >= 0 && hemBottom < 0; y--) for (let x = 440; x < 584; x++) if (top[y * SIZE + x] > 128) { hemBottom = y; break; }
  const hemL = [], hemR = [];
  for (let y = Math.max(0, hemBottom - 30); y < hemBottom - 8; y++) {
    let l = -1, r = -1;
    for (let x = 0; x < SIZE; x++) if (top[y * SIZE + x] > 128) { if (l < 0) l = x; r = x; }
    if (l >= 0) { hemL.push(l); hemR.push(r); }
  }
  const torso = ls.length >= 12 ? { L: med(ls), R: med(rs) } : hemL.length ? { L: Math.min(...hemL), R: Math.max(...hemR) } : null;
  const body = bodyImg ? bodyAlpha(bodyImg) : null;
  if (torso) {
    for (const side of ['L', 'R']) {
      // 소매의 가장 바깥 점이 팔꿈치 아래면 긴소매, 아니면 반소매(입구를 팔에 맞춤)
      const cuffRow = BAND_Y + (side === 'L' ? sl.cuffL : sl.cuffR);
      const isLong = cuffRow >= LONG_SLEEVE_MIN_Y && ls.length >= 12;
      // 소매 = 가장 바깥 점(소매 끝)에서 이어진 옷 덩어리 (허리띠 끝자락처럼 떨어진 덩어리는 제외)
      const comp = new Uint8Array(SIZE * BAND_H);
      {
        const r0 = side === 'L' ? sl.cuffL : sl.cuffR, x0 = side === 'L' ? sl.minX[r0] : sl.maxX[r0];
        const okX = x => side === 'L' ? x < torso.L - 1 : x > torso.R + 1;
        const stack = [r0 * SIZE + x0]; comp[r0 * SIZE + x0] = 1;
        while (stack.length) {
          const k = stack.pop(), y = (k / SIZE) | 0, x = k % SIZE;
          for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
            if (nx < 0 || nx >= SIZE || ny < 0 || ny >= BAND_H || !okX(nx)) continue;
            const q = ny * SIZE + nx;
            if (!comp[q] && top[q] > 100) { comp[q] = 1; stack.push(q); }
          }
        }
      }
      const runEnd = null;
      let inSleeveRow = 0;
      const inSleeve = x => comp[inSleeveRow * SIZE + x] === 1;
      // 소매 끝(가장 아래 12줄)의 중심
      let maxY = -1;
      for (let y = BAND_H - 1; y >= 0 && maxY < 0; y--) { inSleeveRow = y; for (let x = 0; x < SIZE; x++) if (inSleeve(x) && top[y * SIZE + x] > 128) { maxY = y; break; } }
      if (maxY < 0) continue;
      let cx = 0, cy = 0, n = 0;
      for (let y = maxY - 12; y <= maxY; y++) { inSleeveRow = y; for (let x = 0; x < SIZE; x++) if (inSleeve(x) && top[y * SIZE + x] > 128) { cx += x; cy += y; n++; } }
      cx /= n; cy = cy / n + BAND_Y;
      if (!isLong) {
        // 반소매는 입구가 비스듬해 '가장 아래 줄'이 겨드랑이 쪽이 되므로, 소매의 가장 바깥 점을 소매 끝으로 쓴다
        const r = side === 'L' ? sl.cuffL : sl.cuffR;
        cx = side === 'L' ? sl.minX[r] : sl.maxX[r]; cy = BAND_Y + r; maxY = r;
      }
      if (side === 'L' ? cx > torso.L - 20 : cx < torso.R + 20) continue;      // 민소매·조끼: 튀어나온 소매 없음
      if (!isLong) { if (body) pullShortSleeve(out, body, torso, side, maxY + 2); continue; }   // 소매 끝 줄까지만 (밑단 장식은 제외)
      // 팔 구간(몸 그림에서 이 쪽 팔 덩어리)을 줄 단위로 구한다
      const armAt = yAbs => {
        const yy = Math.round(yAbs) - BAND_Y; if (!body || yy < 0 || yy >= BAND_H) return null;
        let a0 = -1, a1 = -1;
        if (side === 'L') { for (let x = 250; x < 512; x++) if (body[yy * SIZE + x] > 60) { if (a0 < 0) a0 = x; a1 = x; } else if (a0 >= 0) break; }
        else { for (let x = 773; x > 512; x--) if (body[yy * SIZE + x] > 60) { if (a1 < 0) a1 = x; a0 = x; } else if (a1 >= 0) break; }
        if (a0 < 0) return null;
        // 겨드랑이 위처럼 팔이 몸통에 붙은 줄은 바깥 가장자리에서 팔 굵기(68px)만큼을 팔로 본다
        if (a1 - a0 > 100) return side === 'L' ? [a0, a0 + ARM_W] : [a1 - ARM_W, a1];
        return [a0, a1];
      };
      let T = isLong ? CUFF_TARGET[base]?.[side] : 'short';
      if (!T || (!isLong && !body)) continue;
      if (armpit < 0) armpit = Math.max(0, maxY - 70);
      const cuffBottom = maxY + BAND_Y;
      const Sx = side === 'L' ? torso.L : torso.R, Sy = BAND_Y + armpit - 24;   // 고정점: 겨드랑이 위쪽
      // 소매 조각만 떼어내고, 몸통 쪽 자른 면은 12px에 걸쳐 투명하게 섞는다
      const piece = scratch(), pg = piece.getContext('2d', { willReadFrequently: true });
      pg.drawImage(topImg, 0, 0, SIZE, SIZE);
      pg.globalCompositeOperation = 'destination-in';
      const cut = side === 'L' ? torso.L - 1 : torso.R + 1;
      const grad = pg.createLinearGradient(cut + (side === 'L' ? -12 : 12), 0, cut, 0);
      grad.addColorStop(0, 'rgba(0,0,0,1)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
      pg.fillStyle = grad;
      if (side === 'L') { pg.fillRect(0, 0, cut, SIZE); } else { pg.fillRect(cut, 0, SIZE - cut, SIZE); }
      pg.globalCompositeOperation = 'source-over';
      // 소매 덩어리 밖(허리띠 끝자락 등)은 소매 조각에서 뺀다
      {
        const pd0 = pg.getImageData(0, BAND_Y, SIZE, BAND_H);
        for (let k = 0; k < comp.length; k++) if (!comp[k]) {
          const x = k % SIZE;
          if (side === 'L' ? x < cut - 12 : x > cut + 12) pd0.data[k * 4 + 3] = 0;   // 몸통 쪽 섞임 구간은 그대로
        }
        pg.putImageData(pd0, 0, BAND_Y);
      }
      // 겨드랑이 아래 줄에서는 소매 구간만 남긴다 (몸통 밑단이 함께 늘어나 옆으로 비어져 나오지 않게)
      sl.gaps.forEach((gp, y) => {
        if (!gp.length) return;
        if (side === 'L') pg.clearRect(gp[0][0], BAND_Y + y, SIZE - gp[0][0], 1);
        else pg.clearRect(0, BAND_Y + y, gp[1][1] + 1, 1);
      });
      // 소매 끝의 두 모서리 찾기: 고정점에서 소매 끝 방향(u)으로 가장 먼 14px 띠 안에서, 수직 방향(n)의 양 끝 점
      let ux0 = cx - Sx, uy0 = cuffBottom - Sy;
      if (T === 'short') {
        // 반소매는 입구가 위팔에 수직이므로, 몸 그림의 위팔 방향(두 줄의 팔 중심을 잇는 선)을 축으로 쓴다
        const p1 = armAt(615), p2 = armAt(660);
        if (p1 && p2) { ux0 = (p2[0] + p2[1]) / 2 - (p1[0] + p1[1]) / 2; uy0 = 45; }
      }
      const lu = Math.hypot(ux0, uy0), ux = ux0 / lu, uy = uy0 / lu;
      const pd = pg.getImageData(0, BAND_Y, SIZE, BAND_H).data;
      let tMax = -1e9;
      for (let y = 0; y < BAND_H; y++) for (let x = 0; x < SIZE; x++) if (pd[(y * SIZE + x) * 4 + 3] > 160) {
        const t = (x - Sx) * ux + (y + BAND_Y - Sy) * uy; if (t > tMax) tMax = t;
      }
      let qMin = 1e9, qMax = -1e9, pMin = null, pMax = null;
      for (let y = 0; y < BAND_H; y++) for (let x = 0; x < SIZE; x++) if (pd[(y * SIZE + x) * 4 + 3] > 160) {
        const dx = x - Sx, dy = y + BAND_Y - Sy, t = dx * ux + dy * uy;
        if (t < tMax - 14) continue;
        const q = -dx * uy + dy * ux;
        if (q < qMin) { qMin = q; pMin = [x, y + BAND_Y]; }
        if (q > qMax) { qMax = q; pMax = [x, y + BAND_Y]; }
      }
      if (!pMin || !pMax) continue;
      // 왼쪽 모서리 → 손목 왼쪽 가장자리, 오른쪽 모서리 → 손목 오른쪽 가장자리
      const [cL, cR] = pMin[0] < pMax[0] ? [pMin, pMax] : [pMax, pMin];
      if (T === 'short') {
        // 반소매: 입구 왼쪽 모서리 → 같은 높이의 팔 왼쪽 가장자리, 오른쪽 모서리 → 팔 오른쪽 가장자리 (여유 5px)
        const aL = armAt(cL[1]), aR = armAt(cR[1]);
        if (!aL || !aR) continue;
        T = [[aL[0] - 5, cL[1]], [aR[1] + 5, cR[1]]];
      }
      const [tL, tR] = T;
      // 세 점 대응(고정점 S, 두 모서리)으로 정해지는 아핀 변환 M: M·(c−S) = t−S
      const a1 = cL[0] - Sx, a2 = cL[1] - Sy, b1 = cR[0] - Sx, b2 = cR[1] - Sy;
      const det = a1 * b2 - b1 * a2; if (Math.abs(det) < 1) continue;
      const p1 = tL[0] - Sx, p2 = tL[1] - Sy, q1 = tR[0] - Sx, q2 = tR[1] - Sy;
      // [A B; C D] = [p q] · inv([a b])
      const A = (p1 * b2 - q1 * a2) / det, B = (q1 * a1 - p1 * b1) / det;
      const Cc = (p2 * b2 - q2 * a2) / det, D = (q2 * a1 - p2 * b1) / det;
      const e = Sx - (A * Sx + B * Sy), f = Sy - (Cc * Sx + D * Sy);
      // 원래 소매는 지우고(넓은 소매 끝이 밑에 남지 않게) 맞춘 소매를 그린다
      // (몸통 쪽 12px 섞임 구간은 지우지 않아야 이음새에 반투명 줄이 생기지 않는다)
      g.save();
      g.beginPath();
      if (side === 'L') g.rect(0, 0, cut - 12, SIZE); else g.rect(cut + 12, 0, SIZE - cut - 12, SIZE);
      g.clip();
      g.globalCompositeOperation = 'destination-out';
      g.drawImage(piece, 0, 0);
      g.restore();
      g.globalCompositeOperation = 'source-over';
      // 소매를 팔 방향(u)으로 띠 여러 개로 잘라, 어깨 쪽(t 작음)은 그대로 두고 소매 끝으로 갈수록 M에 가까워지게
      // 변환을 섞어 그린다 → 어깨는 원래 모양, 소매 끝만 손목에 딱 맞음
      const STRIPS = 110, t0 = tMax * 0.4, big = 400;
      const tStart = -big;
      const nxv = -uy, nyv = ux;
      const edges = [tStart];
      for (let i = 0; i <= STRIPS; i++) edges.push(t0 + (tMax + 40 - t0) * i / STRIPS);
      for (let i = 0; i < edges.length - 1; i++) {
        const ta = edges[i], tb = edges[i + 1], tm = Math.max(0, ((ta + tb) / 2 - t0) / (tMax - t0));
        const w = i === 0 ? 0 : Math.min(1, tm * tm * (3 - 2 * tm));      // smoothstep
        const mA = 1 + (A - 1) * w, mB = B * w, mC = Cc * w, mD = 1 + (D - 1) * w;
        const me = Sx - (mA * Sx + mB * Sy), mf = Sy - (mC * Sx + mD * Sy);
        g.save();
        g.setTransform(mA, mC, mB, mD, me, mf);
        const pt = (t, q) => [Sx + ux * t + nxv * q, Sy + uy * t + nyv * q];
        const P1 = pt(ta - 2.5, -big), P2 = pt(tb + 2.5, -big), P3 = pt(tb + 2.5, big), P4 = pt(ta - 2.5, big);   // 이웃 띠와 겹쳐 이음매 방지
        g.beginPath(); g.moveTo(...P1); g.lineTo(...P2); g.lineTo(...P3); g.lineTo(...P4); g.closePath(); g.clip();
        g.drawImage(piece, 0, 0);
        g.restore();
      }
      g.setTransform(1, 0, 0, 1, 0, 0);
    }
  }
  if (bodyImg) hugArms(out, bodyImg, sl);
  sleeveExtCache.set(key, out);
  return out;
}

// 소매가 팔보다 훨씬 넓게 그려져 있어 옷을 걸쳐 놓은 듯 보인다.
// 겨드랑이 아래 ~ 소매 끝까지 줄마다, 소매 구간 [s0,s1]을 같은 줄의 팔 구간 [a0-여유, a1+여유]로 가로 재배치해
// 소매가 팔 굵기를 따라 감싸게 한다. 겨드랑이 쪽 20줄은 점점 섞어 어깨와 이어지게 한다.
const ARM_EASE = 7;
const ARM_W = 68;                    // 몸 그림의 팔 굵기(가로, 남녀 공통 실측)
const WRIST_CUT_Y = 674;             // 손등이 시작되는 줄 (남녀 몸 그림 공통 실측)                  // 소매가 팔보다 넓은 여유(px, 한쪽)
const ARM_BLEND_ROWS = 20;
const bodyAlphaCache = new Map();
function bodyAlpha(bodyImg) {
  if (!bodyAlphaCache.has(bodyImg.src)) {
    const c = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(bodyImg, 0, 0, SIZE, SIZE);
    const d = g.getImageData(0, BAND_Y, SIZE, BAND_H).data, a = new Uint8Array(SIZE * BAND_H);
    for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
    bodyAlphaCache.set(bodyImg.src, a);
  }
  return bodyAlphaCache.get(bodyImg.src);
}
// 반소매: 소매 입구가 팔보다 넓어 바깥쪽 절반이 허공에 떠 보인다.
// 소매 줄마다 [소매 바깥 끝 ~ 몸통 옆선]을 [팔 바깥 가장자리−4px ~ 몸통 옆선]으로 가로로 줄여, 소매가 팔에 얹히게 한다.
// 몸통 옆선(겨드랑이 쪽)은 그대로라 몸통과의 이음새가 생기지 않는다.
function pullShortSleeve(canvas, body, torso, side, lastRow = BAND_H - 1) {
  const g = canvas.getContext('2d', { willReadFrequently: true });
  const img = g.getImageData(0, BAND_Y, SIZE, BAND_H), d = img.data, src = new Uint8ClampedArray(d);
  const inner = side === 'L' ? torso.L : torso.R;
  for (let y = 0; y <= Math.min(lastRow, BAND_H - 1); y++) {
    const row = y * SIZE;
    // 소매 바깥 끝
    let sEdge = -1;
    if (side === 'L') { for (let x = 0; x < inner - 2; x++) if (src[(row + x) * 4 + 3] > 128) { sEdge = x; break; } }
    else { for (let x = SIZE - 1; x > inner + 2; x--) if (src[(row + x) * 4 + 3] > 128) { sEdge = x; break; } }
    if (sEdge < 0) continue;
    // 같은 줄의 몸(팔·어깨) 바깥 가장자리
    let bEdge = -1;
    if (side === 'L') { for (let x = 250; x < inner; x++) if (body[row + x] > 60) { bEdge = x; break; } }
    else { for (let x = 773; x > inner; x--) if (body[row + x] > 60) { bEdge = x; break; } }
    if (bEdge < 0) continue;
    const target = side === 'L' ? bEdge - 4 : bEdge + 4;
    if (side === 'L' ? target <= sEdge : target >= sEdge) continue;              // 이미 팔 안쪽
    const span = Math.abs(inner - sEdge), newSpan = Math.abs(inner - target);
    if (newSpan < 6) continue;
    for (let k = -4; k <= span; k++) d[(row + (side === 'L' ? sEdge + k : sEdge - k)) * 4 + 3] = 0;   // 바깥 반투명 테두리까지
    for (let k = 0; k <= newSpan; k++) {
      const fk = k * span / newSpan, k0 = Math.floor(fk), k1 = Math.min(span, k0 + 1), f = fk - k0;
      const xs0 = side === 'L' ? sEdge + k0 : sEdge - k0, xs1 = side === 'L' ? sEdge + k1 : sEdge - k1;
      const xd = side === 'L' ? target + k : target - k;
      for (let c = 0; c < 4; c++) d[(row + xd) * 4 + c] = src[(row + xs0) * 4 + c] * (1 - f) + src[(row + xs1) * 4 + c] * f;
    }
  }
  g.putImageData(img, 0, BAND_Y);
}

function hugArms(canvas, bodyImg, slOrig) {
  const body = bodyAlpha(bodyImg);
  const g = canvas.getContext('2d', { willReadFrequently: true });
  const img = g.getImageData(0, BAND_Y, SIZE, BAND_H), d = img.data;
  const src = new Uint8ClampedArray(d);           // 원본 복사본에서 읽는다
  const on = (x, y) => src[(y * SIZE + x) * 4 + 3] > 128;
  // 몸통 좌우 끝(겨드랑이 아래 줄 중앙값)
  const ls = [], rs = [];
  slOrig.gaps.forEach(gp => { if (gp.length) { ls.push(gp[0][1] + 1); rs.push(gp[1][0] - 1); } });
  if (ls.length < 12) return;
  const med = a => a.slice().sort((p, q) => p - q)[a.length >> 1];
  const torsoL = med(ls), torsoR = med(rs);
  for (const side of ['L', 'R']) {
    // 긴소매에만 적용 (반소매·퍼프소매는 퍼진 밑단을 소매로 잘못 볼 수 있음)
    if (BAND_Y + (side === 'L' ? slOrig.cuffL : slOrig.cuffR) < LONG_SLEEVE_MIN_Y) continue;
    let started = -1;
    for (let y = 0; y < BAND_H; y++) {
      // 같은 줄의 소매 구간 (몸통과 떨어져 있어야 함)
      // (늘린 소매 안의 얇은 반투명 틈은 건너뛴다: 8px 이상 비어야 끝으로 봄)
      let s0 = -1, s1 = -1, miss = 0;
      if (side === 'L') { for (let x = 0; x < torsoL - 2; x++) { if (on(x, y)) { if (s0 < 0) s0 = x; s1 = x; miss = 0; } else if (s0 >= 0 && ++miss > 3) break; } }
      else { for (let x = SIZE - 1; x > torsoR + 2; x--) { if (on(x, y)) { if (s1 < 0) s1 = x; s0 = x; miss = 0; } else if (s1 >= 0 && ++miss > 3) break; } }
      if (s0 < 0 || s1 - s0 < 8) continue;
      // 손목 선 아래는 손이므로 소매를 끊는다 → 손이 소매에서 온전히 나옴
      if (started >= 0 && BAND_Y + y > WRIST_CUT_Y) { for (let x = s0; x <= s1; x++) d[(y * SIZE + x) * 4 + 3] = 0; continue; }
      // 같은 줄의 팔 구간 (몸 그림에서 가장 바깥쪽 덩어리)
      let a0 = -1, a1 = -1;
      if (side === 'L') { for (let x = 250; x < 512; x++) if (body[y * SIZE + x] > 60) { if (a0 < 0) a0 = x; a1 = x; } else if (a0 >= 0) break; }
      else { for (let x = 773; x > 512; x--) if (body[y * SIZE + x] > 60) { if (a1 < 0) a1 = x; a0 = x; } else if (a1 >= 0) break; }
      if (a0 < 0 || (side === 'L' ? a1 >= torsoL - 4 : a0 <= torsoR + 4)) continue;   // 팔이 몸통에 붙은 줄은 건너뜀
      if (started < 0) started = y;
      const w = Math.min(1, (y - started + 1) / ARM_BLEND_ROWS);
      const t0 = Math.round(s0 + (a0 - ARM_EASE - s0) * w), t1 = Math.round(s1 + (a1 + ARM_EASE - s1) * w);
      if (t1 - t0 < 6) continue;
      const row = y * SIZE;
      for (let x = Math.max(0, s0 - 4); x <= Math.min(SIZE - 1, s1 + 4); x++) d[(row + x) * 4 + 3] = 0;   // 원래 소매 줄(반투명 테두리 포함) 지우기
      for (let x = t0; x <= t1; x++) {                                              // 팔 폭으로 다시 채우기
        const fx = s0 + (x - t0) * (s1 - s0) / (t1 - t0), x0 = Math.floor(fx), x1 = Math.min(s1, x0 + 1), k = fx - x0;
        const i = (row + x) * 4, i0 = (row + x0) * 4, i1 = (row + x1) * 4;
        for (let c = 0; c < 4; c++) d[i + c] = src[i0 + c] * (1 - k) + src[i1 + c] * k;
      }
    }
  }
  g.putImageData(img, 0, BAND_Y);
}

function fitClothes(fig, maskImg, topImg, bottomImg, skinHex) {
  const mask = bandData(maskImg, true), top = bandData(topImg, false), bot = bandData(bottomImg, false);
  const sl = sleeveInfo(topImg);
  const collarFill = [...COLLAR_FILL_TOPS, ...WHITE_COLLAR_TOPS].some(t => (topImg.src || '').includes(t));
  const img = fig.getImageData(0, BAND_Y, SIZE, BAND_H), d = img.data;
  const skin = [1, 3, 5].map(i => parseInt(skinHex.slice(i, i + 2), 16));
  const paintSkin = i => {
    const lum = (0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]) / 205;   // 속옷 평균 밝기 ≈ 205
    const f = Math.min(1.04, Math.max(0.86, 0.94 + (lum - 1) * 0.35));   // 솔기 음영은 약하게만
    d[i] = Math.min(255, skin[0] * f); d[i + 1] = Math.min(255, skin[1] * f); d[i + 2] = Math.min(255, skin[2] * f);
  };
  // 속옷 자리는 바로 위·안쪽(목 쪽) 피부색을 이어 받아 칠한다 → 목이 옷 안으로 끊김 없이 이어짐
  const ok = new Uint8Array(SIZE * BAND_H);      // 1 = 믿을 수 있는 피부(원래 피부이거나 이미 칠함)
  for (let k = 0; k < ok.length; k++) ok[k] = !mask[k] && d[k * 4 + 3] > 200 ? 1 : 0;
  const pending = new Uint8Array(SIZE);
  // 목 기둥: 속옷이 시작되는 줄 조금 아래에서, 가운데(x=512)를 포함하는 원래 피부 구간
  let neckRow = -1;
  for (let y = 0; y < BAND_H && neckRow < 0; y++) for (let x = 440; x < 584; x++) if (mask[y * SIZE + x] === 1) { neckRow = y; break; }
  let neckL = 480, neckR = 548;
  if (neckRow >= 0) {
    const r0 = Math.min(BAND_H - 1, neckRow + 6) * SIZE;
    if (ok[r0 + 512]) { neckL = 512; neckR = 512; while (neckL > 400 && ok[r0 + neckL - 1]) neckL--; while (neckR < 624 && ok[r0 + neckR + 1]) neckR++; }
  }
  const inherit = (k, inward) => {
    const i = k * 4, up = k - SIZE;
    let r = 0, g = 0, b = 0, n = 0;
    for (const q of [up, inward]) if (q >= 0 && ok[q]) { r += d[q * 4]; g += d[q * 4 + 1]; b += d[q * 4 + 2]; n++; }
    if (!n) { r = skin[0] * 0.95; g = skin[1] * 0.95; b = skin[2] * 0.95; n = 1; }
    const f = 0.996;                                // 옷 속으로 내려갈수록 아주 조금씩 어둡게
    d[i] = r / n * f; d[i + 1] = g / n * f; d[i + 2] = b / n * f; d[i + 3] = 255; ok[k] = 1;
  };
  // 목둘레 안쪽(목 기둥 바깥): 옷 색으로 칠하면 목과 색이 끊겨 보이므로,
  // 목 피부색을 이어 쓰되 옷깃 안으로 들어갈수록 그늘지게 한다. 경계 4px는 부드럽게 섞음
  const paintLining = (k, x, edge) => {
    const i = k * 4, dist = Math.abs(x - edge);
    const shade = 0.86 - Math.min(0.14, dist * 0.006);
    const mix = Math.min(1, dist / 4);
    for (let c = 0; c < 3; c++) d[i + c] = d[i + c] * (1 - mix) + skin[c] * shade * mix;
    d[i + 3] = 255; ok[k] = 0;
  };
  for (let y = 0; y < BAND_H; y++) {
    const row = y * SIZE;
    pending.fill(0);
    let bFirst = -1, bLast = -1;
    for (let x = 0; x < SIZE; x++) if (bot[row + x] > 128) { if (bFirst < 0) bFirst = x; bLast = x; }
    for (let x = 1; x < SIZE - 1; x++) {
      const k = row + x, i = k * 4;
      if (top[k] > 128) continue;
      // 마스크 경계의 반투명 테두리까지 포함하도록 1px 이웃도 본다
      const n = [mask[k], mask[k - 1], mask[k + 1], y > 0 ? mask[k - SIZE] : 0, y < BAND_H - 1 ? mask[k + SIZE] : 0];
      const code = n.includes(2) ? 2 : n.includes(1) ? 1 : n.includes(3) ? 3 : 0;
      if (code === 1) pending[x] = 1;
      else if (code === 2) d[i + 3] = 0;
      else if (code === 3 && bot[k] <= 128) {
        if (bFirst >= 0 && x > bFirst && x < bLast) paintSkin(i); else d[i + 3] = 0;
      }
    }
    // 목 기둥 안쪽은 피부를 이어 칠하고, 바깥(목둘레 안쪽의 옷 뒷면)은 안감 색으로 칠한다
    const flare = neckRow >= 0 ? Math.max(0, y - neckRow) * 0.35 : 0;
    const nl = neckL - flare, nr = neckR + flare;
    for (let x = 512; x >= 1; x--) if (pending[x]) {
      if (x >= nl) inherit(row + x, row + x + 1); else paintLining(row + x, x, nl);
    }
    for (let x = 513; x < SIZE - 1; x++) if (pending[x]) {
      if (x <= nr) inherit(row + x, row + x - 1); else paintLining(row + x, x, nr);
    }
    // 목둘레 구멍 안에서 목 기둥 바깥(원래 가슴 피부 포함)은 옷 안쪽 뒷면으로 칠한다
    for (let x = 400; x < 624; x++) {
      if (sl.openA[x] < 0 || y < sl.openA[x] || y >= sl.openB[x] || (x >= nl && x <= nr)) continue;
      if (x <= sl.minX[y] || x >= sl.maxX[y]) continue;   // 상의 폭 안에서만 (몸이 비어 있어도 옷 안쪽이므로 칠함)
      paintLining(row + x, x, x < 512 ? nl : nr);
    }
    // 소매 바깥으로 비치는 팔 피부 (소매 끝 줄보다 위에서만 → 손은 건드리지 않음)
    // 목둘레 줄(상의 끝이 목 가까이 있는 줄)은 건드리지 않는다
    if (sl.minX[y] >= 0 && sl.minX[y] <= 426 && y < sl.cuffL - 3)
      for (let x = Math.max(0, sl.minX[y] - SLEEVE_PAD); x < sl.minX[y]; x++) d[(row + x) * 4 + 3] = 0;
    // 소매와 몸통 사이 틈으로 보이는 안쪽 팔 피부 (소매 끝 줄보다 위)
    if (y < Math.max(sl.cuffL, sl.cuffR) - 2) for (const [g0, g1] of sl.gaps[y])   // 소매 끝 줄부터는 손이므로 건드리지 않음
      if (g1 - g0 < 60) for (let x = g0; x <= g1; x++) d[(row + x) * 4 + 3] = 0;
    if (sl.maxX[y] >= 0 && sl.maxX[y] >= 604 && y < sl.cuffR - 3)
      for (let x = sl.maxX[y] + 1; x <= Math.min(SIZE - 1, sl.maxX[y] + SLEEVE_PAD); x++) d[(row + x) * 4 + 3] = 0;
  }
  // 옷 어깨선 위로 솟은 몸의 어깨 피부(목 기둥 바깥)는 지워 옷이 어깨선을 정하게 한다
  if (neckRow >= 0) for (let x = 0; x < SIZE; x++) {
    const tf = sl.topFirst[x];
    if (tf < 0 || (x >= neckL - 4 && x <= neckR + 4) || sl.openA[x] >= 0) continue;   // 옷깃 고리 안쪽은 남김
    if (collarFill && x > neckL - 60 && x < neckR + 60) continue;   // 옷깃 안쪽을 지울 상의는 뒷깃 자리 피부를 남겨 둔다
    for (let y = Math.max(neckRow - 6, tf - 30); y < tf; y++) d[(y * SIZE + x) * 4 + 3] = 0;
  }
  fig.putImageData(img, 0, BAND_Y);
  return neckThroughCollar(topImg, sl, ok);
}

// 상의 PNG는 뒷깃이 목 앞을 가로질러 그려져 있어 목이 옷깃에서 끊겨 보인다.
// 목둘레 구멍이 있는 열에서 뒷깃 줄 중 몸의 목(원래 피부)과 겹치는 부분만 지워, 목이 옷 안으로 이어지게 한다.
let topFitCanvas;
function neckThroughCollar(topImg, sl, ok) {   // topImg: 소매를 맞춘 캔버스 (src는 원본 경로를 담음)
  topFitCanvas ??= scratch();
  const g = topFitCanvas.getContext('2d', { willReadFrequently: true });
  g.clearRect(0, 0, SIZE, SIZE);
  g.drawImage(topImg, 0, 0, SIZE, SIZE);
  const yMax = Math.min(BAND_H, Math.max(...sl.openA) + 2);
  if (yMax <= 0) return topFitCanvas;
  const wide = COLLAR_FILL_TOPS.some(t => (topImg.src || '').includes(t));   // 뒷깃을 구멍 폭 전체에서 지울 상의 (원래 목록만)
  const img = g.getImageData(0, BAND_Y, SIZE, yMax), d = img.data;
  for (let y = 0; y < yMax; y++) {
    const row = y * SIZE;
    if (!ok[row + 512] && !wide) continue;         // 가운데가 목이 아니면(이미 옷 속) 건너뜀
    let l = 512, r = 512;
    while (l > 400 && ok[row + l - 1]) l--;
    while (r < 624 && ok[row + r + 1]) r++;
    if (wide) { l = 400; r = 624; }                // 목 양옆에 보이는 뒷깃 조각까지 (구멍이 있는 열만)
    for (let x = l; x <= r; x++) {
      if (sl.openA[x] < 0 || y >= sl.openA[x] + 2) continue;   // 옷깃 아래 반투명 가장자리 2줄까지
      const i = (row + x) * 4, edge = Math.min(x - l, r - x);
      d[i + 3] = edge < 2 ? d[i + 3] * (edge === 0 ? 0.6 : 0.3) : 0;   // 목 가장자리는 살짝 남겨 부드럽게
    }
  }
  g.putImageData(img, 0, BAND_Y);
  if (WHITE_COLLAR_TOPS.some(t => (topImg.src || '').includes(t))) trimAboveWhiteCollar(g);
  { const src = topImg.src || ''; const strong = COLLAR_FILL_TOPS.some(t => src.includes(t));
    if (strong || collarFillFor(src)) fillCollarInterior(g, ok, strong); }
  return topFitCanvas;
}

// 왕자복·공주복·해적복처럼 옷깃 안쪽이 천으로 꽉 칠해진 상의는 목이 옷깃 윗선에서 끊겨 보인다.
// 목 바로 아래(가운데) 천 색을 씨앗으로 비슷한 색 영역을 찾아, 그 영역이 옷깃 테두리 안에 갇혀 있을 때만
// (아래로 COLLAR_MAX_DEPTH 줄 안에서 끝날 때만) 목 폭 범위의 천을 지워 목이 옷깃 안으로 이어지게 한다.
// 옷깃 안쪽이 천(베이지·회색 띠 등)으로 칠해진 상의 — 셔츠 깃·리본이 있는 상의는 지워질 수 있어 목록에 넣지 않는다
// 남자: 17 왕자복, 18 해적복 / 여자: 11 발레 랩 카디건, 13 코듀로이 조끼, 17 공주복, 18 해적복, 21 둥근 칼라 카디건, 25 아이보리 칼라 니트
const COLLAR_FILL_TOPS = [
  ...[17, 18].map(n => `/boy/tops/top-${String(n).padStart(2, '0')}.png`),
  ...[11, 13, 17, 18].map(n => `/girl/tops/top-${String(n).padStart(2, '0')}.png`),   // 21·25번은 WHITE_COLLAR_TOPS로 처리
];
// 흰 둥근 칼라 위에 뒷깃·안쪽 띠 조각이 붙어 있는 상의 (칼라 카디건 21번, 칼라 니트 25번)
const WHITE_COLLAR_TOPS = ['/tops/top-21.png', '/tops/top-25.png'];
// 목 주변 열마다 옷 윗선부터 흰 칼라(밝기 합 ≥ 650)가 나올 때까지(최대 22줄)의 어두운 조각을 지운다
function trimAboveWhiteCollar(g) {
  const H = 120, img = g.getImageData(0, BAND_Y, SIZE, H), d = img.data;
  for (let x = 420; x < 604; x++) {
    let y0 = -1; for (let y = 0; y < H; y++) if (d[(y * SIZE + x) * 4 + 3] > 40) { y0 = y; break; }
    if (y0 < 0) continue;
    for (let y = y0; y < Math.min(H, y0 + 22); y++) {
      const i = (y * SIZE + x) * 4;
      if (d[i + 3] > 40 && d[i] + d[i + 1] + d[i + 2] >= 650) break;     // 흰 칼라 시작
      d[i + 3] = 0;
    }
  }
  g.putImageData(img, 0, BAND_Y);
}
// 옷깃 안쪽 정리를 하지 않을 상의: 셔츠 깃·리본·세일러 칼라처럼 목 앞에 그려진 장식이 지워질 수 있는 옷
const COLLAR_FILL_SKIP = {
  boy: [3, 11, 13, 15, 21, 23, 25, 27, 36],
  girl: [2, 3, 12, 14, 21, 23, 25, 27, 36],
};
function collarFillFor(src) {
  const m = src.match(/\/(boy|girl)\/tops\/top-(\d+)\.png/); if (!m) return false;
  return !COLLAR_FILL_SKIP[m[1]].includes(Number(m[2]));
}
const COLLAR_MAX_DEPTH = 60, COLLAR_COLOR_TOL = 42, COLLAR_MAX_WIDTH_RATIO = 3.4;   // 목록에 넣은 상의만 처리하므로 넉넉히
function fillCollarInterior(g, ok, strong = true) {
  const H = 140, d0 = g.getImageData(0, BAND_Y, SIZE, H), d = d0.data;
  // 가운데 열에서 옷이 시작되는 줄
  let first = -1; for (let y = 0; y < H; y++) if (d[(y * SIZE + 512) * 4 + 3] > 200) { first = y; break; }
  if (first < 0 || first + 10 >= H) return;
  // 목 폭(옷 바로 위 줄의 피부 구간)
  const r0 = Math.max(0, first - 2) * SIZE;
  if (!ok[r0 + 512]) return;
  let nl = 512, nr = 512; while (nl > 400 && ok[r0 + nl - 1]) nl--; while (nr < 624 && ok[r0 + nr + 1]) nr++;
  // 씨앗을 옷 윗선에서 8·12·16·20줄 아래로 옮겨 가며, 조건(얕고 좁게 갇힌 영역)을 만족하는 첫 영역을 쓴다
  // (위쪽 테두리가 두꺼운 옷은 얕은 씨앗이 테두리에 걸림)
  const tryRegion = (sy, sxc = 512) => {
    if (sy >= H - 2 || sy < 1 || d[(sy * SIZE + sxc) * 4 + 3] < 200) return null;
    let sr = 0, sg = 0, sb = 0, n = 0;
    for (let y = sy - 2; y <= sy + 2; y++) for (let x = sxc - 2; x <= sxc + 2; x++) { const i = (y * SIZE + x) * 4; sr += d[i]; sg += d[i + 1]; sb += d[i + 2]; n++; }
    sr /= n; sg /= n; sb /= n;
    // 그라데이션(위는 밝고 아래는 어두운 안쪽 띠)을 따라가도록 '바로 옆 픽셀과의 차이'로 판단하고,
    // 씨앗 색과도 너무 멀어지지 않게 느슨한 상한을 둔다. 옷깃 테두리처럼 색이 확 바뀌는 곳에서 멈춘다
    const diff = (i, j) => Math.abs(d[i] - d[j]) + Math.abs(d[i + 1] - d[j + 1]) + Math.abs(d[i + 2] - d[j + 2]);
    const near = (i, from) => d[i + 3] > 160 && diff(i, from) < 26
      && Math.abs(d[i] - sr) + Math.abs(d[i + 1] - sg) + Math.abs(d[i + 2] - sb) < COLLAR_COLOR_TOL * 3.2;
    const reg = new Uint8Array(SIZE * H), stack = [sy * SIZE + sxc]; reg[sy * SIZE + sxc] = 1;
    let maxY = sy, count = 0, minX = sxc, maxX = sxc;
    while (stack.length) {
      const k = stack.pop(), y = (k / SIZE) | 0, x = k % SIZE; count++;
      if (y > maxY) maxY = y;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (maxY - first > COLLAR_MAX_DEPTH || count > 30000) return null;   // 아래로 길게 이어짐 → 셔츠 앞판 등
      for (const q of [k + 1, k - 1, k + SIZE, k - SIZE]) {
        const qy = (q / SIZE) | 0; if (q < 0 || qy >= H || reg[q]) continue;
        if (near(q * 4, k * 4)) { reg[q] = 1; stack.push(q); }
      }
    }
    if (count < 40 || maxX - minX > (nr - nl) * COLLAR_MAX_WIDTH_RATIO) return null;   // 테두리 조각이거나 옆으로 넓게 퍼진 천
    return { reg, maxY };
  };
  let found = null;
  for (const off of [8, 12, 16, 20]) if ((found = tryRegion(first + off))) break;
  if (!found) {
    // 가운데가 원래 구멍인 옷: 목 바로 양옆(목 가장자리에서 8px 바깥) 열의 옷 윗선 4·8px 아래를 씨앗으로, 양쪽 영역을 합친다
    const parts = []; let cfMin = first;
    for (const sx of [nl - 8, nr + 8]) {
      let cf = -1; for (let y = 0; y < H; y++) if (d[(y * SIZE + sx) * 4 + 3] > 200) { cf = y; break; }
      if (cf < 0) continue;
      cfMin = Math.min(cfMin, cf);
      for (const off of [4, 8]) { const r = tryRegion(cf + off, sx); if (r) { parts.push(r); break; } }
    }
    if (!parts.length) return;
    const reg = new Uint8Array(SIZE * H); let my = 0;
    for (const pr of parts) { for (let k = 0; k < reg.length; k++) if (pr.reg[k]) reg[k] = 1; my = Math.max(my, pr.maxY); }
    found = { reg, maxY: my };
    first = cfMin;                                 // 지우기는 양옆 옷 윗선부터
  }
  const { reg, maxY } = found;
  // 열마다 영역이 시작되는 줄 (그 위의 얇은 뒷깃 테두리도 목 앞에서 지운다)
  const regTop = new Int16Array(SIZE).fill(-1);
  for (let x = 380; x < 644; x++) for (let y = first; y <= maxY; y++) if (reg[y * SIZE + x]) { regTop[x] = y; break; }
  for (let y = Math.max(0, first - 2); y <= maxY + 2 && y < H; y++) {
    const fl = Math.max(0, y - first) * 0.3, l = nl - fl, r = nr + fl;
    for (let x = Math.floor(l); x <= Math.ceil(r); x++) {
      const k = y * SIZE + x;
      // 영역 경계의 반투명 테두리(흰 연결 줄)까지 지우도록 2px 이웃도 포함
      const inReg = reg[k] || reg[k - SIZE] || reg[k + SIZE] || reg[k - 2 * SIZE] || reg[k + 2 * SIZE] || reg[k - 1] || reg[k + 1]
        || (regTop[x] >= 0 && y < regTop[x]);
      if (!inReg) continue;
      const edge = Math.min(x - l, r - x);
      d[k * 4 + 3] = edge < 2 ? d[k * 4 + 3] * (1 - Math.max(0, edge) / 2) : 0;
    }
  }
  // 목 양옆에 남는 옷깃 안쪽 띠(흰·회색 연결 줄처럼 보임)도 테두리 안쪽이면 모두 지워 피부가 보이게 한다
  if (!strong) {
    // 약한 정리: 목 폭(양옆 4px 여유) 안에서 옷깃 안쪽 영역만 지운다
    for (let y = first; y <= maxY + 1 && y < H; y++) for (let x = nl - 4; x <= nr + 4; x++) {
      const k = y * SIZE + x; if (reg[k] || reg[k - SIZE] || reg[k + SIZE]) d[k * 4 + 3] = 0;
    }
    g.putImageData(d0, 0, BAND_Y); return;
  }
  // 앞깃 윗선 곡선: 영역의 열별 아래 경계에 포물선 y = a(x−512)² + c 를 맞춘다.
  // 목 주변(목 폭 ±50px)에서 이 곡선보다 위의 옷(뒷깃·안쪽 띠·밝은 테두리·조각)은 목 뒤로 넘어가는 부분이라 모두 지운다
  {
    let sxx = 0, sx2y = 0, sx4 = 0, sy = 0, sx2 = 0, n = 0;
    for (let x = 380; x < 644; x++) {
      let rb = -1; for (let y = maxY; y >= first; y--) if (reg[y * SIZE + x]) { rb = y; break; }
      if (rb < 0) continue;
      const u = (x - 512) * (x - 512); sx2 += u; sx4 += u * u; sy += rb; sx2y += u * rb; n++;
    }
    if (n > 8) {
      const den = n * sx4 - sx2 * sx2;
      const a = den ? (n * sx2y - sx2 * sy) / den : 0, c = (sy - a * sx2) / n;
      for (let x = nl - 50; x <= nr + 50; x++) {
        const cy = Math.min(maxY + 2, a * (x - 512) * (x - 512) + c);
        for (let y = Math.max(0, first - 3); y < cy; y++) d[(y * SIZE + x) * 4 + 3] = 0;
      }
    }
  }
  // 뒷깃: 옷깃 안쪽 띠 위에 남은 옷(목 뒤로 넘어가는 뒷깃 조각)은 목에 가려지므로 띠가 있는 열에서 모두 지운다
  for (let x = 380; x < 644; x++) {
    if (regTop[x] < 0) continue;
    for (let y = Math.max(0, first - 3); y < regTop[x]; y++) d[(y * SIZE + x) * 4 + 3] = 0;
  }
  // (띠 가장자리의 그늘진 픽셀까지 지우도록 3px 넓혀서)
  const R = 3, wide = new Uint8Array(SIZE * H);
  for (let y = first; y <= maxY && y < H; y++) for (let x = 380; x < 644; x++) if (reg[y * SIZE + x])
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const yy = y + dy; if (yy >= 0 && yy < H) wide[yy * SIZE + x + dx] = 1;
    }
  for (let k = 0; k < wide.length; k++) if (wide[k]) d[k * 4 + 3] = 0;
  g.putImageData(d0, 0, BAND_Y);
}

// 귀걸이 PNG는 귓불 바깥 끝에 그려져 있어, 얼굴 쪽 귓불 안쪽으로 옮겨 그린다.
// 왼쪽 귀(화면 왼쪽 절반)는 오른쪽으로, 오른쪽 귀는 왼쪽으로 dx만큼, 둘 다 아래로 dy만큼.
const EARRING_SHIFT = { boy: [14, 6], girl: [10, 4] };
function drawEarring(ctx, img, base) {
  const [dx, dy] = EARRING_SHIFT[base] || [0, 0];
  const half = SIZE / 2;
  ctx.drawImage(img, 0, 0, half, SIZE, dx, dy, half, SIZE);            // 왼쪽 귀
  ctx.drawImage(img, half, 0, half, SIZE, half - dx, dy, half, SIZE);  // 오른쪽 귀
}

// 안경은 PNG를 그대로 두고 그릴 때 크기를 맞춘다: 폭·높이가 눈 기준을 넘지 않게 줄이고 눈 흰자 중심에 놓는다.
// (처음 받은 안경 3종은 눈보다 넓고, 별·둥근 안경은 세로가 길어 볼까지 덮었음)
// 원본 그림에서 남은 거의 투명한 테두리(옅은 사각형)는 그리지 않는다 (PNG는 그대로, 그릴 때만 걸러냄)
const eyewearClean = new Map();
function cleanEyewear(img, src) {
  if (!eyewearClean.has(src)) {
    const c = scratch(), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, SIZE, SIZE);
    const b = BOUNDS[src] || [0, 0, SIZE - 1, SIZE - 1];
    const w = b[2] - b[0] + 1, h = b[3] - b[1] + 1, id = g.getImageData(b[0], b[1], w, h), d = id.data;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 70) d[i] = 0;
    g.putImageData(id, b[0], b[1]);
    eyewearClean.set(src, c);
  }
  return eyewearClean.get(src);
}
// 눈 중심(기본 표정의 흰자+눈동자 실측): [왼쪽 눈, 오른쪽 눈]
const EYES_LR = { boy: [[464.5, 392], [577.5, 391]], girl: [[467, 386], [564, 386]] };
const EYEWEAR_MAX = { boy: { w: 240, h: 104 }, girl: { w: 232, h: 100 } };   // 렌즈 간격으로 맞춘 뒤 너무 커지지 않게 상한
// 안경마다 두 렌즈의 중심을 찾는다: 렌즈 구멍(테두리에 둘러싸인 투명 영역)이 있으면 그 중심,
// 선글라스처럼 막혀 있으면 좌우 절반에서 높이가 충분한 열(다리 끝 제외)의 범위 중심
const lensCache = new Map();
function lensCenters(img, src) {
  if (lensCache.has(src)) return lensCache.get(src);
  const b = BOUNDS[src]; if (!b) return null;
  const c = scratch(), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, SIZE, SIZE);
  const w = b[2] - b[0] + 1, h = b[3] - b[1] + 1, d = g.getImageData(b[0], b[1], w, h).data;
  const solid = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) solid[i] = d[i * 4 + 3] > 70 ? 1 : 0;
  // 바깥 투명 영역(테두리에서 이어진 곳)
  const outside = new Uint8Array(w * h), st = [];
  for (let x = 0; x < w; x++) { st.push(x, (h - 1) * w + x); }
  for (let y = 0; y < h; y++) { st.push(y * w, y * w + w - 1); }
  while (st.length) { const k = st.pop(); if (k < 0 || k >= w * h || outside[k] || solid[k]) continue; outside[k] = 1;
    const x = k % w; if (x > 0) st.push(k - 1); if (x < w - 1) st.push(k + 1); st.push(k - w, k + w); }
  const res = [];
  for (const [x0, x1] of [[0, w >> 1], [w >> 1, w]]) {
    // 이 절반에서 가장 큰 구멍만 렌즈로 본다 (보잉 선글라스의 브리지 사이 작은 틈 등은 제외)
    const seen = new Uint8Array(w * h); let best = null;
    for (let y = 0; y < h; y++) for (let x = x0; x < x1; x++) {
      const k0 = y * w + x; if (solid[k0] || outside[k0] || seen[k0]) continue;
      let sx = 0, sy = 0, n = 0, my0 = h, my1 = 0; const q = [k0]; seen[k0] = 1;
      while (q.length) { const k = q.pop(), kx = k % w, ky = (k / w) | 0; sx += kx; sy += ky; n++; if (ky < my0) my0 = ky; if (ky > my1) my1 = ky;
        for (const [nx, ny] of [[kx + 1, ky], [kx - 1, ky], [kx, ky + 1], [kx, ky - 1]]) {
          if (nx < x0 || nx >= x1 || ny < 0 || ny >= h) continue; const nk = ny * w + nx;
          if (!seen[nk] && !solid[nk] && !outside[nk]) { seen[nk] = 1; q.push(nk); } } }
      if ((my1 - my0) < h * 0.35) continue;       // 렌즈라 하기엔 납작한 틈(브리지 사이 등)
      if (!best || n > best.n) best = { n, cx: sx / n, cy: sy / n };
    }
    if (best && best.n > 150) { res.push([b[0] + best.cx, b[1] + best.cy]); continue; }
    // 막힌 렌즈: 열 높이가 최대의 50% 이상인 열들의 범위와, 그 열들의 세로 범위 중심
    const colH = []; let mxH = 0;
    for (let x = x0; x < x1; x++) { let t = -1, bt = -1; for (let y = 0; y < h; y++) if (solid[y * w + x]) { if (t < 0) t = y; bt = y; } colH.push([t, bt]); if (t >= 0) mxH = Math.max(mxH, bt - t); }
    let l = -1, r = -1, ty = 1e9, by = -1;
    colH.forEach(([t, bt], i) => { if (t >= 0 && bt - t >= mxH * 0.5) { if (l < 0) l = i; r = i; ty = Math.min(ty, t); by = Math.max(by, bt); } });
    res.push([b[0] + x0 + (l + r) / 2, b[1] + (ty + by) / 2]);
  }
  lensCache.set(src, res);
  return res;
}
// 처음 받은 3종처럼 넓게 그려진 안경, 별처럼 세로로 긴 안경 모두 렌즈 간격 = 눈 간격으로 맞추고 렌즈 중심을 눈 중심에 둔다
function drawResizedEyewear(ctx, img0, base, item) {
  const img = cleanEyewear(img0, item.src);
  const b = BOUNDS[item.src], lc = lensCenters(img, item.src);
  if (!b || !lc) { ctx.drawImage(img, 0, 0, SIZE, SIZE); return; }
  const [[elx, ely], [erx, ery]] = EYES_LR[base], mx = EYEWEAR_MAX[base];
  const [[llx, lly], [lrx, lry]] = lc;
  let scale = (erx - elx) / (lrx - llx);
  scale = Math.min(scale, mx.w / (b[2] - b[0]), mx.h / (b[3] - b[1]));
  const lmx = (llx + lrx) / 2, lmy = (lly + lry) / 2, emx = (elx + erx) / 2, emy = (ely + ery) / 2;
  ctx.drawImage(img, emx - lmx * scale, emy - lmy * scale, SIZE * scale, SIZE * scale);
}

// 신발이 떠 보이지 않도록 신발마다 바닥에 옅은 접지 그림자를 깐다 (배경 위, 캐릭터 아래)
function drawGroundShadow(ctx, shoeSrc) {
  const b = BOUNDS[shoeSrc]; if (!b) return;
  const bottom = b[3], half = SIZE / 2;
  for (const [x0, x1] of [[b[0], half - 12], [half + 12, b[2]]]) {
    const cx = (x0 + x1) / 2, rx = (x1 - x0) / 2 * 1.02;
    ctx.save();
    ctx.filter = 'blur(5px)';
    ctx.fillStyle = 'rgba(70,45,25,.28)';
    ctx.beginPath(); ctx.ellipse(cx, bottom - 2, rx, 11, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}

// ---------- 신발 신기기 ----------
// 신발 PNG는 입구 안쪽(안감·뒤축 테두리)까지 칠해져 있어 다리가 신발 뒤에 서 있는 것처럼 보인다.
// 다리마다 신발 윗선 바로 위의 다리 폭을 재고, 입구 안쪽 천(씨앗 색과 비슷하고 얕게 갇힌 영역)을
// 다리 폭 안에서만 지워 다리가 신발 속으로 들어가게 한 뒤, 그 부분의 다리에 신발 속 그늘을 넣는다.
const SHOE_Y0 = 830, SHOE_H = 140, SHOE_MAX_DEPTH = 24, SHOE_TOL = 40;
const shoeCache = new Map();
function fittedShoes(shoeImg, bodyImg) {
  const key = shoeImg.src + '|' + bodyImg.src;
  if (shoeCache.has(key)) return shoeCache.get(key);
  const canvas = scratch(), g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(shoeImg, 0, 0, SIZE, SIZE);
  const img = g.getImageData(0, SHOE_Y0, SIZE, SHOE_H), d = img.data;
  const bc = scratch().getContext('2d', { willReadFrequently: true });
  bc.drawImage(bodyImg, 0, 0, SIZE, SIZE);
  const bd = bc.getImageData(0, SHOE_Y0, SIZE, SHOE_H).data;
  const inside = new Uint8Array(SIZE * SHOE_H);          // 다리가 신발 속으로 들어간 자리 (그늘 넣을 곳)
  for (const [xa, xb] of [[360, 512], [512, 664]]) {
    // 이 쪽 신발의 윗선 (다리 중앙 열 기준)
    let top = -1, mid = (xa + xb) >> 1;
    for (let y = 0; y < SHOE_H && top < 0; y++) for (let x = xa; x < xb; x++) if (d[(y * SIZE + x) * 4 + 3] > 200) { top = y; break; }
    if (top < 3) continue;
    // 윗선 바로 위 줄의 다리 구간
    const ry = (top - 2) * SIZE; let l = -1, r = -1;
    for (let x = xa; x < xb; x++) if (bd[(ry + x) * 4 + 3] > 60) { if (l < 0) l = x; r = x; }
    if (l < 0 || r - l < 30) continue;
    mid = (l + r) >> 1;
    // 씨앗: 다리 가운데, 신발 윗선 4px 아래
    let sy = top + 4; while (sy < SHOE_H && d[(sy * SIZE + mid) * 4 + 3] < 200) sy++;
    if (sy >= SHOE_H - 2) continue;
    const si = (sy * SIZE + mid) * 4, sr = d[si], sg = d[si + 1], sb = d[si + 2];
    const near = i => d[i + 3] > 160 && Math.abs(d[i] - sr) + Math.abs(d[i + 1] - sg) + Math.abs(d[i + 2] - sb) < SHOE_TOL * 2;
    const reg = new Uint8Array(SIZE * SHOE_H), st = [sy * SIZE + mid]; reg[sy * SIZE + mid] = 1;
    let maxY = sy, n = 0, bad = false;
    while (st.length) {
      const k = st.pop(), y = (k / SIZE) | 0; n++;
      if (y > maxY) maxY = y;
      if (maxY - top > SHOE_MAX_DEPTH || n > 6000) { bad = true; break; }   // 깊게 이어짐 → 입구 안쪽이 아님(신발 몸체)
      for (const q of [k + 1, k - 1, k + SIZE, k - SIZE]) {
        const qx = q % SIZE, qy = (q / SIZE) | 0;
        if (qx < xa || qx >= xb || qy < 0 || qy >= SHOE_H || reg[q]) continue;
        if (near(q * 4)) { reg[q] = 1; st.push(q); }
      }
    }
    if (bad) continue;
    // 입구 모양: 가운데가 가장 깊고 양옆으로 갈수록 얕은 U자 (다리가 둥근 입구로 들어간 모습)
    const half = (r - l) / 2 - 2, depth = maxY - top;
    for (let x = l + 2; x <= r - 2; x++) {
      const u = (x - mid) / half, bottom = top + depth * Math.sqrt(Math.max(0, 1 - u * u));
      let rt = -1; for (let y = top; y <= maxY; y++) if (reg[y * SIZE + x]) { rt = y; break; }
      if (rt < 0) continue;
      for (let y = top - 1; y <= bottom; y++) {
        const k = y * SIZE + x; if (!(reg[k] || y < rt)) continue;
        if (bd[k * 4 + 3] < 60) continue;                 // 다리가 없는 곳은 그대로
        const edge = Math.min(x - l - 2, r - 2 - x, (bottom - y) * 1.5);
        d[k * 4 + 3] = edge < 3 ? d[k * 4 + 3] * (1 - Math.max(0, edge) / 3) : 0;
        // 앞쪽 테두리와 닿는 아래 6줄만 옅게 그늘 (신발 속으로 들어간 느낌)
        const fromBottom = bottom - y;
        if (fromBottom < 6) inside[k] = Math.round((1 - fromBottom / 6) * 110);
      }
    }
  }
  g.putImageData(img, 0, SHOE_Y0);
  const fit = { canvas, inside };
  if (shoeCache.size > 20) shoeCache.clear();
  shoeCache.set(key, fit);
  return fit;
}
function shadeInsideShoes(fig, fit) {
  if (!fit.inside) return;
  const img = fig.getImageData(0, SHOE_Y0, SIZE, SHOE_H), d = img.data;
  let any = false;
  for (let k = 0; k < fit.inside.length; k++) if (fit.inside[k]) {
    const f = 1 - fit.inside[k] / 255 * 0.45;           // 앞 테두리에 가까울수록 살짝 어둡게
    const i = k * 4; d[i] *= f; d[i + 1] *= f; d[i + 2] *= f; any = true;
  }
  if (any) fig.putImageData(img, 0, SHOE_Y0);
}

function drawCover(ctx, img) {
  const k = Math.max(SIZE / img.naturalWidth, SIZE / img.naturalHeight);
  const w = img.naturalWidth * k, h = img.naturalHeight * k;
  ctx.drawImage(img, (SIZE - w) / 2, (SIZE - h) / 2, w, h);
}

// ---------- 미리보기 ----------
const avatarCtx = $('avatar').getContext('2d');
let revision = 0;
async function drawPreview() {
  const seq = ++revision;
  const t = setTimeout(() => { if (seq === revision) $('loading').hidden = false; }, 150);
  try {
    const paintNow = await compose(avatarCtx, state);
    if (seq !== revision) return;
    paintNow();
    $('status').textContent = '';
  } catch (e) {
    if (seq === revision) $('status').textContent = e.message;
  } finally {
    clearTimeout(t);
    if (seq === revision) $('loading').hidden = true;
  }
}

// ---------- 카드 썸네일 ----------
// 1024 캔버스 전체를 CSS 배경으로 깔고, 미리 잰 불투명 영역만 확대해서 보여준다 (PNG는 자르지 않음)
function cropStyle(srcs, pad = 1.12) {
  let x0 = SIZE, y0 = SIZE, x1 = 0, y1 = 0;
  for (const s of srcs) {
    const b = BOUNDS[s]; if (!b) continue;
    x0 = Math.min(x0, b[0]); y0 = Math.min(y0, b[1]); x1 = Math.max(x1, b[2]); y1 = Math.max(y1, b[3]);
  }
  if (x1 <= x0) { x0 = y0 = 0; x1 = y1 = SIZE; }
  const side = Math.min(SIZE, Math.max(x1 - x0, y1 - y0) * pad);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const left = Math.max(0, Math.min(SIZE - side, cx - side / 2));
  const top = Math.max(0, Math.min(SIZE - side, cy - side / 2));
  const pos = v => (side >= SIZE ? 0 : (v / (SIZE - side)) * 100) + '%';
  const urls = srcs.map(s => `url("${s}")`).join(',');
  return { backgroundImage: urls, backgroundSize: (SIZE / side) * 100 + '%', backgroundPosition: `${pos(left)} ${pos(top)}` };
}
function thumbLayers(srcsTopFirst) {
  const d = document.createElement('div');
  d.className = 'thumb';
  Object.assign(d.style, cropStyle(srcsTopFirst));
  return d;
}
function thumbPhoto(src, fit = 'cover') {
  const d = document.createElement('div');
  d.className = 'thumb photo';
  d.style.backgroundImage = `url("${src}")`;
  d.style.backgroundSize = fit;
  return d;
}
function thumbColor(color) {
  const d = document.createElement('div');
  d.className = 'thumb'; d.style.background = color;
  return d;
}
function thumbNone() {
  const d = document.createElement('div');
  d.className = 'thumb none'; d.textContent = '—';
  return d;
}
// 표정 카드: 얼굴색에 맞춘 코 보정이 필요해 캔버스로 그린다
function thumbExpression(exprSrc, faceSrc, tone) {
  const c = document.createElement('canvas');
  c.className = 'thumb'; c.width = c.height = 220;
  const b = BOUNDS[faceSrc] || [300, 150, 720, 520];
  const side = Math.max(b[2] - b[0], b[3] - b[1]) * 1.08;
  const sx = (b[0] + b[2]) / 2 - side / 2, sy = (b[1] + b[3]) / 2 - side / 2;
  Promise.all([load(faceSrc), tintedExpression(exprSrc, tone, state.base)]).then(([f, e]) => {
    const g = c.getContext('2d');
    for (const img of [f, e]) g.drawImage(img, sx, sy, side, side, 0, 0, 220, 220);
  }).catch(() => {});
  return c;
}

function card(thumb, label, selected, onPick, extraClass = '') {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'card ' + extraClass;
  b.setAttribute('aria-pressed', String(selected));
  if (thumb) b.append(thumb);
  const n = document.createElement('span');
  n.textContent = label;
  b.append(n);
  b.onclick = () => { onPick(); renderOptions(); drawPreview(); };
  return b;
}
function grid(cls = 'grid') { const g = document.createElement('div'); g.className = cls; return g; }
function title(text) { const h = document.createElement('h3'); h.className = 'group-title'; h.textContent = text; return h; }

// ---------- 단계별 옵션 ----------
function renderOptions() {
  const box = $('options'), hint = $('hint');
  box.replaceChildren(); hint.hidden = true;
  const b = state.base, step = STEPS[state.step];
  const r = resolve(state);
  const faceSrc = r.skin.face;

  if (step === 'faceShapes') {
    const g = grid();
    for (const sh of C.faceShapesByBase[b].items)
      g.append(card(thumbPhoto(sh.thumbnail, 'contain'), sh.name, state.faceShapeId === sh.id, () => state.faceShapeId = sh.id));
    box.append(g);
  }

  if (step === 'colors') {
    const items = C.skinColorsByBase[b].items;
    for (const [key, label] of [['faceColorId', '얼굴색'], ['bodyColorId', '몸색']]) {
      box.append(title(label));
      const g = grid('swatch-grid');
      for (const t of items) {
        const sw = document.createElement('span'); sw.className = 'swatch'; sw.style.background = t.color;
        g.append(card(sw, t.name, state[key] === t.id, () => state[key] = t.id));
      }
      box.append(g);
    }
    const same = document.createElement('button');
    same.type = 'button'; same.className = 'btn mini-btn'; same.textContent = '몸색을 얼굴색과 같게 맞추기';
    same.disabled = state.faceColorId === state.bodyColorId;
    same.onclick = () => { state.bodyColorId = state.faceColorId; renderOptions(); drawPreview(); };
    box.append(same);
  }

  if (step === 'hair') {
    const g = grid();
    P.hairByBase[b].forEach((h, i) =>
      g.append(card(thumbLayers([h.fitted, faceSrc]), h.name, state.hair === i, () => state.hair = i)));
    box.append(g);
  }

  if (step === 'expressions') {
    const g = grid();
    P.expressionsByBase[b].items.forEach((e, i) =>
      g.append(card(thumbExpression(e.src, faceSrc, r.skin.tone), e.name, state.expression === i, () => state.expression = i)));
    box.append(g);
  }

  for (const [key, cat] of [['top', 'topsByBase'], ['bottom', 'bottomsByBase']]) {
    if (step !== key + 's') continue;
    const items = P[cat][b].items;
    if (key === 'bottom') {
      const groups = [['knee', '치마·반바지'], ['ankle', '긴바지']];
      for (const [len, label] of groups) {
        box.append(title(label));
        const g = grid();
        items.forEach((it, i) => { if (it.length === len) g.append(card(thumbLayers([it.src]), it.name, state.bottom === i, () => state.bottom = i)); });
        box.append(g);
      }
    } else {
      const g = grid();
      items.forEach((it, i) => g.append(card(thumbLayers([it.src]), it.name, state.top === i, () => state.top = i)));
      box.append(g);
    }
  }

  if (step === 'shoes') {
    const long = r.bottom.length === 'ankle';
    const g = grid();
    P.shoesByBase[b].items.forEach((it, i) =>
      g.append(card(thumbLayers([it.src]), it.name, state.shoes === i, () => state.shoes = i)));
    box.append(g);
    if (long) { hint.hidden = false; hint.textContent = '긴바지를 입고 있어서 신발 윗부분은 바지 안으로 들어가요.'; }
  }

  if (step === 'accessories') {
    const a = P.accessoriesByBase[b];
    const top = grid();
    top.append(card(thumbNone(), '모두 빼기', state.accessories.length === 0, () => state.accessories = []));
    box.append(top);
    // 자리별로 묶어 보여주고, 다른 자리끼리는 함께 착용할 수 있다
    for (const slot of Object.keys(ACC_SLOT_LABEL)) {
      const idx = a.items.map((it, i) => i).filter(i => accSlot(a.items[i]) === slot);
      if (!idx.length) continue;
      box.append(title(ACC_SLOT_LABEL[slot]));
      const g = grid();
      for (const i of idx)
        g.append(card(thumbLayers([a.items[i].src, faceSrc]), a.items[i].name, state.accessories.includes(i), () => toggleAccessory(i)));
      box.append(g);
    }
    const msgs = ['여러 개를 함께 착용할 수 있어요. 같은 종류는 하나만 고를 수 있고, 한 번 더 누르면 빠져요.'];
    const rec = r.accs.find(x => x.recommendedHairFitted)?.recommendedHairFitted;
    if (rec && !rec.includes(r.hair.fitted)) {
      const names = P.hairByBase[b].filter(h => rec.includes(h.fitted)).map(h => `‘${h.name}’`).join(', ');
      msgs.push(`귀걸이가 머리에 가려질 수 있어요. ${names} 머리에서 잘 보여요.`);
    }
    hint.hidden = false;
    hint.textContent = msgs.join(' ');
    const colorable = r.accs.filter(x => ACC_COLOR_SLOTS.has(accSlot(x)));
    if (colorable.length) box.prepend(accColorPanel(colorable));
    if (r.accs.some(x => accSlot(x) === 'head' && !x.helmet)) box.prepend(hatAdjustPanel());
  }

  if (step === 'effects') {
    const g = grid();
    g.append(card(thumbNone(), C.emotionEffects.noneLabel || '없음', state.effect === 'none', () => state.effect = 'none'));
    for (const e of C.emotionEffects.items)
      g.append(card(thumbPhoto(e.thumbnail, 'contain'), e.name, state.effect === e.id, () => state.effect = e.id));
    box.append(g);
    const idx = suggestedExpression();
    if (idx >= 0 && idx !== state.expression) {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'btn mini-btn';
      btn.textContent = `이 효과와 어울리는 표정으로 바꾸기 (${P.expressionsByBase[b].items[idx].name})`;
      btn.onclick = () => { state.expression = idx; renderOptions(); drawPreview(); };
      box.append(btn);
    }
  }

  if (step === 'backgrounds') {
    box.append(title('단색'));
    const g1 = grid();
    P.backgroundPresets.forEach((p, i) =>
      g1.append(card(thumbColor(p.color), p.name, state.background.type === 'color' && state.background.index === i,
        () => state.background = { type: 'color', index: i })));
    box.append(g1, title('장소'));
    const g2 = grid();
    for (const im of P.backgroundImages)
      g2.append(card(thumbPhoto(im.src), im.name, state.background.type === 'image' && state.background.id === im.id,
        () => state.background = { type: 'image', id: im.id }));
    box.append(g2);
  }
}
// 모자 크기·높이 직접 조절 (머리 모양·얼굴형에 맞춘 자동값 위에 더해진다)
// 고른 모자·헤드셋·헤드폰·헬멧의 색 고르기
function accColorPanel(items) {
  const wrap = document.createElement('div');
  wrap.className = 'adjust';
  for (const it of items) {
    const row = document.createElement('div'); row.className = 'color-row';
    const label = document.createElement('span'); label.className = 'color-label'; label.textContent = it.name + ' 색';
    const list = document.createElement('div'); list.className = 'color-list';
    const cur = state.accColors[it.src] || null;
    const mk = (hex, name) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'color-dot' + (hex ? '' : ' original');
      if (hex) b.style.background = hex; else b.textContent = '원래';
      b.title = name; b.setAttribute('aria-label', `${it.name} ${name}`);
      b.setAttribute('aria-pressed', String(cur === hex));
      b.onclick = () => { if (hex) state.accColors[it.src] = hex; else delete state.accColors[it.src]; renderOptions(); drawPreview(); };
      return b;
    };
    list.append(mk(null, '원래 색'), ...ACC_COLORS.map(c => mk(c.hex, c.name)));
    row.append(label, list);
    wrap.append(row);
  }
  return wrap;
}

function hatAdjustPanel() {
  const wrap = document.createElement('div');
  wrap.className = 'adjust';
  const adj = state.hatAdjust;
  const row = (label, value, minus, plus) => {
    const r = document.createElement('div'); r.className = 'adjust-row';
    const l = document.createElement('span'); l.textContent = label;
    const v = document.createElement('b'); v.textContent = value;
    const mk = (t, fn, aria) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn small'; b.textContent = t; b.setAttribute('aria-label', aria); b.onclick = () => { fn(); renderOptions(); drawPreview(); }; return b; };
    r.append(l, mk(minus[0], minus[1], label + ' ' + minus[2]), v, mk(plus[0], plus[1], label + ' ' + plus[2]));
    return r;
  };
  const clampS = v => Math.round(Math.min(1.3, Math.max(0.8, v)) * 100) / 100;
  const clampY = v => Math.min(60, Math.max(-60, v));
  wrap.append(
    row('모자 크기', Math.round(adj.scale * 100) + '%', ['−', () => adj.scale = clampS(adj.scale - 0.03), '작게'], ['+', () => adj.scale = clampS(adj.scale + 0.03), '크게']),
    row('모자 높이', (adj.dy > 0 ? '↓' : adj.dy < 0 ? '↑' : '') + Math.abs(adj.dy), ['↑', () => adj.dy = clampY(adj.dy - 4), '위로'], ['↓', () => adj.dy = clampY(adj.dy + 4), '아래로']),
  );
  const reset = document.createElement('button');
  reset.type = 'button'; reset.className = 'btn small ghost'; reset.textContent = '자동 맞춤으로 되돌리기';
  reset.disabled = adj.scale === 1 && adj.dy === 0;
  reset.onclick = () => { state.hatAdjust = { scale: 1, dy: 0 }; renderOptions(); drawPreview(); };
  wrap.append(reset);
  return wrap;
}

function suggestedExpression() {
  const e = resolveEffect(C, state.effect);
  if (!e?.suggestedExpressionSourceIndex) return -1;
  const suffix = 'reference-expression-' + String(e.suggestedExpressionSourceIndex).padStart(2, '0') + '.png';
  return P.expressionsByBase[state.base].items.findIndex(x => x.src.endsWith(suffix));
}

// ---------- 화면 이동 ----------
function show(name) {
  for (const s of ['start', 'edit', 'done']) $('screen-' + s).hidden = s !== name;
  window.scrollTo(0, 0);
}
function renderStepNav() {
  const nav = $('stepNav');
  nav.replaceChildren(...STEPS.map((s, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = `${i + 1}. ${STEP_LABEL[s]}`;
    if (i === state.step) b.setAttribute('aria-current', 'step');
    b.onclick = () => goStep(i);
    return b;
  }));
  nav.children[state.step]?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  $('stepTitle').textContent = STEP_LABEL[STEPS[state.step]];
  $('stepCount').textContent = `${state.step + 1} / ${STEPS.length}`;
  $('prevBtn').disabled = state.step === 0;
  $('nextBtn').textContent = state.step === STEPS.length - 1 ? '완성하기 ✓' : '다음 →';
}
function goStep(i) {
  state.step = i;
  renderStepNav(); renderOptions();
  document.querySelector('.options-panel').scrollTop = 0;
}

// 첫 화면에서 캐릭터를 고르면 바로 꾸미기 1단계로 (다른 캐릭터로 바꾸면 선택 초기화)
function chooseBase(base) {
  if (state.base !== base) Object.assign(state, defaults());
  state.base = base; state.step = 0;
  show('edit'); goStep(0); drawPreview();
}
document.querySelectorAll('.start-pick').forEach(b => b.onclick = () => chooseBase(b.dataset.base));
$('backToStart').onclick = () => show('start');
document.querySelectorAll('[data-go]').forEach(el => el.onclick = () => {
  if (el.dataset.go === 'start') { Object.assign(state, defaults()); state.step = 0; }
  show(el.dataset.go);
});
$('prevBtn').onclick = () => state.step > 0 && goStep(state.step - 1);
$('nextBtn').onclick = async () => {
  if (state.step < STEPS.length - 1) return goStep(state.step + 1);
  const c = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
  (await compose(c.getContext('2d'), state))();
  const url = c.toDataURL('image/png');
  $('finalImg').src = url; $('downloadBtn').href = url;
  show('done');
};
$('backToEdit').onclick = () => show('edit');

// 첫 꾸미기 화면이 바로 뜨도록 두 캐릭터의 기본 레이어를 미리 불러 둔다
for (const base of P.bases) compose(document.createElement('canvas').getContext('2d'), { ...defaults(), base }).catch(() => {});
