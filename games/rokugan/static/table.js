import {createTableMap, shareLandBorder} from './table-map.mjs';
import {cardSlots, regions} from './map-data.mjs';

const el = id => document.getElementById(id);
const room = new URLSearchParams(window.location.search).get("room");
let busy = false;
let inFlight;
let queuedAction;
let current;
let renderKey;
let disconnected = false;
const choices = {};
let mapView;
let targetInput;
let provinceInfo;
let mapZoomed = false;
let mapScroll = 0;

function fillSelect(input, id, options) {
  input.replaceChildren();
  for (const [value, name] of options) input.add(new Option(name, value));
  if (options.some(([value]) => value === choices[id])) input.value = choices[id];
  choices[id] = input.value;
}

function select(id, label, options, update) {
  const field = document.createElement("label");
  field.textContent = label;
  const input = document.createElement("select");
  fillSelect(input,id,options);
  input.onchange = () => {
    choices[id] = input.value;
    update?.();
  };
  field.append(input);
  el("actions").append(field);
  return input;
}

function renderBoard(s) {
  const panel = el("board");
  panel.replaceChildren();
  targetInput = null;
  mapView = null;
  provinceInfo = null;
  panel.hidden = !s.stage;
  if (!s.stage) return;
  const heading = document.createElement("h2");
  heading.textContent = "Игровое поле";
  panel.append(heading);
  const provinces = Object.entries(s.board).map(([id,p]) => [id,p.name || (Number(id)+1) + " · " + p.region]);
  if (s.board_version === 2) {
    mapView = createTableMap(s,id=>{
      inspectProvince(s,id);
      if (!targetInput) {
        mapView.update(id,null);
        return;
      }
      if (![...targetInput.options].some(option=>option.value===id)) return;
      targetInput.value=id;
      targetInput.onchange();
    },choices.to);
    const frame = document.createElement("div");
    frame.className = "map-frame";
    frame.classList.toggle("zoomed",mapZoomed);
    frame.append(mapView.root);
    const zoom = document.createElement("button");
    zoom.type = "button";
    zoom.className = "map-zoom";
    const showZoom = () => {
      zoom.textContent = mapZoomed ? "Уменьшить поле" : "Увеличить поле";
      zoom.setAttribute("aria-pressed",String(mapZoomed));
      frame.classList.toggle("zoomed",mapZoomed);
    };
    showZoom();
    zoom.onclick=()=>{
      mapZoomed=!mapZoomed;
      showZoom();
      if (!mapZoomed) frame.scrollLeft=0;
    };
    frame.onscroll=()=>{if (mapZoomed) mapScroll=frame.scrollLeft;};
    panel.append(zoom,s.campaign ? boardWithCards(s,frame) : frame);
    if (mapZoomed) frame.scrollLeft=mapScroll;
    provinceInfo = help("Выберите провинцию, чтобы посмотреть её владельца и защиту.",panel);
    provinceInfo.setAttribute("aria-live","polite");
  } else {
    renderLegacyBoard(s,panel);
  }
  for (const h of s.history) {
    const entry = document.createElement("details");
    const title = document.createElement("summary");
    title.textContent = "Раскрытые приказы · раунд " + h.round;
    entry.append(title);
    for (const card of h.cards || []) entry.append(cardEvent(s,card));
    for (const o of h.orders) {
      const line = document.createElement("div");
      const destination = s.board[o.to]?.name || "№" + (Number(o.to)+1);
      line.textContent = s.players[o.by].clan + " · " + o.unit + " → " + destination + (o.power ? " · сила " + o.power : "");
      entry.append(line);
    }
    for (const result of h.results) {
      const line = document.createElement("div");
      const province = s.board[result.province]?.name || "№" + (Number(result.province)+1);
      line.textContent = province + " · " + (result.special || s.players[result.owner]?.clan || "свободна");
      if (result.battle) {
        const attacks = Object.entries(result.battle.attacks).map(([uid,power])=>s.players[uid].clan+" "+power);
        line.textContent += " · "+[...attacks,"защита "+result.battle.defense].join(", ");
      }
      entry.append(line);
    }
    panel.append(entry);
  }
  if (s.phase === "finished") {
    if (s.winners?.length) {
      const winner = document.createElement("h3");
      winner.textContent = (s.winners.length === 1 ? "Победитель · " : "Общая победа · ") +
        s.winners.map(id=>s.players[id].clan).join(", ");
      panel.append(winner);
    }
    if (s.finish_reason==="concession") help("Партия завершилась после выхода соперника.",panel);
    for (const [uid,score] of Object.entries(s.scores || {})) {
      const line = document.createElement("p");
      line.textContent = s.players[uid].clan + " · " + score + " очков чести";
      panel.append(line);
      const bonus = s.bonuses?.[uid];
      if (bonus?.goal) {
        const note = document.createElement("p");
        note.className = "card-note";
        note.textContent = `${bonus.goal} · ${bonus.met ? "выполнена" : "не выполнена"} · +${bonus.goal_points}` +
          (bonus.clan_points ? " · способность клана +" + bonus.clan_points : "");
        panel.append(note);
      }
    }
    return;
  }
  addTurnStatus(s);
  if (s.campaign) renderCampaign(s,panel);
  if (s.me !== s.turn) {
    if (s.stage==="orders" && s.hand?.length) {
      const hand=document.createElement("p");
      hand.textContent="Ваша рука · "+s.hand.map(t=>t.unit+(t.power?" "+t.power:"")).join(", ");
      el("actions").append(hand);
    }
    return;
  }
  if (s.stage !== "goals") renderTurn(s,provinces);
}

