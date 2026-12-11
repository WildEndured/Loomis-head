'use strict';

/* ============================================================
   1. Единый источник состояния
   ============================================================ */

const DEFAULTS = Object.freeze({
  eyeWidth:         120,
  eyeHeight:         80,
  eyeTilt:            0,
  outlineThickness:   3,
  irisSize:          60,
  pupilSize:         25,
  pupilShape:         0,
  eyeGap:           100
});

/* Мин/макс — нужны для расчёта процента заливки ползунка (--p). */
const RANGES = Object.freeze({
  eyeWidth:         [ 60, 200],
  eyeHeight:        [ 40, 150],
  eyeTilt:          [-30,  30],
  outlineThickness: [  1,  10],
  irisSize:         [ 20, 100],
  pupilSize:        [  5,  60],
  pupilShape:       [  0, 100],
  eyeGap:           [ 50, 200]
});

const state = { ...DEFAULTS };

/* ============================================================
   2. DOM-ссылки
   ============================================================ */

const svg       = document.getElementById('eye-canvas');
const form      = document.getElementById('controls');
const panel     = document.getElementById('panel');
const toggleBtn = document.getElementById('toggle-panel');

/* ============================================================
   3. Геометрия: контур глаза, веки, ресницы
   ------------------------------------------------------------
   Все функции работают в ЛОКАЛЬНОЙ системе координат глаза
   (центр = (0,0)). Трансформы (перенос/зеркало/наклон)
   применяются на уровне <g> при сборке SVG.
   ============================================================ */

/**
 * Замкнутый контур глаза (склера).
 * Верхнее веко:  M(-hw,0) → C(...) → (hw,0)
 * Нижнее веко:   (hw,0) → C(...) → (-hw,0)
 */
function buildEyeOutline(hw, hh) {
  const c1x = -hw * 0.7, c1y = -hh * 1.5;   // контроль верхнего (внешний угол)
  const c2x =  hw * 0.5, c2y = -hh * 1.2;   // контроль верхнего (внутр. угол)
  const c3x =  hw * 0.5, c3y =  hh * 0.5;   // контроль нижнего (внутр. угол)
  const c4x = -hw * 0.5, c4y =  hh * 0.5;   // контроль нижнего (внешний угол)
  return `M ${-hw} 0`
       + ` C ${c1x} ${c1y} ${c2x} ${c2y} ${hw} 0`
       + ` C ${c3x} ${c3y} ${c4x} ${c4y} ${-hw} 0 Z`;
}

function buildUpperLid(hw, hh) {
  const c1x = -hw * 0.7, c1y = -hh * 1.5;
  const c2x =  hw * 0.5, c2y = -hh * 1.2;
  return `M ${-hw} 0 C ${c1x} ${c1y} ${c2x} ${c2y} ${hw} 0`;
}

function buildLowerLid(hw, hh) {
  const c3x =  hw * 0.5, c3y = hh * 0.5;
  const c4x = -hw * 0.5, c4y = hh * 0.5;
  return `M ${hw} 0 C ${c3x} ${c3y} ${c4x} ${c4y} ${-hw} 0`;
}

/**
 * Ресницы: сплошная заполненная форма, утолщается к внешнему
 * углу, заканчивается заострённым хвостиком вверх-наружу.
 *
 * Алгоритм:
 *   1. Сэмплируем верхнее веко B(t), t∈[0..1]  (t=0 — внешний угол).
 *   2. Для каждого t считаем внешнюю нормаль N(t) и толщину h(t).
 *   3. Верхняя граница лаша = B(t) + N(t)·h(t).
 *   4. Нижняя граница    = B(t) (сама кривая века).
 *   5. Хвостик — треугольный выступ за пределы t=0.
 */
