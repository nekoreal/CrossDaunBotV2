import {createTableMap} from './table-map.mjs';
import {tokenFace} from './token-art.mjs';
import {attachMapCamera} from './map-camera.mjs';
import {provinces, regions} from './map-data.mjs';
import {element as svg, emblems, playerInitial} from './board-symbols.mjs';
import {setupGameSound,showOwnTurn,playBurnSound} from './turn-feedback.mjs';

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
let selectOrderToken;
let syncOrderPreview;
let cancelTokenDrag;
let activeCard;
let cardTargeting;
let regionalTargeting;
let playerListKey;
let inspectedProvince;
let mapCamera;
let roundReplay;
let activitySeen;
let liftedOrder;
let playingCardAnimations = false;
const cardAnimations = [];
const camera = {x:0.5,y:0.5};
const clanColors = new Map(Object.values(regions));
const clanEmblems = new Map(Object.entries(emblems).map(([id,path])=>[regions[id][0],path]));
setupGameSound(el("turn-sound"));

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

function renderBoard(s, beforeBoard) {
  mapCamera?.detach();
  mapCamera = undefined;
  const panel = el("board");
  panel.replaceChildren();
  mapView = null;
  selectOrderToken = null;
  syncOrderPreview = null;
  panel.hidden = !s.stage;
  document.body.classList.toggle("table-viewport",Boolean(s.stage && s.board_version===2));
  if (!s.stage) return;
  const provinces = Object.entries(s.board).map(([id,p]) => [id,p.name || (Number(id)+1) + " · " + p.region]);
  if (s.board_version === 2) {
    mapView = createTableMap(s,id=>{
      inspectedProvince = id;
      mapView.update(id,null);
    },inspectedProvince,beforeBoard);
    const frame = document.createElement("div");
    frame.className = "map-frame";
    frame.append(mapView.root);
    panel.append(frame);
    mapCamera = attachMapCamera(frame,mapView.root,camera);
    syncOrderPreview = () => mapView?.update(inspectedProvince,null);
  } else {
    renderLegacyBoard(s,panel);
  }
  if (s.phase === "finished") {
    if (beforeBoard && Object.keys(beforeBoard).length) return;
    const results = el("actions");
    if (s.winners?.length) {
      const winner = document.createElement("h3");
      winner.textContent = (s.winners.length === 1 ? "Победитель · " : "Общая победа · ") +
        s.winners.map(id=>s.players[id].clan).join(", ");
      results.append(winner);
    }
    if (s.finish_reason==="concession") help("Партия завершилась после выхода соперника.",results);
    for (const [uid,score] of Object.entries(s.scores || {})) {
      const line = document.createElement("p");
      line.textContent = s.players[uid].clan + " · " + score + " очков чести";
      results.append(line);
      const bonus = s.bonuses?.[uid];
      if (bonus?.goal) {
        help(`${bonus.goal} · ${bonus.met ? "выполнена" : "не выполнена"} · +${bonus.goal_points}` +
          (bonus.clan_points ? " · способность клана +" + bonus.clan_points : ""),results);
      }
    }
    return;
  }
  if (s.me === s.turn && s.stage === "upkeep") {
    button("Пропустить карты регионов","move",{upkeep_pass:true});
  } else if (!mapView && s.me === s.turn && ["setup","orders"].includes(s.stage)) {
    renderTurn(s,provinces);
  }
}

function activityText(s,event) {
  const player = s.players[event.by]?.name;
  const province = event.to ? s.board[event.to]?.name || "№"+(Number(event.to)+1) : "";
  switch (event.kind) {
    case "goal": return player+" выбирает тайную цель";
    case "claim": return player+" занимает провинцию «"+province+"»";
    case "order": return player+" размещает закрытый жетон · "+province;
    case "bless": return player+" благословляет жетон · "+province;
    case "discard": return player+" сбрасывает жетон";
    case "card": return player+" играет карту «"+event.card+"»"+(event.region ? " · "+event.region : "")+
      (province ? " · "+province : "")+removedTokenText(s,event);
    case "pass": return player+" пропускает оставшиеся ходы";
    case "upkeep_pass": return player+" пропускает карты регионов";
    case "initiative": return "Раунд "+event.round+" · "+player+" ходит первым · "+event.reason;
    case "leave": return player+" покидает стол";
    case "reveal": return "Раунд "+event.round+" · приказы раскрыты";
  }
}

function updateRecentActivity(s) {
  const events = s.activity || [];
  el("activity-overlay").hidden = !s.stage;
  const from = activitySeen ?? events.length;
  for (const event of events.slice(Math.max(from,events.length-4))) {
    const message = activityText(s,event);
    if (message) appendActivityToast(message);
  }
  const fresh = events.slice(from);
  for (const [offset,event] of fresh.entries()) {
    if (event.kind!=="card" || !event.description || event.effect==="dark_finish") continue;
    const index = from+offset;
    const target = event.order_target;
    cardAnimations.push({event,index,player:s.players[event.by],targetPlayer:s.players[target?.by],
      origin:target && mapView?.orderOrigin(target),
      secret:event.by===s.me ? s.campaign?.scout_replays?.[index] : undefined});
  }
  activitySeen = events.length;
  return fresh;
}

function provinceChanges(previous,s,settled) {
  const fortified = new Set(settled?.results.filter(result=>result.fortified).map(result=>result.province));
  const changes = [];
  for (const [id,province] of Object.entries(s.board || {})) {
    const before = previous?.board?.[id];
    if (!before) continue;
    let control = "";
    if (province.special!==before.special && ["Пепел","Мир"].includes(province.special)) {
      control = province.special==="Пепел" ? "Выжжено" : "Перемирие";
    } else if (province.owner!==before.owner) {
      control = province.owner ? (previous.stage==="setup" ? "Занято" : "Захват") : "Свободна";
    }
    const defense = Math.max(province.defense-before.defense, fortified.has(id) ? 1 : 0);
    const honor = Math.max(province.honor-before.honor, fortified.has(id) && !province.desert ? 1 : 0);
    if (control || defense || honor) changes.push({id,owner:province.owner,control,defense,honor});
  }
  return changes;
}

function shouldAnnounceTurn(previous,s) {
  return previous && s.phase==="playing" && s.turn===s.me && s.players[s.me]?.active &&
    (previous.turn!==s.turn || previous.round!==s.round || previous.stage!==s.stage ||
     previous.remaining?.[s.me]!==s.remaining?.[s.me]);
}

function announceTurn() {
  showOwnTurn(el("turn-cue"),el("turn-indicator"),el("turn-sound"));
}