function inspectProvince(s,id) {
  if (!provinceInfo) return;
  const p = s.board[id];
  provinceInfo.textContent = [
    p.name, p.special || s.players[p.owner]?.clan || "Свободна",
    p.coast ? "Побережье" : "Материк",
    "Честь "+p.value, "Защита поля "+(p.fort+(p.capital?2:0)+(s.campaign?.wards?.[id]||0)),
  ].join(" · ");
}

function addTurnStatus(s) {
  if (s.phase === "playing") {
    const stage = {goals:"Выбор тайной цели",setup:"Расстановка"};
    el("status").textContent += " · " + (stage[s.stage] || "Раунд " + s.round + "/5") +
      " · ходит " + s.players[s.turn].name;
  }
}

function boardWithCards(s,map) {
  const layout = document.createElement("div");
  layout.className = "board-with-cards";
  layout.append(map);
  for (const [side,ids] of Object.entries(cardSlots)) {
    const slots = document.createElement("ul");
    slots.className = "region-slots "+side;
    for (const id of ids) {
      const [name,color] = regions[id];
      const card = s.campaign.region_cards[name];
      const owner = s.players[s.campaign.claimed[name]]?.clan;
      const tile = document.createElement("li");
      tile.style.setProperty("--region-color",color);
      const caption = document.createElement("strong");
      caption.textContent = name;
      const detail = document.createElement("small");
      detail.textContent = owner ? "Получил "+owner : card || "Без награды";
      tile.append(caption,detail);
      slots.append(tile);
    }
    layout.append(slots);
  }
  return layout;
}

function cardEvent(s,card) {
  const line = document.createElement("div");
  const name = s.players[card.by].clan;
  line.textContent = name + " · карта «" + card.card + "»" +
    (card.to ? " → "+s.board[card.to].name : "");
  return line;
}

function help(text,parent=el("actions")) {
  const note = document.createElement("p");
  note.className="card-note";
  note.textContent=text;
  parent.append(note);
  return note;
}

function renderCampaign(s,panel) {
  const campaign = s.campaign;
  const guide = document.createElement("details");
  const caption = document.createElement("summary");
  caption.textContent = "Способности кланов";
  guide.append(caption);
  for (const [clan,[title,description]] of Object.entries(campaign.abilities)) {
    help(`${clan} · ${title}. ${description}`,guide);
  }
  panel.append(guide);
  if (campaign.events.length && s.stage==="orders") {
    const events = document.createElement("div");
    for (const card of campaign.events) events.append(cardEvent(s,card));
    panel.append(events);
  }

  const own = s.players[s.me];
  if (!own?.active) return;
  const [title,description] = campaign.abilities[own.clan];
  help(title+" · "+description);
  if (s.stage==="goals") {
    if (s.me!==s.turn) {
      help("Тайные цели выбираются по очереди.");
      return;
    }
    for (const goal of campaign.goals) {
      help(`${goal.name} · +${goal.points}. ${goal.description}`);
      button("Выбрать «"+goal.name+"»","move",{goal:goal.id});
    }
    return;
  }
  if (campaign.goals.length===1) {
    const goal = campaign.goals[0];
    help(`Ваша тайная цель · ${goal.name} (+${goal.points}). ${goal.description}`);
  }
  if (campaign.scout) {
    const order = campaign.scout;
    help(`Дозор · ${s.players[order.by].clan}, ${order.unit}${order.power ? " "+order.power : ""} → ${s.board[order.to].name}`);
  }
  if (s.stage==="orders" && s.me===s.turn) renderCards(s,campaign);
}

