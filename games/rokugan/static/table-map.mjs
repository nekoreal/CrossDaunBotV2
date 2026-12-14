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

export function createTableMap(state, pick, selected) {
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
  for (const [id,p] of Object.entries(state.board)) {
    const point = points.get(id);
    const owner = state.players[p.owner];
    const region = clanRegions.get(owner?.clan) || point.region;
    const color = regions[region][1];
    drawProvinceBadge(labels,point,p,owner,region,color);
    const control = owner ? `${owner.name}, клан ${owner.clan}` : 'свободна';
    const status = p.special ? `, ${p.special}` : '';
    const summary = `${p.name}, ${control}${status}, честь ${p.honor}, защита ${p.defense}`;
    const hit = add(hits,'rect',{...provinceBadgeBounds(point),class:'map-hit',role:'button',tabindex:0,
      'aria-label':summary});
    hit.onclick=()=>pick(id);
    hit.onkeydown=event=>{
      if (event.key==='Enter'||event.key===' ') {event.preventDefault();pick(id);}
    };
    add(hit,'title',{}).textContent=summary;
    targets.set(id,hit);
  }
  const centerCounts = new Map();
  const orderGroups = state.orders.map(()=>{
    return add(tokens,'g',{});
  });
  const orderPoints = state.orders.map((order,index)=>drawOrder(orderGroups[index],order,state.players[order.by]?.clan,centerCounts));
  const preview = add(root,'g',{'aria-hidden':'true','pointer-events':'none'});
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
  function orderOrigin(target, lift=false) {
    const order = state.orders[target.index];
    const matches = order && order.by===target.by && order.to===target.to && order.from===target.from;
    for (const [index,group] of orderGroups.entries()) {
      group.style.visibility = lift && matches && index===target.index ? 'hidden' : '';
    }
    const province = points.get(target.to);
    const point = matches ? orderPoints[target.index] :
      (borderPoint(target.from,target.to) || (province && [province.x,province.y]));
    const matrix = root.getScreenCTM();
    return point && matrix ? new DOMPoint(...point).matrixTransform(matrix) : undefined;
  }
  update(selected,null);
  return {root,update,showDropTargets,dropAt,showCardTargets,orderOrigin};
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
    add(parent,'circle',{cx:x+20,cy:y-20,r:11,fill:'#f5d180',class:'order-marker'});
    drawTokenArt(parent,x+20,y-20,18,'Благословение');
  }
  return [x,y];
}

function drawTokenArt(parent,x,y,size,unit) {
  const [col,row] = tokenTile(unit);
  const tile = add(parent,'svg',{x:x-size/2,y:y-size/2,width:size,height:size,viewBox:'0 0 1 1',class:'order-art'});
  const clipped = add(tile,'g',{'clip-path':'url(#map-token-art-clip)'});
  add(clipped,'image',{href:tokenArtUrl,x:-col,y:-row,width:3,height:3});
}