function focusAction(view,point,manual,duration) {
  if (point && view===mapView && (camera.manual ?? 0)===manual) {
    return mapCamera?.focus(point,duration);
  }
}

async function showProvinceChanges(view,changes,manual,{alive=()=>view===mapView,pause=animationDelay}={}) {
  for (const change of changes) {
    if (!alive()) break;
    await focusAction(view,view.provincePoint(change.id),manual,300);
    if (!alive()) break;
    if (change.control==="Выжжено") {
      view.playProvinceFire(change.id);
      playBurnSound(el("turn-sound"));
      await pause(730);
      if (!alive()) break;
    }
    view.showProvince(change.id);
    view.playProvinceFeedback([change]);
    await pause(900);
  }
}

function startRoundReplay(previous,s,settled,events) {
  const view = mapView;
  const controls = el("round-replay-controls");
  const label = el("round-replay-label");
  const sequence = view.prepareRoundReplay(settled.orders,events,settled.round);
  const changes = provinceChanges(previous,s,settled);
  const manual = camera.manual ?? 0;
  const replay = {before:previous,skip:false};
  roundReplay = replay;
  let release;
  const stopped = new Promise(resolve=>{ release=resolve; });
  const pause = ms=>Promise.race([animationDelay(ms),stopped]);
  const alive = ()=>!replay.skip && view===mapView;
  controls.hidden = false;
  el("game-hand").inert = el("actions").inert = true;
  el("skip-round-replay").onclick = ()=>{
    replay.skip = true;
    mapCamera?.stopFlight();
    release();
  };
  cancelTokenDrag?.();
  replay.done = (async ()=>{
    try {
      for (const [index,piece] of sequence.pieces.entries()) {
        if (!alive()) break;
        label.textContent = `Раскрытие · ${index+1}/${sequence.pieces.length}`;
        await focusAction(view,piece.point,manual,sequence.pieces.length>12 ? 300 : 410);
        if (!alive()) break;
        if (piece.justPlaced) {
          piece.arrive();
          await pause(200);
        }
        if (!alive()) break;
        piece.reveal();
        await pause(sequence.pieces.length>12 ? 395 : 525);
      }
      sequence.clear();
      if (alive() && changes.length) {
        label.textContent = "Итоги сражений";
        await showProvinceChanges(view,changes,manual,{alive,pause});
      }
    } finally {
      controls.hidden = true;
      el("game-hand").inert = el("actions").inert = false;
      roundReplay = null;
      el("actions").replaceChildren();
      renderBoard(current);
      updateLiftedOrder();
      renderHand(current);
      if (current.phase==="finished") button("Новая комната","create");
      if (shouldAnnounceTurn(replay.before,current)) announceTurn();
    }
  })();
  replay.done.catch(error=>{ el("error").textContent=error.message; });
}

async function playTableFeedback(previous,s,events,settled) {
  if (!previous) return;
  const view = mapView;
  if (settled?.orders.length && view) {
    startRoundReplay(previous,s,settled,events);
    return;
  }
  if (shouldAnnounceTurn(previous,s)) announceTurn();
  if (!view) return;
  const manual = camera.manual ?? 0;
  const arrivals = events.map(view.prepareOrderFeedback).filter(Boolean);
  const changes = provinceChanges(previous,s,settled);
  const lastCard = events.findLast(event=>event.kind==="card" && event.description && event.effect!=="dark_finish");
  let deferChanges = false;
  if (changes.length && lastCard && !settled && !events.some(event=>["claim","order","bless"].includes(event.kind))) {
    const replay = cardAnimations.findLast(item=>item.event===lastCard);
    if (replay) {
      replay.provinceChanges = changes;
      deferChanges = true;
    }
  }
  for (const arrival of arrivals) {
    await focusAction(view,arrival.point,manual);
    if (view!==mapView || roundReplay) return;
    arrival.play();
    await animationDelay(400);
  }
  if (!deferChanges) await showProvinceChanges(view,changes,manual);
}

function appendActivityToast(message) {
  const feed = el("recent-activity");
  const line = document.createElement("li");
  line.textContent = message;
  feed.prepend(line);
  while (feed.children.length>4) feed.lastElementChild.remove();
  window.setTimeout(()=>{
    line.classList.add("activity-fading");
    window.setTimeout(()=>line.remove(),300);
  },5000);
}

function renderHistory(s) {
  const events = s.activity || [];
  const turns = s.history || [];
  el("history-empty").hidden = Boolean(events.length || turns.length);
  const log = el("activity-history");
  const rounds = el("round-history");
  log.replaceChildren();
  rounds.replaceChildren();
  for (const event of [...events].reverse()) {
    const message = activityText(s,event);
    if (!message) continue;
    const line = document.createElement("li");
    line.textContent = message;
    log.append(line);
  }
  for (const h of [...turns].reverse()) {
    const entry = document.createElement("details");
    const title = document.createElement("summary");
    title.textContent = "Раскрытые приказы · раунд " + h.round;
    entry.append(title);
    for (const card of h.cards || []) entry.append(cardEvent(s,card));
    for (const o of h.orders) {
      const line = document.createElement("div");
      const destination = s.board[o.to]?.name || "№" + (Number(o.to)+1);
      line.textContent = s.players[o.by].clan + " · " + o.unit + " → " + destination +
        (o.power ? " · сила " + o.power : "") + (o.feint ? " · сброшен после раскрытия" : "");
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
      if (result.fortified) {
        line.textContent += " · удержана · +1 к защите" + (result.honor ? " и +1 к чести" : "");
      }
      entry.append(line);
    }
    rounds.append(entry);
  }
}

function renderTurnIndicator(s) {
  const player = s.players[s.turn];
  const panel = el("turn-indicator");
  panel.hidden = s.phase!=="playing" || !player;
  if (panel.hidden) return;
  const stage = {goals:"Тайные цели",setup:"Расстановка",upkeep:"Перегруппировка",orders:"Приказы"};
  const own = s.turn===s.me;
  panel.classList.toggle("your-turn",own);
  const round = ["upkeep","orders"].includes(s.stage) ? "Раунд "+s.round+"/5 · " : "";
  const remaining = s.remaining?.[s.turn];
  const detail = {
    goals:"Осталось выбрать цель",
    setup:"Провинций осталось занять: "+remaining,
    upkeep:own ? "Сыграйте карту региона или пропустите" : "Розыгрыш карты или пропуск",
    orders:"Действий осталось: "+remaining,
  };
  for (const [id,label] of [["turn-stage",round+stage[s.stage]],["turn-player",own ? "Ваш ход" : "Ходит "+player.name],
    ["turn-detail",detail[s.stage]]]) {
    if (el(id).textContent!==label) el(id).textContent = label;
  }
}