function renderCards(s,campaign) {
  if (!campaign.cards.length) return;
  if (campaign.card_used) {
    help("Карта уже сыграна в этом раунде.");
    return;
  }
  const note = help("");
  let target;
  let targetLabel;
  let submit;
  const update = () => {
    const card = campaign.cards.find(item=>item.id===choices.card_choice);
    note.textContent=card.description;
    let options = [];
    if (card.id==="scout") {
      options=campaign.scout_options.map(order=>
        [String(order.index),s.players[order.by].clan+" → "+s.board[order.to].name]);
    } else if (card.id==="supply") {
      options=s.hand.filter(t=>t.id!=="blank").map(t=>[t.id,t.unit+(t.power?" · "+t.power:"")]);
    } else if (card.id==="ward" || card.id==="fortify") {
      options=Object.entries(s.board).filter(([,p])=>p.owner===s.me && !p.special).map(([id,p])=>[id,p.name]);
    }
    const needsTarget = !["march","fleet"].includes(card.id);
    target.parentElement.hidden=!needsTarget;
    targetLabel.textContent = card.id==="scout" ? "Чужой приказ" : card.id==="supply" ? "Жетон для обмена" : "Ваша провинция";
    fillSelect(target,"card_selection",options);
    submit.disabled=needsTarget && !options.length;
    submit.onclick=()=>{
      const choice=target.value;
      const extra={card:card.id};
      if (card.id==="scout") extra.card_order=Number(choice);
      if (card.id==="supply") extra.token=choice;
      if (card.id==="ward" || card.id==="fortify") extra.card_target=choice;
      refresh("move",extra);
    };
  };
  select("card_choice","Карта из руки",campaign.cards.map(c=>[c.id,c.name]),update);
  target=select("card_selection","Цель карты",[]);
  targetLabel=target.parentElement.firstChild;
  submit=button("Сыграть карту","move");
  update();
}

function renderLegacyBoard(s,panel) {
  const grid = document.createElement("div");
  grid.className = "grid";
  for (const [id,p] of Object.entries(s.board)) {
    const tile = document.createElement("div");
    tile.style.gridColumn = String(Number(id)%4+1);
    tile.style.gridRow = String(Math.floor(Number(id)/4)+1);
    const name = (Number(id)+1) + " · " + p.region;
    const orders = s.orders.filter(o => o.to === id);
    tile.textContent = [name, p.capital ? "Столица" : "", p.coast ? "Берег" : "",
      p.special || s.players[p.owner]?.clan || "Свободна", p.fort ? "Защита +" + p.fort : "",
      ...orders.map(o => s.players[o.by].clan + " · " + (o.unit || "закрытый приказ") + (o.from ? " ← " + (o.from === "sea" ? "море" : Number(o.from)+1) : ""))].filter(Boolean).join("\n");
    grid.append(tile);
  }
  panel.append(grid);
}