function buildLashPath(hw, hh, OT) {
  const N = 20;                                     // шагов сэмплирования
  const lashMax  = 2 + OT * 2;                      // макс. толщина (у внешн. угла)
  const tailLen  = 6 + OT * 3 + hw * 0.06;          // вылет хвостика
  const tailRise = 4 + OT * 2.5 + hh * 0.08;        // подъём хвостика

  // Контрольные точки верхнего века (совпадают с buildUpperLid)
  const P0x = -hw, P0y = 0;
  const C1x = -hw * 0.7, C1y = -hh * 1.5;
  const C2x =  hw * 0.5, C2y = -hh * 1.2;
  const P3x =  hw, P3y = 0;

  // Кубическая кривая Безье и её производная
  const lidPt = (t) => {
    const u = 1 - t;
    return [
      u*u*u*P0x + 3*u*u*t*C1x + 3*u*t*t*C2x + t*t*t*P3x,
      u*u*u*P0y + 3*u*u*t*C1y + 3*u*t*t*C2y + t*t*t*P3y
    ];
  };
  const lidDeriv = (t) => {
    const u = 1 - t;
    return [
      3*u*u*(C1x - P0x) + 6*u*t*(C2x - C1x) + 3*t*t*(P3x - C2x),
      3*u*u*(C1y - P0y) + 6*u*t*(C2y - C1y) + 3*t*t*(P3y - C2y)
    ];
  };
  // Внешняя нормаль: поворот касательной на -90° (dy, -dx) — смотрит «вверх»
  const normal = (t) => {
    const [dx, dy] = lidDeriv(t);
    const len = Math.hypot(dx, dy) || 1;
    return [dy / len, -dx / len];
  };

  // 3. Верхняя граница (внешняя → внутренняя)
  const top = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const [px, py] = lidPt(t);
    const [nx, ny] = normal(t);
    const thick = lashMax * Math.pow(1 - t, 0.9);   // тонко внутри, толсто снаружи
    top.push([px + nx * thick, py + ny * thick]);
  }

  // 4. Нижняя граница (внутренняя → внешняя, вдоль самого века)
  const bot = [];
  for (let i = N; i >= 0; i--) bot.push(lidPt(i / N));

  // 5. Хвостик
  const tail = [-hw - tailLen, -tailRise];

  // Сборка d
  let d = `M ${tail[0].toFixed(2)} ${tail[1].toFixed(2)}`;
  d += ` L ${top[0][0].toFixed(2)} ${top[0][1].toFixed(2)}`;
  for (let i = 1; i < top.length; i++) {
    d += ` L ${top[i][0].toFixed(2)} ${top[i][1].toFixed(2)}`;
  }
  for (const [x, y] of bot) {
    d += ` L ${x.toFixed(2)} ${y.toFixed(2)}`;
  }
  return d + ' Z';
}

/* ============================================================
   4. Рендер
   ------------------------------------------------------------
   Логика clipPath:
   - Внешний <g clip-path="url(#eyeClip-*)"> без transform —
     userSpaceOnUse здесь = координаты viewBox (корень).
     Поэтому трансформ глаза «запекается» внутрь clipPath.
   - Внутренний <g transform="..."> двигает содержимое глаза.
   - Для зрачка: <g clip-path="url(#irisClip)"> внутри группы
     глаза → userSpace уже локальный → clipPath без трансформа.
   ============================================================ */