function cardEvent(s,card) {
  const line = document.createElement("div");
  const name = s.players[card.by].clan;
  line.textContent = name + " · карта «" + card.card + "»" +
    (card.region ? " · "+card.region : "") +
    (card.to ? " → "+s.board[card.to].name : "")+removedTokenText(s,card);
  return line;
}

function removedTokenText(s, event) {
  return [event.removed,event.second_removed].filter(Boolean).map(token=>
    ` · сброс клана «${s.players[token.by].clan}» · ${tokenLabel(token)}`).join("");
}

function help(text,parent=el("actions")) {
  const note = document.createElement("p");
  note.className="card-note";
  note.textContent=text;
  parent.append(note);
  return note;
}

function tokenTable(caption, headings, rows) {
  const table = document.createElement("table");
  table.createCaption().textContent = caption;
  const header = table.createTHead().insertRow();
  for (const heading of headings) {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.textContent = heading;
    header.append(cell);
  }
  const body = table.createTBody();
  for (const cells of rows) {
    const row = body.insertRow();
    for (const value of cells) row.insertCell().textContent = value;
  }
  return table;
}

function updateClanScreen(s) {
  const clan = el("guide-clan").value;
  const [title,description] = s.clan_guide.abilities[clan];
  const content = el("screen-content");
  el("clan-heading").textContent = "Ширма клана «"+clan+"»";
  content.replaceChildren();
  help(title+". "+description,content);
  const upgrade = s.clan_guide.upgrades[clan];
  if (upgrade) {
    const [unit,oldPower,newPower] = upgrade;
    help(`Особенность набора. Один жетон «${unit}» имеет силу ${newPower} вместо ${oldPower}.`,content);
  }
  const tokens = Object.entries(s.clan_guide.loadouts[clan]).map(([unit,strengths])=>
    [unit,strengths.length,strengths[0] ? strengths.join(", ") : "—"]);
  content.append(tokenTable("Полный состав жетонов",["Жетон","Количество","Сила каждого"],tokens));

  const seat = Object.keys(s.players).find(uid=>s.players[uid].clan===clan);
  if (seat && s.discard_piles) {
    const discard = s.discard_piles[seat];
    if (discard.length) {
      content.append(tokenTable("Сброс за партию",["Жетон","Количество","Сила"],
        discard.map(token=>[token.unit,token.count,token.power || "—"])));
    } else {
      help("Сброс пока пуст.",content);
    }
  }
  if (s.players[s.me]?.active && s.players[s.me].clan===clan) {
    const goal = s.campaign?.goals?.length===1 && s.campaign.goals[0];
    if (goal) help(`Тайная цель · ${goal.name} (+${goal.points}). ${goal.description}`,content);
    for (const order of s.campaign?.scouted || []) help(scoutResult(s,order),content);
    const spy = s.campaign?.spy;
    if (spy) help(`Рука игрока ${s.players[spy.by].name} после разведки · ${spy.tokens.map(tokenLabel).join(", ")}`,content);
    for (const card of s.campaign?.cards || []) {
      help(card.name+(card.region ? " · "+card.region : "")+" ×"+card.count+". "+card.description,content);
    }
  }
}

function showGuideSection(showClans) {
  el("rules-content").hidden = showClans;
  el("clans-content").hidden = !showClans;
  el("guide-rules").setAttribute("aria-pressed",String(!showClans));
  el("guide-clans").setAttribute("aria-pressed",String(showClans));
  if (showClans) updateClanScreen(current);
}

function openGuide(clan) {
  const select = el("guide-clan");
  if (!select.options.length) {
    for (const name of current.clans) select.add(new Option(name,name));
  }
  if (clan) select.value = clan;
  showGuideSection(Boolean(clan));
  el("clan-screen").showModal();
}

el("open-guide").onclick = () => openGuide();
el("guide-rules").onclick = () => showGuideSection(false);
el("guide-clans").onclick = () => showGuideSection(true);
el("guide-clan").onchange = () => updateClanScreen(current);
el("open-settings").onclick = () => el("table-settings").showModal();
el("open-history").onclick = () => {
  renderHistory(current);
  el("history-dialog").showModal();
};

function scoutResult(s,order) {
  return `${order.via || "Разведка"} · ${s.players[order.by].clan}, ${order.unit}${order.power ? " "+order.power : ""} → ${s.board[order.to].name}`;
}

function cardFace(card) {
  const face = document.createElement("span");
  face.className = "card-face";
  face.setAttribute("aria-hidden","true");
  const picture = document.createElement("span");
  picture.className = "card-illustration";
  const artwork = {
    scout:"0 0", shugenja:"100% 0", first_player:"0 100%",
  };
  picture.style.backgroundPosition = card.region ? "100% 100%" : artwork[card.effect || card.id] || "100% 100%";
  if (card.region) {
    face.style.setProperty("--card-accent",clanColors.get(card.region) || "#b8a47a");
    const capital = provinces.find(p=>p.capital && p.clan===card.region);
    if (capital) {
      const seal = document.createElement("span");
      seal.className = "card-clan-seal";
      const diameter = 84;
      seal.style.backgroundSize = `${1536/diameter*100}% ${1024/diameter*100}%`;
      seal.style.backgroundPosition = `${(capital.x-diameter/2)/(1536-diameter)*100}% ${(capital.y-diameter/2)/(1024-diameter)*100}%`;
      picture.append(seal);
    }
  }
  const title = document.createElement("strong");
  title.className = "card-name";
  title.textContent = card.name;
  face.append(picture,title);
  if (card.region) {
    const region = document.createElement("small");
    region.className = "card-region";
    region.textContent = card.region;
    face.append(region);
  }
  if (card.count>1) {
    const count = document.createElement("span");
    count.className = "card-count";
    count.textContent = "×"+card.count;
    face.append(count);
  }
  return face;
}

function animationDelay(ms) {
  return new Promise(resolve=>window.setTimeout(resolve,ms));
}

function animationMotion(node, keyframes, ms) {
  const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : ms;
  return node.animate(keyframes,{duration,easing:"ease-in-out",fill:"both"}).finished;
}

function fromScreenPoint(point, scale) {
  const centerX = innerWidth/2, centerY = innerHeight/2;
  const x = Math.max(12,Math.min(innerWidth-12,point?.x ?? centerX));
  const y = Math.max(12,Math.min(innerHeight-12,point?.y ?? centerY));
  return `translate(${x-centerX}px,${y-centerY}px) scale(${scale})`;
}