function renderTurn(s,provinces) {
  const ronin = s.ronin?.includes(s.me);
  let source;
  let blessing;
  let submit;
  const hint = help("");
  const refreshPreview = () => {
    const to = choices.to;
    if (to) inspectProvince(s,to);
    if (!to || s.stage==="setup") {
      mapView?.update(to,null);
      if (submit) submit.disabled=!to;
      return;
    }
    const province = s.board[to];
    const token = s.hand?.find(entry=>entry.id===choices.token);
    const unit = s.hand ? token?.unit : choices.unit;
    const armyAttack = unit==="Армия" && province.owner!==s.me;
    let from = "";
    if (source) {
      source.parentElement.hidden=!armyAttack;
      if (armyAttack) {
        fillSelect(source,"source",provinces.filter(([id])=>
          (ronin || s.board[id].owner===s.me) && !s.board[id].special &&
          (!mapView || shareLandBorder(id,to)) &&
          !s.orders.some(o=>(o.from===id&&o.to===to)||(o.from===to&&o.to===id))));
        from=choices.source;
      }
    }
    if (unit==="Флот" && province.owner!==s.me) from="sea";
    if (blessing) {
      blessing.parentElement.hidden=unit!=="Благословение";
      if (unit==="Благословение") {
        fillSelect(blessing,"bless_order",s.orders.flatMap((order,index)=>
          order.to===to && order.by===s.me && ["Армия","Флот","Синоби"].includes(order.unit) && !order.bonus
          ? [[String(index),`${order.unit} ${order.power} · №${index+1}`]] : []));
      }
    }
    let reason="";
    if (armyAttack&&!from) reason="Нет свободной границы с подходящей исходной провинцией.";
    if (unit==="Флот"&&!province.coast) reason="Флот можно разместить только на побережье.";
    if (from==="sea"&&s.orders.some(o=>o.from==="sea"&&o.to===to)) reason="Прибрежная граница уже занята.";
    if (unit==="Дипломатия"&&province.owner!==s.me) reason="Для дипломатии выберите свою провинцию.";
    if (unit==="Погром"&&(province.owner===s.me||ronin)) reason="Погром здесь недоступен.";
    if (unit==="Благословение"&&!choices.bless_order) reason="В этой провинции нет вашего приказа, который можно благословить.";
    hint.textContent=reason;
    hint.hidden=!reason;
    const valid=(unit || choices.token==="skip")&&!reason;
    if (submit) submit.disabled=!valid;
    mapView?.update(to,valid && unit && unit!=="Благословение" ? {to,from,unit,power:token?.power} : null);
  };
  const choicesOnMap = provinces.filter(([id]) => s.stage==="setup" ? !s.board[id].owner : !s.board[id].special);
  targetInput=select("to","Целевая провинция",choicesOnMap,refreshPreview);
  if (s.stage==="orders") {
    if (s.hand) {
      const tokens=s.hand.map(t=>[t.id,t.unit+(t.power?" · "+t.power:"")]);
      if (ronin) tokens.push(["skip","Пропустить оставшиеся ходы"]);
      select("token","Жетон из руки",tokens,refreshPreview);
    } else {
      select("unit","Жетон из вашей руки",(ronin?[...s.units,"Пропуск"]:s.units).map(u=>[u,u]),refreshPreview);
      select("power","Сила боевого жетона",Array.from("123456",n=>[n,n]));
    }
    source=select("source","Откуда атакует армия",[],refreshPreview);
    blessing=select("bless_order","Какой приказ усилить",[],refreshPreview);
  }
  submit=button(s.stage==="setup" ? "Занять провинцию" : "Подтвердить приказ","move");
  if (s.stage==="orders" && s.hand) button("Сбросить жетон","move",{discard:true});
  refreshPreview();
}

async function request(path, body) {
  const options = body === undefined ? {} :
    {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)};
  const response = await fetch(path, options);
  if (!response.ok) {
    const error = new Error((await response.json().catch(() => ({}))).error || "Не удалось подключиться.");
    error.status = response.status;
    throw error;
  }
  return response.json();
}

function button(label, action, extra) {
  const node = document.createElement("button");
  node.textContent = label;
  node.onclick = () => {
    if (action === "create") {
      createRoom(node);
      return;
    }
    if (action !== "leave" || confirm(current.phase === "playing"
      ? "Выйти из партии? Ваше место будет освобождено до конца игры."
      : "Освободить место за столом?")) refresh(action,extra);
  };
  el("actions").append(node);
  return node;
}

function tableRequest(action, extra) {
  const step = current?.remaining && [current.round,current.stage,current.remaining[current.me]];
  const unit = current?.hand ? choices.token==="skip" ? "Пропуск" : undefined : choices.unit;
  const blessing = current?.hand?.find(t=>t.id===choices.token)?.unit==="Благословение" || unit==="Благословение";
  const blessOrder = blessing && choices.bless_order ? Number(choices.bless_order) : undefined;
  return {...choices, unit, power:Number(choices.power), bless_order:blessOrder, action, room, step, ...extra};
}

