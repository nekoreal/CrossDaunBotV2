import {provinces,regions,landBorders,coastSlots} from './map-data.mjs';
import {tokenArtUrl,tokenTile} from './token-art.mjs';
import {drawProvinceBadge,element as add,emblems,provinceBadgeBounds} from './board-symbols.mjs';
import {drawMapTerrain} from './map-terrain.mjs';

const ns = 'http://www.w3.org/2000/svg';
const points = new Map(provinces.map(p => [String(p.id),p]));
const clanColors = new Map(Object.values(regions));
const clanRegions = new Map(Object.entries(regions).filter(([id])=>emblems[id])
  .map(([id,[clan]])=>[clan,id]));
const landPoints = new Map(landBorders.flatMap(([a,b,x,y])=>[[a+":"+b,[x,y]],[b+":"+a,[x,y]]]));
const shorePoints = new Map(coastSlots.map(([id,x,y])=>[String(id),[x,y]]));

function borderPoint(from,to) {
  return from==="sea" ? shorePoints.get(to) : landPoints.get(from+":"+to);
}

export function createTableMap(state, pick, selected, beforeBoard) {
  const root = document.createElementNS(ns,'svg');
  root.setAttribute('viewBox','0 0 1536 1024');
  root.setAttribute('class','game-map');
  root.setAttribute('role','group');
  root.setAttribute('aria-label','Поле партии');
  const defs = add(root,'defs',{});
  const tokenClip = add(defs,'clipPath',{id:'map-token-art-clip'});
  add(tokenClip,'circle',{cx:.5,cy:.5,r:.5});
  drawMapTerrain(root);
  const labels = add(root,'g',{'aria-hidden':'true','pointer-events':'none'});
  const tokens = add(root,'g',{'aria-hidden':'true','pointer-events':'none'});
  const hits = add(root,'g',{});
  const targets = new Map();
  const badges = new Map();
  function showProvince(id,p=state.board[id]) {
    const point = points.get(id);
    const owner = state.players[p.owner];
    const region = clanRegions.get(owner?.clan) || point.region;
    const color = regions[region][1];
    badges.get(id)?.remove();
    drawProvinceBadge(labels,point,p,owner,region,color);
    badges.set(id,labels.lastElementChild);
    const control = owner ? `${owner.name}, клан ${owner.clan}` : 'свободна';
    const status = p.special ? `, ${p.special}` : '';
    const summary = `${p.name}, ${control}${status}, честь ${p.honor}, защита ${p.defense}`;
    const hit = targets.get(id);
    hit.setAttribute('aria-label',summary);
    hit.firstElementChild.textContent=summary;
  }
  for (const id of Object.keys(state.board)) {
    const hit = add(hits,'rect',{...provinceBadgeBounds(points.get(id)),class:'map-hit',role:'button',tabindex:0});
    hit.onclick=()=>pick(id);
    hit.onkeydown=event=>{
      if (event.key==='Enter'||event.key===' ') {event.preventDefault();pick(id);}
    };
    add(hit,'title',{});
    targets.set(id,hit);
    showProvince(id,beforeBoard?.[id]);
  }
  const centerCounts = new Map();
  const orderGroups = state.orders.map(()=>{
    return add(tokens,'g',{});
  });
  const orderPoints = state.orders.map((order,index)=>drawOrder(orderGroups[index],order,state.players[order.by]?.clan,centerCounts));
  const preview = add(root,'g',{'aria-hidden':'true','pointer-events':'none'});
  const feedback = add(root,'g',{'aria-hidden':'true','pointer-events':'none',class:'map-feedback'});
  const dropTargets = add(root,'g',{'aria-hidden':'true'});
  const cardTargets = add(root,'g',{'aria-label':'Доступные цели карты','role':'group'});
  let spots = [];
  const update = (to, order) => {
    for (const [id,hit] of targets) hit.setAttribute('aria-pressed',String(id===to));
    preview.replaceChildren();
    if (order && to) drawOrder(preview,order,'',new Map(centerCounts));
  };
  function showCardTargets(field, options, pickTarget) {
    cardTargets.replaceChildren();
    for (const hit of targets.values()) {
      hit.setAttribute('tabindex',field ? '-1' : '0');
    }
    hits.style.pointerEvents = field ? 'none' : '';
    if (!['card_target','card_order','card_placement'].includes(field)) return;
    for (const [id,label] of options) {
      const province = field==='card_target' ? points.get(id) : null;
      let point = field==='card_order' ? orderPoints[Number(id)] : null;
      if (field==='card_placement') {
        const [to,from] = id.split('|');
        const destination = points.get(to);
        point = from==='center' ? [destination.x,destination.y] : borderPoint(from,to);
        if (point && options.has(from+'|'+to)) {
          const dx = destination.x-point[0], dy = destination.y-point[1];
          const length = Math.hypot(dx,dy) || 1;
          point = [point[0]+22*dx/length,point[1]+22*dy/length];
        }
      }
      if (!province && !point) continue;
      const bounds = province ? provinceBadgeBounds(province) : {cx:point[0],cy:point[1],r:26};
      const target = add(cardTargets,province ? 'rect' : 'circle',{
        ...bounds,
        class:'card-map-target','data-card-target':id,role:'button',tabindex:0,'aria-label':label,
      });
      add(target,'title').textContent=label;
      target.onclick=()=>pickTarget(id);
      target.onkeydown=event=>{
        if (event.key!=='Enter' && event.key!==' ') return;
        event.preventDefault();
        pickTarget(id);
      };
    }
  }
  function showDropTargets(token, keyboard) {
    dropTargets.replaceChildren();
    dropTargets.setAttribute("aria-hidden",String(!keyboard));
    spots = [];
    if (!token) return;
    if (token.id==="setup") {
      for (const [to,p] of Object.entries(state.board)) {
        const {x,y} = points.get(to);
        if (!p.owner && !p.desert) spots.push({to,point:[x,y],bluff:false});
      }
    } else if (state.ronin?.includes(state.me) && ["Погром","Дипломатия"].includes(token.unit)) {
      return;
    } else if (token.unit==="Благословение") {
      state.orders.forEach((order,index)=>{
        if (order.by===state.me && ["Армия","Флот","Синоби"].includes(order.unit) && !order.bonus && !order.faceup && orderPoints[index]) {
          spots.push({to:order.to,from:order.from,bless_order:index,point:orderPoints[index],bluff:false});
        }
      });
    } else {
      for (const [to,slots] of Object.entries(state.placements || {})) {
        for (const [placement,units] of Object.entries(slots)) {
          const province = points.get(to);
          const from = placement==="center" ? "" : placement;
          let point = from ? borderPoint(from,to) : [province.x,province.y];
          if (!point) continue;
          if (from && from!=="sea" && state.placements?.[from]?.[to]) {
            const dx = province.x-point[0], dy = province.y-point[1];
            const length = Math.hypot(dx,dy) || 1;
            point = [point[0]+22*dx/length,point[1]+22*dy/length];
          }
          spots.push({to,from,placement,point,bluff:!units.includes(token.unit)});
        }
      }
    }
    const pixelScale = root.getScreenCTM()?.a || 1;
    let firstTarget;
    for (const [index,spot] of spots.entries()) {
      const {point:[x,y],bluff,from,to} = spot;
      const radius = Math.max(14,Math.min(23,(from ? 22 : 29)*pixelScale))/pixelScale;
      const circle = add(dropTargets,'circle',{cx:x,cy:y,r:radius,class:'drop-target'+(bluff ? ' drop-bluff' : ''),'data-drop':index});
      spot.element = circle;
      if (bluff) {
        add(dropTargets,'text',{x,y:y+7,class:'drop-symbol','pointer-events':'none'}).textContent='?';
      }
      if (keyboard) {
        circle.setAttribute("role","button");
        circle.setAttribute("tabindex","0");
        circle.setAttribute("aria-label",`${state.board[to].name}${from ? " · граница" : ""}${bluff ? " · блеф" : ""}`);
        circle.onkeydown = event=>{
          if (event.key==="Escape") keyboard.cancel();
          else if (event.key==="Enter" || event.key===" ") {
            event.preventDefault();
            keyboard.place(spot);
          }
        };
        circle.onfocus=()=>update(to,{...spot,unit:token.unit,power:token.power});
        if (!firstTarget || (!bluff && firstTarget.bluff)) firstTarget = spot;
      }
    }
    return firstTarget?.element;
  }
  function dropAt(x,y,token) {
    const hit = document.elementFromPoint(x,y);
    let spot;
    const matrix = root.getScreenCTM();
    if (matrix && hit && dropTargets.contains(hit)) {
      const point = new DOMPoint(x,y).matrixTransform(matrix.inverse());
      let closest = Infinity;
      for (const option of spots) {
        const distance = Math.hypot(point.x-option.point[0],point.y-option.point[1]);
        if (distance<closest && distance<=option.element.r.baseVal.value) {
          spot=option;
          closest=distance;
        }
      }
    }
    dropTargets.querySelector(".drop-active")?.classList.remove("drop-active");
    if (spot) spot.element.classList.add("drop-active");
    update(spot?.to,spot && {...spot,unit:token.unit,power:token.power});
    return spot;
  }
  function orderPoint(target) {
    const order = state.orders[target.index];
    return order && order.by===target.by && order.to===target.to && order.from===target.from ?
      orderPoints[target.index] : undefined;
  }
  function provincePoint(id) {
    const province = points.get(id);
    return province && (province.badgePosition || [province.x,province.y]);
  }
  function targetPoint(target) {
    return orderPoint(target) || borderPoint(target.from,target.to) || provincePoint(target.to);
  }
  function orderOrigin(target, lift=false) {
    const matches = orderPoint(target);
    for (const [index,group] of orderGroups.entries()) {
      group.style.visibility = lift && matches && index===target.index ? 'hidden' : '';
    }
    const point = targetPoint(target);
    const matrix = root.getScreenCTM();
    return point && matrix ? new DOMPoint(...point).matrixTransform(matrix) : undefined;
  }
  function prepareOrderFeedback(event) {
    if (event.round!==state.round || !["order","bless"].includes(event.kind)) return;
    const {order_index:index} = event;
    const point = orderPoint({index,by:event.by,to:event.to,from:event.origin});
    if (!point) return;
    const [x,y] = point;
    const color = clanColors.get(state.players[event.by]?.clan);
    const blessed = event.kind==="bless";
    const group = orderGroups[index];
    const affected = blessed ? group.querySelector('.order-bonus') : group;
    affected?.classList.add('map-pending');
    return {point, play() {
      affected?.classList.remove('map-pending');
      if (!blessed) group.classList.add("map-order-arrival");
      const ring = add(feedback,'circle',{cx:x+(blessed ? 20 : 0),cy:y-(blessed ? 20 : 0),
        r:blessed ? 14 : 22,stroke:blessed ? '#f5ce70' : color,class:'map-order-impact'});
      ring.addEventListener("animationend",()=>ring.remove(),{once:true});
    }};
  }
  function prepareRoundReplay(orders, events, round) {
    tokens.classList.add('map-pending');
    const replay = add(feedback,'g',{class:'map-reveal'});
    const slots = new Map(), backSlots = new Map();
    const pieces = orders.map((order,index)=>{
      const clan = state.players[order.by]?.clan;
      const piece = add(replay,'g',{class:'map-reveal-piece'});
      if (order.faceup) piece.classList.add('already-open');
      const back = add(piece,'g',{class:'map-reveal-back'});
      const front = add(piece,'g',{class:'map-reveal-front'});
      const point = drawOrder(back,{...order,unit:undefined,power:undefined},clan,backSlots);
      drawOrder(front,order,clan,slots);
      const justPlaced = events.some(event=>event.kind==='order' && event.round===round &&
        event.order_index===index && event.by===order.by && event.to===order.to && event.origin===order.from);
      if (justPlaced) piece.classList.add('map-pending');
      return {point, justPlaced, reveal() {
        piece.classList.add('is-revealed');
      }, arrive() {
        piece.classList.remove('map-pending');
        piece.classList.add('map-order-arrival');
      }};
    });
    return {pieces,clear:()=>{ replay.remove();tokens.classList.remove('map-pending'); }};
  }
  function playProvinceFeedback(changes) {
    for (const change of changes) {
      const point = points.get(change.id);
      if (!point) continue;
      const [x,y] = point.badgePosition || [point.x,point.y];
      const group = add(feedback,'g',{transform:`translate(${x} ${y})`});
      const effect = add(group,'g',{class:'map-province-effect','data-change':change.control || 'bonus'});
      const color = clanColors.get(state.players[change.owner]?.clan) || '#f0ce84';
      if (change.control) {
        add(effect,'rect',{x:-43,y:-51,width:86,height:96,rx:14,stroke:color,class:'map-province-ring'});
        const width = Math.max(70,change.control.length*10+12);
        add(effect,'rect',{x:-width/2,y:-73,width,height:24,rx:6,fill:'#32271e',stroke:color});
        add(effect,'text',{x:0,y:-55,class:'map-province-caption'}).textContent=change.control;
      }
      const markers = [
        {name:'Честь',amount:change.honor,x:-42,y:-35,symbol:'★',color:'#f9d776'},
        {name:'Защита',amount:change.defense,x:35,y:33,symbol:'🛡',color:'#c7e5ef'},
      ];
      for (const marker of markers) {
        if (marker.amount<=0) continue;
        const badge = add(effect,'g',{transform:`translate(${marker.x} ${marker.y})`,class:'map-stat-gain'});
        add(badge,'title').textContent=`${marker.name} +${marker.amount}`;
        add(badge,'rect',{x:-26,y:-13,width:52,height:26,rx:7,fill:'#312b25',stroke:marker.color});
        badge.style.color = marker.color;
        add(badge,'text',{x:0,y:6}).textContent=`${marker.symbol} +${marker.amount}`;
      }
      effect.addEventListener("animationend",event=>{ if (event.target===effect) group.remove(); });
    }
  }
  function playProvinceFire(id) {
    const point = provincePoint(id);
    if (!point) return;
    const [x,y] = point;
    const group = add(feedback,'g',{class:'map-fire',transform:`translate(${x} ${y+15})`});
    const flame = add(group,'g',{class:'map-fire-flame'});
    add(flame,'path',{d:'M-17 4C-27-6-20-20-13-24C-14-13-7-13-7-20C-7-29 1-32 0-44C7-36 13-27 11-18C17-22 20-26 20-32C27-19 27-3 15 5C7 11-8 11-17 4Z',fill:'#ef5826',stroke:'#9d3021','stroke-width':2});
    add(flame,'path',{d:'M-9 5C-17-2-10-12-5-17C-6-10 1-11 0-23C6-18 9-12 9-7C14-11 15-15 17-17C21-3 12 9 2 9Z',fill:'#ffc653'});
    add(flame,'path',{d:'M-2 7C-6 4-5-2 0-6C1-3 5-2 6-7C10 1 7 7 2 9Z',fill:'#fff0af'});
    for (const [cx,cy,r] of [[-13,-35,2],[13,-41,2.1],[21,-25,1.7]]) {
      add(group,'circle',{cx,cy,r,fill:'#ffb34e',class:'map-fire-spark'});
    }
    flame.addEventListener("animationend",()=>group.remove(),{once:true});
  }
  update(selected,null);
  return {root,update,showDropTargets,dropAt,showCardTargets,orderOrigin,provincePoint,targetPoint,
    prepareOrderFeedback,prepareRoundReplay,playProvinceFeedback,playProvinceFire,showProvince};
}