function tokenSide(token, owner) {
  const side = document.createElement("span");
  side.className = "replay-token-side";
  if (token) {
    side.append(...tokenFace(token));
  } else {
    const emblem = svg(side,"svg",{viewBox:"-35 -35 70 70","aria-hidden":"true"});
    svg(emblem,"path",{d:clanEmblems.get(owner?.clan),"fill-rule":"evenodd"});
  }
  return side;
}

function updateLiftedOrder(target=liftedOrder) {
  if (target && target.round===current?.round) {
    return mapView?.orderOrigin(target.order, Boolean(liftedOrder));
  }
}

async function animateOrder({event,index,targetPlayer,secret,origin}, overlay) {
  const target = {round:event.round,order:event.order_target};
  const inspecting = event.effect==="scout";
  const revealed = inspecting ? secret : event.removed;
  if (event.round===current?.round) {
    await focusAction(mapView,mapView?.targetPoint(target.order),camera.manual ?? 0);
  }
  if (inspecting) liftedOrder = target;
  const start = updateLiftedOrder(target) || origin;
  const piece = document.createElement("div");
  piece.className = "replay-token";
  piece.style.setProperty("--clan-color",clanColors.get(targetPlayer?.clan));
  const faces = document.createElement("div");
  faces.className = "replay-token-faces";
  faces.append(tokenSide(null,targetPlayer));
  if (revealed) {
    const front = tokenSide(revealed,targetPlayer);
    front.classList.add("replay-token-front");
    faces.append(front);
  }
  piece.append(faces);
  overlay.replaceChildren(piece);
  try {
    await animationMotion(piece,[{transform:fromScreenPoint(start,.32)},{transform:"none"}],550);
    if (revealed) {
      await animationMotion(faces,[{transform:"rotateY(0deg)"},{transform:"rotateY(180deg)"}],430);
    }
    if (inspecting && secret) {
      const notice = document.createElement("div");
      notice.className = "replay-confirm";
      const label = document.createElement("span");
      label.textContent = tokenLabel(secret);
      const confirm = document.createElement("button");
      confirm.type = "button";
      confirm.textContent = "Посмотрел";
      notice.append(label,confirm);
      overlay.append(notice);
      await new Promise(resolve=>{ confirm.onclick=resolve; confirm.focus(); });
      notice.remove();
      request("/table",{action:"scout_seen",room,event:index}).catch(()=>{});
      await animationMotion(faces,[{transform:"rotateY(180deg)"},{transform:"rotateY(0deg)"}],400);
    } else if (inspecting) {
      const expires = performance.now()+15000;
      while (!current?.activity?.[index]?.seen && current?.round===event.round && performance.now()<expires) {
        await animationDelay(250);
      }
    } else {
      await animationDelay(1000);
    }
    const end = updateLiftedOrder(target) || start;
    await animationMotion(piece,[{transform:"none",opacity:1},
      {transform:inspecting ? fromScreenPoint(end,.32) : "translateY(45vh) scale(.5)",opacity:0}],500);
  } finally {
    liftedOrder = null;
    if (target.round===current?.round) mapView?.orderOrigin(target.order);
  }
}

async function playCardAnimations() {
  if (playingCardAnimations || !cardAnimations.length) return;
  playingCardAnimations = true;
  const overlay = el("card-animation");
  try {
    while (cardAnimations.length) {
      const replay = cardAnimations.shift();
      const {event,player} = replay;
      const card = document.createElement("article");
      card.className = "replay-card";
      const details = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = event.card;
      const playedBy = document.createElement("small");
      playedBy.textContent = player.name + (event.region ? " · "+event.region : "");
      const description = document.createElement("p");
      description.textContent = event.description;
      details.append(title,playedBy,description);
      card.append(cardFace({name:event.card,effect:event.effect,region:event.region,count:1}),details);
      overlay.replaceChildren(card);
      overlay.hidden = false;
      const source = [...el("players").children].find(row=>row.dataset.player===event.by)?.getBoundingClientRect();
      const point = source && {x:source.x+source.width/2,y:source.y+source.height/2};
      await animationMotion(card,[{transform:fromScreenPoint(point,.22),opacity:0},{transform:"none",opacity:1}],450);
      await animationDelay(10000);
      await animationMotion(card,[{opacity:1},{opacity:0}],180);
      if (roundReplay) await roundReplay.done;
      if (event.order_target) {
        await animateOrder(replay,overlay);
      } else if (replay.provinceChanges?.length) {
        overlay.replaceChildren();
        if (mapView) await showProvinceChanges(mapView,replay.provinceChanges,camera.manual ?? 0);
      } else if (event.to && event.round===current?.round) {
        await focusAction(mapView,mapView?.provincePoint(event.to),camera.manual ?? 0);
        const point = mapView?.orderOrigin({index:-1,to:event.to,from:""});
        if (point) {
          const highlight = document.createElement("span");
          highlight.className = "replay-province";
          highlight.style.left = point.x+"px";
          highlight.style.top = point.y+"px";
          overlay.replaceChildren(highlight);
          await animationMotion(highlight,[
            {transform:"translate(-50%,-50%) scale(.6)",opacity:1},
            {transform:"translate(-50%,-50%) scale(1.35)",opacity:0},
          ],800);
        }
      }
      if (event.by===current?.me && event.effect==="dark_favors" && current.turn===current.me) {
        const next = current.campaign.cards.find(item=>item.id==="dark_finish");
        if (next && !regionalTargeting) startRegionalTargeting(next);
      }
    }
  } finally {
    overlay.replaceChildren();
    overlay.hidden = true;
    playingCardAnimations = false;
  }
}

function renderGoalDialog(s) {
  const dialog = el("goal-dialog");
  if (s.phase!=="playing" || s.stage!=="goals" || s.me!==s.turn || !s.campaign?.goals?.length) {
    if (dialog.open) dialog.close();
    return;
  }
  const options = el("goal-options");
  options.replaceChildren();
  for (const goal of s.campaign.goals) {
    help(`${goal.name} · +${goal.points}. ${goal.description}`,options);
    button("Выбрать «"+goal.name+"»","move",{goal:goal.id},options);
  }
  if (!dialog.open) dialog.showModal();
}