function render() {
  const {
    eyeWidth, eyeHeight, eyeTilt,
    outlineThickness: OT,
    irisSize, pupilSize, pupilShape, eyeGap
  } = state;

  const hw     = eyeWidth / 2;
  const hh     = eyeHeight / 2;
  const irisR  = irisSize / 2;
  const pupilR = Math.min(pupilSize / 2, irisR);          // зрачок ≤ радужки
  const pupilRx = Math.max(0.1, pupilR * (1 - pupilShape / 100));
  const pupilRy = Math.max(0.1, pupilR);

  // Геометрия (общая для обоих глаз)
  const eyeOutline = buildEyeOutline(hw, hh);
  const upperLid   = buildUpperLid(hw, hh);
  const lowerLid   = buildLowerLid(hw, hh);
  const lash       = buildLashPath(hw, hh, OT);
  const irisOutlineR = Math.max(0.1, irisR - OT / 4);

  // Трансформы глаз (правый — зеркало левого)
  const leftTx   = -eyeGap / 2;
  const rightTx  =  eyeGap / 2;
  const leftTf   = `translate(${leftTx}, 0) rotate(${eyeTilt})`;
  const rightTf  = `translate(${rightTx}, 0) scale(-1,1) rotate(${eyeTilt})`;

  // Сборка одного глаза (строкой) — чтобы не дублировать 60 строк
  const eyeMarkup = (eyeClipId, transform, irisId) => `
    <g clip-path="url(#${eyeClipId})">
      <g transform="${transform}">
        <!-- Склера -->
        <path d="${eyeOutline}" fill="#0E1728"/>

        <!-- Радужка (полупрозрачная заливка) -->
        <circle cx="0" cy="0" r="${irisR}" fill="#353863" fill-opacity="0.5"/>

        <!-- Зрачок (зажат в радужку вторым clipPath) -->
        <g clip-path="url(#${irisId})">
          <ellipse cx="0" cy="0" rx="${pupilRx}" ry="${pupilRy}" fill="#EEEEEC"/>
        </g>

        <!-- Контур радужки поверх зрачка, чтобы всегда был виден -->
        <circle cx="0" cy="0" r="${irisOutlineR}"
                fill="none" stroke="#EEEEEC" stroke-width="${OT / 2}"/>

        <!-- Верхнее веко: 100% толщины контура -->
        <path d="${upperLid}" fill="none" stroke="#EEEEEC"
              stroke-width="${OT}" stroke-linecap="round"/>

        <!-- Нижнее веко: 35% толщины контура -->
        <path d="${lowerLid}" fill="none" stroke="#EEEEEC"
              stroke-width="${OT * 0.35}" stroke-linecap="round"/>

        <!-- Ресницы: сплошная форма с хвостиком -->
        <path d="${lash}" fill="#EEEEEC"/>
      </g>
    </g>`;

  svg.innerHTML = `
    <defs>
      <!-- Контур глаза в КОРНЕВЫХ координатах (трансформ запечён) -->
      <clipPath id="eyeClip-L" clipPathUnits="userSpaceOnUse">
        <path d="${eyeOutline}" transform="${leftTf}"/>
      </clipPath>
      <clipPath id="eyeClip-R" clipPathUnits="userSpaceOnUse">
        <path d="${eyeOutline}" transform="${rightTf}"/>
      </clipPath>

      <!-- Круг радужки в ЛОКАЛЬНЫХ координатах (применяется внутри глаза) -->
      <clipPath id="irisClip" clipPathUnits="userSpaceOnUse">
        <circle cx="0" cy="0" r="${irisR}"/>
      </clipPath>
    </defs>

    ${eyeMarkup('eyeClip-L', leftTf,  'irisClip')}
    ${eyeMarkup('eyeClip-R', rightTf, 'irisClip')}
  `;
}

/* ============================================================
   5. UI: синхронизация и обработчики
   ============================================================ */

/** Обновляет --p (процент заливки трека) у ползунка. */
function updateSliderProgress(input) {
  const range = RANGES[input.name];
  if (!range) return;
  const [min, max] = range;
  const pct = ((parseFloat(input.value) - min) / (max - min)) * 100;
  input.style.setProperty('--p', `${pct.toFixed(2)}%`);
}

/** Обновляет подпись рядом с ползунком (суффикс зависит от параметра). */
function updateValueDisplay(name) {
  const span = form.querySelector(`.val[data-for="${name}"]`);
  if (!span) return;
  const v = state[name];
  let text = String(v);
  if (name === 'eyeTilt')    text = `${v}°`;
  if (name === 'pupilShape') text = `${v}%`;
  span.textContent = text;
}

/** Переносит state → DOM (значение, --p, подпись). */
function syncInputsFromState() {
  for (const input of form.querySelectorAll('input[type="range"]')) {
    const name = input.name;
    input.value = state[name];
    updateSliderProgress(input);
    updateValueDisplay(name);
  }
}

/** Делегированный обработчик `input` (без debounce — мгновенный отклик). */
function handleInput(e) {
  const input = e.target;
  if (input.type !== 'range' || !(input.name in state)) return;

  state[input.name] = parseFloat(input.value);
  updateSliderProgress(input);
  updateValueDisplay(input.name);
  render();
}

/** Сброс к дефолтам. */
function handleReset() {
  Object.assign(state, DEFAULTS);
  syncInputsFromState();
  render();
}

/** Мобильный тоггл панели. */
function handleTogglePanel() {
  const collapsed = panel.classList.toggle('collapsed');
  toggleBtn.setAttribute('aria-expanded', String(!collapsed));
  toggleBtn.setAttribute('aria-label',
    collapsed ? 'Развернуть панель' : 'Свернуть панель');
}

/* ============================================================
   6. Инициализация
   ============================================================ */

function init() {
  form.addEventListener('input', handleInput);
  form.addEventListener('click', (e) => {
    if (e.target.closest('#reset-btn')) handleReset();
  });
  toggleBtn.addEventListener('click', handleTogglePanel);

  syncInputsFromState();
  render();
}

init();