function drawOrder(parent, order, clan, centerCounts) {
  const to = points.get(order.to);
  if (!to) return;
  const from = points.get(order.from);
  const slot = borderPoint(order.from,order.to);
  let [x,y] = slot ?? [to.x,to.y];
  if (slot) {
    const start = from ?? {x,y};
    const angle = Math.atan2(to.y-start.y,to.x-start.x)*180/Math.PI;
    const group = add(parent,'g',{transform:`translate(${x} ${y}) rotate(${angle})`});
    add(group,'path',{d:'M-30 0H49 M34-14L49 0 34 14',class:'order-arrow'});
  } else {
    const index = centerCounts.get(order.to) ?? 0;
    centerCounts.set(order.to,index+1);
    const column = index%3;
    x += [-47,47,0][column];
    y += (column===2 ? 69 : 51)+Math.floor(index/3)*47;
  }
  const color = clanColors.get(clan) || '#e2f3ee';
  add(parent,'circle',{cx:x,cy:y,r:22,fill:color,class:'order-marker'});
  const emblem = emblems[clanRegions.get(clan)];
  if (!order.unit && emblem) {
    const back = add(parent,'g',{transform:`translate(${x} ${y})`,class:'order-clan-seal','data-clan':clan});
    add(back,'circle',{r:17.5,fill:'#f1d9a8',stroke:'#674c34','stroke-width':1});
    add(back,'path',{d:emblem,fill:color,stroke:'#412d26','stroke-width':2,'fill-rule':'evenodd',transform:'scale(.53)'});
  } else {
    drawTokenArt(parent,x,y,38,order.unit);
  }
  if (order.power) {
    add(parent,'circle',{cx:x+14,cy:y+14,r:9,class:'order-strength'});
    add(parent,'text',{x:x+14,y:y+19,class:'order-strength-text'}).textContent=order.power;
  }
  if (order.bonus) {
    const badge = add(parent,'g',{class:'order-bonus'});
    add(badge,'circle',{cx:x+20,cy:y-20,r:11,fill:'#f5d180',class:'order-marker'});
    drawTokenArt(badge,x+20,y-20,18,'Благословение');
  }
  return [x,y];
}

function drawTokenArt(parent,x,y,size,unit) {
  const [col,row] = tokenTile(unit);
  const tile = add(parent,'svg',{x:x-size/2,y:y-size/2,width:size,height:size,viewBox:'0 0 1 1',class:'order-art'});
  const clipped = add(tile,'g',{'clip-path':'url(#map-token-art-clip)'});
  add(clipped,'image',{href:tokenArtUrl,x:-col,y:-row,width:3,height:3});
}