function cardPlay(s, card) {
  if (card.wizard) {
    const phase = card.stage==="upkeep" ? "в перегруппировке" : "при размещении жетонов";
    const reason = s.phase!=="playing" || s.stage!==card.stage || s.me!==s.turn || !s.players[s.me]?.active
      ? `Карту можно использовать в свой ход ${phase}.`
      : !card.playable ? "Сначала завершите розыгрыш карты пустыни." : "";
    return {reason};
  }
  const effect = card.effect || card.id;
  const swap = ["supply","first_player"].includes(effect);
  const temporaryDefense = effect==="ward";
  const province = temporaryDefense || ["fortify","honor"].includes(effect);
  let field;
  let options = [];
  if (effect==="scout" || effect==="shugenja") {
    field = "card_order";
    options=s.campaign.scout_options.map(order=>
      [String(order.index),s.players[order.by].clan+" → "+s.board[order.to].name]);
  } else if (swap) {
    field = "token";
    options=(s.hand || []).filter(t=>t.id!=="blank").map(t=>[t.id,tokenLabel(t)]);
  } else if (province) {
    field = "card_target";
    options=Object.entries(s.board).filter(([id,p])=>p.owner===s.me && !p.special &&
      (!temporaryDefense || !s.campaign.wards[id]) && (effect!=="honor" || p.honor>0)).map(([id,p])=>[id,p.name]);
  }
  const reason = s.phase!=="playing" || s.stage!=="orders" || s.me!==s.turn || !s.players[s.me]?.active
    ? "Карту можно использовать в свой ход при размещении жетонов."
    : s.campaign?.pending_card ? "Сначала завершите розыгрыш карты пустыни."
    : !card.playable ? "Карта пока недоступна." : field && !options.length ? "Сейчас для карты нет подходящей цели." : "";
  return {card,field,options,reason};
}

const cardTargetPrompts = {
  card_target:"Выберите провинцию на карте",
  card_order:"Выберите чужую фишку на карте",
  token:"Выберите жетон в руке",
};

function showCardTargeting(s, cardId=cardTargeting?.card.id) {
  const card = s.campaign?.cards?.find(item=>item.id===cardId);
  const play = card && cardPlay(s,card);
  cardTargeting = play?.field && !play.reason ? play : null;
  const prompt = cardTargeting && `${card.name}. ${cardTargetPrompts[cardTargeting.field]}.`;
  renderCardTargets(cardTargeting?.field,cardTargeting?.options,prompt,playCardOnTarget);
}

function renderCardTargets(field, options=[], prompt, pick, listOptions=[]) {
  el("card-targeting").hidden = !prompt;
  el("card-target-prompt").textContent = prompt || "";
  if (prompt) document.body.dataset.cardTarget = field || "list";
  else delete document.body.dataset.cardTarget;
  const list = el("card-step-options");
  const choose = el("card-step-pick");
  list.hidden = choose.hidden = !listOptions.length;
  if (listOptions.length) {
    const selected = list.value;
    list.replaceChildren(...listOptions.map(([id,label])=>new Option(label,id)));
    if (listOptions.some(([id])=>id===selected)) list.value = selected;
    choose.onclick = ()=>pick(list.value);
  }
  const targets = new Map(options);
  mapView?.showCardTargets(field,targets,pick);
  for (const token of el("hand-tokens").querySelectorAll(".hand-token")) {
    const eligible = field==="token" && targets.has(token.dataset.tokenId);
    token.classList.toggle("hand-card-target",eligible);
    token.inert = field==="token" && !eligible;
    token.disabled = eligible ? false : token.dataset.disabled==="true";
  }
}

function stopCardTargeting() {
  const id = (regionalTargeting || cardTargeting)?.card.id;
  regionalTargeting = null;
  showCardTargeting(current,null);
  [...el("hand-cards").children].find(item=>item.dataset.cardId===id)?.focus();
}

function validRegionalTurn(wizard, state) {
  return state.phase==="playing" && state.me===state.turn &&
    state.round===wizard.request.step[0] && state.stage===wizard.request.step[1] &&
    state.remaining[state.me]===wizard.request.step[2] &&
    (state.orders_revision ?? 0)===wizard.request.orders_revision;
}

function showRegionalTargeting() {
  const wizard = regionalTargeting;
  const step = wizard.step;
  const field = {province:"card_target",order:"card_order",hand:"token",placement:"card_placement"}[step?.kind];
  const options = step?.options || [];
  const list = !field || !mapView || wizard.card.effect==="dark_finish" ? options :
    options.filter(([id])=>id==="-" || id.startsWith("recovered:"));
  const message = wizard.error || (wizard.loading ? "Загрузка целей…" :
    step?.prompt + (options.length ? "" : " · Нет доступных целей"));
  renderCardTargets(field,options,`${wizard.card.name} · ${message}`,pickRegionalTarget,list);
}

async function loadRegionalStep(wizard) {
  wizard.loading = true;
  showRegionalTargeting();
  try {
    const {step} = await request("/table",{...wizard.request,selections:wizard.selections});
    if (regionalTargeting!==wizard) return;
    if (!validRegionalTurn(wizard,current)) {
      stopCardTargeting();
      return;
    }
    if (step) {
      wizard.step = step;
    } else {
      const {card,step:turn,orders_revision} = wizard.request;
      stopCardTargeting();
      await refresh("move",{card,step:turn,orders_revision,selections:wizard.selections});
    }
  } catch (error) {
    wizard.step = null;
    wizard.error = error.message;
  } finally {
    wizard.loading = false;
    if (regionalTargeting===wizard) showRegionalTargeting();
  }
}

function startRegionalTargeting(card) {
  cancelTokenDrag?.();
  regionalTargeting = {card,selections:[],request:tableRequest("card_options",{card:card.id})};
  loadRegionalStep(regionalTargeting);
  el("cancel-card-target").focus();
}

function pickRegionalTarget(value) {
  const wizard = regionalTargeting;
  if (!wizard || wizard.loading || !wizard.step?.options.some(([id])=>id===value)) return;
  if (busy && (inFlight!=="view" || queuedAction)) return;
  wizard.selections.push(value);
  wizard.step = null;
  loadRegionalStep(wizard);
}

function playCardOnTarget(value) {
  if (!cardTargeting || !cardTargeting.options.some(([id])=>id===value)) return;
  if (busy && (inFlight!=="view" || queuedAction)) return;
  const {card,field} = cardTargeting;
  showCardTargeting(current,null);
  refresh("move",{card:card.id,[field]:field==="card_order" ? Number(value) : value});
}

