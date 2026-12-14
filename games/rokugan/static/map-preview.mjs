import {cardSlots, coastSlots, landBorders, provinces, regions} from './map-data.mjs';

import {drawProvinceBadge,element,emblems,provinceBadgeBounds} from './board-symbols.mjs';
import {drawMapTerrain} from './map-terrain.mjs';
const select = document.querySelector('#province');
const markers = document.querySelector('#markers');
const honorLabels = document.querySelector('#honor-labels');
const nodes = new Map();
const mode = document.querySelector('#slot-kind');
const targets = document.querySelector('#attack-target');
const drawing = document.querySelector('#placement-drawing');
const status = document.querySelector('#placement-status');

drawMapTerrain(honorLabels.ownerSVGElement,honorLabels);

function insignia(parent, region, radius) {
  const [,color] = regions[region];
  element(parent,'circle',{r:radius,fill:'#e8d2a7',stroke:'#42352c','stroke-width':3});
  element(parent,'circle',{r:radius-5,fill:'none',stroke:color,'stroke-width':2});
  const scale = radius/44;
  element(parent,'path',{d:emblems[region],fill:color,stroke:'#412d26','stroke-width':1,
    'fill-rule':'evenodd',transform:`scale(${scale})`});
}

function neighbors(id) {
  return landBorders.flatMap(([a,b,x,y]) => a === id ? [[b,x,y]] : b === id ? [[a,x,y]] : []);
}

function updateTargets(preferred) {
  const choices = mode.value === 'land' ? neighbors(Number(select.value)) : [];
  document.querySelector('#land-options').hidden = !choices.length;
  targets.replaceChildren(...choices.map(([id]) => new Option(provinces[id-1].name,String(id))));
  if (choices.some(([id])=>id===preferred)) targets.value=String(preferred);
  drawPlacement();
}

function drawPlacement() {
  drawing.replaceChildren();
  status.textContent = '';
  if (mode.value === 'inspect') return;
  const source = provinces[Number(select.value)-1];
  if (mode.value === 'center') {
    element(drawing,'circle',{cx:source.x,cy:source.y,r:22,class:'placement-ghost'});
    status.textContent = 'Центр провинции · '+source.name;
    return;
  }
  const land = mode.value === 'land';
  const slot = land ? neighbors(source.id).find(([id])=>id===Number(targets.value))
    : coastSlots.find(([id])=>id===source.id);
  if (!slot) {
    status.textContent = land ? 'Нет отмеченной сухопутной границы.' : 'Выберите прибрежную провинцию.';
    return;
  }
  const [id,x,y] = slot;
  const target = provinces[id-1];
  const origin = land ? source : {x,y};
  const angle = Math.atan2(target.y-origin.y,target.x-origin.x)*180/Math.PI;
  element(drawing,'circle',{cx:target.x,cy:target.y,r:target.capital?53:37,class:'target-ring'});
  const arrow = element(drawing,'g',{transform:`translate(${x} ${y}) rotate(${angle})`});
  const path = 'M-36 0H50 M33-16L50 0 33 16';
  element(arrow,'path',{d:path,class:'route-under'});
  element(arrow,'path',{d:path,class:'route-light'});
  element(arrow,'circle',{r:16,class:'placement-ghost'});
  status.textContent = (land ? source.name : 'Море')+' → '+target.name;
}

function choose(id, preferred) {
  const province = provinces[id-1];
  select.value = String(id);
  for (const [key,node] of nodes) node.setAttribute('aria-pressed',String(key===id));
  document.querySelector('#name').textContent = province.name;
  document.querySelector('#details').textContent = [
    province.clan ? 'Клан · '+province.clan : 'Нейтральная территория',
    province.coastal ? 'Прибрежная провинция' : 'Внутренняя провинция',
    'Звёзды · '+province.stars,
    province.capital ? 'Защита столицы · +2' : null,
  ].filter(Boolean).join('\n');
  updateTargets(preferred);
}

function pickMarker(id) {
  if (mode.value === 'land' && neighbors(Number(select.value)).some(([target])=>target===id)) {
    targets.value=String(id);
    drawPlacement();
  } else {
    choose(id);
  }
}

for (const province of provinces) {
  const {id,name,capital,region,stars} = province;
  drawProvinceBadge(honorLabels,province,{capital,honor:stars,defense:capital ? 2 : 0},null,region,regions[region][1]);
  const marker = element(markers,'g',{class:'marker',role:'button',tabindex:0,'aria-label':name});
  element(marker,'rect',{...provinceBadgeBounds(province),class:'marker-hit'});
  marker.onclick=()=>pickMarker(id);
  marker.onkeydown=event=>{
    if (event.key==='Enter'||event.key===' ') {
      event.preventDefault();
      pickMarker(id);
    }
  };
  nodes.set(id,marker);
  select.add(new Option(name,String(id)));
}

for (const [side,regionIds] of Object.entries(cardSlots)) {
  for (const region of regionIds) {
    const [name,color]=regions[region];
    const tile=document.createElement('li');
    tile.className='slot';
    tile.style.setProperty('--region',color);
    const mark=document.createElement('span');
    mark.className='slot-symbol';
    mark.setAttribute('aria-hidden','true');
    if (emblems[region]) {
      const badge=element(mark,'svg',{viewBox:'-49 -49 98 98'});
      insignia(badge,region,44);
    } else {
      mark.textContent=({desertNorth:'↑',desertSouth:'↓',mainland:'◆',island:'≈'})[region];
    }
    const label=document.createElement('span');
    label.className='slot-back';
    label.textContent=name;
    tile.append(mark,label);
    document.querySelector(`#${side}-slots`).append(tile);
  }
}
select.onchange=()=>choose(Number(select.value));
mode.onchange=()=>updateTargets();
targets.onchange=drawPlacement;
document.querySelector('#reverse').onclick=()=>choose(Number(targets.value),Number(select.value));
choose(1);
