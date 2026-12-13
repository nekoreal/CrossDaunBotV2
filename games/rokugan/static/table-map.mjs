import {provinces,regions,landBorders,coastSlots} from './map-data.mjs';

const ns = 'http://www.w3.org/2000/svg';
const points = new Map(provinces.map(p => [String(p.id),p]));
const clanColors = new Map(Object.values(regions));
const glyphs = {'Армия':'⚔','Флот':'⚓','Синоби':'◆','Дипломатия':'☮','Погром':'✹','Блеф':'○'};

export function shareLandBorder(first, second) {
  return landBorders.some(([a,b]) =>
    (String(a)===first && String(b)===second) || (String(a)===second && String(b)===first));
}

function add(parent, tag, attrs) {
  const node = document.createElementNS(ns,tag);
  for (const [key,value] of Object.entries(attrs)) node.setAttribute(key,value);
  parent.append(node);
  return node;
}

export function createTableMap(state, pick, selected) {
  const root = document.createElementNS(ns,'svg');
  root.setAttribute('viewBox','0 0 1536 1024');
  root.setAttribute('class','game-map');
  root.setAttribute('role','group');
  root.setAttribute('aria-label','Поле партии');
  add(root,'image',{href:'/static/map-terrain.png',width:1536,height:1024});
  const labels = add(root,'g',{'aria-hidden':'true','pointer-events':'none'});
  const tokens = add(root,'g',{'aria-hidden':'true','pointer-events':'none'});
  const hits = add(root,'g',{});
  const targets = new Map();
  for (const [id,p] of Object.entries(state.board)) {
    const point = points.get(id);
    const {x,y,starPosition:[sx,sy]} = point;
    for (let i=0; i<p.value; i++) {
      const star = add(labels,'text',{x:sx+(i-(p.value-1)/2)*24,y:sy+8,class:'map-honor'});
      star.textContent='★';
    }
    const clan = state.players[p.owner]?.clan || '';
    if (clan || p.special) {
      const position = {x:x+38,y:y+20};
      add(labels,'circle',{cx:position.x,cy:position.y,r:18,fill:p.special?'#ded0a6':clanColors.get(clan),class:'control-marker'});
      const label = add(labels,'text',{x:position.x,y:position.y+7,class:'control-label'});
      label.textContent=p.special==='Пепел'?'×':p.special==='Мир'?'☮':p.fort||clan[0];
    }
    const hit = add(hits,'circle',{cx:x,cy:y,r:32,class:'map-hit',role:'button',tabindex:0,
      'aria-label':`${p.name}, ${p.special || clan || 'свободна'}`});
    hit.onclick=()=>pick(id);
    hit.onkeydown=event=>{
      if (event.key==='Enter'||event.key===' ') {event.preventDefault();pick(id);}
    };
    const description = add(hit,'title',{});
    description.textContent = `${p.name} · ${p.special || clan || 'свободна'} · честь ${p.value}`;
    targets.set(id,hit);
  }
  const centerCounts = new Map();
  for (const order of state.orders) {
    drawOrder(tokens,order,state.players[order.by]?.clan,centerCounts);
  }
  const preview = add(root,'g',{'aria-hidden':'true','pointer-events':'none'});
  const update = (to, order) => {
    for (const [id,hit] of targets) hit.setAttribute('aria-pressed',String(id===to));
    preview.replaceChildren();
    if (order && to) drawOrder(preview,order,'',new Map(centerCounts));
  };
  update(selected,null);
  return {root,update};
}

function drawOrder(parent, order, clan, centerCounts) {
  const to = points.get(order.to);
  if (!to) return;
  const from = points.get(order.from);
  let slot;
  if (from) slot = landBorders.find(([a,b]) => (a===from.id && b===to.id) || (b===from.id && a===to.id))?.slice(2);
  if (order.from==='sea') slot = coastSlots.find(([id])=>id===to.id)?.slice(1);
  let [x,y] = slot ?? [to.x,to.y];
  if (slot) {
    const start = from ?? {x,y};
    const angle = Math.atan2(to.y-start.y,to.x-start.x)*180/Math.PI;
    const group = add(parent,'g',{transform:`translate(${x} ${y}) rotate(${angle})`});
    add(group,'path',{d:'M-30 0H49 M34-14L49 0 34 14',class:'order-arrow'});
  } else {
    const index = centerCounts.get(order.to) ?? 0;
    centerCounts.set(order.to,index+1);
    x += (index%4-1.5)*34;
    y += 39+Math.floor(index/4)*33;
  }
  add(parent,'circle',{cx:x,cy:y,r:16,fill:clanColors.get(clan)||'#e2f3ee',class:'order-marker'});
  const text = add(parent,'text',{x,y:y+6,class:'order-label'});
  text.textContent = order.unit ? (glyphs[order.unit]||'?')+(order.power||'') : '?';
  if (order.bonus) {
    add(parent,'circle',{cx:x+15,cy:y-15,r:10,fill:'#f5d180',class:'order-marker'});
    const blessing = add(parent,'text',{x:x+15,y:y-10,class:'order-label'});
    blessing.textContent='+';
  }
}
