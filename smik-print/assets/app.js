/* СМИК ПРИНТ — логика сайта: расчёт площади, корзина, избранное, заявка в Telegram. */
(function () {
  'use strict';

  var STORAGE = {
    cart: 'smik.cart.v1',
    fav: 'smik.fav.v1',
    last: 'smik.last.v1'
  };

  var AI_NOTE = 'Иллюстрации продукции, созданные с помощью ИИ';

  var SERVICES = {
    banner: {
      name: 'Баннеры',
      materials: ['Баннерная ткань 440 г/м²', 'Баннерная сетка (ситцевая)', 'Баннер ПВХ 510 г/м²'],
      processing: ['Люверсы по периметру', 'Подгиб краёв', 'Карман под штангу', 'Прошивка']
    },
    stickers: {
      name: 'Наклейки',
      materials: ['Плёнка самоклеящаяся глянцевая', 'Плёнка самоклеящаяся матовая', 'Бумага самоклеящаяся', 'Переносная плёнка'],
      processing: ['Контурная резка', 'Ламинация глянец', 'Ламинация мат', 'Без обработки']
    },
    'stickers-lam': {
      name: 'Наклейки с ламинацией',
      materials: ['Плёнка с ламинацией глянец', 'Плёнка с ламинацией мат', 'Бумага с защитной плёнкой'],
      processing: ['Контурная резка', 'Ламинация по контуру', 'Разделение на листы']
    },
    pvh: {
      name: 'Наклейки на ПВХ',
      materials: ['ПВХ лист 3 мм', 'ПВХ лист 5 мм', 'ПВХ лист 10 мм'],
      processing: ['Накатка плёнки', 'Контурная резка', 'Отверстия для крепежа', 'Без обработки']
    },
    signs: {
      name: 'Таблички',
      materials: ['ПВХ лист 3 мм', 'Акрил 3 мм', 'Композитный лист', 'Самоклеящаяся плёнка'],
      processing: ['Ламинация', 'Контурная резка', 'Отверстия для крепежа', 'Накатка плёнки']
    },
    canvas: {
      name: 'Холсты',
      materials: ['Холст на подрамнике', 'Холст без подрамника', 'Холст на клеевой основе'],
      processing: ['Подрамник деревянный', 'Крепление степлером', 'Без обработки']
    },
    posters: {
      name: 'Постеры',
      materials: ['Бумага мелованная', 'Бумага дизайнерская', 'Плёнка самоклеящаяся'],
      processing: ['Без обработки', 'Ламинация', 'Рама по размеру', 'Контурная резка']
    },
    plotter: {
      name: 'Плоттерная резка',
      materials: ['Плёнка самоклеящаяся', 'Бумага', 'Картон', 'Текстильная плёнка'],
      processing: ['Контурная резка по контуру', 'Резка с припуском', 'Резка с подложкой']
    },
    laser: {
      name: 'Лазерная резка',
      materials: ['Фанера берёзовая', 'Акрил', 'ДВП', 'Картон'],
      processing: ['Лазерная резка', 'Гравировка', 'Снятие облоя']
    },
    flatbed: {
      name: 'Планшетная печать',
      materials: ['ПВХ лист', 'Акрил', 'Картон коробочный', 'Фанера / дерево'],
      processing: ['Без обработки', 'Ламинация', 'Контурная резка']
    }
  };

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  /* ---------- Хранилище ---------- */
  function load(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var val = JSON.parse(raw);
      return val == null ? fallback : val;
    } catch (e) { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* приватный режим */ }
  }

  var cart = load(STORAGE.cart, []);
  if (!Array.isArray(cart)) cart = [];
  var favorites = load(STORAGE.fav, []);
  if (!Array.isArray(favorites)) favorites = [];
  var lastRequest = load(STORAGE.last, null);
  var editingId = null;

  /* ---------- Утилиты ---------- */
  function num(v) {
    var n = parseFloat(String(v).replace(',', '.'));
    return isFinite(n) ? n : NaN;
  }
  function fmt(n) {
    if (!isFinite(n)) return '—';
    var r = Math.round(n * 100) / 100;
    return String(r).replace('.', ',');
  }
  function plural(n, one, few, many) {
    var m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }
  function todayISO() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return d.getFullYear() + '-' + m + '-' + day;
  }
  function ruDate(iso) {
    if (!iso) return '';
    var p = String(iso).split('-');
    if (p.length !== 3) return iso;
    return p[2] + '.' + p[1] + '.' + p[0];
  }

  var toastEl = $('#toast');
  var toastTimer = null;
  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 4200);
  }

  /* ---------- Расчёт площади ---------- */
  var widthEl = $('#width');
  var heightEl = $('#height');
  var qtyEl = $('#qty');
  var areaTotalEl = $('#areaTotal');
  var areaEachEl = $('#areaEach');

  function calcArea() {
    var w = num(widthEl.value);
    var h = num(heightEl.value);
    var q = parseInt(qtyEl.value, 10);
    if (!isFinite(q) || q < 1) q = 1;

    if (!isFinite(w) || !isFinite(h) || w <= 0 || h <= 0) {
      areaTotalEl.textContent = '—';
      areaEachEl.textContent = 'Введите размеры, чтобы увидеть площадь';
      return { each: NaN, total: NaN, qty: q };
    }
    var each = w * h;
    var total = each * q;
    areaTotalEl.textContent = fmt(total) + ' м²';
    areaEachEl.textContent = 'Одно изделие: ' + fmt(each) + ' м² · ' + q + ' ' + plural(q, 'штука', 'штуки', 'штук') + ' · всего ' + fmt(total) + ' м²';
    return { each: each, total: total, qty: q };
  }

  /* ---------- Материал и обработка ---------- */
  var serviceEl = $('#service');
  var materialEl = $('#material');
  var processingEl = $('#processing');

  function renderOptions() {
    var key = serviceEl.value;
    var svc = SERVICES[key] || SERVICES.banner;

    materialEl.innerHTML = '';
    svc.materials.forEach(function (m) {
      var o = document.createElement('option');
      o.value = m;
      o.textContent = m;
      materialEl.appendChild(o);
    });

    processingEl.innerHTML = '';
    svc.processing.forEach(function (p, i) {
      var id = 'proc-' + key + '-' + i;
      var label = document.createElement('label');
      label.className = 'check';
      label.setAttribute('for', id);
      var input = document.createElement('input');
      input.type = 'checkbox';
      input.id = id;
      input.value = p;
      var span = document.createElement('span');
      span.textContent = p;
      label.appendChild(input);
      label.appendChild(span);
      processingEl.appendChild(label);
    });
  }

  function getProcessing() {
    return $$('#processing input:checked').map(function (i) { return i.value; });
  }

  /* ---------- Корзина ---------- */
  var cartListEl = $('#cartList');
  var cartEmptyEl = $('#cartEmpty');
  var cartToolsEl = $('#cartTools');
  var cartSummaryEl = $('#cartSummary');
  var cartCountEl = $('#cartCount');
  var cartAreaEl = $('#cartArea');
  var cartBadge = $('#cartBadge');
  var configMsg = $('#configMsg');
  var cartMsg = $('#cartMsg');
  var addToCartBtn = $('#addToCart');

  function persistCart() {
    save(STORAGE.cart, cart);
    renderCart();
  }

  function cartTotals() {
    var area = 0, hasArea = false;
    cart.forEach(function (it) {
      if (isFinite(it.areaTotal)) { area += it.areaTotal; hasArea = true; }
    });
    return { count: cart.length, area: area, hasArea: hasArea };
  }

  function renderCart() {
    cartListEl.innerHTML = '';

    var t = cartTotals();
    cartBadge.hidden = t.count === 0;
    cartBadge.textContent = String(t.count);

    if (t.count === 0) {
      cartEmptyEl.hidden = false;
      cartToolsEl.hidden = true;
      cartSummaryEl.hidden = true;
      return;
    }

    cartEmptyEl.hidden = true;
    cartToolsEl.hidden = false;
    cartSummaryEl.hidden = false;
    cartCountEl.textContent = t.count + ' ' + plural(t.count, 'позиция', 'позиции', 'позиций');
    cartAreaEl.textContent = t.hasArea ? 'Площадь ' + fmt(t.area) + ' м²' : 'Площадь уточняется';

    cart.forEach(function (item) {
      var row = document.createElement('article');
      row.className = 'cart-item' + (editingId === item.id ? ' is-editing' : '');
      row.dataset.id = item.id;

      var main = document.createElement('div');
      main.className = 'ci-main';

      var title = document.createElement('div');
      title.className = 'ci-title';
      var nameSpan = document.createElement('span');
      nameSpan.textContent = item.serviceName;
      title.appendChild(nameSpan);
      if (item.urgent) {
        var uTag = document.createElement('span');
        uTag.className = 'ci-tag urgent';
        uTag.textContent = 'Срочно';
        title.appendChild(uTag);
      }
      main.appendChild(title);

      var meta = document.createElement('div');
      meta.className = 'ci-meta';
      var parts = [];
      if (item.material) parts.push('Материал: <b>' + escapeHtml(item.material) + '</b>');
      if (item.processing && item.processing.length) parts.push('Обработка: <b>' + escapeHtml(item.processing.join(', ')) + '</b>');
      if (isFinite(item.width) && isFinite(item.height)) {
        parts.push('Размер: <b>' + fmt(item.width) + ' × ' + fmt(item.height) + ' м</b>');
      }
      if (isFinite(item.areaEach)) parts.push('Площадь: <b>' + fmt(item.areaEach) + ' м² × ' + item.qty + ' = ' + fmt(item.areaTotal) + ' м²</b>');
      if (item.due) parts.push('Желаемый срок: <b>' + ruDate(item.due) + '</b> (согласуем)');
      meta.innerHTML = parts.join(' · ');
      main.appendChild(meta);

      if (item.comment) {
        var c = document.createElement('div');
        c.className = 'ci-meta';
        c.textContent = 'Комментарий: ' + item.comment;
        main.appendChild(c);
      }

      var side = document.createElement('div');
      side.className = 'ci-side';

      var qtyBox = document.createElement('div');
      qtyBox.className = 'qty';
      var minus = document.createElement('button');
      minus.type = 'button';
      minus.textContent = '−';
      minus.setAttribute('aria-label', 'Уменьшить количество');
      var out = document.createElement('output');
      out.textContent = String(item.qty);
      var plus = document.createElement('button');
      plus.type = 'button';
      plus.textContent = '+';
      plus.setAttribute('aria-label', 'Увеличить количество');
      qtyBox.appendChild(minus);
      qtyBox.appendChild(out);
      qtyBox.appendChild(plus);

      var areaEl = document.createElement('div');
      areaEl.className = 'ci-area';
      areaEl.textContent = isFinite(item.areaTotal) ? fmt(item.areaTotal) + ' м²' : 'цена по запросу';

      minus.addEventListener('click', function () {
        if (item.qty <= 1) return;
        item.qty -= 1;
        if (isFinite(item.width) && isFinite(item.height)) {
          item.areaEach = item.width * item.height;
          item.areaTotal = item.areaEach * item.qty;
        }
        persistCart();
      });
      plus.addEventListener('click', function () {
        item.qty += 1;
        if (isFinite(item.width) && isFinite(item.height)) {
          item.areaEach = item.width * item.height;
          item.areaTotal = item.areaEach * item.qty;
        }
        persistCart();
      });

      var btns = document.createElement('div');
      btns.className = 'ci-buttons';

      var edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'mini';
      edit.textContent = 'Изменить';
      edit.addEventListener('click', function () { startEdit(item.id); });

      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'mini danger';
      del.textContent = 'Удалить';
      del.setAttribute('aria-label', 'Удалить позицию ' + item.serviceName);
      del.addEventListener('click', function () {
        cart = cart.filter(function (x) { return x.id !== item.id; });
        if (editingId === item.id) cancelEdit();
        persistCart();
        toast('Позиция удалена');
      });

      btns.appendChild(edit);
      btns.appendChild(del);

      side.appendChild(qtyBox);
      side.appendChild(areaEl);
      side.appendChild(btns);

      row.appendChild(main);
      row.appendChild(side);
      cartListEl.appendChild(row);
    });
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function startEdit(id) {
    var item = cart.filter(function (x) { return x.id === id; })[0];
    if (!item) return;
    editingId = id;
    serviceEl.value = item.serviceKey;
    renderOptions();
    materialEl.value = item.material || materialEl.value;
    $$('#processing input').forEach(function (inp) {
      inp.checked = (item.processing || []).indexOf(inp.value) !== -1;
    });
    widthEl.value = isFinite(item.width) ? item.width : '';
    heightEl.value = isFinite(item.height) ? item.height : '';
    qtyEl.value = item.qty;
    $('#urgent').checked = !!item.urgent;
    $('#due').value = item.due || '';
    $('#itemComment').value = item.comment || '';
    calcArea();
    addToCartBtn.textContent = 'Сохранить изменения';
    configMsg.classList.remove('is-error');
    configMsg.textContent = 'Редактируется позиция: ' + item.serviceName;
    document.getElementById('calc').scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(function () { widthEl.focus(); }, 350);
  }

  function cancelEdit() {
    editingId = null;
    addToCartBtn.textContent = 'Добавить в корзину';
    configMsg.textContent = '';
  }

  /* ---------- Добавление / сохранение позиции ---------- */
  var configForm = $('#configForm');

  configForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var w = num(widthEl.value);
    var h = num(heightEl.value);
    var area = calcArea();

    widthEl.setAttribute('aria-invalid', isFinite(w) && w > 0 ? 'false' : 'true');
    heightEl.setAttribute('aria-invalid', isFinite(h) && h > 0 ? 'false' : 'true');

    if (!isFinite(w) || !isFinite(h) || w <= 0 || h <= 0) {
      configMsg.classList.add('is-error');
      configMsg.textContent = 'Укажите ширину и высоту больше нуля, чтобы посчитать площадь.';
      widthEl.focus();
      return;
    }

    var key = serviceEl.value;
    var svc = SERVICES[key];
    var payload = {
      serviceKey: key,
      serviceName: svc.name,
      material: materialEl.value,
      processing: getProcessing(),
      width: w,
      height: h,
      qty: area.qty,
      areaEach: area.each,
      areaTotal: area.total,
      urgent: $('#urgent').checked,
      due: $('#due').value || '',
      comment: $('#itemComment').value.trim()
    };

    if (editingId) {
      cart = cart.map(function (x) { return x.id === editingId ? Object.assign({}, x, payload) : x; });
      cancelEdit();
      toast('Изменения сохранены');
    } else {
      payload.id = 'item-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
      cart.push(payload);
      toast('Позиция добавлена в корзину');
    }

    persistCart();
    configForm.reset();
    qtyEl.value = '1';
    renderOptions();
    calcArea();
    $('#cart').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  $('#resetConfig').addEventListener('click', function () {
    configForm.reset();
    qtyEl.value = '1';
    cancelEdit();
    renderOptions();
    calcArea();
    configMsg.classList.remove('is-error');
    configMsg.textContent = '';
  });

  /* ---------- Избранное ---------- */
  var filterAllBtn = $('#filterAll');
  var filterFavBtn = $('#filterFav');
  var countAllEl = $('#countAll');
  var countFavEl = $('#countFav');
  var emptyFilterEl = $('#emptyFilter');
  var favMode = false;

  function renderFavorites() {
    $$('.fav').forEach(function (btn) {
      var id = btn.dataset.fav;
      var on = favorites.indexOf(id) !== -1;
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.textContent = on ? '♥' : '♡';
      var card = btn.closest('.card');
      if (card) card.classList.toggle('is-fav', on);
    });

    countAllEl.textContent = String($$('.card').length);
    countFavEl.textContent = String(favorites.length);

    var visible = 0;
    $$('.card').forEach(function (card) {
      var show = !favMode || favorites.indexOf(card.dataset.service) !== -1;
      card.hidden = !show;
      if (show) visible++;
    });

    emptyFilterEl.hidden = !(favMode && visible === 0);
  }

  $$('.fav').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var id = btn.dataset.fav;
      var idx = favorites.indexOf(id);
      if (idx === -1) {
        favorites.push(id);
        toast('Добавлено в избранное');
      } else {
        favorites.splice(idx, 1);
        toast('Убрано из избранного');
      }
      save(STORAGE.fav, favorites);
      renderFavorites();
    });
  });

  filterAllBtn.addEventListener('click', function () {
    favMode = false;
    filterAllBtn.classList.add('is-active');
    filterAllBtn.setAttribute('aria-pressed', 'true');
    filterFavBtn.classList.remove('is-active');
    filterFavBtn.setAttribute('aria-pressed', 'false');
    renderFavorites();
  });

  filterFavBtn.addEventListener('click', function () {
    favMode = true;
    filterFavBtn.classList.add('is-active');
    filterFavBtn.setAttribute('aria-pressed', 'true');
    filterAllBtn.classList.remove('is-active');
    filterAllBtn.setAttribute('aria-pressed', 'false');
    renderFavorites();
  });

  /* ---------- Кнопки «Выбрать» ---------- */
  $$('.choose').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var key = btn.dataset.service;
      if (!SERVICES[key]) return;
      serviceEl.value = key;
      renderOptions();
      calcArea();
      document.getElementById('calc').scrollIntoView({ behavior: 'smooth', block: 'start' });
      setTimeout(function () { widthEl.focus(); }, 350);
    });
  });

  /* ---------- Текст заявки ---------- */
  function buildMessage() {
    var lines = [];
    lines.push('Заявка с сайта СМИК ПРИНТ');
    lines.push('');

    cart.forEach(function (item, i) {
      var head = (i + 1) + ') ' + item.serviceName;
      lines.push(head);
      if (item.material) lines.push('   Материал: ' + item.material);
      if (item.processing && item.processing.length) lines.push('   Обработка: ' + item.processing.join(', '));
      if (isFinite(item.width) && isFinite(item.height)) {
        lines.push('   Размер: ' + fmt(item.width) + ' × ' + fmt(item.height) + ' м, ' + item.qty + ' шт.');
      } else {
        lines.push('   Количество: ' + item.qty + ' шт.');
      }
      if (isFinite(item.areaTotal)) lines.push('   Площадь: ' + fmt(item.areaTotal) + ' м²');
      if (item.urgent) lines.push('   Срочно' + (item.due ? ', желаемый срок: ' + ruDate(item.due) + ' (согласуем)' : ''));
      else if (item.due) lines.push('   Желаемый срок: ' + ruDate(item.due) + ' (согласуем)');
      if (item.comment) lines.push('   Комментарий: ' + item.comment);
      lines.push('   Цена: по запросу');
      lines.push('');
    });

    var t = cartTotals();
    lines.push('Итого позиций: ' + t.count + (t.hasArea ? ', общая площадь: ' + fmt(t.area) + ' м²' : ''));
    lines.push('Цена: по запросу. Способ оплаты согласуем при заказе.');

    var comment = $('#orderComment').value.trim();
    if (comment) lines.push('Комментарий к заявке: ' + comment);

    var name = $('#customerName').value.trim();
    var phone = $('#customerPhone').value.trim();
    if (name) lines.push('Имя: ' + name);
    if (phone) lines.push('Телефон: ' + phone);

    lines.push('');
    lines.push('Макет прикреплю в чате.');
    return lines.join('\n');
  }

  function prepareRequest() {
    if (cart.length === 0) return null;
    var text = buildMessage();
    $('#requestText').value = text;
    lastRequest = {
      items: JSON.parse(JSON.stringify(cart)),
      orderComment: $('#orderComment').value,
      name: $('#customerName').value,
      phone: $('#customerPhone').value,
      ts: Date.now()
    };
    save(STORAGE.last, lastRequest);
    updateRepeatBtn();
    return text;
  }

  $('#sendTelegram').addEventListener('click', function () {
    var text = prepareRequest();
    if (!text) { toast('Сначала добавьте позиции в корзину'); return; }

    var url = 'https://t.me/CMYKPRINTNSK?text=' + encodeURIComponent(text);
    var win = null;
    try {
      win = window.open(url, '_blank', 'noopener');
    } catch (e) { win = null; }

    cartMsg.classList.remove('is-error');
    if (win) {
      cartMsg.textContent = 'Черновик подготовлен — нажмите «Отправить» в Telegram. Если текст не подставился, скопируйте его кнопкой ниже.';
      toast('Открыт Telegram с черновиком заявки');
    } else {
      cartMsg.classList.add('is-error');
      cartMsg.textContent = 'Браузер не открыл Telegram автоматически. Скопируйте текст заявки кнопкой ниже и вставьте его в чат @CMYKPRINTNSK.';
      var ta = $('#requestText');
      ta.focus();
      ta.select();
      toast('Скопируйте текст заявки и вставьте в чат');
    }
  });

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var ta = $('#requestText');
      ta.value = text;
      ta.focus();
      ta.select();
      try {
        var ok = document.execCommand('copy');
        ok ? resolve() : reject();
      } catch (e) { reject(e); }
    });
  }

  $('#copyRequest').addEventListener('click', function () {
    var text = $('#requestText').value || prepareRequest();
    if (!text) { toast('Сначала добавьте позиции в корзину'); return; }
    copyText(text).then(function () {
      cartMsg.classList.remove('is-error');
      cartMsg.textContent = 'Текст заявки скопирован — вставьте его в чат @CMYKPRINTNSK.';
      toast('Текст скопирован');
    }).catch(function () {
      cartMsg.classList.add('is-error');
      cartMsg.textContent = 'Автоскопирование недоступно — выделите текст в поле ниже и нажмите Ctrl+C (Cmd+C).';
      var ta = $('#requestText');
      ta.focus();
      ta.select();
    });
  });

  /* ---------- Повторить заявку ---------- */
  var repeatBtn = $('#repeatRequest');
  var repeatHint = $('#repeatHint');

  function updateRepeatBtn() {
    var has = !!(lastRequest && lastRequest.items && lastRequest.items.length);
    repeatBtn.disabled = !has;
    repeatBtn.title = has ? 'Восстановить состав последней подготовленной заявки' : 'Пока нечего повторять';
    repeatHint.hidden = true;
  }

  repeatBtn.addEventListener('click', function () {
    if (!lastRequest || !lastRequest.items || !lastRequest.items.length) return;
    cart = JSON.parse(JSON.stringify(lastRequest.items));
    $('#orderComment').value = lastRequest.orderComment || '';
    $('#customerName').value = lastRequest.name || '';
    $('#customerPhone').value = lastRequest.phone || '';
    cancelEdit();
    persistCart();
    repeatHint.hidden = false;
    repeatHint.textContent = 'Восстановлен состав последней заявки: ' + cart.length + ' ' + plural(cart.length, 'позиция', 'позиции', 'позиций') + '.';
    toast('Заявка восстановлена');
  });

  $('#clearCart').addEventListener('click', function () {
    if (!cart.length) return;
    if (!window.confirm('Очистить корзину? Позиции будут удалены с этого устройства.')) return;
    cart = [];
    cancelEdit();
    persistCart();
    $('#requestText').value = '';
    cartMsg.textContent = '';
    toast('Корзина очищена');
  });

  /* ---------- Лайтбокс ---------- */
  var lightbox = $('#lightbox');
  var lbImg = $('#lbImg');
  var lbCaption = $('#lbCaption');
  var zooms = $$('.zoom');
  var illustrationZooms = zooms.filter(function (b) { return !b.classList.contains('work'); });
  var lbList = illustrationZooms.length ? illustrationZooms : zooms;
  var lbIndex = 0;
  var lastFocused = null;

  function captionFor(btn) {
    if (btn.classList.contains('work')) {
      return btn.dataset.alt || 'Наши работы';
    }
    return (btn.dataset.alt ? btn.dataset.alt + ' · ' : '') + AI_NOTE;
  }

  function openLightbox(i) {
    lbIndex = (i + lbList.length) % lbList.length;
    var btn = lbList[lbIndex];
    var img = $('img', btn);
    lbImg.src = btn.dataset.full || img.src;
    lbImg.alt = btn.dataset.alt || img.alt;
    lbCaption.textContent = captionFor(btn);
    lastFocused = document.activeElement;
    lightbox.hidden = false;
    document.body.style.overflow = 'hidden';
    $('#lbClose').focus();
  }
  function openZoom(btn) {
    var g = btn.dataset.group;
    if (g) {
      lbList = zooms.filter(function (b) { return b.dataset.group === g; });
    } else {
      lbList = illustrationZooms.length ? illustrationZooms : [btn];
    }
    var idx = lbList.indexOf(btn);
    openLightbox(idx === -1 ? 0 : idx);
  }
  function closeLightbox() {
    lightbox.hidden = true;
    document.body.style.overflow = '';
    if (lastFocused && lastFocused.focus) lastFocused.focus();
  }

  zooms.forEach(function (btn) {
    btn.addEventListener('click', function () { openZoom(btn); });
  });
  $('#lbClose').addEventListener('click', closeLightbox);
  $('#lbPrev').addEventListener('click', function () { openLightbox(lbIndex - 1); });
  $('#lbNext').addEventListener('click', function () { openLightbox(lbIndex + 1); });
  lightbox.addEventListener('click', function (e) {
    if (e.target === lightbox) closeLightbox();
  });
  document.addEventListener('keydown', function (e) {
    if (lightbox.hidden) return;
    if (e.key === 'Escape') closeLightbox();
    if (e.key === 'ArrowLeft') openLightbox(lbIndex - 1);
    if (e.key === 'ArrowRight') openLightbox(lbIndex + 1);
  });

  /* ---------- Инициализация ---------- */
  var dueEl = $('#due');
  dueEl.min = todayISO();

  [widthEl, heightEl, qtyEl].forEach(function (el) {
    el.addEventListener('input', calcArea);
  });
  serviceEl.addEventListener('change', function () {
    if (editingId) cancelEdit();
    renderOptions();
    calcArea();
  });

  renderOptions();
  calcArea();
  renderFavorites();
  renderCart();
  updateRepeatBtn();

  // Предзаполнить лайтбокс первой картинкой (без показа модального окна)
  if (zooms.length > 0) {
    var firstBtn = zooms[0];
    var firstImg = $('img', firstBtn);
    lbImg.src = firstBtn.dataset.full || firstImg.src;
    lbImg.alt = firstBtn.dataset.alt || firstImg.alt;
    lbCaption.textContent = captionFor(firstBtn);
  }

  // Сообщение об ошибке загрузки картинок (если файлы не лежат рядом с index.html)
  $$('img').forEach(function (img) {
    img.addEventListener('error', function () {
      if (img.dataset.failed) return;
      img.dataset.failed = '1';
      var fig = img.closest('figure');
      if (fig) fig.classList.add('img-missing');
      console.warn('Не удалось загрузить изображение:', img.getAttribute('src'));
    });
  });
})();