function updateCardDialog(s) {
  const dialog = el("card-dialog");
  const card = s.campaign?.cards?.find(item=>item.id===activeCard);
  if (!card || !s.players[s.me]?.active) {
    dialog.close();
    return;
  }
  el("card-title").textContent = card.name;
  el("card-preview").replaceChildren(cardFace({...card,count:1}));
  el("card-description").textContent = card.description;
  const target = el("card-target");
  const submit = el("use-card");
  const {field,options,reason} = cardPlay(s,card);
  const useList = field && !mapView && options.length;
  el("card-target-field").hidden = !useList;
  if (useList) {
    el("card-target-label").textContent = cardTargetPrompts[field];
    target.replaceChildren(...options.map(([id,label])=>new Option(label,id)));
  }
  el("card-status").textContent = reason;
  submit.disabled = Boolean(reason);
  submit.onclick = () => {
    if (busy && (inFlight!=="view" || queuedAction)) return;
    if (card.wizard) {
      dialog.close();
      startRegionalTargeting(card);
      return;
    }
    if (field && mapView) {
      cancelTokenDrag?.();
      dialog.close();
      showCardTargeting(current,card.id);
      el("cancel-card-target").focus();
      return;
    }
    const extra = {card:card.id};
    if (field) extra[field] = field==="card_order" ? Number(target.value) : target.value;
    submit.disabled = true;
    refresh("move",extra);
  };
}

function tokenLabel(token) {
  return token.unit+(token.power ? " · "+token.power : "");
}

function enableTokenDrag(control,token,view) {
  const discard = el("discard-target");
  const placingControl = token.id==="setup";
  let start;
  let ghost;
  const place = spot=>{
    if (spot.bluff && !confirm("Жетон здесь не сработает. Поставить его для блефа?")) return;
    refresh("move",{
      token:token.id,to:spot.to,placement:spot.placement,bless_order:spot.bless_order,as_bluff:spot.bluff,
    });
  };
  const clear = () => {
    start = undefined;
    if (!ghost) return;
    ghost.remove();
    ghost = undefined;
    control.classList.remove("token-dragging");
    discard.hidden = true;
    discard.classList.remove("discard-active");
    view.showDropTargets(null);
    syncOrderPreview?.();
    cancelTokenDrag = undefined;
  };
  control.onpointerdown = event=>{
    if (cardTargeting || regionalTargeting || !event.isPrimary || event.button!==0) return;
    if (mapCamera?.stopFlight()) camera.manual = (camera.manual ?? 0)+1;
    cancelTokenDrag?.();
    start = {x:event.clientX,y:event.clientY};
    control.setPointerCapture(event.pointerId);
  };
  control.onpointermove = event=>{
    if (!event.isPrimary || !start) return;
    if (!ghost && Math.hypot(event.clientX-start.x,event.clientY-start.y)<5) return;
    if (!ghost) {
      ghost = document.createElement("span");
      ghost.className = "token-ghost";
      ghost.style.setProperty("--token-color",control.style.getPropertyValue("--token-color"));
      ghost.append(...tokenFace(token));
      document.body.append(ghost);
      control.classList.add("token-dragging");
      discard.hidden = placingControl;
      view.showDropTargets(token);
      cancelTokenDrag = clear;
    }
    ghost.style.transform = `translate(${event.clientX}px,${event.clientY}px) translate(-50%,-50%)`;
    discard.classList.toggle("discard-active",!discard.hidden && document.elementFromPoint(event.clientX,event.clientY)===discard);
    view.dropAt(event.clientX,event.clientY,token);
  };
  control.onpointerup = event=>{
    if (!event.isPrimary || !start) return;
    const releasedInDiscard = ghost && !discard.hidden && document.elementFromPoint(event.clientX,event.clientY)===discard;
    const moved = Boolean(ghost);
    const spot = ghost && !releasedInDiscard && view.dropAt(event.clientX,event.clientY,token);
    clear();
    if (releasedInDiscard) {
      refresh("move",{token:token.id,discard:true});
      return;
    }
    if (!spot) {
      if (moved) el("hand-status").textContent = "Жетон остался в руке.";
      return;
    }
    place(spot);
  };
  control.onpointercancel = control.onlostpointercapture = clear;
  control.onclick = event=>{
    if (event.detail!==0) return;
    cancelTokenDrag?.();
    const finish = ()=>{
      view.showDropTargets(null);
      syncOrderPreview?.();
      cancelTokenDrag = undefined;
      control.focus();
    };
    const first = view.showDropTargets(token,{place:spot=>{finish();place(spot);},cancel:finish});
    if (!first) return;
    cancelTokenDrag = finish;
    first.focus();
  };
}

function renderHand(s) {
  const visible = s.phase==="playing" && s.players[s.me]?.active && Boolean(s.campaign || s.hand);
  el("game-hand").hidden = !visible;
  if (!visible) return;
  const cardInteractors = (s.campaign?.cards || []).map(card=>{
    const item = document.createElement("button");
    item.type = "button";
    item.className = "hand-card";
    item.dataset.cardId = card.id;
    const label = card.name+(card.region ? " · "+card.region : "")+(card.count>1 ? " ×"+card.count : "");
    item.setAttribute("aria-label",label);
    item.title = label;
    item.append(cardFace(card));
    item.setAttribute("aria-haspopup","dialog");
    item.onclick = ()=>{
      activeCard = card.id;
      updateCardDialog(current);
      el("card-dialog").showModal();
    };
    return item;
  });
  const canAct = s.turn===s.me && ["setup","orders"].includes(s.stage) && !s.campaign?.pending_card;
  const hand = s.stage==="setup" && mapView ? [{id:"setup",unit:"Контроль"}] : s.hand || [];
  const tokenInteractors = hand.map(token=>{
    const item = document.createElement("button");
    item.type = "button";
    item.className = "hand-token";
    item.dataset.tokenId = token.id;
    item.setAttribute("aria-label",tokenLabel(token));
    item.title = tokenLabel(token);
    item.append(...tokenFace(token));
    item.style.setProperty("--token-color",clanColors.get(s.players[s.me].clan));
    const bluffBlocked = token.id==="blank" && s.campaign?.bluff_blocked;
    item.disabled = !canAct || Boolean(bluffBlocked);
    item.dataset.disabled = String(item.disabled);
    if (bluffBlocked) item.title = "В этом раунде соперник запретил ваш жетон блефа.";
    item.onclick = ()=>selectOrderToken?.(token.id);
    if (canAct && mapView) enableTokenDrag(item,token,mapView);
    return item;
  });
  if (s.stage==="orders" && canAct && mapView && s.ronin?.includes(s.me)) {
    const skip = document.createElement("button");
    skip.type = "button";
    skip.textContent = "Пропустить";
    skip.onclick = ()=>refresh("move",{unit:"Пропуск"});
    tokenInteractors.push(skip);
  }
  el("hand-cards").replaceChildren(...cardInteractors);
  el("hand-tokens").replaceChildren(...tokenInteractors);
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
      p.special || s.players[p.owner]?.clan || "Свободна", `Честь ${p.honor} · защита ${p.defense}`,
      ...orders.map(o => s.players[o.by].clan + " · " + (o.unit || "закрытый приказ") + (o.from ? " ← " + (o.from === "sea" ? "море" : Number(o.from)+1) : ""))].filter(Boolean).join("\n");
    grid.append(tile);
  }
  panel.append(grid);
}