async function refresh(action = "view", extra, body = tableRequest(action,extra)) {
  if (busy) {
    if (action!=="view" && inFlight==="view" && !queuedAction) queuedAction={action,body};
    return;
  }
  busy = true;
  inFlight = action;
  try {
    const s = await request("/table",body);
    if (disconnected) el("error").textContent = "";
    disconnected = false;
    current = s;
    const seated = s.players[s.me]?.active;
    const active = Object.values(s.players).filter(p => p.active);
    const phases = {waiting:"Набор игроков", playing:"Стол закрыт для новых игроков", finished:"Стол завершён"};
    el("status").textContent = phases[s.phase] + " · " + (seated ? "Вы за столом" : "Вы наблюдаете");
    el("players").replaceChildren();
    for (const p of Object.values(s.players)) {
      const row = document.createElement("li");
      const age = s.now - p.seen;
      row.textContent = [p.name,p.clan,p.active ? age > 15 ? "Нет связи" : "На связи" : "Покинул партию"].join(" · ");
      el("players").append(row);
    }
    const {now,players,...game} = s;
    const nextKey = JSON.stringify([game,Object.entries(players).map(([id,{seen,...player}])=>[id,player])]);
    if (nextKey===renderKey && action==="view") {
      addTurnStatus(s);
      return;
    }
    renderKey = nextKey;
    el("actions").replaceChildren();
    if (s.phase === "waiting" && !seated && active.length < 5) {
      select("clan","Свободный клан",s.clans.filter(c => !active.some(p => p.clan === c)).map(c => [c,c]));
      button("Занять место", "join");
    }
    renderBoard(s);
    if (s.phase === "waiting" && active.length >= 2 && s.host === s.me) button("Начать", "start");
    if (seated) button("Покинуть стол", "leave");
    if (s.phase === "finished") button("Новая комната", "create");
    el("error").textContent = "";
  } catch (e) {
    disconnected = !e.status || e.status >= 500;
    if (disconnected) el("status").textContent = "Нет связи с сервером. Повторяем подключение…";
    el("error").textContent = e.message;
    if (e.status===404 || e.status===401) clearInterval(poll);
  }
  finally {
    busy = false;
    if (queuedAction) {
      const next = queuedAction;
      queuedAction = null;
      refresh(next.action,undefined,next.body);
    }
  }
}

function roomUrl(code) {
  const url = new URL("/",window.location.origin);
  url.searchParams.set("room",code);
  return url;
}

async function createRoom(control) {
  control.disabled = true;
  try {
    const result = await request("/rooms",{});
    window.location.assign(roomUrl(result.room));
  } catch (error) {
    el("error").textContent = error.message;
    control.disabled = false;
  }
}

let poll;
let entering = false;
let signedIn = false;
function showLobby(name) {
  if (signedIn) return;
  signedIn = true;
  el("guest").hidden = true;
  if (!room) {
    el("status").textContent = "Вы вошли как "+name;
    el("lobby").hidden = false;
    return;
  }
  el("table").hidden = false;
  el("room-info").hidden = false;
  el("invite-link").value = roomUrl(room).href;
  poll = setInterval(refresh,5000);
  refresh();
}

el("create-room").onclick = event=>createRoom(event.currentTarget);
el("copy-link").onclick = async () => {
  const input = el("invite-link");
  try {
    await navigator.clipboard.writeText(input.value);
    el("copy-status").textContent = "Ссылка скопирована.";
  } catch {
    input.focus();
    input.select();
    el("copy-status").textContent = "Скопируйте выделенную ссылку.";
  }
};
el("guest").onsubmit = async event => {
  event.preventDefault();
  const submit = event.currentTarget.querySelector("button");
  submit.disabled=true;
  try {
    const {name} = await request("/guest",{name:el("guest-name").value});
    el("error").textContent = "";
    showLobby(name);
  } catch (error) {
    el("error").textContent=error.message;
  } finally {submit.disabled=false;}
};

async function enter() {
  if (entering || signedIn) return;
  entering = true;
  try {
    let {name} = await request("/session");
    const app = window.Telegram?.WebApp;
    if (!name && app?.initData) {
      app.ready();
      try {
        await request("/login",{initData:app.initData});
        ({name}=await request("/session"));
      } catch {
        el("status").textContent = "Войдите под именем, чтобы продолжить.";
      }
    }
    if (name) {
      showLobby(name);
    } else {
      el("status").textContent = room ? "Введите имя, чтобы открыть комнату." : "Введите имя, чтобы создать комнату.";
      el("guest").hidden = false;
    }
  } catch (e) {
    el("status").textContent = "Не удалось подключиться.";
    el("error").textContent = e.message;
  } finally { entering = false; }
}
el("telegram-sdk").addEventListener("load",()=>{if (window.Telegram?.WebApp?.initData) enter();});
enter();
