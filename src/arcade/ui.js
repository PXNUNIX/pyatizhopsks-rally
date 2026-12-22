/*
 * Экраны исходной аркады: меню, магазин, гараж, улучшения, шины, настройки,
 * пауза, ГИБДД, встречи, финал и HUD. Только отображение и действия наверх.
 */
(function (PGS) {
  'use strict';

  const CFG = PGS.ARCADE_CONFIG;
  const V = PGS.ARCADE_VEHICLES;
  const S = CFG.SEASONS;
  const UP = CFG.UPGRADES;
  const U = PGS.MathUtil;

  const PIG = '<svg viewBox="0 0 120 120" width="132" style="display:block;margin:auto" role="img" aria-label="Свинья-полицейский"><path d="M15 120q5-35 45-35t45 35z" fill="#24406e"/><path d="M52 88l8 14 8-14z" fill="#fff"/><path d="M24 45L18 18l28 14zM96 45l6-27-28 14z" fill="#e8899a"/><circle cx="60" cy="58" r="36" fill="#f4a9b4"/><path d="M28 34q32-30 64 0z" fill="#24406e"/><rect x="27" y="32" width="66" height="9" rx="4" fill="#101c33"/><circle cx="60" cy="25" r="6" fill="#f2b33d"/><circle cx="46" cy="53" r="4"/><circle cx="74" cy="53" r="4"/><ellipse cx="60" cy="70" rx="18" ry="13" fill="#e8899a"/><ellipse cx="53" cy="70" rx="3" ry="5"/><ellipse cx="67" cy="70" rx="3" ry="5"/></svg>';

  const FACE_AL = '<path d="M26 24q24-24 48 0v6H26z" fill="#fff" stroke="#9ab"/><path d="M46 11h8v6h6v7h-6v5h-8v-5h-6v-7h6z" fill="#d22"/><path d="M36 74q-4 24 14 22t14-22" fill="none" stroke="#333" stroke-width="3"/><circle cx="50" cy="96" r="4" fill="#888"/>';
  const FACE_EG = '<path d="M22 28q28-30 56 0z" fill="#4d6b35"/><rect x="22" y="26" width="56" height="6" fill="#2f4420"/>';

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => '&#' + ch.charCodeAt(0) + ';');
  }

  function faceAvatar(hair, shirt, extra) {
    return '<svg viewBox="0 0 100 100" width="108" style="display:block;margin:auto" aria-hidden="true"><path d="M12 100q6-32 38-32t38 32z" fill="' + shirt + '"/><circle cx="50" cy="45" r="28" fill="#f0bd98"/><path d="M21 40q4-34 32-28t26 30q-28-4-40-18-4 12-18 16z" fill="' + hair + '"/><circle cx="40" cy="46" r="3"/><circle cx="60" cy="46" r="3"/><path d="M38 58q12 11 24 0" fill="none" stroke="#5a2a20" stroke-width="3"/>' + (extra || '') + '</svg>';
  }

  class ArcadeUI {
    constructor(options) {
      this.onAction = options.onAction;
      this.hud = document.getElementById('hud');
      this.ui = document.getElementById('ui');
      this.box = document.getElementById('box');
      this.pauseBtn = document.getElementById('P');
      this.leftBtn = document.getElementById('L');
      this.rightBtn = document.getElementById('R');
      this.standingsEl = document.getElementById('hud-standings');
      this.hudCache = {};
      this.currentScreen = null;
      this._bind();
    }

    _bind() {
      this.box.addEventListener('click', (event) => {
        const el = event.target.closest('[data-act]');
        if (!el || el.disabled) return;
        event.preventDefault();
        this.onAction(el.dataset.act, Object.assign({}, el.dataset));
      });
      this.box.addEventListener('change', (event) => {
        const el = event.target.closest('[data-change]');
        if (!el) return;
        this.onAction(el.dataset.change, Object.assign({}, el.dataset), { value: el.value });
      });
      this.box.addEventListener('submit', (event) => {
        const form = event.target.closest('form[data-form]');
        if (!form) return;
        event.preventDefault();
        const values = {};
        new FormData(form).forEach((value, key) => { values[key] = value; });
        this.onAction(form.dataset.form, {}, values);
      });
      this.pauseBtn.addEventListener('click', () => this.onAction('pause', {}));
    }

    show(screen, html) {
      this.currentScreen = screen;
      this.box.innerHTML = html;
      this.ui.hidden = false;
      this.ui.dataset.screen = screen;
      this.ui.scrollTop = 0;
    }

    hide() {
      this.ui.hidden = true;
      this.box.innerHTML = '';
      this.currentScreen = null;
    }

    setPlaying(playing) {
      this.hud.hidden = !playing;
      this.pauseBtn.hidden = !playing;
      this.leftBtn.hidden = !playing;
      this.rightBtn.hidden = !playing;
    }

    setHud(model) {
      const hull = '■'.repeat(Math.max(0, model.hp));
      const message = model.msgT > 0 ? model.msg : model.warn;
      const values = {
        dist: (model.d / 1000).toFixed(2) + ' км',
        coins: 'Монеты ' + model.c + ' · бутылки ' + model.b + ' · ларьки ' + model.k,
        hull: 'Кузов ' + (hull || '—'),
        stops: 'Остановки ГИБДД ' + model.stops + '/' + CFG.COP.STOP_LIMIT,
        boost: model.boost > 0 ? 'Ускорение' : '',
        message: message || ''
      };
      const map = { dist: 'hud-dist', coins: 'hud-coins', hull: 'hud-hull', stops: 'hud-stops', boost: 'hud-boost', message: 'hud-msg' };
      for (const key of Object.keys(values)) {
        if (this.hudCache[key] === values[key]) continue;
        this.hudCache[key] = values[key];
        const el = document.getElementById(map[key]);
        if (el) el.textContent = values[key];
      }
      this._updateStandings(model);
    }

    _updateStandings(model) {
      const el = this.standingsEl;
      if (!el) return;
      const show = Array.isArray(model.players) && model.players.length > 1;
      if (!show) {
        if (this.hudCache.standings !== '') {
          this.hudCache.standings = '';
          el.hidden = true;
          el.innerHTML = '';
        }
        return;
      }
      const rows = model.players.slice().sort((a, b) => a.place - b.place).map((p) => {
        const status = p.out ? 'выбыл' : p.coins + ' мон.';
        return '<div class="standing-row' + (p.id === model.localId ? ' local' : '') + '">' +
          '<span class="standing-place">' + p.place + '</span>' +
          '<span class="standing-name">' + esc(p.name) + '</span>' +
          '<span class="standing-gap">' + status + '</span>' +
        '</div>';
      }).join('');
      if (this.hudCache.standings === rows) return;
      this.hudCache.standings = rows;
      el.innerHTML = rows;
      el.hidden = false;
    }

    resetHudCache() {
      this.hudCache = {};
      if (this.standingsEl) this.standingsEl.hidden = true;
    }

    renderMenu(save) {
      const top = save.top;
      const table = top.length
        ? '<table class="records"><tr><th>Водитель</th><th>Км</th><th>Бутылки</th></tr>' + top.map((row) => '<tr><td>' + esc(row.n) + '</td><td>' + (row.d / 1000).toFixed(2) + '</td><td>' + row.b + '</td></tr>').join('') + '</table>'
        : '<p class="muted">Пока пусто. Прокатитесь первым.</p>';
      this.show('menu',
        '<div class="eyebrow">Аркадный режим · оригинальная суть</div>' +
        '<h1>Поездка по Пятижопску</h1>' +
        '<p class="sub">Версия 0.6 · реалистичный транспорт, зимняя трасса и P2P-заезды по ссылке</p>' +
        '<button class="main" type="button" data-act="start">Поехали</button>' +
        '<button type="button" data-act="network"><span>Сетевая игра</span><em class="net-hint">P2P по ссылке</em></button>' +
        '<button type="button" data-act="shop">Магазин транспорта</button>' +
        '<button type="button" data-act="fleet">Гараж</button>' +
        '<button type="button" data-act="settings">Настройки</button>' +
        '<h2>Рекорды</h2>' + table +
        '<p class="footnote">Руль: стрелки, A и D или кнопки на экране. В сетевом заезде ввод идёт на хост, а мир общий.</p>');
    }

    renderSettings(save) {
      const options = Object.keys(S).map((key) => '<option value="' + key + '"' + (save.season === key ? ' selected' : '') + '>' + esc(S[key].label) + '</option>').join('');
      this.show('settings',
        '<div class="eyebrow">Настройки</div><h2>Пилот и сезон</h2>' +
        '<form data-form="settings-save">' +
          '<label class="field"><span>Имя или ник в лобби и рекордах</span><input name="name" maxlength="14" value="' + esc(save.name) + '" autocomplete="off" spellcheck="false"></label>' +
          '<button class="main" type="submit">Сохранить имя</button>' +
        '</form>' +
        '<label class="field"><span>Время года</span><select data-change="set-season">' + options + '</select></label>' +
        '<p class="muted">Зимой дорога скользкая: зимняя резина держит, летняя — почти нет. В дождь летняя резина лучше зимней.</p>' +
        '<button class="main" type="button" data-act="menu">В меню</button>');
    }

    renderShop(save, shots) {
      const cards = Object.keys(V).filter((id) => V[id].n).map((id) => {
        const v = V[id];
        const owned = save.own.indexOf(id) !== -1;
        const disabled = owned || save.coins < v.p ? ' disabled' : '';
        return '<button type="button" data-act="pick" data-veh="' + id + '"' + disabled + '>' +
          '<img src="' + shots[id] + '" alt="">' +
          '<span class="veh-name">' + esc(v.n) + '</span>' +
          '<span class="veh-meta">прочность ' + v.hp + ' · пенсионеров ' + v.m + ' · ' + (owned ? 'куплено' : v.p + ' монет') + '</span>' +
        '</button>';
      }).join('');
      this.show('shop', '<div class="eyebrow">Магазин</div><h2>Магазин транспорта</h2><p class="muted">Монет: <b>' + save.coins + '</b>. Сейчас: ' + esc(V[save.veh].n) + '</p>' + cards + '<button class="main" type="button" data-act="menu">В меню</button>');
    }

    renderFleet(save, shots) {
      const cards = save.own.filter((id) => V[id]).map((id) => {
        const v = V[id];
        return '<button type="button" data-act="card" data-veh="' + id + '">' +
          '<img src="' + shots[id] + '" alt="">' +
          '<span class="veh-name">' + esc(v.n) + '<em>' + (id === save.veh ? 'выбран' : 'выбрать') + '</em></span>' +
          '<span class="veh-meta">прочность ' + v.hp + '</span>' +
        '</button>';
      }).join('');
      this.show('fleet', '<div class="eyebrow">Гараж</div><h2>Гараж</h2><p class="muted">Монет: <b>' + save.coins + '</b></p>' + cards + '<button class="main" type="button" data-act="menu">В меню</button>');
    }

    renderCard(save, id, shots) {
      const v = V[id];
      this.show('card',
        '<div class="eyebrow">Гараж</div><h2>' + esc(v.n) + '</h2>' +
        '<img class="hero-shot" src="' + shots[id] + '" alt="">' +
        '<p class="muted">Прочность ' + v.hp + ' · мест для пенсионеров ' + (v.m || 0) + ' · монет ' + save.coins + '</p>' +
        '<button class="main" type="button" data-act="select-veh" data-veh="' + id + '">Выбрать</button>' +
        '<button type="button" data-act="open-ups" data-veh="' + id + '">Улучшения</button>' +
        '<button type="button" data-act="fleet">Назад</button>');
    }

    renderUps(save, id) {
      const level = (save.ups && save.ups[id]) || { engine: 0, steer: 0, armor: 0 };
      const rows = Object.keys(UP).map((key) => {
        const info = UP[key];
        const lvl = level[key] || 0;
        const price = info.basePrice * (lvl + 1);
        const disabled = lvl >= info.maxLevel || save.coins < price ? ' disabled' : '';
        const tail = lvl >= info.maxLevel ? 'максимум' : price + ' монет';
        return '<button type="button" data-act="buy" data-veh="' + id + '" data-up="' + key + '"' + disabled + '>' +
          esc(info.label) + ' ' + lvl + '/' + info.maxLevel + ': ' + esc(info.hint) + ', ' + tail + '</button>';
      }).join('');
      this.show('ups',
        '<div class="eyebrow">Улучшения</div><h2>' + esc(V[id].n) + '</h2><p class="muted">Монет: <b>' + save.coins + '</b></p>' + rows +
        '<button type="button" data-act="open-rubber" data-veh="' + id + '">Резина: ' + (CFG.TIRE_LABELS[level.tire] || 'обычная') + '</button>' +
        '<button class="main" type="button" data-act="card" data-veh="' + id + '">Назад</button>');
    }

    renderRubber(save, id) {
      const level = (save.ups && save.ups[id]) || { engine: 0, steer: 0, armor: 0 };
      const owned = level.tires || [];
      const rows = Object.keys(CFG.TIRE_LABELS).map((tire) => {
        const has = owned.indexOf(tire) !== -1;
        const disabled = !has && save.coins < CFG.TIRE_PRICE ? ' disabled' : '';
        const status = level.tire === tire ? 'установлена' : has ? 'поставить' : CFG.TIRE_PRICE + ' монет';
        return '<button type="button" data-act="fit" data-veh="' + id + '" data-tire="' + tire + '"' + disabled + '>' + CFG.TIRE_LABELS[tire] + ': ' + status + '</button>';
      }).join('');
      this.show('rubber',
        '<div class="eyebrow">Резина</div><h2>Резина</h2>' +
        '<p class="muted">Монет: ' + save.coins + '. Зимняя хороша зимой, летняя — в остальные сезоны и в дождь.</p>' + rows +
        '<button class="main" type="button" data-act="open-ups" data-veh="' + id + '">Назад</button>');
    }

    renderPause(view) {
      const online = Boolean(view && view.online);
      const isHost = !online || (view && view.isHost);
      this.show('pause',
        '<div class="eyebrow">' + (online ? 'Сетевая игра' : 'Пауза') + '</div><h2>' + (online ? 'Меню' : 'Пауза') + '</h2>' +
        (online ? '<p class="muted">В сетевой игре заезд не останавливается, пока открыто меню. Ваш автомобиль едет прямо.</p>' : '') +
        '<button class="main" type="button" data-act="resume">Продолжить</button>' +
        (isHost ? '<button type="button" data-act="pause-restart">' + (online ? 'Новый заезд для всех' : 'Начать заново') + '</button>' : '') +
        '<button type="button" data-act="to-menu">' + (online ? 'Выйти из комнаты' : 'В главное меню') + '</button>');
    }

    renderArrest(data) {
      const label = data.out ? 'Наблюдать' : (data.maxed ? 'Сдать права' : 'Ехать дальше');
      this.show('arrest',
        '<div class="eyebrow">ГИБДД</div>' + PIG +
        '<h2>Карло Люфинхряк</h2>' +
        '<p>«Хрю! Попались, граждане пенсионеры! С вас штраф 20 монет».</p>' +
        '<p class="muted">Списано монет: ' + data.fine + '. Остановок: ' + data.stops + ' из ' + CFG.COP.STOP_LIMIT + '.</p>' +
        '<button class="main" type="button" data-act="arrest-next">' + label + '</button>');
    }

    renderHello() {
      this.show('hello',
        '<div class="eyebrow">Встреча</div>' + faceAvatar('#6b5a48', '#f4f6f8', FACE_AL) +
        '<h2>Администратор Алекс Трушин</h2>' +
        '<p>«Здравствуйте».</p>' +
        '<button class="main" type="button" data-act="hello" data-yes="1">Здравствуйте</button>' +
        '<button type="button" data-act="hello" data-yes="0">«Не отвечать»</button>');
    }

    renderVisitor(payload, save) {
      const who = payload.who;
      let body = '';
      const btn = (value, label, main, disabled) => '<button type="button" class="' + (main ? 'main' : '') + '" data-act="visit" data-who="' + who + '" data-value="' + value + '"' + (disabled ? ' disabled' : '') + '>' + label + '</button>';
      if (who === 'op') {
        body = '<div class="eyebrow">Встреча · ОПГ</div>' + faceAvatar('#2a2320', '#23262d') +
          '<h2>ОПГей</h2><p>«Стоять! Либо платите, либо остановим вас принудительно».</p>' +
          btn('pay', 'Дать ' + CFG.EVENTS.RACKET_PRICE + ' монет', true, save.coins < CFG.EVENTS.RACKET_PRICE) + btn('no', 'Пошел н###й', false, false);
      } else if (who === 'eg') {
        body = '<div class="eyebrow">Встреча · ТЦК</div>' + faceAvatar('#3a2a1a', '#3f5a32', FACE_EG) +
          '<h2>Егор Накано</h2><p>«Здравствуйте, ТЦК города Пятижопск».</p>' +
          btn('yes', 'Здравствуйте', true, false) + btn('no', 'ААА БУСИК ТЦК', false, false);
      } else if (who === 'dm') {
        body = '<div class="eyebrow">Встреча · ЛиАЗ</div>' + faceAvatar('#c98a2b', '#2b6cb0') +
          '<h2>Дмитро Хихихи</h2><p>«Хи-хи! Ну как дела, пенсионеры? Берите что-нибудь одно».</p>' +
          btn('bribe', 'Взятка полиции', false, false) + btn('heal', '+1 прочность', false, false) + btn('coins', CFG.EVENTS.DM_GIFT_COINS + ' монет', false, false);
      } else if (who === 'gad') {
        body = '<div class="eyebrow">Встреча · ВАЗ-2114</div>' + faceAvatar('#1d1d1d', '#222831') +
          '<h2>Дмитрий Гадиятов</h2><p>«Есть зеркала от Лады Гранты на мою четырку?»</p>' +
          btn('yes', 'Да, скоро привезём', true, false) + btn('no', 'Нет у нас их', false, false);
      } else {
        body = '<div class="eyebrow">Встреча · Алекс Трушин</div>' + faceAvatar('#6b5a48', '#f4f6f8', FACE_AL) +
          '<h2>Администратор Алекс Трушин</h2><p>«Здравствуйте».</p>' +
          btn('ok', 'Здравствуйте', true, false) + btn('ok', '«Не отвечать»', false, false);
      }
      this.show('visitor', body);
    }

    renderOver(save, result) {
      const title = result.reason === 'rights' ? 'Права отобрали!' : 'Приехали!';
      this.show('over',
        '<div class="eyebrow">Финал заезда</div><h2>' + title + '</h2>' +
        '<p class="muted">' + (result.dist / 1000).toFixed(2) + ' км, монет ' + result.coins + ', бутылок ' + result.bottles + ', ларьков снесено ' + result.kiosks + '</p>' +
        '<form data-form="record-save"><label class="field"><span>Кто был за рулём</span><input name="name" maxlength="14" value="' + esc(save.name) + '" autocomplete="off"></label>' +
        '<button class="main" type="submit">Записать результат</button></form>');
    }

    _lobbyStatusClass(kind) {
      return kind === 'error' ? 'error' : kind === 'warn' ? 'warn' : 'ok';
    }

    _lobbyPlayersMarkup(view) {
      if (!view.players.length) return '<li class="player-row"><span class="player-dot pending"></span><span class="player-name">Ожидание пилотов…</span><span class="player-meta">—</span></li>';
      return view.players.map((p) => {
        const ping = p.isSelf ? 'вы' : (p.ping == null ? '…' : p.ping + ' мс');
        const badges = (p.isHost ? '<span class="badge">хост</span>' : '') + (p.isSelf ? ' <span class="badge">вы</span>' : '');
        const car = V[p.vehicleId] && V[p.vehicleId].n ? V[p.vehicleId].n : '';
        return '<li class="player-row' + (p.isSelf ? ' self' : '') + '">' +
          '<span class="player-dot' + (view.role === 'pending' ? ' pending' : '') + '"></span>' +
          '<span class="player-name">' + esc(p.name) + badges + (car ? '<small>' + esc(car) + '</small>' : '') + '</span>' +
          '<span class="player-meta">' + esc(ping) + '</span></li>';
      }).join('');
    }

    _lobbyChatMarkup(view) {
      if (!view.chat.length) return '<div class="chat-empty">Сообщений пока нет. Поздоровайтесь!</div>';
      return view.chat.map((m) => '<p class="chat-line"><span class="chat-name">' + esc(m.name) + (m.self ? ' (вы)' : '') + ':</span> ' + esc(m.text) + '</p>').join('');
    }

    _lobbyActionsMarkup(view) {
      const parts = [];
      if (view.role === 'host') {
        parts.push('<button class="main" type="button" data-act="lobby-start"' + (view.canStart ? '' : ' disabled') + '>' + (view.canStart ? 'Начать заезд' : 'Ожидание…') + '</button>');
      } else if (!view.error) {
        parts.push('<span class="waiting-note">' + (view.hostInRace ? 'Заезд уже идёт — вы в составе следующего.' : 'Старт запускает хост. Вы попадёте в заезд автоматически.') + '</span>');
      }
      if (view.error) parts.push('<button class="main" type="button" data-act="lobby-retry">Повторить подключение</button>');
      parts.push('<button type="button" data-act="lobby-leave">' + (view.role === 'idle' || view.error ? 'В меню' : 'Выйти в меню') + '</button>');
      return parts.join('');
    }

    renderLobby(view) {
      const draftEl = document.getElementById('lobby-chat-input');
      const draftValue = draftEl ? draftEl.value : '';
      const draftFocused = draftEl && document.activeElement === draftEl;
      const canChat = view.role === 'host' || view.role === 'client';
      const errorHtml = view.error ? '<div class="error-banner">' + esc(view.error.message) + '</div>' : '';
      const roomCode = view.roomCode ? '<span class="room-code">' + esc(view.roomCode) + '</span>' : '';
      const inviteHtml = view.inviteUrl
        ? '<div class="invite-row"><input id="invite-link" readonly value="' + esc(view.inviteUrl) + '" aria-label="Ссылка-приглашение"><button type="button" data-act="lobby-copy">Копировать</button></div>'
        : '';
      const html =
        '<div class="eyebrow">Сетевая игра · P2P</div>' +
        '<h2>Лобби ' + roomCode + '</h2>' +
        '<p class="lobby-status ' + this._lobbyStatusClass(view.statusKind) + '">' + esc(view.status) + '</p>' +
        errorHtml + inviteHtml +
        '<div class="lobby-grid">' +
          '<div><h3>Пилоты <small>' + view.players.length + ' / ' + view.maxPlayers + '</small></h3><ul class="player-list">' + this._lobbyPlayersMarkup(view) + '</ul></div>' +
          '<div class="chat"><h3>Чат</h3><div class="chat-log" id="lobby-chat-log">' + this._lobbyChatMarkup(view) + '</div>' +
            '<form class="chat-form" data-form="chat-send">' +
              '<input id="lobby-chat-input" name="text" maxlength="' + PGS.CONFIG.NETWORK.CHAT_MAX_LENGTH + '" placeholder="Сообщение…" autocomplete="off"' + (canChat ? '' : ' disabled') + '>' +
              '<button type="submit"' + (canChat ? '' : ' disabled') + '>→</button>' +
            '</form>' +
          '</div>' +
        '</div>' +
        '<div class="form-actions">' + this._lobbyActionsMarkup(view) + '</div>';
      this.show('lobby', html);
      const nextInput = document.getElementById('lobby-chat-input');
      if (nextInput) {
        nextInput.value = draftValue;
        if (draftFocused) nextInput.focus();
      }
      const log = document.getElementById('lobby-chat-log');
      if (log) log.scrollTop = log.scrollHeight;
    }

    renderOnlineResults(view) {
      const rows = view.results.map((r) => {
        const local = r.id === view.localId;
        return '<tr class="' + (local ? 'local' : '') + '">' +
          '<td class="place-cell">' + r.place + '</td>' +
          '<td>' + esc(r.name) + (local ? ' (вы)' : '') + '</td>' +
          '<td class="num-cell">' + (r.km / 1000).toFixed(2) + ' км</td>' +
          '<td class="num-cell">' + r.coins + '</td>' +
          '<td class="num-cell">' + r.bottles + '</td>' +
          '<td class="num-cell">' + r.kiosks + '</td>' +
        '</tr>';
      }).join('');
      this.show('results',
        '<div class="eyebrow">Сетевой заезд · P2P</div>' +
        '<h2>Результаты</h2>' +
        '<table class="result-table"><thead><tr><th>#</th><th>Пилот</th><th class="num-cell">Дистанция</th><th class="num-cell">Монеты</th><th class="num-cell">Бут.</th><th class="num-cell">Ларьки</th></tr></thead><tbody>' + rows + '</tbody></table>' +
        '<div class="form-actions">' +
          (view.isHost
            ? '<button class="main" type="button" data-act="results-again">Ещё заезд для всех</button><button type="button" data-act="results-lobby">В лобби</button>'
            : '<span class="waiting-note">Хост может запустить новый заезд или вернуть всех в лобби.</span><button type="button" data-act="to-menu">Выйти в меню</button>') +
        '</div>');
    }

    renderEliminated() {
      this.show('eliminated',
        '<div class="eyebrow">Сетевой заезд</div><h2>Вы выбыли</h2>' +
        '<p class="muted">Ваш автомобиль сошёл с дистанции. Можно досмотреть заезд за остальными или выйти в меню.</p>' +
        '<button class="main" type="button" data-act="spectate">Наблюдать</button>' +
        '<button type="button" data-act="to-menu">Выйти в меню</button>');
    }

    toast(text) {
      if (!text) return;
      const el = document.getElementById('toast');
      if (!el) return;
      el.textContent = text;
      el.classList.add('show');
      if (this._toastTimer) clearTimeout(this._toastTimer);
      this._toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
    }
  }

  PGS.ArcadeUI = ArcadeUI;
  PGS.ArcadeUI.escape = esc;
})(window.PGS = window.PGS || {});