function renderTurn(s,provinces) {
  const ronin = s.ronin?.includes(s.me);
  const placing = s.stage==="orders";
  let placement;
  let blessing;
  let submit;
  const hint = help("");
  hint.setAttribute("role","status");
  if (s.stage==="setup") {
    hint.textContent="Пустынные земли доступны после стартовой расстановки.";
    hint.classList.add("unavailable");
  }
  const refreshPreview = (preferEffective = false) => {
    const to = choices.to;
    if (!to || s.stage==="setup") {
      if (submit) submit.disabled=!to;
      return;
    }
    const token = s.hand?.find(entry=>entry.id===choices.token);
    const unit = s.hand ? token?.unit : choices.unit;
    const skipping = choices.token==="skip" || unit==="Пропуск";
    const blessingSelected = unit==="Благословение";
    const cannotUse = ronin && ["Погром","Дипломатия"].includes(unit);
    const slots = s.placements?.[to] || {};
    placement.parentElement.hidden = skipping || blessingSelected || cannotUse;
    blessing.parentElement.hidden = !blessingSelected;
    if (blessingSelected) {
      fillSelect(blessing,"bless_order",s.orders.flatMap((order,index)=>
        order.to===to && order.by===s.me && ["Армия","Флот","Синоби"].includes(order.unit) && !order.bonus
        ? [[String(index),`${order.unit} ${order.power} · №${index+1}`]] : []));
    } else if (!placement.parentElement.hidden) {
      const options = Object.keys(slots).map(id=>{
        const label = id==="center" ? "Центр провинции" : id==="sea" ? "Прибрежная граница" :
          "Граница со стороны «"+(s.board[id].name || "№"+(Number(id)+1))+"»";
        const effective = slots[id].includes(unit);
        return {id,effective,label:unit==="Блеф" || effective ? label : label+" · для блефа"};
      });
      options.sort((a,b)=>Number(b.effective)-Number(a.effective));
      if (preferEffective) choices.placement = options[0]?.id;
      fillSelect(placement,"placement",options.map(({id,label})=>[id,label]));
    }
    const selected = slots[choices.placement];
    let reason = "";
    if (cannotUse) reason = "Ронину этот жетон недоступен.";
    else if (blessingSelected && !choices.bless_order) reason = "В этой провинции нет вашего приказа, который можно благословить.";
    else if (!skipping && !blessingSelected && !selected) reason = "Здесь нет подходящего места для жетона.";
    const canPlace = Boolean(unit && !reason && !blessingSelected && !skipping);
    const bluff = canPlace && !selected.includes(unit);
    hint.textContent = reason || (bluff ? "Жетон здесь не сработает. Вы можете поставить его только для блефа." : "");
    hint.hidden = !hint.textContent;
    hint.classList.toggle("unavailable",Boolean(reason || bluff));
    submit.disabled = !(skipping || Boolean(unit && !reason));
    submit.textContent = skipping ? "Пропустить ход" : bluff ? "Поставить для блефа" : "Подтвердить приказ";
    submit.onclick = () => refresh("move",{as_bluff:bluff});
  };
  const choicesOnMap = provinces.filter(([id]) =>
    s.stage==="setup" ? !s.board[id].owner && !s.board[id].desert : !s.board[id].special);
  select("to","Целевая провинция",choicesOnMap,()=>refreshPreview(true));
  if (placing) {
    if (s.hand) {
      const tokens=s.hand.map(t=>[t.id,t.unit+(t.power?" · "+t.power:"")]);
      if (ronin) tokens.push(["skip","Пропустить оставшиеся ходы"]);
      const input = select("token","Жетон из руки",tokens,()=>refreshPreview(true));
      selectOrderToken = id=>{
        input.value = id;
        input.onchange();
      };
    } else {
      select("unit","Жетон из вашей руки",(ronin?[...s.units,"Пропуск"]:s.units).map(u=>[u,u]),()=>refreshPreview(true));
      select("power","Сила боевого жетона",Array.from("123456",n=>[n,n]));
    }
    placement=select("placement","Куда положить жетон",[],refreshPreview);
    blessing=select("bless_order","Какой приказ усилить",[],refreshPreview);
  }
  submit=button(s.stage==="setup" ? "Занять провинцию" : "Подтвердить приказ","move");
  if (s.stage==="orders" && s.hand) button("Сбросить жетон","move",{discard:true});
  syncOrderPreview = refreshPreview;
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

function button(label, action, extra, parent=el("actions")) {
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
  parent.append(node);
  return node;
}

function tableRequest(action, extra) {
  const step = current?.remaining && [current.round,current.stage,current.remaining[current.me]];
  const unit = current?.hand ? choices.token==="skip" ? "Пропуск" : undefined : choices.unit;
  const blessing = current?.hand?.find(t=>t.id===choices.token)?.unit==="Благословение" || unit==="Благословение";
  const blessOrder = blessing && choices.bless_order ? Number(choices.bless_order) : undefined;
  return {...choices, unit, power:Number(choices.power), bless_order:blessOrder,
    orders_revision:current?.orders_revision ?? 0, action, room, step, ...extra};
}

function renderPlayers(s) {
  const rows = Object.entries(s.players).map(([id,p])=>({
    id,name:p.name, clan:p.clan, own:id===s.me, turn:s.phase==="playing" && id===s.turn,
    first:s.phase==="playing" && ["upkeep","orders"].includes(s.stage) && id===s.first,
    hand:s.phase==="playing" && s.campaign?.public_hands?.[id],
    status:p.active ? s.now-p.seen>15 ? "Нет связи" : "На связи" : "Покинул партию",
  }));
  const key = JSON.stringify(rows);
  if (key===playerListKey) return;
  playerListKey = key;
  const items = rows.map(player=>{
    const row = document.createElement("li");
    row.dataset.player = player.id;
    if (player.turn) row.setAttribute("aria-current","true");
    const avatar = document.createElement("span");
    avatar.className = "player-avatar";
    avatar.setAttribute("aria-hidden","true");
    avatar.textContent = playerInitial(player.name);
    avatar.style.setProperty("--clan-color",clanColors.get(player.clan));
    const portrait = document.createElement("span");
    portrait.className = "player-portrait";
    portrait.append(avatar);
    if (player.first) {
      const initiative = document.createElement("span");
      initiative.className = "first-player-badge";
      initiative.setAttribute("role","img");
      initiative.setAttribute("aria-label","Первый игрок раунда");
      initiative.title = "Первый игрок раунда";
      initiative.textContent = "1";
      portrait.append(initiative);
    }
    const info = document.createElement("div");
    info.className = "player-info";
    const name = document.createElement("strong");
    name.textContent = player.name + (player.own ? " · вы" : "");
    const clan = document.createElement("button");
    clan.type = "button";
    clan.className = "player-clan";
    clan.setAttribute("aria-haspopup","dialog");
    clan.setAttribute("aria-label","Открыть ширму клана "+player.clan);
    clan.title = player.clan+" · открыть ширму";
    clan.style.setProperty("--clan-color",clanColors.get(player.clan));
    const emblem = svg(clan,"svg",{viewBox:"-35 -35 70 70","aria-hidden":"true"});
    svg(emblem,"path",{d:clanEmblems.get(player.clan), "fill-rule":"evenodd"});
    clan.onclick = () => openGuide(player.clan);
    const clanName = document.createElement("small");
    clanName.className = "player-clan-name";
    clanName.textContent = player.clan;
    info.append(name,clanName);
    if (player.hand) {
      const {scout,shugenja,regions} = player.hand;
      const cards = [["Разведка",scout],["Сюгэндзю",shugenja],
        ...Object.entries(regions).map(([region,count])=>["Карта · "+region,count])];
      const summary = document.createElement("small");
      summary.className = "player-cards";
      for (const [label,count] of cards) {
        if (!count) continue;
        const card = document.createElement("span");
        card.textContent = label+" ×"+count;
        summary.append(card);
      }
      if (summary.childElementCount) info.append(summary);
    }
    if (player.status!=="На связи") {
      const status = document.createElement("small");
      status.textContent = player.status;
      info.append(status);
    }
    row.append(portrait,info,clan);
    return row;
  });
  el("players").replaceChildren(...items);
}

async function refresh(action = "view", extra, body = tableRequest(action,extra)) {
  if (busy) {
    if (action!=="view" && inFlight==="view" && !queuedAction) queuedAction={action,body};
    return;
  }
  busy = true;
  inFlight = action;
  const playedCard = body.card && current?.campaign?.cards?.find(card=>card.id===body.card);
  try {
    const s = await request("/table",body);
    const previous = current;
    if (disconnected) el("error").textContent = "";
    disconnected = false;
    current = s;
    const seated = s.players[s.me]?.active;
    const active = Object.values(s.players).filter(p => p.active);
    const phases = {waiting:"Набор игроков", playing:"Стол закрыт для новых игроков", finished:"Стол завершён"};
    const status = phases[s.phase] + " · " + (seated ? "Вы за столом" : "Вы наблюдаете");
    if (el("status").textContent!==status) el("status").textContent = status;
    renderTurnIndicator(s);
    renderPlayers(s);
    const events = updateRecentActivity(s);
    const {now,players,...game} = s;
    const nextKey = JSON.stringify([game,Object.entries(players).map(([id,{seen,...player}])=>[id,player])]);
    if (nextKey===renderKey && action==="view") return;
    renderKey = nextKey;
    cancelTokenDrag?.();
    if (el("clan-screen").open && !el("clans-content").hidden) updateClanScreen(s);
    el("actions").replaceChildren();
    if (s.phase === "waiting" && !seated && active.length < 5) {
      select("clan","Свободный клан",s.clans.filter(c => !active.some(p => p.clan === c)).map(c => [c,c]));
      button("Занять место", "join");
    }
    if (!roundReplay) {
      const settled = s.history?.length>(previous?.history?.length ?? 0) && previous ? s.history.at(-1) : null;
      const before = settled?.orders.length ? previous.board :
        Object.fromEntries(provinceChanges(previous,s,settled).map(({id})=>[id,previous.board[id]]));
      renderBoard(s,before);
      updateLiftedOrder();
      playTableFeedback(previous,s,events,settled).catch(error=>{ el("error").textContent=error.message; });
    }
    renderHand(s);
    if (cardTargeting) showCardTargeting(s);
    if (regionalTargeting) {
      if (validRegionalTurn(regionalTargeting,s)) showRegionalTargeting();
      else stopCardTargeting();
    }
    renderGoalDialog(s);
    if (el("history-dialog").open) renderHistory(s);
    if (action==="move" && body.card) {
      if (body.card===activeCard) el("card-dialog").close();
      const scout = s.campaign?.scouted?.at(-1);
      if (playedCard?.effect==="first_player" && scout) appendActivityToast(scoutResult(s,scout));
      if (playedCard?.effect==="spies" && s.campaign?.spy) {
        appendActivityToast(s.campaign.spy.tokens.map(tokenLabel).join(", "));
      }
    }
    playCardAnimations().catch(error=>{ el("error").textContent = error.message; });
    if (el("card-dialog").open) updateCardDialog(s);
    if (s.phase === "waiting" && active.length >= 2 && s.host === s.me) button("Начать", "start");
    const leave = el("leave-table");
    leave.replaceChildren();
    if (seated) button("Покинуть стол","leave",undefined,leave);
    else if (action==="leave" && el("table-settings").open) el("table-settings").close();
    if (s.phase === "finished" && !roundReplay) button("Новая комната", "create");
    el("error").textContent = "";
  } catch (e) {
    disconnected = !e.status || e.status >= 500;
    if (disconnected) {
      el("status").textContent = "Нет связи с сервером. Повторяем подключение…";
      if (!el("turn-indicator").hidden) el("turn-detail").textContent = "Переподключение…";
    }
    el("error").textContent = e.message;
    if (body.card && el("card-dialog").open) {
      updateCardDialog(current);
      el("card-status").textContent = e.message;
    }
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

el("cancel-card-target").onclick = stopCardTargeting;
document.addEventListener("keydown",event=>{
  if (event.key!=="Escape" || !(cardTargeting || regionalTargeting)) return;
  event.preventDefault();
  stopCardTargeting();
});
el("hand-tokens").addEventListener("click",event=>{
  const regionalHand = regionalTargeting?.step?.kind==="hand";
  if (!regionalHand && cardTargeting?.field!=="token") return;
  event.stopPropagation();
  const token = event.target.closest(".hand-token");
  if (token) (regionalHand ? pickRegionalTarget : playCardOnTarget)(token.dataset.tokenId);
},true);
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
